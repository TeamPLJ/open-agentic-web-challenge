import test from "node:test";
import assert from "node:assert/strict";
import { attemptCard, confirmedAttempt, draftCard, siteActivity, summarize, type BoardAttempt } from "./case-board.ts";
import type { Site } from "../../investigation/intake.ts";

function receipt(site: Site, target: string): BoardAttempt {
  return { site, target, pending: false, delivery: { entry: {
    site, requestId: "private_number", receiptId: "private_receipt", revision: 1, code: "PENDING",
  } } };
}
const waiting = { site: "VIDEO", target: "VIDEO/52", allowed: true, checking: false,
  outcome: "WAITING", reasonCode: "MISSING_FIELDS", questions: ["timeRange"] } as const;

test("a held review never asks for a private confirmation on the board",()=>{
  for (const pending of ["GOAL","CONTEXT"] as const) {
    const card=draftCard({...waiting,pending});
    assert.equal(card.status,"held");
    assert.doesNotMatch(card.reason,/Confirm the change/);
  }
});

test("two confirmed receipts do not turn a third post with a missing timestamp into a report", () => {
  const a = attemptCard(receipt("SOCIAL", "PROFILE/17"));
  const b = attemptCard(receipt("VIDEO", "VIDEO/51"));
  const c = draftCard(waiting);
  const first = summarize([c], [a,b]);
  assert.equal(first.received, 2);
  assert.equal(first.posts.length, 3);
  assert.equal(c.status, "waiting");
  assert.match(c.reason, /start time/i);
  const d = attemptCard(receipt("VIDEO", "VIDEO/52"));
  const final = summarize([], [a,b,d,d]);
  assert.equal(final.received, 3);
  assert.doesNotMatch(JSON.stringify([first,final]), /private_|MISSING_FIELDS/);
});

test("in-flight, conflicting, unverified and rejected submissions are never confirmed", () => {
  const a = receipt("VIDEO", "VIDEO/52");
  const entry = a.delivery!.entry;
  for (const row of [
    { ...a, pending: true }, { ...a, delivery: undefined }, { ...a, target: "PROFILE/17" },
    { ...a, delivery: {entry, progress: "RECEIVING" as const} },
    { ...a, delivery: {entry:{...entry, site:"SOCIAL"}} },
    { ...a, delivery: {entry:{...entry, postId: "12", service:"VIDEO"}} },
    { ...a, delivery: {entry:{...entry, receiptId:"bad token"}} },
    { ...a, delivery: {entry:{...entry, code:"REJECTED" as const}} },
    { ...a, delivery: {entry:{...entry, code:"UNKNOWN_OUTCOME" as const}} },
  ]) assert.equal(confirmedAttempt(row), false);
  assert.equal(confirmedAttempt(a), true);
  const previous = attemptCard({ ...a, previous: true });
  assert.equal(previous.status, "received");
  assert.match(previous.reason, /Previous result.*Do not resend/);
  assert.doesNotMatch(previous.reason, /review pending/);
});

test("excluded, blocked, ready and unapproved cards remain distinct, even after a retry", () => {
  const excluded = draftCard({...waiting, outcome:"EXCLUDED", reasonCode:"EXCEPTION"});
  assert.equal(excluded.status, "excluded");
  const ready = draftCard({...waiting, outcome:"READY", reasonCode:"DRAFT_PREPARED"});
  assert.equal(ready.status, "ready");
  assert.equal(draftCard({...waiting, allowed:false}).status, "waiting");
  const blocked = draftCard({...waiting, outcome:"HELD", reasonCode:"private_raw", target:"VIDEO/private_raw"});
  assert.doesNotMatch(JSON.stringify(blocked), /private_raw/);
  assert.equal(blocked.status, "held");
  const original = attemptCard(receipt("VIDEO", "VIDEO/52"));
  assert.deepEqual(summarize([ready], [original]).posts, [ready]);
});

test("service activity counts only sent public lookups within the active connection", () => {
  const attempts = [{site:"VIDEO" as const,outcome:"MATCH"}, {site:"VIDEO" as const,outcome:"ACTIVE"},
    {site:"SOCIAL" as const,outcome:"MATCH"}];
  const decisions = [{site:"VIDEO" as const,phase:"list",sent:true},{site:"VIDEO" as const,phase:"list",sent:false}];
  assert.deepEqual(siteActivity("VIDEO",attempts,decisions), { reads:2, matches:1, lists:1 });
  assert.deepEqual(siteActivity("VIDEO",attempts.slice(1),decisions.slice(1)), { reads:1, matches:0, lists:0 });
});

