import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readCapture } from "./read-capture.ts";
import { recognizeText, type OcrPaths } from "./recognize-text.ts";

// A drawn image with a made-up account name. Never a real capture.
const image = readFileSync(new URL("./fixtures/virtual-capture.png", import.meta.url));

const require = createRequire(import.meta.url);
const packageFolder = (name: string) => dirname(require.resolve(`${name}/package.json`));

const installed: OcrPaths = {
  workerPath: fileURLToPath(new URL("./fixtures/blocked-worker.cjs", import.meta.url)),
  corePath: packageFolder("tesseract.js-core"),
  langPath: join(packageFolder("@tesseract.js-data/eng"), "4.0.0_best_int"),
};

test("a virtual capture is read on the device, with the network blocked", { timeout: 60_000 }, async () => {
  const review = await readCapture(image, (capture) => recognizeText(capture, installed));
  assert.ok("confirm" in review);
  assert.strictEqual(review.candidate, "demo_user");
});

test("reading leaves no file behind", () => {
  assert.ok(!existsSync("eng.traineddata"));
});

test("bytes that are not an image ask for a retry", { timeout: 60_000 }, async () => {
  const read = (capture: Buffer) => recognizeText(capture, installed);
  assert.deepStrictEqual(await readCapture(Buffer.from("not an image"), read), {
    state: "RETRY",
    released: false,
  });
});

// Missing language data must end in a failure, not a wait that never settles. The same
// run shows the block is real: the server is up, and the worker never gets to it.
test("language data that cannot be loaded fails the read", { timeout: 60_000 }, async (t) => {
  let requests = 0;
  const server = createServer((_, response) => {
    requests += 1;
    response.writeHead(404).end();
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;

  const remote = { ...installed, langPath: `http://127.0.0.1:${port}` };
  await assert.rejects(recognizeText(image, remote), /network blocked in test/);
  assert.strictEqual(requests, 0);
});

test("cancelling ends a read that is under way", { timeout: 60_000 }, async () => {
  const controller = new AbortController();
  const reading = recognizeText(image, installed, controller.signal);
  controller.abort();
  await assert.rejects(reading, { name: "AbortError" });
});
