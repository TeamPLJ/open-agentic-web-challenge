import assert from "node:assert/strict";
import { test } from "node:test";
import { readModelPart } from "./public-models.ts";

test("without a length header the signed-off model size is still an exact bound", async () => {
  const stream = () => new ReadableStream<Uint8Array>({ start(writer) {
    writer.enqueue(Uint8Array.of(1));
    writer.enqueue(Uint8Array.of(2, 3));
    writer.close();
  } });
  for (const headers of [undefined, { "content-length": "3" }])
    assert.deepEqual(new Uint8Array(await readModelPart(new Response(stream(), {headers}), 3)), Uint8Array.of(1, 2, 3));
  await assert.rejects(readModelPart(new Response(stream()), 2));
  await assert.rejects(readModelPart(new Response(stream()), 4));
  await assert.rejects(readModelPart(new Response(stream(), {headers:{"content-length":"1"}}), 3));
});
