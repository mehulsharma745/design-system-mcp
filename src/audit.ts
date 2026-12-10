import { readFileSync } from "node:fs";
import path from "node:path";
import type { Config } from "./config.js";
import type { AuditRule, Category } from "./defaults.js";
import { nearestColor, nearestLength, type Token } from "./tokens.js";
import { hasExtension, matcher, walk } from "./walk.js";

export interface Finding {
  file: string;
  line: number;
  rule: AuditRule;
  found: string;
  message: string;
  // The token to use instead, when one is close enough to suggest.
  suggest?: string;
}

export interface AuditResult {
  findings: Finding[];
  checked: number;
  notes: string[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const anyOf = (list: string[]) => list.map(escape).sort((a, b) => b.length - a.length).join("|");

// Colour syntax itself, from the CSS spec, not a design choice.
const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z_-])/g;
const FUNC_COLOR = /\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\([^)]*\)/g;
const COLOR_START = /^(#|rgba?\(|hsla?\(|oklch\(|oklab\(|lab\(|lch\(|hwb\()/;
// Tailwind's arbitrary value syntax: p-[13px], text-[#333], md:w-[37rem].
const ARBITRARY = /(?<![\w-])((?:[a-z0-9]+:)*[a-z]+(?:-[a-z]+)*)-\[([^\]\s]+)\]/g;

// The audit's patterns, built from the settings once per run.
function patterns(config: Config) {
  const a = config.audit;
  const props = (kind: keyof typeof a.styleProperties) => a.styleProperties[kind];
  const allProps = [...props("spacing"), ...props("radius"), ...props("typography")];
  const kindOf = (prop: string): Category =>
    props("radius").includes(prop) ? "radius" : props("typography").includes(prop) ? "typography" : "spacing";
  return {
    inlineLength: allProps.length
      ? new RegExp(
          `\\b(${anyOf(allProps)})(?:Top|Bottom|Left|Right|Inline|Block|Start|End)?\\s*:\\s*["']?(\\d+(?:\\.\\d+)?)(px|rem)?(?![\\d.%a-z])["']?`,
          "g",
        )
      : null,
    kindOf,
    artwork: a.artworkAttributes.length ? new RegExp(`\\b(${anyOf(a.artworkAttributes)})\\s*[=:]\\s*\\{?["'\`]?$`, "i") : null,
    computed: a.computed.length ? new RegExp(`^(${anyOf(a.computed)})\\(|^--`) : /^--/,
    utility: (prefix: string): Category | null =>
      a.utilities.spacing.includes(prefix)
        ? "spacing"
        : a.utilities.radius.includes(prefix)
          ? "radius"
          : a.utilities.typography.includes(prefix)
            ? "typography"
            : null,
  };
}

export function auditSource(file: string, src: string, tokens: Token[], config: Config): Finding[] {
  const out: Finding[] = [];
  const { root } = config;
  const on = config.audit.rules;
  const p = patterns(config);
  const ignoreMark = config.audit.ignoreComment;
  const rel = path.relative(root, file) || path.basename(file);
  const isCss = hasExtension(file, [".css", ".scss", ".sass", ".less"]);
  const lines = src.split("\n");
  let inBlockComment = false;

  const colorSuggestion = (value: string) => {
    const near = nearestColor(value, tokens, config);
    return near ? `${near.exact ? "" : "closest is "}var(${near.token.name})` : undefined;
  };
  const lengthSuggestion = (value: string, kind: Category) => {
    const t = nearestLength(value, tokens, [kind], config);
    return t ? `var(${t.name})` : undefined;
  };

  lines.forEach((text, i) => {
    const line = i + 1;
    const trimmed = text.trim();
    if (inBlockComment) {
      if (trimmed.includes("*/")) inBlockComment = false;
      return;
    }
    if (trimmed.startsWith("/*") && !trimmed.includes("*/")) {
      inBlockComment = true;
      return;
    }
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
    if (ignoreMark && (text.includes(ignoreMark) || (lines[i - 1] ?? "").includes(ignoreMark))) return;
    // In a stylesheet, defining a token is the one place a raw value belongs.
    if (isCss && /^\s*--[\w-]+\s*:/.test(text)) return;

    const spans: [number, number][] = [];
    for (const m of text.matchAll(ARBITRARY)) {
      const [whole, fullPrefix, raw] = m;
      const start = m.index ?? 0;
      spans.push([start, start + whole.length]);
      if (!on["arbitrary-value"]) continue;
      const prefix = fullPrefix.split(":").pop()!;
      const value = raw.replace(/_/g, " ");
      if (p.computed.test(value)) continue;
      const kind = p.utility(prefix);
      const suggest = COLOR_START.test(value) ? colorSuggestion(value) : kind && /^[\d.]+(px|rem)?$/.test(value) ? lengthSuggestion(value, kind) : undefined;
      out.push({ file: rel, line, rule: "arbitrary-value", found: whole, message: `Arbitrary value ${whole} bypasses the design system's scale.`, suggest });
    }

    if (on["hardcoded-color"]) {
      const inSpan = (idx: number) => spans.some(([a, b]) => idx >= a && idx < b);
      for (const re of [HEX, FUNC_COLOR]) {
        for (const m of text.matchAll(re)) {
          const idx = m.index ?? 0;
          if (inSpan(idx)) continue;
          const before = text.slice(0, idx);
          // Only looks like a colour: an anchor in a URL, an HTML entity, an id.
          if (re === HEX && /[&/\w]$/.test(before)) continue;
          if (p.artwork?.test(before)) continue;
          // A colour function wrapping a token, e.g. hsl(var(--primary)).
          if (re === FUNC_COLOR && m[0].includes("var(")) continue;
          out.push({
            file: rel,
            line,
            rule: "hardcoded-color",
            found: m[0],
            message: `Hardcoded colour ${m[0]}; use a colour token so themes and dark mode follow.`,
            suggest: colorSuggestion(m[0]),
          });
        }
      }
    }

    if (on["inline-style-length"] && !isCss && p.inlineLength)
      for (const m of text.matchAll(p.inlineLength)) {
        if (Number(m[2]) === 0) continue;
        const value = `${m[2]}${m[3] ?? "px"}`;
        const kind = p.kindOf(m[1]);
        out.push({
          file: rel,
          line,
          rule: "inline-style-length",
          found: m[0],
          message: `Inline ${m[1]} of ${value}; use a ${kind} token.`,
          suggest: lengthSuggestion(value, kind),
        });
      }
  });
  return out;
}

export function auditPaths(targets: string[], tokens: Token[], config: Config): AuditResult {
  const { root } = config;
  const skip = new Set(config.css.map((f) => path.resolve(f)));
  const notUi = matcher(config.files.notUi);
  const { files, notes } = walk(
    config,
    targets,
    (f) => hasExtension(f, config.files.audit) && !notUi(path.relative(root, f), false) && !skip.has(path.resolve(f)),
  );
  const findings: Finding[] = [];
  for (const f of files) {
    try {
      findings.push(...auditSource(f, readFileSync(f, "utf8"), tokens, config));
    } catch {
      notes.push(`${path.relative(root, f)} couldn't be read, skipped.`);
    }
  }
  return { findings, checked: files.length, notes };
}
