import assert from "node:assert/strict";
import test from "node:test";
import { confirmedChange, attestTarget, targetChange } from "./change-description.ts";
import { maskedBio } from "./desk/evidence/check-evidence.ts";
import { checkDraft } from "./platform/draft/index.ts";
import { draftText } from "./desk/chat/ui/scoped-answers.ts";
import { checkEvidence } from "./desk/evidence/check-evidence.ts";
import { solve } from "./platform/draft/index.ts";
import { readFileSync } from "node:fs";

const post = { candidate:"A51", key:["C6","VIDEO","VIDEO","51"], version:1, site:"VIDEO",
  caseId:"C6", person:"U1", publication:{ service:"VIDEO", postId:"51", version:1 } };
const examples = JSON.parse(readFileSync(new URL("./platform/draft/cases.json",import.meta.url),"utf8"));
const form = examples.find((c: {scenario:string}) => c.scenario === "근거 없는 변경 설명 차단").input;
const claim = { id:"X", targets:["VIDEO/51"], revision:1 };

test("an unconfirmed alteration cannot create a Y1 number or erase independent evidence", () => {
  for (const change of [
    "바뀐 부분이 없습니다", "잘 모르겠어요", "합성인지 판단하기 어렵습니다", "얼굴이 바뀐 건가요?",
    "사진에서 제 얼굴을 변경했어요", "영상에서 제 목소리를 교체했어요",
    "Changed my photo.",
    "Altered my face.",
    "Altered my face in my photo.",
    "Replaced the background in my photo.",
    "Added text to my photo.",
    "My photo changed.",
    "My face altered.",
    "사진에서 제 얼굴 변경",
    "영상에서 제 목소리 교체",
    "사진의 배경 변경",
    "사진에 \"직접 보정함\"라는 문구를 추가했어요.",
    "사진에 ‘왜요?’라는 문구를 합성했어요.",
    "사진에 “왜?”라는 문구를 덧붙였어요",
    "제 사진을 변경했어요", "제가 직접 보정해 올렸어요", "My own photo was altered.",
    "No changes were made.", "Was my face replaced?", "I allowed them to change my photo.",
    "My face was added. I did it myself.", "I am unsure whether my face was added.",
  ]) {
    assert.equal(draftText("change",change),undefined);
    assert.equal(draftText("description",change),change);
    assert.deepEqual(checkEvidence({...post,claim:{...claim,change}}),{state:"HOLD"});
    const other=checkEvidence({...post,claim:{...claim,change,private:true,denied:true}});
    assert.deepEqual("reasons" in other && other.reasons,["NCII"]);
    const result=solve({...form,answers:{...form.answers,change}});
    assert.equal("state" in result && result.state,"INVALID");
  }
});

test("112 change evidence needs an explicit confirmation matching the exact current statement", () => {
  for (const change of ["My face was edited.", "제 얼굴을 다른 사람 몸에 붙였어요.", "광고에 제 얼굴을 끼워 넣었습니다", "타인이 제 목소리를 교체했어요",
    "Someone replaced my voice in this video.", "타인이 사진에 ‘왜요?’라는 문구를 합성했어요."]) {
    assert.ok(confirmedChange(change,change));
    assert.equal(confirmedChange(change,change+"!"),false);
    assert.deepEqual(checkEvidence({...post,claim:{...claim,change}}),{state:"HOLD"});
    assert.equal(draftText("change",change,change),change);
    const result=checkEvidence({...post,claim:{...claim,change}}, undefined, {change});
    assert.deepEqual("reasons" in result && result.reasons,["SYNTHETIC"]);
    const target={};
    attestTarget(target,change);
    const y1={...form,answers:{...form.answers,change}};
    const video={service:"VIDEO" as const,postId:form.postId,duration:3600,version:1};
    assert.ok(!("state" in checkDraft(y1,video,targetChange(target))));
    assert.ok("state" in checkDraft(y1,video,targetChange({...target})));
    assert.ok("state" in checkDraft(y1,video,change+"!"));
  }
});

test("112 name matches alone cannot prove impersonation; review is bound to public profile",()=>{
  const bio="The one you know as Casey — it's really me.";
  const profile=maskedBio(bio,"CASEY");
  assert.equal(profile,"the one you know as [identity] — it's really me.");
  const input={...post,site:"SOCIAL",key:["C6","SOCIAL","PHOTO","51"],relation:"OTHER",
    publication:{service:"PHOTO",postId:"51",version:1,bio},
    claim:{...claim,targets:["PHOTO/51"],identity:"Casey",unauthorized:true}};
  assert.deepEqual(checkEvidence(input),{state:"HOLD"});
  const accepted=checkEvidence(input,undefined,{profile});
  assert.deepEqual("reasons" in accepted && accepted.reasons,["IMPERSONATION"]);
  assert.deepEqual(checkEvidence({...input,publication:{...input.publication,bio:"Casey fan"}},undefined,{profile}),{state:"HOLD"});
  assert.deepEqual(checkEvidence({...input,relation:"COMPROMISED"},undefined,{profile}),{state:"HOLD"});
});
