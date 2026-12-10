import { readFileSync } from "node:fs";
import path from "node:path";
import postcss, { type Rule, type AtRule } from "postcss";

export type Category = "color" | "spacing" | "radius" | "typography" | "shadow" | "motion" | "other";

export interface Token {
  name: string;
  value: string;
  // Where it's set: ":root", ".dark", "@theme", or the selector it sits on.
  scope: string;
  category: Category;
  file: string;
}

const COLOR_VALUE = /^(#[0-9a-f]{3,8}\b|(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\(|color-mix\()/i;

export function categorize(name: string, value: string): Category {
  const n = name.toLowerCase();
  if (/(radius|rounded)/.test(n)) return "radius";
  if (/(shadow|elevation)/.test(n)) return "shadow";
  if (/(ease|duration|transition|motion|animation)/.test(n)) return "motion";
  if (/(font|text|leading|line-height|tracking|letter|weight)/.test(n) && !COLOR_VALUE.test(value)) return "typography";
  if (/(space|spacing|gap|gutter|padding|margin|size|width|height)/.test(n)) return "spacing";
  if (COLOR_VALUE.test(value.trim()) || /(color|bg|background|foreground|border|ring|accent|primary|secondary|muted|destructive|surface|ink)/.test(n))
    return "color";
  return "other";
}

function scopeOf(node: Rule | AtRule): string {
  if (node.type === "atrule") return `@${node.name}${node.params ? ` ${node.params}` : ""}`;
  return node.selector;
}

export function readTokens(files: string[], root: string): Token[] {
  const tokens: Token[] = [];
  for (const file of files) {
    let css: string;
    try {
      css = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const ast = postcss.parse(css, { from: file });
    ast.walkDecls(/^--/, (decl) => {
      const parent = decl.parent as Rule | AtRule | undefined;
      if (!parent || (parent.type !== "rule" && parent.type !== "atrule")) return;
      tokens.push({
        name: decl.prop,
        value: decl.value.trim(),
        scope: scopeOf(parent),
        category: categorize(decl.prop, decl.value),
        file: path.relative(root, file),
      });
    });
  }
  return tokens;
}

// Colours compared as numbers, so "#FFF", "#ffffff" and "rgb(255 255 255)"
// count as the same value. Only the forms that can be read without a colour
// library; anything else just doesn't match.
export function toRgb(value: string): [number, number, number] | null {
  const v = value.trim().toLowerCase();
  const hex = v.match(/^#([0-9a-f]{3,8})$/);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = [...h.slice(0, 3)].map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
  }
  const rgb = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

export function nearestColor(value: string, tokens: Token[]): { token: Token; distance: number } | null {
  const rgb = toRgb(value);
  if (!rgb) return null;
  let best: { token: Token; distance: number } | null = null;
  for (const t of tokens) {
    if (t.category !== "color") continue;
    const other = toRgb(t.value);
    if (!other) continue;
    const d = Math.hypot(rgb[0] - other[0], rgb[1] - other[1], rgb[2] - other[2]);
    if (!best || d < best.distance) best = { token: t, distance: d };
  }
  return best;
}

// Lengths in px, for matching "13px" or "0.75rem" against spacing tokens.
export function toPx(value: string): number | null {
  const m = value.trim().match(/^(-?[\d.]+)(px|rem)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  return m[2] === "rem" ? n * 16 : n;
}

export function nearestLength(value: string, tokens: Token[], categories: Category[]): Token | null {
  const px = toPx(value);
  if (px === null) return null;
  let best: { t: Token; d: number } | null = null;
  for (const t of tokens) {
    if (!categories.includes(t.category)) continue;
    const other = toPx(t.value);
    if (other === null) continue;
    const d = Math.abs(px - other);
    if (!best || d < best.d) best = { t, d };
  }
  return best && best.d <= 2 ? best.t : null;
}
