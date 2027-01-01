import test from "node:test";
import assert from "node:assert/strict";
import { Library } from "../../platform/fixtures/catalog.ts";
import { startInvestigation } from "../investigation/investigation.ts";
import { draftBook } from "./book.ts";
import { reviewStatus, selectReview } from "../chat/review-request.ts";

const photos = new Library("SOCIAL",true).rows(true);
const clips = new Library("VIDEO",true).rows(true);
function released(service:"PHOTO"|"VIDEO", postId:string) {
  const post = (service==="VIDEO" ? clips : photos).find(row=>row.service===service && row.postId===postId);
  assert.ok(post && "tag" in post);
  return post;
}

test("Riley's own and disputed accounts with the same identity require different outcomes", async () => {
  const own = released("PHOTO","1053"), other = released("PHOTO","1074");
  assert.equal(own.alias,"riley.daily");
  assert.equal(other.alias,"riley.official");
  const posts=[own,other];
  const targets=posts.map(row=>row.service+"/"+row.postId);
  const identity={caseId:"C6",person:"P1"}, origin="https://social.example",expires=Date.now()+60000;
  const desk=startInvestigation({...identity,subject:"SELF_ADULT",region:"US",intimate:false,
    type:"IMPERSONATION",types:["IMPERSONATION"],addresses:targets.map(key=>origin+"/"+key),
    statement:{id:"E",revision:1,material:"shared",targets,identity:"Riley",unauthorized:true,
      accounts:posts.map(post=>({site:"SOCIAL",alias:post.alias,own:post===own,allowed:false,takenOver:false}))}},
    site=>({...identity,site,origin,session:"S",space:1,account:"U1",expires,tab:"T"}));
  assert.ok("authorize" in desk);
  const zero={depth:0,remote:1,agent:0,parallel:0,seconds:0};
  const refs=new Map<string,string>();
  for (const clue of desk.authorize("SOCIAL",{lookup:true,scope:"TARGETS"})) {
    const plan=desk.plan({...clue,type:"IMPERSONATION"},{projected:zero,limits:{...zero,remote:40},chain:[],restored:false});
    assert.ok("purpose" in plan && plan.purpose==="PUBLIC" && plan.service==="PHOTO" && plan.postId);
    const {service,postId,version,alias,displayName,bio}=released("PHOTO",plan.postId);
    const [row]=desk.receiveLookup(plan,{site:"SOCIAL",code:"MATCH",service,postId,version,alias,displayName,bio});
    assert.ok(row,postId);
    refs.set(postId,row.candidate);
  }
  const issued:string[]=[];
  const book=draftBook(desk,{
    async preview(w){return {...w,previewRef:"/preview/"+w.service+"/"+w.postId+"/"+w.version,
      account:"U1",space:1,session:"S",signal:new AbortController().signal};},
    issue(w){issued.push(w.postId);return "Q1";},
    async refresh(){return false;},
  });
  assert.ok(book.allow("SOCIAL"));
  for (const ref of refs.values()) await book.prepare(ref);
  assert.deepEqual(issued,[]);
  const item=(key:string)=>book.review().list.find(row=>row.target===key)!;
  assert.equal(item("PHOTO/1053").reasonCode,"EXCEPTION");
  const ref=refs.get("1074")!;
  const bio=desk.reviewBio(ref);
  assert.equal(bio?.profile,"official account of [identity].");
  // Simulate a positive bio classification, separate from the operator statement.
  bio!.confirm(new AbortController().signal);
  await book.prepare(ref);
  assert.equal(item("PHOTO/1074").draft?.formId,"I2");
  assert.deepEqual(issued,["1074"]);
  assert.deepEqual(book.review().report?.receipts,[]);
});

test("a review order preserves both sites and copy variants until the visitor restricts review",()=>{
  const jordan=[released("PHOTO","1023"),released("PHOTO","1068"),released("PHOTO","1082"),
    released("VIDEO","2027"),released("VIDEO","2028")];
  const first=selectReview("Videos first, then photos.",[],[0],undefined)!;
  const keep=(selection:typeof first)=>jordan.filter(post=>!reviewStatus(selection.only,post)).map(post=>post.postId);
  assert.deepEqual(keep(first),["1023","1068","1082","2027","2028"]);
  const only=selectReview("Videos only.",first,[0],["VIDEO"])!;
  assert.deepEqual(keep(only),["2027","2028"]);
  assert.deepEqual(keep(selectReview("Include the photos again.",only,[0],[])!),keep(first));
});