test("ending the case clears visible rows and the projected counters before the next connection", async t => {
  const { clearBoard, paintSites, paintAttempts, paintDrafts, pruneBoard } = await import("./case-board.ts");
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "document", original);
    else Reflect.deleteProperty(globalThis, "document");
  });
  class Box {
    tag = "";
    open = false;
    hidden = true;
    dataset = {};
    children: Box[] = [];
    append(...children: Box[]) { this.children.push(...children); }
    replaceChildren(...children: Box[]) { this.children = children; }
    setAttribute() {}
    querySelector(tag: string) { return this.children.find(child => child.tag === tag); }
  }
  const board = new Box();
  const jump = new Box();
  Object.defineProperty(globalThis, "document", { configurable:true, value:{
    querySelector: (id: string) => id === "#case-board" ? board : id === "#return-board" ? jump : null,
    createElement: (tag: string) => Object.assign(new Box(), { tag }),
  } });
  const sites = [{site:"VIDEO" as const,activity:{reads:47,matches:1,lists:2,tools:["get_post_public"]}}];
  paintSites(sites);
  paintDrafts([waiting]);
  paintAttempts([receipt("VIDEO","VIDEO/51")]);
  const counters = /1 of 2|MCP reads|With results|List requests|get_post_public|private_|VIDEO\//;
  assert.match(JSON.stringify(board), /Frame video 51.*Site review pending.*Frame video 52.*start time/);
  assert.match(JSON.stringify(board), /Search allowed/);
  assert.equal(jump.hidden, false);
  const details = board.querySelector("details")!;
  assert.equal(details.open, false);
  assert.match(JSON.stringify(details), /1 of 2 received.*MCP reads 47.*get_post_public/);
  assert.doesNotMatch(JSON.stringify(board.children.filter(item => item !== details)), counters);
  details.open = true;
  paintDrafts([]);
  assert.equal(board.querySelector("details")!.open, true);
  paintAttempts([]);
  paintSites([{ site: "VIDEO" }]);
  assert.equal(board.querySelector("details"), undefined);
  paintSites(sites);
  assert.equal(board.querySelector("details")!.open, true);
  board.querySelector("details")!.open = false;
  paintDrafts([waiting]);
  assert.equal(board.querySelector("details")!.open, false);
  paintAttempts([receipt("SOCIAL", "PHOTO/14"), receipt("VIDEO", "VIDEO/51")]);
  pruneBoard(site => site === "SOCIAL");
  assert.match(JSON.stringify(board), /Weave photo 14/);
  assert.doesNotMatch(JSON.stringify(board), /Frame video|MCP reads|Search allowed/);
  clearBoard();
  assert.ok(jump.hidden);
  assert.ok(board.hidden);
  assert.equal(board.children.length, 0);
  paintSites([{site:"SOCIAL"}]);
  assert.doesNotMatch(JSON.stringify(board), /Frame|received|VIDEO|MCP reads/);
});

test("site activity lists known tools only, with no provider strings or arguments", () => {
  const logs = ["get_post_public", "unexpected_private_value", "lookup_profile"].map(tool =>
    ({site:"SOCIAL" as const, outcome:"MATCH", tool, args:"private"}));
  const result = siteActivity("SOCIAL", logs, []);
  assert.deepEqual(result.tools, ["lookup_profile", "get_post_public"]);
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

test("18 separate incomplete work from personal questions and deferred facts",()=>{
  for (const [pending,status,action] of [["DETAIL","checking",/details/i],["COMPARE","held",/recheck/i],
    ["FACT","waiting",/confirm/i],["DEFERRED","held",/resume/i]] as const) {
    const row=draftCard({...waiting,pending,outcome:"HELD",reasonCode:"INSUFFICIENT_EVIDENCE"});
    assert.equal(row.status,status);
    assert.match(row.reason,action);
  }
});

test("35 distinguish missing details, human review, quality hold and processing error", () => {
  for(const [pending,reason] of [["DETAIL",/details unverified/],["HUMAN",/human review/],
    ["QUALITY",/quality/],["ERROR",/failed/],["COMPARE",/incomplete/]] as const){
    const card=draftCard({...waiting,pending});
    assert.match(card.reason,reason);
    assert.ok(["held","checking"].includes(card.status));
  }
});

test("35 board projection preserves error over a simultaneous face hold in either order",async()=>{
  const {comparisonStatus}=await import("./draft-panel.ts");
  const candidateRef="A";
  const completed=[{candidateRef,result:"NO_FACE"}];
  const error={candidateRef,reason:"ERROR",kind:"COPY"};
  const human={candidateRef,reason:"HOLD",review:"HUMAN",kind:"FACE_PAST"} as const;
  const quality={...human,review:"QUALITY"} as const;
  assert.equal(comparisonStatus(completed,[]).get("A"),"NEGATIVE");
  assert.equal(comparisonStatus([...completed,{candidateRef,result:"MATCH"}],[]).get("A"),undefined);
  assert.equal(comparisonStatus([{...completed[0],finding:{recheck:true}}],[]).get("A"),undefined);
  for(const [items,status,reason] of [[[error],"ERROR",/failed/],[[human],"HUMAN",/human review/],
    [[quality],"QUALITY",/quality/],[[error,human],"ERROR",/failed/],[[human,error],"ERROR",/failed/]] as const){
    const pending=comparisonStatus(completed,items).get("A");
    assert.equal(pending,status);
    assert.match(draftCard({...waiting,pending}).reason,reason);
  }
});
