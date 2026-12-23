/** The page as it is shipped: each area of the screen has a name to be found by. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const page = readFileSync(new URL("ui/index.html", import.meta.url), "utf8");

for (const [area, named] of [
  ["settings", /<section\b[^>]*aria-label="Model settings"/],
  ["input", /<label for="chat-message">Message<\/label>[\s\S]*<textarea id="chat-message" data-testid="chat-input"/],
  ["run", /<button\b[^>]*data-testid="chat-run"[^>]*>Send<\/button>/],
  ["reply", /<div\b[^>]*data-testid="chat-reply"[^>]*aria-label="Replies"/],
  ["error", /<p\b[^>]*data-testid="chat-error" role="alert" aria-label="Error"/],
] as const) {
  test(`the ${area} area has an accessible name`, () => {
    assert.match(page, named);
  });
}
