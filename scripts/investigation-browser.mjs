/** Run after npm run build, with playwright-core available and Chrome installed. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright-core";

const server = spawn(process.execPath, ["scripts/desk.ts", "4397"], { stdio: ["ignore", "pipe", "inherit"] });
let browser;
try {
  await Promise.race([once(server.stdout, "data"), once(server, "exit").then(() => { throw Error("No server"); })]);
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(10000);
  const origin = "http://127.0.0.1:4397";
  const outside = [], models = [], errors = [];
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      outside.push(url.origin);
      return route.abort();
    }
    if (url.pathname.startsWith("/ocr/") || /\.(onnx|bin)$/.test(url.pathname)) models.push(url.pathname);
    return route.continue();
  });
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(origin);
  const text = () => page.locator("#investigation-status").innerText();
  const form = page.locator("#intake");
  await page.click("#restore-intake");
  assert.equal(await form.isVisible(), false);
  await page.click("#start-intake");
  assert.equal(await form.locator(":checked[type=checkbox]").count(), 0);
  await form.locator("[name=subject]").selectOption("SELF_ADULT");
  await form.locator("[name=region]").selectOption("US");
  await form.locator("[name=intimate]").selectOption("unknown");
  await form.locator("[value=NCII]").check();
  await form.locator("[value=SYNTHETIC]").check();
  await form.locator("[name=addresses]").fill("https://video.example/VIDEO/51?secret=discard#clip\nhttps://video.example/VIDEO/017");
  await form.locator("[name=VIDEO]").check();
  await form.locator("[name=copy]").check();
  assert.deepEqual(outside, []);
  await form.getByRole("button", { name: "Review investigation" }).click();
  assert.match(await text(), /Intimate images · Altered images/);
  assert.match(await text(), /Invalid addresses skipped: 1/);
  assert.match(await text(), /Copy check not performed/);
  assert.doesNotMatch(await text(), /Face|secret|clip/);
  assert.deepEqual(models, []);
  await page.click("#withdraw");
  assert.equal(await text(), "");
  await page.click("#start-intake");
  await page.setInputFiles("#capture", "src/desk/capture/fixtures/virtual-capture.png");
  await page.waitForFunction(() => document.querySelector("[name=alias]").value === "demo_user");
  assert.equal(await form.locator("[name=confirmed]").isChecked(), false);
  await form.locator("[name=captureSite]").selectOption("SOCIAL");
  await form.locator("[name=confirmed]").check();
  await form.locator("[name=alias]").fill("corrected");
  assert.equal(await form.locator("[name=confirmed]").isChecked(), false);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.click("#end-session");
  assert.equal(await form.locator("[name=alias]").inputValue(), "");
  assert.deepEqual(outside, []);
  assert.deepEqual(errors, []);
  console.log("PASS: intake, scope, OCR, clear, mobile width; external requests 0; model bytes for URL / copy 0.");
} finally {
  server.kill();
  await browser?.close();
}
