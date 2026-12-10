import { existsSync, lstatSync, readdirSync, readFileSync, type Stats } from "node:fs";
import path from "node:path";
import type { Config } from "./config.js";

// One way of going through a project's files, shared by every tool, so none
// of them can wander: never out of the project, never down a symlink (a
// link back up the tree would loop forever), never into what .gitignore or
// the settings leave out, and never into a file too big to be source.

// True when `target` is `root` or somewhere inside it.
export function inside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

// Resolves a path the agent passed in, or explains why it can't be used.
export function within(root: string, p: string): { path: string } | { error: string } {
  const abs = path.resolve(root, p);
  if (!inside(root, abs)) return { error: `${p} is outside the project (${root}), so it wasn't read.` };
  if (!existsSync(abs)) return { error: `${p} doesn't exist in the project.` };
  return { path: abs };
}

// .gitignore-style patterns: names, folders with a trailing slash, globs,
// paths anchored with a leading slash. Negations are left out.
export function matcher(patterns: string[]): (rel: string, dir: boolean) => boolean {
  const rules = patterns
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#") && !l.startsWith("!"))
    .map((l) => {
      const dirOnly = l.endsWith("/");
      let p = dirOnly ? l.slice(0, -1) : l;
      const anchored = p.startsWith("/") || p.includes("/");
      p = p.replace(/^\//, "");
      const re = p
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replace(/\*\*\/?/g, "\u0000")
        .replace(/\*/g, "[^/]*")
        .replace(/\?/g, "[^/]")
        .replace(/\u0000/g, ".*");
      return { re: new RegExp(anchored ? `^${re}(/|$)` : `(^|/)${re}(/|$)`), dirOnly };
    });
  return (rel, dir) => {
    const r = rel.split(path.sep).join("/");
    // A folder-only pattern still covers the files inside that folder.
    return rules.some((x) => (dir || !x.dirOnly ? x.re.test(r) : x.re.test(path.posix.dirname(r))));
  };
}

function gitignorePatterns(root: string): string[] {
  const file = path.join(root, ".gitignore");
  return existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
}

export const hasExtension = (file: string, exts: string[]) => exts.some((e) => file.toLowerCase().endsWith(e.toLowerCase()));

export interface Walked {
  files: string[];
  // Set when the walk stopped early or skipped something worth knowing.
  notes: string[];
}

export function walk(config: Config, targets: string[], accept: (file: string) => boolean): Walked {
  const { root, walk: w } = config;
  const ignored = matcher([...(w.respectGitignore ? gitignorePatterns(root) : []), ...w.ignore]);
  const skipDirs = new Set(w.skipDirs);
  const maxBytes = w.maxFileKb * 1024;
  const files: string[] = [];
  const notes: string[] = [];
  let tooBig = 0;
  let capped = false;
  const seen = new Set<string>();

  const visit = (p: string) => {
    if (capped || seen.has(p)) return;
    seen.add(p);
    let s: Stats;
    try {
      s = lstatSync(p);
    } catch {
      return;
    }
    if (s.isSymbolicLink()) return;
    const rel = path.relative(root, p);
    if (s.isDirectory()) {
      const name = path.basename(p);
      if (rel && (skipDirs.has(name) || (w.skipHidden && name.startsWith(".")) || ignored(rel, true))) return;
      let entries: string[];
      try {
        entries = readdirSync(p).sort();
      } catch {
        return;
      }
      for (const e of entries) visit(path.join(p, e));
      return;
    }
    if (!s.isFile() || !accept(p) || (rel && ignored(rel, false))) return;
    if (s.size > maxBytes) {
      tooBig++;
      return;
    }
    if (files.length >= w.maxFiles) {
      capped = true;
      return;
    }
    files.push(p);
  };

  for (const t of targets) if (inside(root, t)) visit(t);
  if (tooBig) notes.push(`${tooBig} file${tooBig === 1 ? "" : "s"} over ${w.maxFileKb} KB skipped (walk.maxFileKb).`);
  if (capped) notes.push(`Stopped after ${w.maxFiles} files (walk.maxFiles); pass narrower paths to check the rest.`);
  return { files, notes };
}
