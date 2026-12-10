import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const bin = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const fixture = fileURLToPath(new URL("./fixture", import.meta.url));

// Every server started is closed at the end, even after a failed assertion.
const open = [];
after(() => Promise.all(open.map((c) => c.close())));

async function connect(args = []) {
  const client = new Client({ name: "test", version: "0" });
  open.push(client);
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bin, "--root", fixture, ...args] }));
  return client;
}
const call = async (c, name, args = {}) => (await c.callTool({ name, arguments: args })).content[0].text;

test("lists every tool", async () => {
  const c = await connect();
  const { tools } = await c.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["audit", "component", "components", "info", "rules", "settings", "tokens"]);
  await c.close();
});

test("finds the shadcn layout without flags", async () => {
  const c = await connect();
  const info = JSON.parse(await call(c, "info"));
  assert.deepEqual(info.stylesheets, ["app/globals.css"]);
  assert.equal(info.components, "components/ui");
  assert.equal(info.rules, "DESIGN.md");
  await c.close();
});

test("reads tokens by category and scope", async () => {
  const c = await connect();
  const colors = JSON.parse(await call(c, "tokens", { category: "color" }));
  assert.ok(colors.some((t) => t.name === "--primary" && t.value === "#275ba3"));
  assert.ok(colors.some((t) => t.name === "--background" && t.scope === ".dark"));
  const radius = JSON.parse(await call(c, "tokens", { category: "radius" }));
  assert.deepEqual(radius.map((t) => t.name), ["--radius"]);
  await c.close();
});

test("lists components with exports, variants and summary", async () => {
  const c = await connect();
  const list = JSON.parse(await call(c, "components"));
  const button = list.find((x) => x.name === "button");
  assert.deepEqual(button.exports, ["Button"]);
  assert.deepEqual(button.variants, { variant: ["default", "outline"], size: ["sm", "lg"] });
  assert.match(button.summary, /The one button/);
  assert.deepEqual(list.find((x) => x.name === "card").exports.sort(), ["Card", "Panel"]);
  assert.match(await call(c, "component", { name: "Panel" }), /components\/ui\/card\.tsx/);
  await c.close();
});

test("audit flags hardcoded values and suggests tokens", async () => {
  const c = await connect();
  const out = await call(c, "audit", { paths: ["app"] });
  assert.match(out, /p-\[16px\].*var\(--space-4\)/);
  assert.match(out, /text-\[#275ba3\].*var\(--primary\)/);
  assert.match(out, /#1f2023.*closest is var\(--foreground\)/);
  assert.match(out, /padding: 8.*var\(--space-2\)/);
  assert.doesNotMatch(out, /#section/);
  assert.doesNotMatch(out, /width: "100/);
  assert.doesNotMatch(out, /height: "50/);
  assert.doesNotMatch(out, /globals\.css/);
  assert.match(await call(c, "audit", { code: '<div className="p-2" />' }), /No hardcoded values/);
  await c.close();
});

test("rules returns the guidelines file", async () => {
  const c = await connect();
  assert.match(await call(c, "rules"), /Use tokens/);
  await c.close();
});

test("audit command exits non-zero when it finds something", () => {
  const r = spawnSync(process.execPath, [bin, "audit", "app", "--root", fixture], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /arbitrary-value/);
});
