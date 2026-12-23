import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ALLOWED } from "./check-address.ts";

const published = (file: string) =>
  JSON.parse(readFileSync(new URL(`../../runtime/public/site/desk/${file}`, import.meta.url), "utf8"));

const byName = (a: string, b: string) => a.localeCompare(b);
const accepted = ALLOWED.map((entry) => `https://${entry.host}/${entry.site}`).sort(byName);

test("the desk accepts exactly the partner origins the network definition calls", () => {
  const network: { tools: { tools?: string[] }[] } = published("desk.network.json");
  const partners = network.tools.flatMap((agent) => agent.tools ?? []).filter((reference) => reference.includes("://"));

  assert.deepStrictEqual(partners.sort(byName), accepted);
});

test("the manifest allows exactly the origins the desk accepts", () => {
  const manifest: { allowed_peers: string[] } = published("agent-manifest.json");

  assert.deepStrictEqual(
    [...manifest.allowed_peers].sort(byName),
    ALLOWED.map((entry) => `https://${entry.host}`).sort(byName),
  );
});
