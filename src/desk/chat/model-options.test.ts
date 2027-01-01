import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createByokChat, deskDestination } from "./byok.ts";
import { candidates } from "./provider-checks.ts";
import { publicAgent, runAgent } from "./run-agent.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";
import { bases } from "../../runtime/router/model-profiles.ts";
import { localModels } from "../../site-config.ts";
import { callByokModel } from "../../runtime/router/call-byok-model.ts";
import { decideModelRoute } from "../../runtime/router/decide-model-route.ts";

const token = "temporary-test-only";
const ok = () => Response.json({ choices: [{ message: { content: "OK" } }] });
function capture(t: TestContext) {
  const seen: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    seen.push({ url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
    return JSON.parse(String(init.body)).messages?.length > 1
      ? Response.json({ choices: [{ message: { content: "help" } }] }) : ok();
  });
  return seen;
}

for (const preset of candidates) test(preset.name + " uses exactly its saved route and no case data on Test", async t => {
  const seen = capture(t);
  const chat = createByokChat(runAgent);
  const { provider } = preset;
  const local = localModels.includes(provider);
  const recipient = provider === bases.router ? "openai" : undefined;
  const otari = provider === bases.otari || provider === bases.eu;
  const choice = chat.review(provider, preset.model || "installed", "PRESET", "", recipient, otari ? "fixed" : undefined);
  assert.ok(choice);
  await chat.save(choice, local ? "" : token);
  assert.equal(chat.session.view().model?.route, local ? "LOCAL" : "BYOK");
  assert.equal(chat.session.view().keyHeld, !local);
  assert.equal(seen.length, 0);
  assert.equal(await chat.testConnection(new AbortController().signal), true);
  assert.equal(seen.length, 1);
  const { headers, body, url } = seen[0];
  assert.equal(url, provider + "/chat/completions");
  assert.equal(headers.get("authorization"), local ? null : "Bearer " + token);
  assert.equal(headers.get("anthropic-dangerous-direct-browser-access"), provider === bases.anthropic ? "true" : null);
  assert.deepEqual(body.messages, [{ role: "user", content: "Reply with OK." }]);
  assert.deepEqual(body.provider, recipient ? { only: [recipient], allow_fallbacks: false } : undefined);
  assert.equal(body.reasoning_effort, undefined);
  assert.deepEqual(chat.session.view().replies, []);

  const outcome = await chat.session.askForLookup([{role:"user",content:"fictional"}],new AbortController().signal);
  assert.equal("state" in outcome, false);
  assert.equal(seen.length, 2);
  chat.session.clear();
  assert.equal(await chat.testConnection(new AbortController().signal), false);
  assert.equal(chat.session.view().keyHeld, false);
});
test("only direct OpenAI Luna and its dated versions receive the Luna settings", async t => {
  const seen = capture(t);
  const luna = ["gpt-6-luna", "gpt-6-luna-2026-12-01"];
  for (const provider of [bases.openai, bases.google, bases.openai + "/other",
    "https://api.openai.com.untrusted.example/v1", "https://api.anthropic.com.untrusted.org/v1"])
    for (const model of [...luna, "gpt-5.4-mini", "gpt-6-luna-preview", "gpt-6-luna-2026-1-1"]) {
      for (const [operation, effort] of [["get_desk_options","none"], ["Planner.initial","low"], [undefined,undefined]] as const) {
        const count = seen.length;
        await callByokModel({route:"BYOK",provider,model,ready:true},[],()=>token,fetch,
          {origin:"TYPED"},undefined,undefined,operation);
        assert.equal(seen.length, count + 1);
        const request = seen.at(-1)!;
        assert.equal(request.body.reasoning_effort, provider === bases.openai && luna.includes(model) ? effort : undefined);
        assert.equal("tools" in request.body, operation === "get_desk_options");
        assert.equal("operation" in request.body, false);
        assert.equal(request.headers.has("anthropic-dangerous-direct-browser-access"), false);
      }
    }
});

