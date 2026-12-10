# design-system-mcp

An MCP server that teaches coding agents (Claude Code, Cursor, anything that
speaks MCP) your design system, so the UI they write uses your tokens and
components instead of inventing new ones.

It reads your project as it is. No config file, no export step. Point it at
your stylesheet and components folder, or let it find a shadcn-style layout
on its own.

## Use it

Claude Code:

```bash
claude mcp add design-system -- npx -y github:mehulsharma745/design-system-mcp
```

Any MCP client, in `.mcp.json` at your project root:

```json
{
  "mcpServers": {
    "design-system": {
      "command": "npx",
      "args": ["-y", "github:mehulsharma745/design-system-mcp"]
    }
  }
}
```

If your files aren't in the usual places, say where:

```json
"args": ["-y", "github:mehulsharma745/design-system-mcp",
         "--css", "src/styles/tokens.css",
         "--components", "src/components/ui",
         "--rules", "docs/DESIGN.md"]
```

| Flag | What it is | Found on its own from |
| --- | --- | --- |
| `--root` | Project root | the folder the client starts it in |
| `--css` | Stylesheet(s) with your CSS custom properties (repeatable) | `components.json`, then `globals.css` / `tokens.css` in the usual spots |
| `--components` | Components folder | `components.json`, then `components/ui`, `src/components/ui` |
| `--rules` | Written design guidelines | `DESIGN.md` |
| `--scan` | Folders the audit checks (repeatable) | `src`, `app`, `components`, `pages`, `lib` |
| `--config` | A settings file somewhere other than the default | `design-system-mcp.json` |

## Settings

Nothing is fixed. Every default the server works from, from where it looks
for files to how close a colour has to be before it suggests a token, can be
changed per project in `design-system-mcp.json` at the root, or in a
`"designSystemMcp"` key in `package.json`. Set only what you want to change;
everything else keeps its default. Lists replace the default list.

```json
{
  "css": ["src/styles/tokens.css"],
  "walk": { "ignore": ["src/legacy/"], "maxFileKb": 1024 },
  "match": { "color": 0.03, "lengthPx": 0 },
  "audit": {
    "rules": { "inline-style-length": false },
    "ignoreComment": "brand-exception"
  },
  "tokens": {
    "categories": [
      { "category": "color", "colorValue": true },
      { "category": "spacing", "names": ["space", "gap"] }
    ]
  }
}
```

| Setting | What it controls |
| --- | --- |
| `css`, `components`, `rules`, `scan` | Where things are (same as the flags) |
| `find` | Where to look when those aren't given, and whether to read shadcn's `components.json` |
| `walk` | Folders never entered, extra ignore patterns, `.gitignore`, hidden folders, file size and count limits |
| `files` | Which extensions are components or audited, and which files aren't product UI (tests, stories) |
| `tokens.categories` | How a token is sorted into color, spacing, radius, typography, shadow or motion |
| `tokens.rootScopes` | Which scopes a `var()` falls back to when it's followed |
| `match` | How close a colour (OKLab distance) or length (px) must be to suggest a token, and what 1rem is |
| `audit` | Which rules run, the skip comment, icon attributes left alone, and which utilities and style properties are checked |

The `settings` tool shows the settings in force and where each came from.
All the defaults live in [`src/defaults.ts`](src/defaults.ts).

## Tools

| Tool | What the agent gets |
| --- | --- |
| `info` | Where the design system was found, how many tokens and components, and any files it couldn't read |
| `settings` | The settings in force and where each came from |
| `tokens` | Every CSS custom property, with its value, the value it resolves to through `var()`s, its scope (`:root`, `.dark`, `@theme`) and kind (color, spacing, radius, typography, shadow, motion) |
| `components` | Each component's file, exports, variants (from `cva`) and the comment above it |
| `component` | One component's full source |
| `audit` | Hardcoded colours, Tailwind arbitrary values like `p-[13px]`, and inline style lengths, each with the token to use instead when one is close. Colours match across hex, rgb, hsl, oklch and shadcn's bare HSL. Paths outside the project are refused |
| `rules` | Your `DESIGN.md`, so the agent reads your guidelines before designing |

Everything is read fresh on each call, so edits show up without a restart.

The audit leaves alone: tests, stories and type files; icon colours in
`fill` / `stroke`; values built from tokens (`var()`, `calc()`); anything
`.gitignore` excludes; symlinks; and files over the size limit. Put
`design-system-ignore` in a comment to skip that line and the next.

## In CI or a pre-commit hook

```bash
npx -y github:mehulsharma745/design-system-mcp audit src
```

Prints each finding and exits non-zero when there are any.

## Develop

```bash
npm install
npm test        # builds, then drives the server over stdio against test/fixture
```

MIT licensed.
