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

## Tools

| Tool | What the agent gets |
| --- | --- |
| `info` | Where the design system was found, and how many tokens and components |
| `tokens` | Every CSS custom property, with its value, scope (`:root`, `.dark`, `@theme`) and kind (color, spacing, radius, typography, shadow, motion) |
| `components` | Each component's file, exports, variants (from `cva`) and the comment above it |
| `component` | One component's full source |
| `audit` | Hardcoded colours, Tailwind arbitrary values like `p-[13px]`, and inline style lengths, each with the token to use instead when one is close |
| `rules` | Your `DESIGN.md`, so the agent reads your guidelines before designing |

Everything is read fresh on each call, so edits show up without a restart.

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