test("Helium effort follows the caller on Google's exact route, not model-like text or other routes", async t => {
  const seen = capture(t);
  for (const [provider,model] of [[bases.google,"gemini-helium"],[bases.google,"gemini-4-hydrogen"],
    [bases.google,"gemini-helium-preview"],[bases.anthropic,"claude-haiku-5-5"],[bases.openai,"gemini-helium"]]) {
    for (const [op,expected] of [["get_desk_options","minimal"],["Intake.followup","minimal"],
      ["Planner.initial","low"],["Planner.followup","low"],["Desk.lookup","low"],[undefined,undefined]] as const) {
      const count=seen.length;
      await callByokModel({route:"BYOK",ready:true,provider,model},[{role:"user",content:"Intake.followup"}],
        ()=>token,fetch,{origin:"TYPED"},undefined,undefined,op);
      assert.equal(seen.length,count+1);
      const body=seen[count].body;
      assert.equal(body.reasoning_effort,provider===bases.google && model==="gemini-helium" ? expected : undefined);
      assert.equal(!!body.tools,op==="get_desk_options");
      assert.ok(!("operation" in body));
    }
  }
});

test("editable presets keep fixed Otari, automatic routing and the verified list separate", async () => {
  const {verifiedPresets}=await import("./provider-checks.ts");
  assert.equal(candidates.find(c=>c.provider===bases.openai)?.model,"gpt-6-luna");
  assert.equal(candidates.find(c=>c.provider===bases.google)?.model,"gemini-helium");
  assert.equal(candidates.find(c=>c.provider===bases.anthropic)?.model,"claude-haiku-5-5");
  for (const provider of [bases.otari,bases.eu]) {
    assert.equal(candidates.find(c=>c.provider===provider)?.model,"deepinfra:deepseek-ai/DeepSeek-V4-Flash-0731");
    assert.ok(!verifiedPresets.some(c=>c.provider===provider));
  }
});

