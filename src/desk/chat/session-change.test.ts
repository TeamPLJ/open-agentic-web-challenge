import assert from "node:assert/strict";
import { test } from "node:test";
import { connectRouter } from "./connect-router.ts";
import { createChatSession } from "./session.ts";
import { proposedReason } from "./suggestions.ts";
import type { Edit, Turn } from "./turn.ts";
import type { ConfigureModel, ModelRoute } from "./types.ts";
import { lifecycle } from "./ui/lifecycle.ts";

const settings = { mode: "BYOK", provider: "https://first.example/v1", model: "demo" };
const router = connectRouter({ defaultAvailable: false, direct: true });
const report = { counts: {}, items: [], receipts: [{ site: "VIDEO", requestId: "QV1", code: "UNKNOWN_OUTCOME" }] };

async function consultation() {
  const first = "Review the altered images first.";
  let output:object;
  const session=createChatSession({configureModel:router,runAgent:async ({message},{onReviewSelection})=>{
    if (message === first) {
      onReviewSelection?.([message]);
      return {reply:"Here are the choices.",goal:"prepare",suggestions:["IMPERSONATION","SYNTHETIC"],
        preference:{PHOTO:["SYNTHETIC","IMPERSONATION"],PROFILE:["IMPERSONATION"],VIDEO:["SYNTHETIC"]}};
    }
    if (message==="new order") onReviewSelection?.([message]);
    return output;
  }});
  await session.saveSettings(settings,"sk-test");
  assert.ok(await session.send(first,()=>{}));
  function propose(edit:Edit, reply:string, apply:Turn["apply"]) {
    output={reply,edit};
    const message=edit==="refocus" ? "new order" : "correct my issue";
    return session.send(message,undefined,{confirmedMessage:message,step:edit==="refocus"?"change":"region",
      options:[edit],current:()=>true,apply});
  }
  return {session,first,propose};
}

test("a declined edit never displays an unverified success or changes the saved plan",async()=>{
  const {session,first,propose}=await consultation();
  const before=session.view();
  const labels=session.publicGoals?.();
  const misleading="The selected issue is now private material.";
  assert.ok(await propose("replace:SYNTHETIC:NCII",misleading,()=>false));
  const view=session.view();
  assert.equal(view.error,null);
  assert.equal(view.replies.length,before.replies.length+1);
  assert.ok(!view.replies.includes(misleading));
  assert.match(view.replies.at(-1)!,/not applied/);
  assert.deepEqual(session.reviewRequest?.(),[first]);
  assert.deepEqual(session.publicGoals?.(),labels);
  assert.deepEqual(view.priority,before.priority);
  assert.equal(view.goal,before.goal);
});

test("an applied correction keeps the priority order and replaces service preferences without duplicates",async()=>{
  const {session,propose}=await consultation();
  assert.ok(await propose("replace:SYNTHETIC:NCII","Issue changed.",()=>true));
  const plan=session.view().priority;
  assert.deepEqual(plan,{order:["IMPERSONATION","NCII"],
    byService:{PHOTO:["NCII","IMPERSONATION"],PROFILE:["IMPERSONATION"],VIDEO:["NCII"]}});
  assert.equal(proposedReason(plan,"PHOTO",["IMPERSONATION","NCII"]),"NCII");
  assert.equal(proposedReason(plan,"PHOTO",["SYNTHETIC"]),undefined);
  assert.deepEqual(session.publicGoals?.(),["IMPERSONATION","INTIMATE"]);
  assert.ok(await propose("replace:NCII:IMPERSONATION","Issue changed.",()=>{}));
  const merged=session.view().priority;
  assert.deepEqual(merged,{order:["IMPERSONATION"],
    byService:{PHOTO:["IMPERSONATION"],PROFILE:["IMPERSONATION"],VIDEO:["IMPERSONATION"]}});
  assert.equal(proposedReason(merged,"VIDEO",["IMPERSONATION","SYNTHETIC"]),undefined);
});

