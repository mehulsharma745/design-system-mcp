import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DEFAULTS, type Settings } from "./defaults.js";

// The settings in force for one project: the defaults, then package.json's
// "designSystemMcp", then design-system-mcp.json (or --config), then the
// path flags. Paths come out absolute, with anything not given found.
export interface Config extends Settings {
  root: string;
  // Where each override came from, for `info`.
  sources: string[];
  // Problems reading the settings themselves.
  problems: string[];
}

export const CONFIG_FILE = "design-system-mcp.json";

function flag(argv: string[], name: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === `--${name}` && argv[i + 1]) out.push(argv[++i]);
    else if (a.startsWith(`--${name}=`)) out.push(a.slice(name.length + 3));
  }
  return out;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// Objects merge key by key; anything else (lists included) replaces.
function merge<T>(base: T, over: unknown): T {
  if (!isObject(base) || !isObject(over)) return (over === undefined ? base : over) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = k in out ? merge(out[k], v) : v;
  return out as T;
}

function readJson(file: string): { value?: unknown; error?: string } {
  try {
    return { value: JSON.parse(readFileSync(file, "utf8")) };
  } catch (e) {
    return { error: `${file}: ${e instanceof Error ? e.message : "couldn't be read"}` };
  }
}

// shadcn's components.json names the stylesheet and the ui alias.
function fromShadcn(root: string): { css?: string; ui?: string } {
  const file = path.join(root, "components.json");
  if (!existsSync(file)) return {};
  const { value } = readJson(file);
  if (!isObject(value)) return {};
  const tailwind = isObject(value.tailwind) ? value.tailwind : {};
  const aliases = isObject(value.aliases) ? value.aliases : {};
  const css = typeof tailwind.css === "string" ? tailwind.css : undefined;
  const alias =
    typeof aliases.ui === "string" ? aliases.ui : typeof aliases.components === "string" ? `${aliases.components}/ui` : undefined;
  let ui: string | undefined;
  if (alias) {
    // "@/components/ui" -> "components/ui", under src/ if that's where it is.
    const bare = alias.replace(/^[@~]\//, "");
    ui = [path.join("src", bare), bare].find((p) => existsSync(path.join(root, p)));
  }
  return { css, ui };
}

export function loadConfig(argv: string[], cwd = process.cwd()): Config {
  const root = path.resolve(cwd, flag(argv, "root")[0] ?? ".");
  const sources: string[] = [];
  const problems: string[] = [];
  let s: Settings = DEFAULTS;

  const pkg = path.join(root, "package.json");
  if (existsSync(pkg)) {
    const { value } = readJson(pkg);
    if (isObject(value) && isObject(value.designSystemMcp)) {
      s = merge(s, value.designSystemMcp);
      sources.push('package.json "designSystemMcp"');
    }
  }

  const configFlag = flag(argv, "config")[0];
  const file = configFlag ? path.resolve(root, configFlag) : path.join(root, CONFIG_FILE);
  if (existsSync(file)) {
    const { value, error } = readJson(file);
    if (error) problems.push(error);
    else if (isObject(value)) {
      s = merge(s, value);
      sources.push(path.relative(root, file));
    } else problems.push(`${path.relative(root, file)}: expected an object`);
  } else if (configFlag) problems.push(`${configFlag} doesn't exist`);

  const at = (p: string) => path.resolve(root, p);
  const found = (list: string[]) => list.map(at).filter((p) => existsSync(p));
  const shadcn = s.find.shadcn ? fromShadcn(root) : {};

  const cssFlags = flag(argv, "css");
  const css = cssFlags.length
    ? cssFlags.map(at)
    : s.css.length
      ? s.css.map(at)
      : found([...(shadcn.css ? [shadcn.css] : []), ...s.find.css]).slice(0, 1);

  const componentsFlag = flag(argv, "components")[0] ?? s.components;
  const components = componentsFlag ? at(componentsFlag) : (found([...(shadcn.ui ? [shadcn.ui] : []), ...s.find.components])[0] ?? null);

  const rulesFlag = flag(argv, "rules")[0] ?? s.rules;
  const rules = rulesFlag ? at(rulesFlag) : (found(s.find.rules)[0] ?? null);

  const scanFlags = flag(argv, "scan");
  const scanList = scanFlags.length ? scanFlags.map(at) : s.scan.length ? s.scan.map(at) : found(s.find.scan);

  if (argv.some((a) => /^--(css|components|rules|scan|root|config)(=|$)/.test(a))) sources.push("command-line flags");

  return {
    ...s,
    root,
    css: [...new Set(css)],
    components,
    rules,
    scan: scanList.length ? scanList : [root],
    sources,
    problems,
  };
}
