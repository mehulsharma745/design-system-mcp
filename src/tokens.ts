import { readFileSync } from "node:fs";
import path from "node:path";
import postcss, { type AtRule, type Rule } from "postcss";
import { distance, isColor, parseColor } from "./color.js";
import type { Config } from "./config.js";
import type { Category } from "./defaults.js";

export type { Category };

export interface Token {
  name: string;
  // As written, e.g. "var(--blue-600)".
  value: string;
  // With every var() followed to the end, e.g. "oklch(0.55 0.2 260)".
  resolved: string;
  // Where it's set: ":root", ".dark", "@theme inline", or its selector.
  scope: string;
  category: Category;
  file: string;
}

export interface TokenRead {
  tokens: Token[];
  // Files that couldn't be read or parsed; the rest still load.
  warnings: string[];
}

export function categorize(name: string, value: string, config: Config): Category {
  const n = name.toLowerCase();
  for (const rule of config.tokens.categories) {
    if (rule.colorValue && isColor(value)) return rule.category;
    if (rule.names?.some((k) => n.includes(k.toLowerCase()))) return rule.category;
  }
  return "other";
}

function scopeOf(node: Rule | AtRule): string {
  if (node.type === "atrule") return `@${node.name}${node.params ? ` ${node.params}` : ""}`;
  return node.selector;
}

// Follow var(--x, fallback) to a final value. A token set in .dark looks
// in .dark first, then in the root scopes; a loop stops where it started.
function resolve(
  value: string,
  scope: string,
  byScope: Map<string, Map<string, string>>,
  rootish: (s: string) => boolean,
  seen = new Set<string>(),
): string {
  return value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g, (whole, name: string, fallback?: string) => {
    if (seen.has(name)) return whole;
    const scopes = [scope, ...[...byScope.keys()].filter((s) => s !== scope && rootish(s))];
    for (const s of scopes) {
      const hit = byScope.get(s)?.get(name);
      if (hit !== undefined) return resolve(hit, s, byScope, rootish, new Set([...seen, name]));
    }
    return fallback !== undefined ? resolve(fallback.trim(), scope, byScope, rootish, seen) : whole;
  });
}

export const rootScope = (config: Config) => (scope: string) => config.tokens.rootScopes.some((r) => scope.startsWith(r));

export function readTokens(config: Config): TokenRead {
  const { css: files, root } = config;
  const rootish = rootScope(config);
  const raw: Omit<Token, "resolved" | "category">[] = [];
  const warnings: string[] = [];
  for (const file of files) {
    const rel = path.relative(root, file);
    let css: string;
    try {
      css = readFileSync(file, "utf8");
    } catch {
      warnings.push(`${rel}: couldn't be read`);
      continue;
    }
    try {
      postcss.parse(css, { from: file }).walkDecls(/^--/, (decl) => {
        const parent = decl.parent as Rule | AtRule | undefined;
        if (!parent || (parent.type !== "rule" && parent.type !== "atrule")) return;
        raw.push({ name: decl.prop, value: decl.value.trim(), scope: scopeOf(parent), file: rel });
      });
    } catch (e) {
      const where = e && typeof e === "object" && "line" in e ? ` (line ${(e as { line: number }).line})` : "";
      warnings.push(`${rel}: couldn't be parsed${where}, skipped`);
    }
  }

  const byScope = new Map<string, Map<string, string>>();
  for (const t of raw) {
    if (!byScope.has(t.scope)) byScope.set(t.scope, new Map());
    byScope.get(t.scope)!.set(t.name, t.value);
  }

  const tokens = raw.map((t) => {
    const resolved = resolve(t.value, t.scope, byScope, rootish);
    return { ...t, resolved, category: categorize(t.name, resolved, config) };
  });
  return { tokens, warnings };
}

// The colour token that looks most like a value. "exact" means you couldn't
// tell them apart; anything past "near" isn't worth suggesting.
export function nearestColor(value: string, tokens: Token[], config: Config): { token: Token; exact: boolean } | null {
  const rootish = rootScope(config);
  const lab = parseColor(value);
  if (!lab) return null;
  let best: { token: Token; d: number } | null = null;
  for (const t of tokens) {
    if (t.category !== "color") continue;
    const other = parseColor(t.resolved);
    if (!other) continue;
    const d = distance(lab, other);
    // Prefer a root token over a .dark one at the same distance.
    if (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) < 1e-9 && rootish(t.scope) && !rootish(best.token.scope)))
      best = { token: t, d };
  }
  if (!best || best.d > config.match.color) return null;
  return { token: best.token, exact: best.d <= config.match.exactColor };
}

// Lengths in px, for matching "13px" or "0.75rem" against spacing tokens.
export function toPx(value: string, remPx: number): number | null {
  const m = value.trim().match(/^(-?[\d.]+)(px|rem)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  return m[2] === "rem" ? n * remPx : n;
}

export function nearestLength(value: string, tokens: Token[], categories: Category[], config: Config): Token | null {
  const px = toPx(value, config.match.remPx);
  if (px === null) return null;
  let best: { t: Token; d: number } | null = null;
  for (const t of tokens) {
    if (!categories.includes(t.category)) continue;
    const other = toPx(t.resolved, config.match.remPx);
    if (other === null) continue;
    const d = Math.abs(px - other);
    if (!best || d < best.d) best = { t, d };
  }
  return best && best.d <= config.match.lengthPx ? best.t : null;
}
