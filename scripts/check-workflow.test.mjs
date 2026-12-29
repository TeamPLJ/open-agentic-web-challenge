// Keep CI selection disjoint. The network suite is included through a TypeScript
// entry point, so selecting the mjs files again inflates the reported count.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { matchesGlob } from "node:path";
import test from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const { scripts } = JSON.parse(read("package.json"));
const runs = [...read(".github/workflows/check.yml").matchAll(/^\s*- run: (.+)$/gm)].map(m => m[1]);
function expand(command) {
  const key = /^npm (?:run )?([a-z:-]+)$/.exec(command)?.[1];
  if (!key || !scripts[key]) return [command];
  return ["pre" + key, key, "post" + key].flatMap(k =>
    scripts[k]?.split(" && ").flatMap(expand) ?? []);
}
const commands = runs.flatMap(expand);

test("CI checks types and exercises both site editions, draft and direct reporting", () => {
  // Split the local suite into named CI steps so failures identify the exact browser flow.
  for (const command of [...scripts["test:flows"].split(" && "), "tsc", "node scripts/local.mjs", "node scripts/local.mjs --festival",
    "node scripts/local.mjs --preview --festival --team --smoke-preview",
    "node scripts/layout-browser.mjs", "node scripts/model-browser.mjs", "node scripts/draft-browser.mjs", "node scripts/direct-guide-browser.mjs"]) {
    assert.ok(commands.includes(command), "Missing CI step: " + command);
  }
});

test("CI selects each test file once, including indirect network suites and deployment checks", () => {
  const patterns = commands.filter(s => s.startsWith("node --test ")).flatMap(s =>
    s.slice("node --test ".length).split(/\s+/).map(token => token.replaceAll('"', '')));
  const entry = "src/runtime/network/network.test.ts";
  const imported = [...read(entry).matchAll(/^import "\.\/(.+\.test\.mjs)";/gm)]
    .map(m => "src/runtime/network/" + m[1]);
  const suites = ["src", "scripts"].flatMap(dir =>
    readdirSync(new URL("../" + dir, import.meta.url), {recursive:true})
      .filter(path => /\.test\.(?:[cm]?js|ts)$/.test(path)).map(file => dir + "/" + file.replaceAll("\\", "/")));
  const count = path => patterns.filter(pattern => matchesGlob(path, pattern)).length;
  const selected = path => count(path) + count(entry) * imported.filter(name => name === path).length;
  assert.deepEqual(suites.filter(path => selected(path) !== 1), []);
});
