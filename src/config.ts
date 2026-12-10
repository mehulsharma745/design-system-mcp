import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// Where a project keeps its design system. Every path can be passed on the
// command line; anything left out is looked for in the usual places, a
// shadcn-style layout first since that's the most common.
export interface Config {
  root: string;
  css: string[];
  components: string | null;
  rules: string | null;
  scan: string[];
}

const CSS_GUESSES = [
  "src/app/globals.css",
  "app/globals.css",
  "src/styles/globals.css",
  "styles/globals.css",
  "src/index.css",
  "src/styles/tokens.css",
  "src/app/tokens.css",
  "styles/tokens.css",
  "tokens.css",
];

const COMPONENT_GUESSES = ["src/components/ui", "components/ui", "src/components", "components"];

const RULES_GUESSES = ["DESIGN.md", "design.md", "docs/DESIGN.md", "docs/design-system.md"];

const SCAN_GUESSES = ["src", "app", "components", "pages", "lib"];

function flag(argv: string[], name: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === `--${name}` && argv[i + 1]) out.push(argv[++i]);
    else if (a.startsWith(`--${name}=`)) out.push(a.slice(name.length + 3));
  }
  return out;
}

// shadcn's components.json names the stylesheet and the ui alias.
function fromShadcn(root: string): { css?: string; ui?: string } {
  const file = path.join(root, "components.json");
  if (!existsSync(file)) return {};
  try {
    const json = JSON.parse(readFileSync(file, "utf8"));
    const css: string | undefined = json?.tailwind?.css;
    const alias: string | undefined = json?.aliases?.ui ?? (json?.aliases?.components && `${json.aliases.components}/ui`);
    // "@/components/ui" -> "components/ui", then under src/ if that's where it is.
    let ui: string | undefined;
    if (alias) {
      const bare = alias.replace(/^[@~]\//, "");
      ui = [path.join("src", bare), bare].find((p) => existsSync(path.join(root, p)));
    }
    return { css, ui };
  } catch {
    return {};
  }
}

export function loadConfig(argv: string[], cwd = process.cwd()): Config {
  const root = path.resolve(cwd, flag(argv, "root")[0] ?? ".");
  const at = (p: string) => path.resolve(root, p);
  const found = (list: string[]) => list.map(at).filter((p) => existsSync(p));
  const shadcn = fromShadcn(root);

  const cssFlags = flag(argv, "css");
  const css = cssFlags.length
    ? cssFlags.map(at)
    : found([...(shadcn.css ? [shadcn.css] : []), ...CSS_GUESSES]).slice(0, 1);

  const componentsFlag = flag(argv, "components")[0];
  const components = componentsFlag
    ? at(componentsFlag)
    : found([...(shadcn.ui ? [shadcn.ui] : []), ...COMPONENT_GUESSES])[0] ?? null;

  const rulesFlag = flag(argv, "rules")[0];
  const rules = rulesFlag ? at(rulesFlag) : found(RULES_GUESSES)[0] ?? null;

  const scanFlags = flag(argv, "scan");
  const scan = scanFlags.length ? scanFlags.map(at) : found(SCAN_GUESSES);

  return { root, css: [...new Set(css)], components, rules, scan: scan.length ? scan : [root] };
}
