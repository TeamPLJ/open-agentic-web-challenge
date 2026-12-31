import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { settings, publicFiles, names } from "../scripts/sites.ts";
import { checkDeskOperations } from "./desk/executor/desk-operations.ts";
import { bindingHost } from "./desk/address/check-address.ts";

test("B09 builds the three public lists, references and MCP endpoints from one table", () => {
  for (const mode of ["local", "production"] as const) {
    const sites = settings(mode, "team-plj");
    const peers = [sites.SOCIAL.origin, sites.VIDEO.origin];
    assert.equal(new Set([...peers, sites.DESK.origin]).size, 3);
    for (const name of names) {
      const row = sites[name];
      const url = new URL(row.origin);
      assert.equal(url.hostname, row.host);
      assert.equal(!!url.port, mode === "local");
      const files = publicFiles(name, sites);
      const manifest = files["agent-manifest.json"];
      const definition = files[manifest.networks[0].hocon];
      assert.doesNotMatch(JSON.stringify(files), /\.example|127\.0\.0\.1|localhost|publisher_funded/);
      // Only the Planner instruction distinguishing intent from permission uses this word.
      const inspected = structuredClone(files);
      if (name === "DESK") {
        const planner = inspected[manifest.networks[0].hocon].tools[1];
        assert.equal(planner.name, "Planner");
        planner.instructions = planner.instructions.replace("It is intent only, never authorization.", "");
      }
      assert.doesNotMatch(JSON.stringify(inspected), /llm_router|llm_config|\/llm\b|authorization/i);
      assert.equal(manifest.networks[0].front_man, definition.tools[0].name);
      if (name === "DESK") {
        assert.deepEqual(manifest.allowed_peers, peers);
        assert.deepEqual(definition.tools[1].tools.slice(-2), [peers[0]+"/SOCIAL", peers[1]+"/VIDEO"]);
      } else assert.equal(definition.tools[0].tools[0].url, row.origin + "/mcp");
    }
  }
});

test("Desk checks missing guidance against its owning role before publishing", () => {
  const files = publicFiles("DESK",settings("production","team-plj"));
  const {operations} = files["desk.network.json"].metadata;
  checkDeskOperations(operations);
  const missing = structuredClone(operations);
  missing.Normalizer.answer = missing.Planner.answer;
  delete missing.Planner.answer;
  assert.throws(()=>checkDeskOperations(missing), /Planner\.answer/);
  const blank = structuredClone(operations);
  blank.Normalizer.bio = " ";
  assert.throws(()=>checkDeskOperations(blank), /Normalizer\.bio/);
});

test("the source manifest offers no fictitious publisher router or visitor settings", () => {
  const source = JSON.parse(readFileSync(new URL("runtime/public/site/desk/agent-manifest.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(source).sort(), ["allowed_peers", "networks"]);
});

test("B09 deploy rejects untrusted input without echoing it", () => {
  for (const value of ["", "test", "localhost", "example", "foo.workers.dev", "user@team", "team:443",
    "team/preview", "team?private", "team#secret", "TEAM", "-team", "team-", "a".repeat(64)]) {
    assert.throws(() => settings("production", value), {message: "INVALID_WORKERS_SUBDOMAIN"});
  }
  assert.equal(bindingHost("SOCIAL", "https://social.example"), "social.example");
  for (const origin of ["http://social.example", "https://social.example:9999", "https://user@social.example",
    "https://video.example", "https://social.example/"]) assert.equal(bindingHost("SOCIAL", origin), undefined);
});
