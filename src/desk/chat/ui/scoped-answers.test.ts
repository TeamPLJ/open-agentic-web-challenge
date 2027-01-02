import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewQueue } from "./scoped-answers.ts";

function post(id: number, service = "PHOTO") {
  return {ref:"p"+id, target:service+"/"+id, version:1, matchedCopy:false, post:{service}};
}

test("a new review request discards the old question and advice but preserves a visitor's holds",()=>{
  const queue=reviewQueue();
  const a=post(1),b=post(2);
  const draw=()=>queue.next([a,b],()=>{},true);
  const p=draw().proposal!;
  assert.ok(p.apply(p.facts[0].ref,["SYNTHETIC"],undefined,[{choice:1,action:"ASK"},{choice:2,action:"FACT"}]));
  const previous=draw().selected!;
  draw().hold!();
  const old=draw().proposal!;
  queue.refocus();
  assert.equal(old.apply(old.facts[0].ref),false);
  assert.equal(queue.suggest(previous.target!,1,["SYNTHETIC"]),undefined);
  assert.equal(queue.deferred(previous.ref,1),true);
  assert.equal(draw().selected,undefined);
  assert.equal(draw().proposal?.facts.length,1);
});

test("a replacement plan retires previous rankings only for the versions it covers", () => {
  const queue = reviewQueue();
  const photo = post(1), video = post(2,"VIDEO");
  const draw = (item:ReturnType<typeof post>) => queue.next([item],()=>{},true);
  const suggested = (item:ReturnType<typeof post>) => queue.suggest(item.target,item.version,["SYNTHETIC","NCII"]);
  for (const item of [photo,video]) {
    const p = draw(item).proposal!;
    assert.ok(p.apply(p.facts[0].ref,["SYNTHETIC"],undefined,[{choice:1,action:"ASK"}]));
  }
  const next = draw(photo).proposal!;
  assert.equal(next.apply("",undefined,undefined,[{choice:2,action:"GOAL"}]),false);
  assert.equal(suggested(photo),"SYNTHETIC");
  assert.ok(next.apply("",undefined,undefined,[{choice:1,action:"GOAL"}]));
  assert.equal(suggested(photo),undefined);
  assert.equal(suggested(video),"SYNTHETIC");
  const follow = draw(video).proposal!;
  assert.ok(follow.apply(follow.facts[0].ref,undefined,undefined,[{choice:1,action:"ASK"}]));
  assert.equal(suggested(video),undefined);
});

test("a question survives navigation only for an eligible version with live permission",()=>{
  const photo=post(1), video=post(2,"VIDEO");
  const question="What changes do you notice, if any?";
  for (const exit of ["return","withdraw","revise","exclude"]) {
    const queue=reviewQueue(), grant=new AbortController();
    const p=queue.next([video],()=>{},true).proposal!;
    assert.ok(p.apply(p.facts[0].ref,undefined,grant.signal,[{choice:1,action:"ASK"}],question));
    if (exit==="withdraw") grant.abort();
    const other=exit==="revise" ? {...video,version:2} : video;
    const away=queue.next([photo],()=>{},true,exit==="exclude" ? [] : [other]);
    assert.equal(away.selected,undefined);
    assert.deepEqual(away.proposal!.facts.map(f=>f.service),["PHOTO"]);
    const back=queue.next([video],()=>{},true,[photo]);
    assert.equal(back.postQuestion,exit==="return" ? question : undefined);
    assert.equal(back.selected,exit==="return" ? video : undefined);
  }
});

test("reopening the visible site's holds leaves the other site's posts on hold", () => {
  const queue = reviewQueue();
  const photo = post(1), video = post(2,"VIDEO");
  const draw = (item:ReturnType<typeof post>) => queue.next([item],()=>{},true);
  for (const item of [photo,video]) {
    const p = draw(item).proposal!;
    assert.ok(p.apply(p.facts[0].ref));
    draw(item).hold!();
  }
  draw(video).reopen!();
  assert.equal(draw(video).selected,video);
  assert.equal(queue.deferred(photo.ref,photo.version),true);
  assert.equal(draw(photo).proposal,undefined);
  draw(photo).reopen!();
  assert.equal(draw(photo).selected,photo);
});