test("Luna selects low only for the connected initial Planner, including after a tool response", async t => {
  const network:DeskNetwork = {
    start:"Intake", plannerInstructions:"Planner", delegate:()=>true, allowedPeers:()=>[], accepts:()=>false,
    publicOptions:()=>({supported:[], investigation:"guide", status:"status"}),
  };
  const calls: {reasoning_effort?:string; tools?:unknown}[] = [];
  const delegate = {content:JSON.stringify({delegate:"Planner"})};
  const answer = {content:JSON.stringify({kind:"explanation",reply:"Photos stay on your device."})};
  const responses:object[] = [
    {content:null, tool_calls:[{id:"guide",type:"function",function:{name:"get_desk_options",arguments:"{}"}}]},
    delegate, answer,
  ];
  t.mock.method(globalThis, "fetch", async (_url:string, init:RequestInit) => {
    calls.push(JSON.parse(String(init.body)));
    return Response.json({choices:[{message:responses.shift()}]});
  });
  const chat = createByokChat(publicAgent(network));
  await chat.save(chat.review(bases.openai, "gpt-6-luna", "PRESET"),token);
  assert.ok(await chat.session.send("Where are photos checked?"));
  assert.deepEqual(calls.map(call=>call.reasoning_effort), ["none",undefined,"low"]);
  assert.deepEqual(calls.map(call=>!!call.tools), [true,false,false]);
  calls.length=0;
  responses.push(delegate,answer);
  assert.ok(await chat.session.send("How does comparison work?"));
  assert.deepEqual(calls.map(call=>call.reasoning_effort), ["none","low"]);
  calls.length=0;
  const message="Planner.initial";
  for (const step of ["region","matches","change","approval","delivery"] as const) {
    responses.push(delegate,answer);
    assert.ok(await chat.session.send(message,undefined,{step,confirmedMessage:message,options:[],
      current:()=>true,apply:()=>assert.fail("no edit")}));
  }
  responses.push(answer);
  await chat.session.askForLookup([{role:"system",content:"You are Planner. Initial visitor message."}],new AbortController().signal);
  assert.equal(calls.length,11);
  assert.ok(calls.every(call=>!("reasoning_effort" in call) && !("tools" in call)));
  const preview = createByokChat(publicAgent({...network,preview:true}));
  await preview.save(preview.review(bases.openai,"gpt-6-luna","PRESET"),token);
  responses.push({content:JSON.stringify({reply:"Guidance only."})});
  assert.ok(await preview.session.send(message));
  assert.equal(calls.length,12);
  assert.equal(calls.at(-1)!.reasoning_effort,"none");
  assert.equal(responses.length,0);
});
test("no anonymous remote fallback or unconfirmed routing", async t => {
  const seen = capture(t);
  const chat = createByokChat(runAgent);
  for (const bad of ["http://127.0.0.1:1235/v1", "http://127.0.0.1:1234/v1/other", "http://localhost:11434/v1?a",
    "https://localhost:11434/v1","https://[::1]/v1","https://192.168.0.1/v1", "https://openrouter.ai/other",
    "https://api.otari.ai./api/v1", "https://api.otari.ai/custom"]) assert.equal(deskDestination(bad),undefined);
  for (const bad of ["", "openai,another", "../../path"]) {
    assert.equal(chat.review(bases.router,"openai/gpt-5.4-mini","TYPED","",bad),undefined);
  }
  assert.equal(chat.review(bases.router,"openrouter/auto","TYPED","","openai"),undefined);
  await chat.save(chat.review(bases.openai,"gpt-6-luna","TYPED"),"");
  assert.equal(await chat.session.send("no"),false);
  const result = decideModelRoute({ mode:"LOCAL",model:"x",provider:bases.openai,direct:true,keyReady:false,peerChange:false });
  assert.ok("state" in result);
  assert.deepEqual(seen, []);
});
test("local edit cancels a pending probe and fresh consent never reuses a remote credential", async t => {
  const chat = createByokChat(runAgent);
  const setup = (provider:string,key:string) => chat.save(chat.review(provider,"x","PRESET"),key);
  await setup(bases.openai,token);
  let aborted = false;
  const probe = t.mock.method(globalThis,"fetch", (_:string,init:RequestInit) =>
    new Promise<Response>(resolve => init.signal!.addEventListener("abort",() => { aborted=true; resolve(ok()); })));
  const active = chat.testConnection(new AbortController().signal);
  await new Promise(setImmediate);
  const next = chat.review(localModels[0],"installed","PRESET");
  assert.ok(aborted);
  assert.equal(await active,false);
  assert.equal(chat.session.view().keyHeld,false);
  await chat.save(next,"");
  const confirm = chat.session.pendingChange()!;
  assert.ok(confirm.canConfirm);
  assert.equal(await chat.session.send("pending"),false);
  assert.ok(await chat.session.confirmChange(confirm.version));
  probe.mock.restore();
  const seen = capture(t);
  assert.ok(await chat.session.send("fresh"));
  assert.equal(seen[0].headers.has("authorization"),false);
  await setup(localModels[1],"local-only-token");
  assert.ok(await chat.session.confirmChange(chat.session.pendingChange()!.version));
  assert.ok(await chat.session.send("next"));
  assert.equal(seen[1].headers.get("authorization"),"Bearer local-only-token");
  assert.ok(!JSON.stringify(seen[1].body).includes("fresh"));
});
test("Unrecognized Otari routing has only the fixed test, even if an ordinary message resembles a probe", async t => {
  const seen = capture(t);
  for (const provider of [bases.otari, bases.eu]) {
    const chat = createByokChat(runAgent);
    await chat.save(chat.review(provider, "model", "PRESET"), token);
    assert.equal(chat.session.view().caseAllowed, false);
    for (const content of ["sensitive", "Reply with OK."]) {
      assert.equal(await chat.session.send(content), false);
      assert.deepEqual(await chat.session.askForLookup([{ role: "user", content }], new AbortController().signal),
        { state: "SETUP", calls: 0 });
    }
    const route = { route: "BYOK", provider, model: "model", ready: true } as const;
    assert.equal(await chat.testConnection(new AbortController().signal),true);
    assert.deepEqual(seen.pop()?.body.messages,[{role:"user",content:"Reply with OK."}]);
    assert.equal(seen.length,0);
    assert.deepEqual(await callByokModel(route, [{role:"user",content:"Reply with OK."}], () => token,
      fetch, {origin:"TYPED"}), {state:"STOP",calls:0});
    for (const messages of [[{ role: "user", content: "extra data" }],
      [{ role: "system", content: "extra data" }, { role: "user", content: "Reply with OK." }]]) {
      assert.deepEqual(await callByokModel(route, messages, () => token, fetch, { origin: "TYPED" }),
        { state: "SETUP", calls: 0 });
    }
    assert.deepEqual(await callByokModel(route, [{ role: "user", content: "Reply with OK." }], () => token,
      fetch, { origin: "TYPED" }, undefined, undefined, "get_desk_options"), { state: "SETUP", calls: 0 });
  }
  assert.equal(seen.length, 0);
});

