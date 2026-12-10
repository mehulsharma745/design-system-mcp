import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { nearestColor, nearestLength, type Token } from "./tokens.js";

export interface Finding {
  file: string;
  line: number;
  rule: "hardcoded-color" | "arbitrary-value" | "inline-style-length";
  found: string;
  message: string;
  // The token to use instead, when one is close enough to suggest.
  suggest?: string;
}

const AUDITED = /\.(tsx|jsx|ts|js|vue|svelte|css|scss)$/;

function walk(target: string, out: string[] = []): string[] {
  let s;
  try {
    s = statSync(target);
  } catch {
    return out;
  }
  if (s.isFile()) {
    if (AUDITED.test(target)) out.push(target);
    return out;
  }
  for (const e of readdirSync(target)) {
    if (e === "node_modules" || e.startsWith(".") || e === "dist" || e === "build") continue;
    walk(path.join(target, e), out);
  }
  return out;
}

const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/g;
const FUNC_COLOR = /\b(?:rgba?|hsla?|oklch)\([^)]*\)/g;
// Tailwind arbitrary values: p-[13px], text-[#333], bg-[rgb(0_0_0)], w-[37rem].
const ARBITRARY = /\b([a-z]+(?:-[a-z]+)*)-\[([^\]\s]+)\]/g;
// style={{ padding: 13 }} or style={{ margin: "12px" }}
const INLINE_LENGTH = /\b(padding|margin|gap|width|height|top|left|right|bottom|borderRadius|fontSize)(?:Top|Bottom|Left|Right|Inline|Block)?\s*:\s*["']?(\d+(?:\.\d+)?)(px|rem)?(?![\d.%a-z])["']?/g;

const SPACE_PREFIX = /^(p|px|py|pt|pb|pl|pr|ps|pe|m|mx|my|mt|mb|ml|mr|ms|me|gap|gap-x|gap-y|space-x|space-y|w|h|min-w|min-h|max-w|max-h|inset|top|left|right|bottom)$/;

function colorSuggestion(value: string, tokens: Token[]): string | undefined {
  const near = nearestColor(value, tokens);
  if (!near) return undefined;
  const exact = near.distance === 0;
  if (!exact && near.distance > 24) return undefined;
  return `${exact ? "" : "closest is "}var(${near.token.name})`;
}

export function auditSource(file: string, src: string, tokens: Token[], root: string): Finding[] {
  const out: Finding[] = [];
  const rel = path.relative(root, file) || path.basename(file);
  const isCss = /\.(css|scss)$/.test(file);
  const lines = src.split("\n");

  lines.forEach((text, i) => {
    const line = i + 1;
    const trimmed = text.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
    // In a stylesheet, defining a token is the one place a raw value belongs.
    if (isCss && /^\s*--[\w-]+\s*:/.test(text)) return;

    const seen = new Set<number>();
    for (const m of text.matchAll(ARBITRARY)) {
      const [whole, prefix, raw] = m;
      seen.add(m.index ?? -1);
      const value = raw.replace(/_/g, " ");
      if (value.startsWith("var(")) continue;
      let suggest: string | undefined;
      const colorish = /^(#|rgb|hsl|oklch)/.test(value);
      if (colorish) suggest = colorSuggestion(value, tokens);
      else if (SPACE_PREFIX.test(prefix)) {
        const t = nearestLength(value, tokens, ["spacing"]);
        if (t) suggest = `var(${t.name})`;
      } else if (prefix === "rounded") {
        const t = nearestLength(value, tokens, ["radius"]);
        if (t) suggest = `var(${t.name})`;
      }
      out.push({
        file: rel,
        line,
        rule: "arbitrary-value",
        found: whole,
        message: `Arbitrary value ${whole} bypasses the design system's scale.`,
        suggest,
      });
    }

    const inArbitrary = (idx: number) => [...seen].some((s) => s >= 0 && idx > s && idx < s + 60 && text.slice(s, idx).includes("["));
    for (const re of [HEX, FUNC_COLOR]) {
      for (const m of text.matchAll(re)) {
        const idx = m.index ?? 0;
        if (inArbitrary(idx)) continue;
        // Skip things that only look like colours: ids in URLs, entity refs.
        if (re === HEX && /[&/\w]$/.test(text.slice(0, idx))) continue;
        out.push({
          file: rel,
          line,
          rule: "hardcoded-color",
          found: m[0],
          message: `Hardcoded colour ${m[0]}; use a colour token so themes and dark mode follow.`,
          suggest: colorSuggestion(m[0], tokens),
        });
      }
    }

    if (!isCss)
      for (const m of text.matchAll(INLINE_LENGTH)) {
        const value = `${m[2]}${m[3] ?? "px"}`;
        if (Number(m[2]) === 0) continue;
        const cat = /radius/i.test(m[1]) ? "radius" : /fontSize/.test(m[1]) ? "typography" : "spacing";
        const t = nearestLength(value, tokens, [cat]);
        out.push({
          file: rel,
          line,
          rule: "inline-style-length",
          found: m[0],
          message: `Inline ${m[1]} of ${value}; use a ${cat} token.`,
          suggest: t ? `var(${t.name})` : undefined,
        });
      }
  });
  return out;
}

export function auditPaths(targets: string[], tokens: Token[], root: string, tokenFiles: string[]): Finding[] {
  const skip = new Set(tokenFiles.map((f) => path.resolve(f)));
  const files = [...new Set(targets.flatMap((t) => walk(t)))].filter((f) => !skip.has(path.resolve(f)));
  return files.flatMap((f) => auditSource(f, readFileSync(f, "utf8"), tokens, root));
}