test("a question group counts only its ASK and FACT options", () => {
  const rows = [post(1),post(2),post(3),post(4),post(5)];
  const queue = reviewQueue();
  const draw = () => queue.next(rows,()=>{},true);
  const p = draw().proposal!;
  assert.ok(p.apply(p.facts[0].ref,undefined,undefined,[
    {choice:1,action:"ASK",group:1},{choice:2,action:"FACT",group:1},
    {choice:3,action:"CONTEXT",group:1},{choice:4,action:"GOAL",group:1},
    {choice:5,action:"ASK",group:2},
  ]));
  assert.match(draw().text!,/Model review group · 2 posts/);
  const next = draw().proposal!;
  assert.ok(next.apply(next.facts[0].ref,undefined,undefined,[
    {choice:1,action:"ASK",group:1},{choice:2,action:"FACT",group:2},
    {choice:3,action:"CONTEXT",group:1},{choice:4,action:"GOAL",group:1},
    {choice:5,action:"ASK",group:2},
  ]));
  assert.doesNotMatch(draw().text!,/Each needs its own confirmation/);
});

test("the manual fallback does not ask for confirmation of a held group", () => {
  const queue = reviewQueue();
  const draw = () => queue.next([post(1),post(2)],()=>{});
  const initial = draw();
  assert.match(initial.text!,/Similar public features · 2 posts/);
  assert.ok(initial.proposal!.apply("",undefined,undefined,[{choice:1,action:"GOAL"}]));
  assert.doesNotMatch(draw().text!,/Each needs its own confirmation/);
});

test("only an unchanged pending version receives its in-flight question off screen",()=>{
  const photo=post(1),video=post(2,"VIDEO");
  for (const exit of ["same","revised","different","withdrawn","refocused"]) {
    const queue=reviewQueue(),grant=new AbortController();
    const ask=queue.next([photo],()=>assert.fail("must not redraw a different site"),true).proposal!;
    const changed=exit==="revised" ? {...photo,revision:"updated"} : exit==="different" ? post(3) : photo;
    const front=queue.next([video],()=>{},true,[changed]);
    if (exit==="withdrawn") grant.abort();
    if (exit==="refocused") queue.refocus();
    const ref=ask.facts[0].ref;
    assert.equal(ask.apply(ref),false);
    assert.equal(ask.finishAway!(ref,undefined,grant.signal,[{choice:1,action:"ASK"}],"What changed?"),exit==="same");
    if (exit==="same") {
      assert.equal(front.proposal!.apply(front.proposal!.facts[0].ref),true);
      const back=queue.next([photo],()=>{},true,[video]);
      assert.equal(back.postQuestion,"What changed?");
    }
  }
});

test("a late decision supersedes a manual preference on its own site only",()=>{
  const a=post(1),b=post(2),video=post(3,"VIDEO");
  for (const hold of [false,true]) {
    const queue=reviewQueue();
    const draw=()=>queue.next([a,b],()=>{},true,[video]);
    const old=draw().proposal!;
    old.apply("",undefined,undefined,[{choice:1,action:"CONTEXT"},{choice:2,action:"CONTEXT"}]);
    draw().open!(a.ref);
    const current=draw();
    assert.equal(current.selected,a);
    const p=current.proposal!;
    queue.next([video],()=>{},true,[a,b]);
    assert.ok(p.finishAway!(hold ? "" : p.facts[1].ref,undefined,new AbortController().signal,
      [{choice:1,action:"CONTEXT"},{choice:2,action:hold ? "CONTEXT" : "ASK"}],hold ? undefined : "What changed?"));
    assert.equal(draw().selected,hold ? undefined : b);
  }
});

test("clearing a statement reopens only the eligible corrected version until held or replaced",()=>{
  const photo=post(1),other=post(2),video=post(3,"VIDEO");
  for (const exit of ["same","modified","excluded","held","refocused"]) {
    const queue=reviewQueue();
    queue.correct(photo.ref,photo.version);
    const edit=queue.next([other,photo],()=>{},true);
    assert.ok(edit.correcting);
    assert.equal(edit.selected,photo);
    assert.equal(edit.postQuestion,undefined);
    if (exit==="held") edit.hold!();
    if (exit==="refocused") queue.refocus();
    const pending=exit==="excluded" ? [other] : [other,exit==="modified" ? {...photo,revision:"changed"} : photo];
    assert.equal(queue.next([video],()=>{},true,pending).selected,undefined);
    assert.equal(queue.next([photo,other],()=>{},true,[video]).selected,exit==="same" ? photo : undefined);
  }
});