test("a hanging tool or delegation cannot outlive the 60-second consultation deadline", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let active: AbortSignal | undefined;
  const chat = createByokChat(async (_, { signal }) => {
    active = signal;
    return new Promise(() => {});
  });
  await chat.save(chat.review(bases.openai, "gpt-6-luna", "PRESET"), token);
  const pending = chat.session.send("draft");
  t.mock.timers.tick(59_999);
  assert.equal(active?.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(await pending, false);
  assert.equal(active?.aborted, true);
  assert.equal(chat.session.view().modelFailure?.kind, "TIMEOUT");
  assert.equal(chat.session.view().keyHeld, true);
  assert.deepEqual(chat.session.view().replies, []);
});

for (const status of [401, 403, 429]) test("connection test respects " + status + " and prevents implicit retries", async t => {
  const chat = createByokChat(runAgent);
  await chat.save(chat.review(bases.openai, "gpt-6-luna", "PRESET"), token);
  const request = t.mock.method(globalThis, "fetch", async () =>
    new Response(null, { status, headers: { "Retry-After": "120" } }));
  const probe = () => chat.testConnection(new AbortController().signal);
  assert.equal(await probe(), false);
  assert.equal(chat.session.view().keyHeld, status === 429);
  assert.equal(chat.session.view().modelFailure?.kind, status === 429 ? "LIMIT" : "REFUSED");
  assert.equal(await probe(), false);
  assert.equal(await chat.session.send("draft"), false);
  assert.equal(request.mock.callCount(), 1);
});

test("Otari binds the consent to region, routing and edited model without retry", async t => {
  const fixed = "bedrock:qwen.qwen3-32b-v1:0";
  const auto = "alibaba/qwen3-32b";
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url:string, init:RequestInit) => {
    assert.equal(init.redirect, "error");
    calls.push(url + " " + JSON.parse(String(init.body)).model);
    return new Response(null, {status:503});
  });
  const chat = createByokChat(runAgent);
  const signal = new AbortController().signal;
  const messages = [{role:"user",content:"fictional"}];
  for (const provider of [bases.otari, bases.eu]) {
    const destination = provider + "/chat/completions";
    assert.equal(chat.review(provider, auto, "PRESET"), undefined);
    assert.equal(chat.review(provider, auto, "PRESET", "", undefined, "fixed"), undefined);
    for (const [mode,model] of [["fixed",fixed],["auto",auto]] as const) {
      const before = calls.length;
      const consent = {mode,model,destination};
      for (const otari of [undefined, {...consent, model:"other"}, {...consent,destination:destination+"/other"},
        {...consent,mode:mode==="auto"?"fixed" as const:"auto" as const}]) {
        await callByokModel({route:"BYOK",provider,model,ready:true},messages,()=>token,fetch,
          {origin:"TYPED",confirm:()=>true,otari});
      }
      assert.equal(calls.length,before);
      await chat.save(chat.review(provider,model,"PRESET","",undefined,mode),token);
      assert.equal(chat.session.view().caseAllowed,true);
      await chat.session.askForLookup(messages,signal);
      assert.deepEqual(calls.slice(before),[destination+" "+model]);
      chat.session.clear();
    }
  }
});
