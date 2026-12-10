// Every default the server works from, in one place. Nothing here is fixed:
// a project overrides any of it in design-system-mcp.json, in a
// "designSystemMcp" key in package.json, or with --config <file>, and the
// path flags (--css, --components, --rules, --scan) win over all three.
// Lists replace the default list; they don't add to it.

export type Category = "color" | "spacing" | "radius" | "typography" | "shadow" | "motion" | "other";
export type AuditRule = "hardcoded-color" | "arbitrary-value" | "inline-style-length";

export interface CategoryRule {
  category: Exclude<Category, "other">;
  // Matches when the token's name contains any of these.
  names?: string[];
  // Matches when the token's value (after following var()s) is a colour.
  colorValue?: boolean;
}

export interface Settings {
  // Where things are. Empty means "look for them" using `find`.
  css: string[];
  components: string | null;
  rules: string | null;
  scan: string[];

  // Where to look when a path isn't given, first match wins.
  find: {
    css: string[];
    components: string[];
    rules: string[];
    scan: string[];
    // Read shadcn's components.json for the stylesheet and ui folder.
    shadcn: boolean;
  };

  // Going through files.
  walk: {
    // Folder names never entered.
    skipDirs: string[];
    // Extra .gitignore-style patterns to leave out.
    ignore: string[];
    respectGitignore: boolean;
    skipHidden: boolean;
    maxFileKb: number;
    maxFiles: number;
  };

  // Which files count as what.
  files: {
    components: string[];
    audit: string[];
    // Patterns for files that aren't product UI (tests, stories, minified).
    notUi: string[];
  };

  tokens: {
    // Checked in order; the first that matches names the category.
    categories: CategoryRule[];
    // Scopes a token falls back to when following var(); prefix match.
    rootScopes: string[];
  };

  match: {
    // OKLab distance: at or under `exact` counts as the same colour, under
    // `color` is close enough to suggest.
    exactColor: number;
    color: number;
    // How many px off a length can be and still be suggested.
    lengthPx: number;
    // What 1rem is, for comparing rem and px.
    remPx: number;
  };

  audit: {
    rules: Record<AuditRule, boolean>;
    // A comment containing this skips its line and the next.
    ignoreComment: string;
    // Attributes whose colours are artwork (icons), not UI.
    artworkAttributes: string[];
    // Tailwind utilities checked against each kind of token.
    utilities: { spacing: string[]; radius: string[]; typography: string[] };
    // Inline style properties checked for raw lengths, by kind.
    styleProperties: { spacing: string[]; radius: string[]; typography: string[] };
    // Wrappers that make a value a computation, not a hardcoded one.
    computed: string[];
  };
}

export const DEFAULTS: Settings = {
  css: [],
  components: null,
  rules: null,
  scan: [],

  find: {
    css: [
      "src/app/globals.css",
      "app/globals.css",
      "src/styles/globals.css",
      "styles/globals.css",
      "src/index.css",
      "src/styles/tokens.css",
      "src/app/tokens.css",
      "styles/tokens.css",
      "tokens.css",
    ],
    components: ["src/components/ui", "components/ui", "src/components", "components"],
    rules: ["DESIGN.md", "design.md", "docs/DESIGN.md", "docs/design-system.md"],
    scan: ["src", "app", "components", "pages", "lib"],
    shadcn: true,
  },

  walk: {
    skipDirs: ["node_modules", ".git", ".next", ".nuxt", ".svelte-kit", ".turbo", ".vercel", "dist", "build", "out", "coverage", "storybook-static"],
    ignore: [],
    respectGitignore: true,
    skipHidden: true,
    maxFileKb: 512,
    maxFiles: 5000,
  },

  files: {
    components: [".tsx", ".jsx", ".vue", ".svelte"],
    audit: [".tsx", ".jsx", ".ts", ".js", ".mjs", ".vue", ".svelte", ".css", ".scss"],
    notUi: ["*.test.*", "*.spec.*", "*.stories.*", "*.story.*", "*.d.ts", "*.min.*", "__tests__/", "__mocks__/", "stories/"],
  },

  tokens: {
    categories: [
      { category: "radius", names: ["radius", "rounded"] },
      { category: "shadow", names: ["shadow", "elevation"] },
      { category: "motion", names: ["ease", "duration", "transition", "motion", "animation", "delay"] },
      { category: "color", colorValue: true },
      { category: "typography", names: ["font", "text", "leading", "line-height", "tracking", "letter", "weight"] },
      { category: "spacing", names: ["space", "spacing", "gap", "gutter", "padding", "margin", "size", "width", "height", "inset"] },
      {
        category: "color",
        names: ["color", "bg", "background", "foreground", "border", "ring", "accent", "primary", "secondary", "muted", "destructive", "surface", "ink", "chart"],
      },
    ],
    rootScopes: [":root", "html", "@theme"],
  },

  match: {
    exactColor: 0.004,
    color: 0.06,
    lengthPx: 2,
    remPx: 16,
  },

  audit: {
    rules: { "hardcoded-color": true, "arbitrary-value": true, "inline-style-length": true },
    ignoreComment: "design-system-ignore",
    artworkAttributes: ["fill", "stroke", "stop-color", "stopColor", "flood-color", "floodColor", "lighting-color", "lightingColor"],
    utilities: {
      spacing: ["p", "px", "py", "pt", "pb", "pl", "pr", "ps", "pe", "m", "mx", "my", "mt", "mb", "ml", "mr", "ms", "me", "gap", "gap-x", "gap-y", "space-x", "space-y", "w", "h", "size", "min-w", "min-h", "max-w", "max-h", "inset", "inset-x", "inset-y", "top", "left", "right", "bottom"],
      radius: ["rounded", "rounded-t", "rounded-b", "rounded-l", "rounded-r", "rounded-tl", "rounded-tr", "rounded-bl", "rounded-br", "rounded-s", "rounded-e"],
      typography: ["text", "leading", "tracking"],
    },
    styleProperties: {
      spacing: ["padding", "margin", "gap", "width", "height", "top", "left", "right", "bottom", "inset", "rowGap", "columnGap"],
      radius: ["borderRadius"],
      typography: ["fontSize", "lineHeight", "letterSpacing"],
    },
    computed: ["var", "calc", "min", "max", "clamp", "env"],
  },
};
