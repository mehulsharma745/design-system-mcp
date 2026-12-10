import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export interface Component {
  name: string;
  file: string;
  exports: string[];
  // The comment right above the first export, if there is one.
  summary: string | null;
  // Variant names when the file uses class-variance-authority (shadcn's way).
  variants: Record<string, string[]>;
}

const SOURCE = /\.(tsx|jsx|vue|svelte)$/;

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e === "node_modules" || e.startsWith(".")) continue;
    const p = path.join(dir, e);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, out);
    else if (SOURCE.test(e) && !/\.(test|spec|stories)\./.test(e)) out.push(p);
  }
  return out;
}

function exportsOf(src: string): string[] {
  const names = new Set<string>();
  for (const m of src.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class|let)\s+([A-Z][A-Za-z0-9_]*)/g)) names.add(m[1]);
  for (const m of src.matchAll(/export\s*\{([^}]+)\}/g))
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name && /^[A-Z]/.test(name)) names.add(name);
    }
  return [...names];
}

function summaryOf(src: string): string | null {
  const m = src.match(/((?:^\s*\/\/[^\n]*\n)+|\/\*\*?[\s\S]*?\*\/\s*\n)\s*export/m);
  if (!m) return null;
  const text = m[1]
    .replace(/^\s*\/\/\s?/gm, "")
    .replace(/^\s*\/\*\*?|\*\/\s*$/g, "")
    .replace(/^\s*\*\s?/gm, "")
    .trim();
  return text || null;
}

function variantsOf(src: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const block = src.match(/variants\s*:\s*\{([\s\S]*?)\n\s{2,4}\},?\s*\n\s*(?:defaultVariants|\}\s*\))/);
  if (!block) return out;
  for (const m of block[1].matchAll(/^\s{4,6}([a-zA-Z]+)\s*:\s*\{([\s\S]*?)^\s{4,6}\}/gm)) {
    out[m[1]] = [...m[2].matchAll(/^\s+["']?([\w-]+)["']?\s*:/gm)].map((v) => v[1]);
  }
  return out;
}

export function readComponents(dir: string | null, root: string): Component[] {
  if (!dir) return [];
  return walk(dir).map((file) => {
    const src = readFileSync(file, "utf8");
    const base = path.basename(file).replace(SOURCE, "");
    return {
      name: base,
      file: path.relative(root, file),
      exports: exportsOf(src),
      summary: summaryOf(src),
      variants: variantsOf(src),
    };
  });
}

export function findComponent(list: Component[], query: string): Component | undefined {
  const q = query.toLowerCase().replace(/[^a-z0-9]/g, "");
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  return (
    list.find((c) => norm(c.name) === q) ??
    list.find((c) => c.exports.some((e) => norm(e) === q)) ??
    list.find((c) => norm(c.name).includes(q))
  );
}
