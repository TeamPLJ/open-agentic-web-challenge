/** Optional local smoke test after build and build:models. The receiver verifies
 * transfer sizes and counts only. No user photo, inference or K05 decision. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { chromium } from "playwright-core";

import { assembleParts } from "./build-models.ts";
import { models } from "../src/desk/investigation/model-versions.ts";
import { fileURLToPath } from "node:url";

// A broken fixture must not masquerade as a browser cache or network regression.
try {
  assembleParts(models, fileURLToPath(new URL("../dist/desk/models", import.meta.url)));
} catch (cause) {
  throw new Error("Model fixture missing or invalid. Check the approved files from npm run build:models.", { cause });
}

const origin = "http://127.0.0.1:4397";
const server = spawn(process.execPath, ["scripts/desk.ts", "4397"], { stdio: ["ignore", "pipe", "inherit"] });
let browser;
try {
  await Promise.race([once(server.stdout, "data"), once(server, "exit").then(() => { throw Error("desk unavailable"); })]);
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  let parts = 0;
  let scenario = "";
  const external = [];
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
    if (url.pathname.startsWith("/models/")) {
      parts++;
      if (scenario === "missing") return route.fulfill({ status: 404 });
      if (scenario === "damaged") {
        const reply = await route.fetch();
        const bytes = await reply.body();
        bytes[0] ^= 255;
        return route.fulfill({ response: reply, body: bytes });
      }
    }
    return route.continue();
  });
  for (scenario of ["pdq", "expired", "missing", "damaged", "memory", "cold", "warm", "recover"]) {
    await page.goto(origin);
    parts = 0;
    const result = await page.evaluate(async mode => {
      const { preparePublicModels } = await import("/desk/investigation/public-models.js");
      const { models } = await import("/desk/investigation/model-versions.js");
      if (mode === "memory") Object.defineProperty(navigator.storage, "getDirectory",
        { value: async () => { throw new Error("storage denied"); } });
      if (mode === "recover") {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("public-models");
        const file = await dir.getFileHandle(models.det.id + "-0");
        const writer = await file.createWritable();
        await writer.write(new Uint8Array(models.det.size));
        await writer.close();
      }
      const start = performance.now();
      const seen = [];
      const load = async (name, data) => seen.push([name, data.byteLength]);
      const approval = { current: () => mode !== "expired", ready: true, installed: "test", modelVersion: "test",
        signal: new AbortController().signal };
      let error = false;
      try {
        if (!["pdq", "memory"].includes(mode)) await preparePublicModels({ ...approval, purpose: "FACE_PAST" }, load);
        await preparePublicModels({ ...approval, purpose: "COPY", needSSCD: mode !== "pdq" }, load);
      } catch { error = true; }
      return { seen, error, ms: Math.round(performance.now() - start) };
    }, scenario);
    const expected = { pdq: 0, expired: 0, missing: 1, damaged: 1, memory: 5, cold: 21, warm: 0, recover: 1 };
    console.log(scenario, parts, result);
    assert.equal(parts, expected[scenario]);
    assert.equal(result.error, ["expired", "missing", "damaged"].includes(scenario));
    assert.deepEqual(result.seen.map(x => x[0]), ["cold", "warm", "recover"].includes(scenario)
      ? ["det", "auraface", "sface", "sscd"] : scenario === "memory" ? ["sscd"] : []);
    if (scenario === "cold") assert.equal(result.seen.reduce((sum, x) => sum + x[1], 0), 397775835);
  }
  assert.deepEqual(external, []);
} finally {
  await browser?.close();
  server.kill();
}
