import assert from "node:assert/strict";
import {test} from "node:test";
import {relationInput,validateRelations} from "./material-review.ts";

test("a review suggestion cannot connect unverified, cross-scope, duplicate or missing posts",()=>{
  const entry=(link:number,check=0)=>({service:"PHOTO",link,check,privateNote:"local-only"});
  const rows=relationInput([entry(90),entry(90),entry(0,8),entry(0,8),entry(0)]);
  assert.deepEqual(rows.map(t=>[t.link,t.check]),[[1,0],[1,0],[0,1],[0,1],[0,0]]);
  assert.doesNotMatch(JSON.stringify(rows),/local-only|privateNote|90/);
  const normal={together:[[2,1]],confirm:[[4,3]],separate:[5]};
  assert.deepEqual(validateRelations(normal,rows),normal);
  assert.deepEqual(validateRelations({separate:[1,2,3,4,5]},rows),{together:[],confirm:[],separate:[1,2,3,4,5]});
  assert.deepEqual(validateRelations({...normal,separate:[1]},rows,true),
    {together:[],confirm:[[4,3]],separate:[],unresolved:[1,2,5]});
  assert.throws(()=>validateRelations({...normal,approve:true},rows,true));
  for(const bad of [
    {...normal,together:normal.confirm,confirm:normal.together},
    {...normal,separate:[]},{...normal,separate:[0,5]},
    {...normal,separate:[1,5]},{...normal,separate:[6]},
    {...normal,consent:true},{...normal,together:[[1],[2]]},
    {...normal,together:[[1,3]],confirm:[[2,4]]},
  ])assert.throws(()=>validateRelations(bad,rows));
  assert.throws(()=>validateRelations(normal,relationInput([entry(1),entry(2),entry(0,8),entry(0,8),entry(0)])));
  assert.throws(()=>relationInput([entry(0),entry(1,1)]));
  assert.throws(()=>relationInput([entry(0),{...entry(0),service:"other"}]));
});