test("declined review callbacks cannot change the order, and a live review still needs confirmation",async()=>{
  const {session,first,propose}=await consultation();
  let confirm:(()=>boolean)|undefined;
  const prompt="Change review order?";
  assert.ok(await propose("refocus",prompt,(_,commit)=>{confirm=commit;return false;}));
  assert.equal(confirm?.(),false);
  assert.deepEqual(session.reviewRequest?.(),[first]);
  assert.ok(await propose("refocus",prompt,(_,commit)=>{confirm=commit;}));
  assert.equal(session.view().replies.at(-1),prompt);
  assert.deepEqual(session.reviewRequest?.(),[first]);
  assert.ok(confirm?.());
  assert.deepEqual(session.reviewRequest?.(),["new order"]);
});

test("reset during an edit cannot restore a reply, topic or preference",async()=>{
  const {session,propose}=await consultation();
  assert.equal(await propose("replace:SYNTHETIC:NCII","Issue changed.",()=>session.clear()),false);
  assert.deepEqual(session.view().replies,[]);
  assert.deepEqual(session.publicGoals?.(),[]);
  assert.equal(session.view().priority,undefined);
  assert.equal(session.reviewRequest?.(),undefined);
});

for (const [kind, target, key] of [
  ["key", settings, "sk-next"],
  ["model", { ...settings, model: "other" }, "sk-test"],
  ["provider", { ...settings, provider: "https://second.example/v1" }, "sk-other"],
] as const) test(kind + " replacement invalidates readers before abort, requires consent and starts with no old context", async t => {
  const saves: Parameters<ConfigureModel>[0][] = [];
  const posts: { url: string; body: string; auth: string | null }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    posts.push({ url, body: String(init.body), auth: new Headers(init.headers).get("authorization") });
    return Response.json({ choices: [{ message: { content: posts.length === 1 ? "previous reply" : "fresh reply" } }] });
  });
  let answer!: (result: unknown) => void;
  let lateCall!: () => Promise<unknown>;
  let atAbort: string | undefined = "not aborted";
  const session = createChatSession({
    configureModel(input) { saves.push(input); return router(input); },
    runAgent({ message }, { signal, callModel }) {
      if (message !== "held") return callModel([{ role: "user", content: message }]);
      signal.addEventListener("abort", () => { atAbort = saves[0].readKey(); });
      lateCall = () => callModel([{ role: "user", content: "old context" }]);
      return new Promise(resolve => { answer = resolve; });
    },
  });
  await session.saveSettings(settings, "sk-test");
  assert.equal(saves[0].readKey(), "sk-test");
  assert.equal(await session.send("old message"), true);
  session.showReport({ report, deletionVerified: false });
  const before = session.view();
  assert.equal(before.report?.unconfirmed[0].requestId, "QV1");
  const held = session.send("held");
  const old = session.resetSignal();
  let revoked = 0;
  session.onReset(() => revoked++);
  const saving = kind === "key" ? session.saveKey(key) : session.saveSettings(target, key);
  assert.equal(old.fired(), true);
  assert.equal(revoked, 1);
  assert.equal(atAbort, undefined);
  assert.equal(saves[0].readKey(), undefined);
  await saving;
  const next = session.resetSignal();
  assert.equal(next.fired(), false);
  assert.deepEqual(session.view().report, before.report);
  assert.deepEqual(session.view().replies, before.replies);
  assert.equal(await session.send("blocked"), false);
  await session.saveSettings(target);
  const review = session.pendingChange()!;
  assert.equal(review.provider, target.provider);
  assert.equal(review.model, target.model);
  assert.doesNotMatch(JSON.stringify(review), /sk-|QV1|previous reply/);
  assert.equal(posts.length, 1);
  assert.ok(await session.confirmChange(review.version));
  assert.equal(await session.confirmChange(review.version), false);
  assert.deepEqual(saves.map(s => s.settingsChanged), [false, true, false]);
  assert.equal(saves[1].readKey(), undefined);
  assert.equal(saves[2].readKey(), key);
  assert.equal(next.fired(), false);
  assert.equal(posts.length, 1);
  assert.equal(await session.send("new public message"), true);
  answer({ reply: "late" });
  assert.equal(await held, false);
  assert.deepEqual(await lateCall(), { state: "STOP", calls: 0 });
  assert.equal(posts.length, 2);
  assert.equal(posts[1].url, target.provider + "/chat/completions");
  assert.equal(posts[1].auth, "Bearer " + key);
  assert.doesNotMatch(posts[1].body, /previous|old|QV1|sk-/);
  assert.deepEqual(JSON.parse(posts[1].body).messages, [{ role: "user", content: "new public message" }]);
  assert.deepEqual(session.view().replies, ["previous reply", "fresh reply"]);
  assert.equal(session.view().error, null);
  session.clear();
  assert.equal(revoked, 2);
  assert.equal(saves[2].readKey(), undefined);
  assert.equal(session.view().report, null);
});

