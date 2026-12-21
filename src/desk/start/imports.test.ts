import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

test("D01 sources import nothing outside src/desk/start, so reach no file system or external tool", () => {
  const directory = new URL("./", import.meta.url);
  const sources = readdirSync(directory, { recursive: true, encoding: "utf8" })
    .map((name) => name.replaceAll("\\", "/"))
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));
  assert.ok(sources.includes("start-desk.ts"));

  for (const name of sources) {
    const url = new URL(name, directory);
    const code = readFileSync(url, "utf8");
    for (const { fileName } of ts.preProcessFile(code, true, true).importedFiles) {
      const inside = fileName.startsWith(".") && new URL(fileName, url).href.startsWith(directory.href);
      assert.ok(inside, `${name} imports ${fileName}`);
    }
    // A computed specifier is not listed above, so these call forms are not allowed at all.
    assert.doesNotMatch(code, /\b(import|require)\s*\(/, name);
  }
});
