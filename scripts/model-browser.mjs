// Run after build-chat. Never connect to a running user service or paid endpoint.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { chromium } from "playwright-core";
import { serveDesk } from "./desk.ts";
import { text, deskPolicy } from "./deploy-files.mjs";
import { candidates, verifiedPresets } from "../src/desk/chat/provider-checks.ts";
import { localModels } from "../src/site-config.ts";
import { bases } from "../src/runtime/router/model-profiles.ts";
import { models } from "../src/desk/investigation/model-versions.ts";
const html = text("dist/desk/index.html");
const policy = deskPolicy(html, true);
assert.ok(!deskPolicy(html)["Content-Security-Policy"].includes("127.0.0.1"));
const desk = createServer((req,res) => {
  for (const [name,value] of Object.entries(policy)) res.setHeader(name,value);
  return serveDesk(req,res);
});
desk.listen(0,"127.0.0.1");
await once(desk,"listening");
const base = "http://127.0.0.1:" + desk.address().port;
const observed = [];
function completion(body) {
  const input = body.messages.at(-1).content;
  if (input === "Reply with OK.") return {choices:[{finish_reason:"stop",message:{content:"OK"}}]};
  if (input === "short") return {choices:[{finish_reason:"length",message:{content:"privacy"}}]};
  if (input === "refusal") return {choices:[{finish_reason:"content_filter",message:{content:"help"}}]};
  return {choices:[{finish_reason:"stop",message:{content:"Fictional reply"}}]};
}
let browser;
const listener = createServer(async (req,res) => {
  if (req.headers.origin !== base || req.url !== "/v1/chat/completions") return res.writeHead(403).end();
  res.setHeader("Access-Control-Allow-Origin",base);
  res.setHeader("Access-Control-Allow-Headers","Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods","POST");
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  let body = "";
  for await (const chunk of req) body += chunk;
  observed.push({ auth:req.headers.authorization, body:JSON.parse(body) });
  res.setHeader("Content-Type","application/json");
  res.end(JSON.stringify(completion(observed.at(-1).body)));
});
try {
  // Bind before allowing any external request. If in use, intercept this path too.
  listener.listen(11434,"127.0.0.1");
  try { await once(listener,"listening"); }
  catch (e) { if (e.code !== "EADDRINUSE") throw e; }
  const loopback = listener.listening;
  browser = await chromium.launch({channel:"chrome",headless:true});
  const page = await browser.newPage({serviceWorkers:"block"});
  page.setDefaultTimeout(10000);
  const errors = [], intercepted = [];
  page.on("pageerror", e => errors.push(e.message));
  let pause, limited = false;
  await page.route("**/*",async route => {
    const request = route.request();
    const url = request.url();
    if (new URL(url).origin === base || (loopback && url === localModels[0] + "/chat/completions")) return route.continue();
    if (request.method() !== "POST" || !candidates.some(c=>url===c.provider+"/chat/completions")) {
      errors.push("Unexpected destination");
      return route.abort();
    }
    intercepted.push({url, body:request.postDataJSON(), auth:request.headers().authorization});
    if (limited) return route.fulfill({status:429,headers:{"Retry-After":"60","Access-Control-Expose-Headers":"Retry-After"},body:""});
    const reply = completion(intercepted.at(-1).body);
    if (pause) await pause;
    return route.fulfill({json:reply});
  });
  const count = () => observed.length + intercepted.length;
  const save = '[data-agent-check="key-save"]';
  const ready = async () => {
    await page.goto(base);
    await page.waitForSelector("main:not([inert])");
    if (!await page.isVisible("#provider-choice")) await page.click("#setup > summary");
    assert.equal(await page.locator("#provider-choice option").count(),new Set(candidates.map(item => item.provider)).size + 1);
    assert.equal(await page.locator('#provider-choice option[value="' + bases.eu + '"]').count(),0);
    assert.equal(await page.inputValue("#provider-choice"),"");
  };
  await ready();
  // This isolated Chrome profile contains one model part and one unrelated file.
  const part = models.det.id + "-0";
  await page.evaluate(async name => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("public-models", {create:true});
    for (const key of [name,"keep-me"]) {
      const handle = await dir.getFileHandle(key, {create:true});
      const writer = await handle.createWritable();
      await writer.write("sample");
      await writer.close();
    }
  },part);
  const files = () => page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("public-models");
    return (await Array.fromAsync(dir.keys())).sort();
  });
  await page.click("#data-link");
  await page.waitForSelector("#remove-models");
  assert.match(await page.innerText("#model-storage-status"), /1 MiB/);
  page.once("dialog", d=>d.dismiss());
  await page.click("#remove-models");
  assert.deepEqual(await files(), [part,"keep-me"]);
  page.once("dialog", d=>d.accept());
  await page.click("#remove-models");
  await page.getByText("Downloaded models removed.",{exact:false}).waitFor();
  assert.deepEqual(await files(), ["keep-me"]);
  assert.ok(await page.isHidden("#remove-models"));
  await page.click("#return-data");
  assert.equal(count(),0);
  assert.ok(await page.isHidden(save));
  await page.fill("#model-key","unassigned");
  assert.equal(await page.inputValue("#provider-choice"),"");
  await page.selectOption("#provider-choice",{label:"OpenAI"});
  assert.equal(await page.inputValue("#model-key"),"unassigned");
  assert.match(await page.innerText("#consent-notice"),/OpenAI.*gpt-6-luna.*Charges may apply/);
  // Silent edits after review do not inherit the approval for the displayed values.
  await page.evaluate(() => { document.querySelector("#model-key").value = "unseen"; });
  await page.click(save);
  assert.match(await page.innerText("#consent-error"), /Nothing was saved or sent/);
  assert.ok(await page.isDisabled("#test-model"));
  await page.selectOption("#provider-choice","custom");
  assert.equal(await page.inputValue("#model-key"),"");
  await page.fill("#model-key","blank-custom");
  await page.selectOption("#provider-choice",{label:"OpenAI"});
  assert.equal(await page.inputValue("#model-key"),"");
  assert.equal(count(),0);
  assert.equal(candidates.length,9);
  for (const item of candidates) {
    await ready();
    const before = count();
    const local = localModels.includes(item.provider);
    const router = item.name === "OpenRouter";
    assert.equal(await page.isVisible("#model-key"),true);
    await page.selectOption("#provider-choice",{value:item.provider === bases.eu ? bases.otari : item.provider});
    if (item.provider === bases.otari) {
      await page.fill("#model-key","fixed-only");
      await page.check("#provider-consent");
      await page.selectOption("#otari-mode","auto");
      assert.equal(await page.inputValue("#model-key"),"");
      assert.equal(await page.isChecked("#provider-consent"),false);
      await page.fill("#model-key","auto-only");
      await page.check("#provider-consent");
      await page.click(save);
      assert.ok(await page.isDisabled("#test-model"));
      assert.match(await page.innerText("#consent-error"),/automatic provider/);
      await page.check("#auto-consent");
      await page.check("#provider-consent");
      await page.click("#edit-model");
      await page.fill("#model-name","vendor/other");
      for (const field of ["#auto-consent","#provider-consent"]) assert.equal(await page.isChecked(field),false);
      assert.equal(await page.inputValue("#model-key"),"");
      await page.selectOption("#otari-mode","fixed");
    }
    if (item.provider === bases.eu) {
      await page.fill("#model-key","default-only");
      await page.check("#provider-consent");
      await page.evaluate(() => {
        document.querySelector("#otari-region").value = "eu";
        document.querySelector("#key-form").requestSubmit();
      });
      assert.ok(await page.isDisabled("#test-model"));
      assert.equal(await page.inputValue("#model-key"),"");
      assert.equal(await page.isChecked("#provider-consent"),false);
      await page.selectOption("#otari-region","default");
      await page.fill("#model-key","default-only");
      await page.check("#provider-consent");
      await page.selectOption("#otari-region","eu");
      assert.equal(await page.isChecked("#provider-consent"),false);
    }
    if (item.model && await page.inputValue("#model-name") !== item.model) {
      await page.click("#edit-model");
      await page.fill("#model-name",item.model);
    }
    assert.equal(await page.inputValue("#model-key"),"");
    assert.ok((await page.innerText("#provider-note")).trim());
    assert.equal(await page.inputValue("#model-provider"),item.provider);
    assert.equal(await page.inputValue("#model-name"),item.model);
    assert.ok(await page.isDisabled("#test-model"));
    if (local) await page.fill("#model-name","installed-model");
    if (router) await page.fill("#model-recipient","openai");
    if (!local) await page.fill("#model-key","test-only-credential");
    assert.ok((await page.innerText("#destination")).includes(item.provider + "/chat/completions"));
    assert.equal(await page.isChecked("#provider-consent"),false);
    if (await page.isVisible("#google-use")) await page.selectOption("#google-use","eligible");
    if (verifiedPresets.includes(item)) {
      assert.ok(await page.isHidden("#provider-consent"));
      assert.equal(await page.innerText(save),"I agree and save my OpenAI key in this tab");
      assert.equal(await page.getAttribute(save,"type"),"button");
      await page.press("#model-key","Enter");
      await page.evaluate(() => document.querySelector("#key-form").requestSubmit());
      await page.evaluate(() => document.querySelector('[data-agent-check="key-save"]').click());
      assert.ok(await page.isDisabled("#test-model"));
      assert.equal(await page.inputValue("#model-key"),"test-only-credential");
      assert.equal(count(),before);
    } else {
      assert.ok(await page.isVisible("#provider-consent"));
      await page.check("#provider-consent");
    }
    await page.click(save);
    await page.click("#connection-test > summary");
    await page.waitForSelector("#test-model:enabled");
    assert.equal(count(),before);
    assert.ok((await page.innerText("#test-target")).includes(item.provider + "/chat/completions"));
    await page.click("#test-model");
    await page.locator("#test-result").filter({hasText:"Chat completion received."}).waitFor();
    assert.equal(count(),before + 1);
    const last = loopback && item.provider===localModels[0] ? observed.at(-1) : intercepted.at(-1);
    assert.equal(last.auth,local ? undefined : "Bearer test-only-credential");
    assert.equal(last.body.model,item.model || "installed-model");
    assert.deepEqual(last.body.messages,[{role:"user",content:"Reply with OK."}]);
    assert.deepEqual(last.body.provider,router ? {only:["openai"],allow_fallbacks:false} : undefined);
    assert.equal(last.body.tools,undefined);
    assert.equal(await page.inputValue("#model-key"),"");
    const log = page.locator('[data-testid="chat-reply"]');
    const error = page.locator('[data-testid="chat-error"]');
    assert.equal(await log.innerText(),"");
    // Only the entire explicit submission goes to Intake. No input event sends it.
    await page.fill("#chat-message", "private fixture text");

    assert.equal(count(), before + 1);
    assert.equal(await page.inputValue("#chat-message"), "private fixture text");
    assert.ok(await page.isVisible("#chat-message"));
    for (const [input,hint] of [["short","cut the answer short"], ["refusal","declined"], ["privacy?",""]]) {
      await page.fill("#chat-message",input);
      await page.locator("#chat-message").selectText();
      await page.click('[data-testid="chat-run"]');
      await page.waitForSelector('[data-testid="chat-run"]:enabled');
      if (hint) {
        assert.ok((await log.innerText()).includes(hint),await log.innerText());
        assert.equal(await error.innerText(),"");
        assert.equal(await log.locator("[data-failed]").count(),1);
        assert.ok(!(await log.innerText()).includes("private fixture text"));
      } else {
        assert.equal(await error.innerText(),"");
        assert.match(await log.innerText(),/Fictional reply/);
      }
    }
    assert.equal(count(),before + 4);
    await page.click("#data-link");
    await page.click("#data-withdraw");
    await page.click("#end-session");
    assert.equal(await log.innerText(),"");
    assert.ok(await page.isDisabled("#test-model"));
  }
  console.log("PASS",candidates.length,"model options ·",count(),"connection / chat checks ·",
    loopback ? "loopback CORS verified" : "loopback busy, intercepted");
  await ready();
  await page.selectOption("#provider-choice",{value:candidates[0].provider});
  for (const [value,hint] of [["   ",/Spaces alone/],["two words",/spaces inside/]]) {
    await page.fill("#model-key",value);
    await page.click(save);
    assert.match(await page.innerText("#key-error"),hint);
    assert.ok(await page.isDisabled("#test-model"));
  }
  await page.fill("#model-key","test-only-credential");
  assert.ok(await page.isHidden("#provider-consent"));
  await page.click(save);
  await page.click("#connection-test > summary");
  await page.waitForSelector("#test-model:enabled");
  const before = count();
  let release;
  pause = new Promise(resolve => { release = resolve; });
  const pending = page.waitForRequest(candidates[0].provider + "/chat/completions");
  await page.click("#test-model");
  await pending;
  await page.click("#cancel-model-test");
  release();
  pause = undefined;
  assert.match(await page.innerText("#test-result"),/cancelled/);
  assert.equal(count(),before + 1);
  await page.click("#setup > summary");
  await page.click("#change-provider");
  await page.fill("#model-key","discard-before-switch");
  await page.selectOption("#provider-choice",{label:"Ollama · Local"});
  assert.equal(await page.inputValue("#model-key"),"");
  assert.ok(!await page.isVisible("#test-model"));
  assert.equal(await page.textContent("#test-result"),"");
  await page.selectOption("#provider-choice","custom");
  await page.fill("#model-provider","https://model.example/v1");
  await page.fill("#model-name","custom");
  assert.match(await page.innerText("#destination"),/model\.example\/v1\/chat\/completions/);
  assert.equal(count(),before + 1);
  await ready();
  await page.selectOption("#provider-choice",{value:candidates[0].provider});
  await page.fill("#model-key","test-only-credential");
  assert.ok(await page.isHidden("#provider-consent"));
  await page.click(save);
  await page.click("#connection-test > summary");
  limited = true;
  const prior = count();
  await page.click("#test-model");
  await page.locator("#test-result").filter({hasText:"429"}).waitFor();
  assert.match(await page.innerText('[data-testid="chat-error"]'), /429/);
  await page.click("#test-model");
  assert.equal(count(),prior+1);
  assert.match(await page.innerText("#test-result"),/429/);
  assert.deepEqual(errors,[]);
  console.log("PASS cancellation, key isolation, whitespace, custom HTTPS");
} finally {
  await browser?.close();
  desk.close();
  if (listener.listening) listener.close();
}