test("a replacement during confirmation spends the reader and the previous confirmation", async () => {
  let finish!: (answer: ModelRoute) => void;
  let read!: () => string | undefined;
  let block = false;
  let calls = 0;
  const session = createChatSession({ configureModel(input) {
    if (!block || input.settingsChanged) return router(input);
    read = input.readKey;
    return new Promise(resolve => { finish = resolve; });
  }, runAgent: async () => { calls++; return { reply: "ok" }; } });
  await session.saveSettings(settings, "sk-test");
  await session.saveKey("sk-next");
  block = true;
  const old = session.pendingChange()!.version;
  const pending = session.confirmChange(old);
  assert.equal(read(), "sk-next");
  await session.saveKey("sk-third");
  assert.equal(read(), undefined);
  finish({ route: "BYOK", ready: true, ...settings });
  assert.equal(await pending, false);
  assert.equal(await session.confirmChange(old), false);
  assert.equal(await session.send("no"), false);
  assert.equal(calls, 0);
  block = false;
  assert.ok(await session.confirmChange(session.pendingChange()!.version));
  assert.equal(read(), undefined);
});

test("pagehide interrupts immediately, persisted pageshow clears even refilled forms and late results", async t => {
  const globals = globalThis as unknown as Record<string, unknown>;
  const window = new EventTarget();
  const controls = new Map<string, EventTarget>();
  for (const id of ["#withdraw", "#end-session", "#clear-status"]) controls.set(id, new EventTarget());
  let typed = "sk-typed";
  globals.window = window;
  globals.document = { querySelector: (id: string) => controls.get(id),
    querySelectorAll: () => [{ reset() { typed = ""; } }] };
  t.after(() => { delete globals.document; delete globals.window; });
  let answer!: (reply: unknown) => void;
  let read!: () => string | undefined;
  let signal!: AbortSignal;
  const session = createChatSession({
    configureModel(input) { read = input.readKey; return router(input); },
    runAgent(_, options) { signal = options.signal; return new Promise(resolve => { answer = resolve; }); },
  });
  const draw = lifecycle(session, () => draw(session.view()));
  await session.saveSettings(settings, "sk-test");
  const pending = session.send("held");
  const reset = session.resetSignal();
  window.dispatchEvent(new Event("pagehide"));
  assert.ok(reset.fired() && signal.aborted);
  assert.equal(read(), undefined);
  assert.equal(typed, "");
  typed = "restored input";
  await session.saveSettings(settings, "sk-restored");
  session.showReport({ report, deletionVerified: false });
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  answer({ reply: "late" });
  assert.equal(await pending, false);
  assert.equal(read(), undefined);
  assert.equal(typed, "");
  assert.equal(session.pendingChange(), undefined);
  assert.deepEqual(session.view(), { keyHeld: false, replies: [], error: null, model: null, report: null });
});

test("a rejected replacement revokes an outstanding confirmation and never exposes its key", async () => {
  let calls = 0;
  const session = createChatSession({ configureModel: router,
    runAgent: async () => { calls++; return { reply: "ok" }; } });
  await session.saveSettings(settings, "sk-test");
  await session.saveKey("sk-next");
  const confirmation = session.pendingChange()!.version;
  await session.saveSettings({ ...settings, model: "bad-sk-embedded" }, "sk-embedded");
  assert.equal(await session.confirmChange(confirmation), false);
  assert.equal(session.pendingChange()?.canConfirm, false);
  assert.equal(session.view().keyHeld, false);
  assert.equal(await session.send("blocked"), false);
  assert.equal(calls, 0);
  assert.doesNotMatch(JSON.stringify([session.pendingChange(), session.view()]), /sk-/);
});
