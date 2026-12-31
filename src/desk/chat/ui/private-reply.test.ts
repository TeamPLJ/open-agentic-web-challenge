import { PROCEDURES } from "../intake-definition.ts";
import { procedureFor, procedureRule } from "../procedure.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { proposedAnswer } from "./typed-answer.ts";
import type { Prompt } from "./scoped-reply.ts";

function task(id: string, ...labels: string[]): Prompt {
  return { id, text: id, choices: labels.map(label => [label, () => label]) };
}

test("112 only a unique proposed answer can be bound, never a raw utterance or permission",()=>{
  const known=["Yes","No"];
  for(const id of ["subject","region","intimate","unauthorized","captureOther","answer-operator","answer-private","answer-consent","answer-ageAtCreation"]){
    const q=task(id,"No","Leave on hold","Yes");
    assert.equal(proposedAnswer(q,"Yes",known)?.(),"Yes");
    assert.equal(proposedAnswer(q,"No",known)?.(),"No");
    for(const raw of ["네","yes","Yes?","I am an adult.","I agree","Leave on hold"])assert.equal(proposedAnswer(q,raw,known),undefined);
    assert.equal(proposedAnswer(task(id,"Yes","Yes"),"Yes",known),undefined);
    assert.equal(proposedAnswer({...q,buttonOnly:["Yes"]},"Yes",known),undefined);
  }
  for(const label of ["Connect Frame","Allow drafts","Compare photos"])
    assert.equal(proposedAnswer(task("plan",label),label,[]),undefined);
});

test("procedure rules are scoped to the current question", () => {
  for (const [id, rule] of Object.entries(PROCEDURES))
    assert.doesNotMatch(rule, /\bD\d{2}\b/, id + " must not present a Desk work item as a question ID");
  assert.match(procedureRule(procedureFor("self"))!, /at least 18.*reporting for themselves/);
  assert.match(procedureRule(procedureFor("region"))!, /US residents/);
  assert.doesNotMatch(procedureRule(procedureFor("change-PHOTO/1080"))!, /1080/);
  assert.equal(procedureFor("connect-VIDEO-renew-true"), "connect");
  assert.equal(procedureFor("Reconnect Frametrue"), "progress");
  assert.equal(procedureFor("paused"), "paused");
  assert.equal(procedureFor("resume"), "resume");
});
test("the public rule identifies each field without revealing the prompt text", () => {
  for (const name of ["private","ageAtCreation","consent","medium","timeRange","description","change"]) {
    assert.equal(procedureFor("answer-"+name+"-personal-marker"),name);
    assert.doesNotMatch(procedureRule(procedureFor("answer-"+name+"-personal-marker"))!, /personal-marker/);
  }
});
