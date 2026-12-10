import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, lstatSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const bin = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const modern = fileURLToPath(new URL("./modern", import.meta.url));

// Made here rather than committed: a file over the size limit, and a
// symlink pointing back up the tree that would loop a naive walk.
const huge = path.join(modern, "src/app/huge.ts");
const loop = path.join(modern, "src/app/loop");
// Left out by the fixture's own .gitignore, so it can't be committed either.
const generated = path.join(modern, "generated/out.ts");
before(() => {
  mkdirSync(path.dirname(generated), { recursive: true });
  writeFileSync(generated, 'export const x = "#abcdef";\n');
  writeFileSync(huge, `export const c = "#000000";\n//${"x".repeat(600 * 1024)}\n`);
  if (!lstatSync(loop, { throwIfNoEntry: false })) symlinkSync("..", loop);
});
after(() => {
  rmSync(huge, { force: true });
  rmSync(path.dirname(generated), { recursive: true, force: true });
  if (lstatSync(loop, { throwIfNoEntry: false })) unlinkSync(loop);
});

// Every server started is closed at the end, even after a failed assertion.
const open = [];
after(() => Promise.all(open.map((c) => c.close())));

async function connect(root, args = []) {
  const client = new Client({ name: "test", version: "0" });
  open.push(client);
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bin, "--root", root, ...args] }));
  return client;
}
const call = async (c, name, args = {}) => {
  const r = await c.callTool({ name, arguments: args });
  return { text: r.content[0].text, isError: r.isError };
};

test("follows var() aliases to oklch values", async () => {
  const c = await connect(modern);
  const list = JSON.parse((await call(c, "tokens", { search: "primary" })).text);
  const primary = list.find((t) => t.name === "--primary");
  assert.equal(primary.value, "var(--blue-600)");
  assert.equal(primary.resolved, "oklch(0.546 0.245 262.881)");
  assert.equal(primary.category, "color");
  const themed = list.find((t) => t.name === "--color-primary");
  assert.equal(themed.scope, "@theme inline");
  assert.equal(themed.resolved, "oklch(0.546 0.245 262.881)");
  await c.close();
});

test("suggests oklch tokens for hex values", async () => {
  const c = await connect(modern);
  const { text } = await call(c, "audit", { paths: ["src"] });
  // #155dfc is Tailwind's blue-600, the same colour as the oklch token.
  assert.match(text, /bg-\[#155dfc\]\s+→\s+var\(--(blue-600|primary|color-primary)\)\n/);
  assert.match(text, /#fff\s+→\s+var\(--background\)/);
  assert.match(text, /p-\[24px\]\s+→\s+var\(--spacing-card\)/);
  assert.match(text, /md:rounded-\[10px\]\s+→\s+var\(--radius/);
  await c.close();
});

test("skips what isn't a hardcoded UI value", async () => {
  const c = await connect(modern);
  const { text } = await call(c, "audit", { paths: ["src"] });
  for (const not of ["#ff00ff", "calc(", "h-[var(", "#123456", "#654321", "#ff0000", "loop/"])
    assert.ok(!text.includes(not), `should not report ${not}`);
  assert.match(text, /1 file over 512 KB skipped/);
  await c.close();
});

test("skips .gitignored folders and doesn't follow symlinks", async () => {
  const c = await connect(modern, ["--scan", "."]);
  const { text } = await call(c, "audit");
  assert.ok(!text.includes("generated/"), "gitignored folder audited");
  assert.ok(!text.includes("#abcdef"));
  await c.close();
});

test("refuses paths outside the project", async () => {
  const c = await connect(modern);
  const r = await call(c, "audit", { paths: ["../outside"] });
  assert.equal(r.isError, true);
  assert.match(r.text, /outside the project/);
  assert.ok(!r.text.includes("#111111"));
  await c.close();
});

test("a stylesheet that won't parse is skipped, not fatal", async () => {
  const c = await connect(modern, ["--css", "src/app/globals.css", "--css", "src/app/broken.css"]);
  const out = JSON.parse((await call(c, "tokens")).text);
  assert.ok(out.tokens.some((t) => t.name === "--primary"));
  assert.match(out.warnings.join(" "), /broken\.css: couldn't be parsed/);
  await c.close();
});

test("everything can be changed from design-system-mcp.json", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "dsm-"));
  try {
    cpSync(modern, dir, { recursive: true, verbatimSymlinks: true });
    writeFileSync(
      path.join(dir, "design-system-mcp.json"),
      JSON.stringify({
        walk: { maxFileKb: 2048 },
        match: { color: 0 },
        audit: { rules: { "inline-style-length": false }, ignoreComment: "brand-ok", utilities: { spacing: [] } },
        tokens: { categories: [{ category: "radius", names: ["radius"] }] },
      }),
    );
    const c = await connect(dir);
    const settings = JSON.parse((await call(c, "settings")).text);
    assert.deepEqual(settings.from, ["defaults", "design-system-mcp.json", "command-line flags"]);
    assert.equal(settings.walk.maxFileKb, 2048);
    assert.deepEqual(settings.walk.skipDirs.slice(0, 1), ["node_modules"], "unset keys keep their defaults");

    const { text } = await call(c, "audit", { paths: ["src"] });
    assert.ok(!text.includes("over 512 KB"), "size limit not applied");
    assert.match(text, /src\/app\/huge\.ts/);
    assert.match(text, /#ff00ff/, "old ignore comment still honoured");
    assert.ok(!text.includes("inline-style-length"), "disabled rule still ran");
    assert.ok(!text.includes("→ var(--spacing"), "spacing suggestion despite empty utilities");
    assert.match(text, /bg-\[#155dfc\]\n/, "suggested a colour outside the tolerance");

    const tokens = JSON.parse((await call(c, "tokens")).text);
    assert.deepEqual([...new Set(tokens.map((t) => t.category))].sort(), ["other", "radius"]);
    await c.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a broken settings file is reported, defaults still apply", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "dsm-"));
  try {
    cpSync(modern, dir, { recursive: true, verbatimSymlinks: true });
    writeFileSync(path.join(dir, "design-system-mcp.json"), "{ not json");
    const c = await connect(dir);
    const info = JSON.parse((await call(c, "info")).text);
    assert.match(info.warnings.join(" "), /design-system-mcp\.json/);
    assert.ok(info.tokens > 0);
    await c.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
