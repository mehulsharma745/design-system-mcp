#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { auditPaths, type Finding } from "./audit.js";
import { findComponent, readComponents } from "./components.js";
import { loadConfig } from "./config.js";
import { readTokens, type Category } from "./tokens.js";

const VERSION = "0.1.0";
const argv = process.argv.slice(2);
const config = loadConfig(argv);

// Everything is read fresh on each call, so an edit to the stylesheet or a
// component shows up without restarting the server.
const tokens = () => readTokens(config.css, config.root);
const components = () => readComponents(config.components, config.root);

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const json = (v: unknown) => text(JSON.stringify(v, null, 2));

function formatFindings(findings: Finding[]): string {
  if (!findings.length) return "No hardcoded values found.";
  return findings
    .map((f) => `${f.file}:${f.line}  ${f.rule}  ${f.found}${f.suggest ? `  →  ${f.suggest}` : ""}\n  ${f.message}`)
    .join("\n");
}

// `design-system-mcp audit [paths…]` runs the audit once and exits, for CI
// or a pre-commit hook: non-zero when anything is found.
if (argv[0] === "audit") {
  const targets = argv.slice(1).filter((a, i, all) => !a.startsWith("--") && !all[i - 1]?.startsWith("--"));
  const found = auditPaths(
    targets.length ? targets.map((t) => path.resolve(config.root, t)) : config.scan,
    tokens(),
    config.root,
    config.css,
  );
  console.log(formatFindings(found));
  process.exit(found.length ? 1 : 0);
}

const server = new McpServer({ name: "design-system", version: VERSION });

server.registerTool(
  "info",
  {
    description:
      "Where this project's design system lives (stylesheets, components folder, rules file) and how many tokens and components were found. Call first if other tools come back empty.",
  },
  async () =>
    json({
      root: config.root,
      stylesheets: config.css.map((f) => path.relative(config.root, f)),
      components: config.components && path.relative(config.root, config.components),
      rules: config.rules && path.relative(config.root, config.rules),
      tokens: tokens().length,
      componentCount: components().length,
      hint: "Paths are set with --css, --components, --rules and --root when the server is started.",
    }),
);

server.registerTool(
  "tokens",
  {
    description:
      "The design tokens (CSS custom properties) defined in the project's stylesheets, with their values and the scope they're set in (:root, .dark, @theme). Use these instead of raw colours, sizes or radii.",
    inputSchema: {
      category: z
        .enum(["color", "spacing", "radius", "typography", "shadow", "motion", "other"])
        .optional()
        .describe("Only tokens of this kind."),
      search: z.string().optional().describe("Only tokens whose name contains this text."),
    },
  },
  async ({ category, search }) => {
    let list = tokens();
    if (category) list = list.filter((t) => t.category === (category as Category));
    if (search) list = list.filter((t) => t.name.toLowerCase().includes(search.toLowerCase()));
    if (!list.length) return text(config.css.length ? "No tokens matched." : "No stylesheet found. Start the server with --css <path>.");
    return json(list.map(({ name, value, scope, category }) => ({ name, value, scope, category })));
  },
);

server.registerTool(
  "components",
  {
    description:
      "The project's components: name, file, exports, variants and a one-line summary. Check here before building UI, so an existing component is reused instead of a new one written.",
    inputSchema: {
      search: z.string().optional().describe("Only components whose name, exports or summary mention this."),
    },
  },
  async ({ search }) => {
    let list = components();
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.exports.some((e) => e.toLowerCase().includes(q)) ||
          c.summary?.toLowerCase().includes(q),
      );
    }
    if (!list.length)
      return text(config.components ? "No components matched." : "No components folder found. Start the server with --components <dir>.");
    return json(list);
  },
);

server.registerTool(
  "component",
  {
    description: "The full source of one component, to see its props and how it's meant to be used.",
    inputSchema: { name: z.string().describe("Component or file name, e.g. Button or button.") },
  },
  async ({ name }) => {
    const c = findComponent(components(), name);
    if (!c) return text(`No component called "${name}". Call components to see what exists.`);
    return text(`// ${c.file}\n${readFileSync(path.resolve(config.root, c.file), "utf8")}`);
  },
);

server.registerTool(
  "audit",
  {
    description:
      "Check files for values that bypass the design system: hardcoded colours, Tailwind arbitrary values like p-[13px], and inline style lengths. Suggests the matching token where one is close.",
    inputSchema: {
      paths: z
        .array(z.string())
        .optional()
        .describe("Files or folders relative to the project root. Defaults to the usual source folders."),
      code: z.string().optional().describe("A snippet to check instead of files on disk."),
    },
  },
  async ({ paths, code }) => {
    const t = tokens();
    if (code) {
      const { auditSource } = await import("./audit.js");
      return text(formatFindings(auditSource("snippet.tsx", code, t, config.root)));
    }
    const targets = paths?.length ? paths.map((p) => path.resolve(config.root, p)) : config.scan;
    return text(formatFindings(auditPaths(targets, t, config.root, config.css)));
  },
);

server.registerTool(
  "rules",
  {
    description:
      "The project's written design guidelines (DESIGN.md or the file passed with --rules), if it has them. Read before designing something new.",
  },
  async () => {
    if (!config.rules || !existsSync(config.rules))
      return text("No design guidelines file found. Add a DESIGN.md at the project root, or pass --rules <path>.");
    return text(readFileSync(config.rules, "utf8"));
  },
);

await server.connect(new StdioServerTransport());
