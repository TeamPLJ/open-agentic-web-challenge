import assert from "node:assert/strict";
import { test } from "node:test";
import { CASE_FILE_COPY, downloadCaseFile, readCaseFile } from "./case-file-adapter.ts";
import type { CaseFile } from "./case-file.ts";

const FILE: CaseFile = { version: 1, caseId: "C6", requests: [{ site: "VIDEO", requestId: "QV1" }] };

/** Stands in for the browser's `document` and `URL`, and records each download. */
function fakeBrowser() {
  const downloads: { name: string; blob: Blob }[] = [];
  const urls = new Map<string, Blob>();
  const browser = {
    document: {
      createElement(_tag: "a") {
        const anchor = {
          href: "",
          download: "",
          click() {
            const blob = urls.get(anchor.href);
            assert.ok(blob, "clicked a link whose URL is not live");
            downloads.push({ name: anchor.download, blob });
          },
        };
        return anchor;
      },
    },
    URL: {
      createObjectURL(blob: Blob) {
        const url = `blob:${urls.size}`;
        urls.set(url, blob);
        return url;
      },
      revokeObjectURL(url: string) {
        urls.delete(url);
      },
    },
  };
  return { browser, downloads, urls };
}

test("the case file is downloaded once as case-file.json", async () => {
  const { browser, downloads } = fakeBrowser();

  downloadCaseFile(FILE, browser);

  assert.deepStrictEqual(downloads.map(({ name }) => name), ["case-file.json"]);
  assert.strictEqual(downloads[0].blob.type, "application/json");
  assert.deepStrictEqual(JSON.parse(await downloads[0].blob.text()), FILE);
});

test("the object URL is released after the download, even when the click fails", () => {
  const { browser, urls } = fakeBrowser();
  downloadCaseFile(FILE, browser);
  assert.strictEqual(urls.size, 0);

  const createElement = browser.document.createElement;
  browser.document.createElement = (tag) => ({
    ...createElement(tag),
    click() {
      throw new Error("blocked");
    },
  });
  assert.throws(() => downloadCaseFile(FILE, browser), /blocked/);
  assert.strictEqual(urls.size, 0);
});

test("a downloaded file reads back as the restored case", async () => {
  const { browser, downloads } = fakeBrowser();
  downloadCaseFile(FILE, browser);

  assert.deepStrictEqual(await readCaseFile(downloads[0].blob), {
    caseId: "C6",
    requests: [{ site: "VIDEO", requestId: "QV1" }],
    active: false,
    remaining: 0,
    restored: true,
  });
});

test("a file that cannot be read or parsed is INVALID, without throwing", async () => {
  const unreadable = { text: () => Promise.reject(new Error("NotReadableError")) };

  assert.deepStrictEqual(await readCaseFile(unreadable), { state: "INVALID" });
  for (const text of ["", "not json", '{"version":1,']) {
    assert.deepStrictEqual(await readCaseFile(new Blob([text])), { state: "INVALID" }, text);
  }
});

test("parseable JSON of the wrong shape is INVALID, without rejecting", async () => {
  for (const text of ["{}", "null", "[]"]) {
    assert.deepStrictEqual(await readCaseFile(new Blob([text])), { state: "INVALID" }, text);
  }
});

test("the screen copy for saving is provided in English", () => {
  assert.deepStrictEqual(CASE_FILE_COPY, {
    saveButton: "Save case file",
    saveNotice: "This file contains request numbers for attempted demo reports. It does not confirm delivery. Save it only on a device you trust.",
  });
});
