import test from "node:test";
import assert from "node:assert/strict";
import * as procedure from "./procedure.ts";
import {publicAgent} from "./run-agent.ts";
import type {DeskNetwork} from "../executor/desk-network.ts";

test("06 Planner orders only unanswered, applicable intake questions",()=>{
  const pending = {subject:true,region:true,intimate:false,sites:true,method:false,issue:false,identity:false};
  assert.equal(procedure.nextQuestion(["region","subject"],pending),"region");
  assert.equal(procedure.nextQuestion(["subject","region"],pending),"subject");
  assert.equal(procedure.nextQuestion(["method","identity","intimate","sites"],pending),"sites");
  assert.equal(procedure.nextQuestion(["region","sites"],{...pending,region:false}),"sites");
  assert.equal(procedure.nextQuestion([],{...pending,region:false,sites:false}),"subject");
  assert.equal(procedure.nextQuestion(["region"],{...pending,region:false,subject:false,sites:false}),undefined);
});

test("06 question plan cannot answer a private fact or introduce tools or duplicate questions",async()=>{
  const net={start:"Intake",plannerInstructions:"Plan",delegate:()=>true} as unknown as DeskNetwork;
  const ask=(questions:unknown,extra={})=>publicAgent(net)({agent:"Intake",message:"Please check my altered photo."},{
    signal:new AbortController().signal,callModel:async messages=>({reply:JSON.stringify(messages[0].content.startsWith("Plan")
      ? {reply:"ok",suggestions:["SYNTHETIC"],questions,...extra}:{delegate:"Planner"})})});
  assert.deepEqual(await ask(["region","subject"]),{reply:"ok",suggestions:["SYNTHETIC"],questions:["region","subject"]});
  for(const value of [["subject","subject"],["submit"],["ageAtCreation"],{region:"US"},"sites"])
    assert.deepEqual(await ask(value),{state:"STOP",calls:0});
  assert.deepEqual(await ask(["region"],{region:"US"}),{state:"STOP",calls:0});
});

test("112 unranked questions never default to the first field; validate only the selected question's controls",async()=>{
  const pending={issue:true,subject:false,region:false,intimate:false,identity:false,sites:true,method:false};
  assert.equal(procedure.nextQuestion([],pending),undefined);
  assert.equal(procedure.nextQuestion(["subject"],pending),undefined);
  const {readPlan}=await import("./conversation-plan.ts");
  const available={issue:["Impersonation","Altered or synthetic images"],sites:["Weave","Frame","Both sites","No public search"]};
  const ctx={step:"intakePlan" as const,available,choices:[],sites:[]};
  const ask=(question:string,actions:string[])=>readPlan(JSON.stringify({question,actions,reply:"Please choose."}),ctx);
  for(const id of ["issue","sites"] as const) assert.equal(ask(id,available[id])?.question,id);
  assert.equal(ask("sites",available.issue),undefined);
  assert.equal(ask("sites",["Weave"]),undefined);
  assert.equal(ask("plan",available.sites),undefined);
  assert.equal(ask("region",["Yes","No"]),undefined);
});
