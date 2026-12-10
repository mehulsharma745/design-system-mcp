// Reads the colour formats design systems actually write (hex, rgb, hsl,
// oklch, oklab, and shadcn's bare "222.2 47.4% 11.2%" channels) into one
// space, OKLab, where the distance between two colours is roughly how
// different they look. That's what lets the audit say "#17181b is
// var(--foreground)" whichever way the token was written.

export type Lab = [L: number, a: number, b: number];

const num = (s: string, scale = 1) => {
  const t = s.trim();
  if (t.endsWith("%")) return (Number(t.slice(0, -1)) / 100) * scale;
  return Number(t);
};

const hue = (s: string) => {
  const t = s.trim().toLowerCase();
  const n = parseFloat(t);
  if (t.endsWith("rad")) return (n * 180) / Math.PI;
  if (t.endsWith("turn")) return n * 360;
  return n;
};

// The numbers inside a colour function, whether they're comma or space
// separated, without the alpha after a slash.
const channels = (inner: string) =>
  inner
    .split("/")[0]
    .replace(/,/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

function srgbToLinear(c: number) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearSrgbToOklab(r: number, g: number, b: number): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function rgb255ToLab(r: number, g: number, b: number): Lab {
  return linearSrgbToOklab(srgbToLinear(r / 255), srgbToLinear(g / 255), srgbToLinear(b / 255));
}

function hslToRgb255(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

const NAMED: Record<string, string> = {
  white: "#ffffff",
  black: "#000000",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  gray: "#808080",
  grey: "#808080",
};

export function parseColor(input: string): Lab | null {
  const v = input.trim().toLowerCase();
  if (NAMED[v]) return parseColor(NAMED[v]);

  const hex = v.match(/^#([0-9a-f]{3,8})$/);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = [...h.slice(0, 3)].map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    return rgb255ToLab(r, g, b);
  }

  const fn = v.match(/^(rgba?|hsla?|oklch|oklab)\((.*)\)$/);
  if (fn) {
    const c = channels(fn[2]);
    if (c.length < 3) return null;
    switch (fn[1]) {
      case "rgb":
      case "rgba":
        return rgb255ToLab(num(c[0], 255), num(c[1], 255), num(c[2], 255));
      case "hsl":
      case "hsla":
        return rgb255ToLab(...hslToRgb255(hue(c[0]), num(c[1].endsWith("%") ? c[1] : `${c[1]}%`), num(c[2].endsWith("%") ? c[2] : `${c[2]}%`)));
      case "oklab":
        return [num(c[0]), num(c[1], 0.4), num(c[2], 0.4)];
      case "oklch": {
        const L = num(c[0]);
        const C = num(c[1], 0.4);
        const H = c[2] === "none" ? 0 : (hue(c[2]) * Math.PI) / 180;
        return [L, C * Math.cos(H), C * Math.sin(H)];
      }
    }
  }

  // shadcn before v4: "222.2 47.4% 11.2%", used as hsl(var(--primary)).
  const bare = v.match(/^(-?[\d.]+)(?:deg)?\s+([\d.]+)%\s+([\d.]+)%$/);
  if (bare) return rgb255ToLab(...hslToRgb255(Number(bare[1]), Number(bare[2]) / 100, Number(bare[3]) / 100));

  return null;
}

export function isColor(value: string): boolean {
  return parseColor(value) !== null;
}

// Perceptual difference: under ~0.02 most people can't tell them apart.
export function distance(a: Lab, b: Lab): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
