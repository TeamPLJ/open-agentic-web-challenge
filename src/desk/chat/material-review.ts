import { exact, record } from "../../platform/common.ts";
import type { draftBook } from "../drafting/book.ts";

type Snapshot = ReturnType<ReturnType<typeof draftBook>["review"]>;
type Member = {ref:string;version:number};
export type Relation = Readonly<{service:string;link:number;check:number}>;
export type Advice = Readonly<{together:number[][];confirm:number[][];separate:number[];unresolved?:number[]}>;

// Labels are ordinals inside one review. No addresses, person, account,
// version, approval, statement or reason for an exception leaves the tab.
export function materialOptions(snapshot: Snapshot) {
  const contains = (item:Member) => (other:Member) =>
    item.ref===other.ref && item.version===other.version;
  const scopes=snapshot.scopes ?? [];
  const items=snapshot.coverage.filter(row=>{
    if (row.state!=="READY" && row.state!=="QUESTION" && row.state!=="WAITING") return false;
    const scope=scopes.find(contains(row));
    return scope && !scope.exception && !scope.individual;
  });
  const groups=snapshot.materialGroups;
  const pending=(snapshot.related ?? []).filter(g=>!g.same);
  const options=items.map(row=>({
    service:row.service,
    link:groups.findIndex(g=>g.members.some(contains(row)))+1,
    check:pending.findIndex(g=>g.members.some(contains(row)))+1,
  }));
  // Never offer a reference to a missing, withdrawn or occupied peer.
  for(const key of ["link","check"] as const) {
    const sizes=new Map<number,number>();
    for(const row of options)sizes.set(row[key],1+(sizes.get(row[key])??0));
    for(const row of options)if(sizes.get(row[key])===1)row[key]=0;
  }
  return {items,options};
}

const bad=()=>new Error("Invalid relationship proposal");

export function relationInput(options:readonly Relation[]) {
  if (options.length<2) throw bad();
  const rows=options.map(({service,link,check})=>{
    if (!["PHOTO","VIDEO","PROFILE"].includes(service) ||
        !Number.isSafeInteger(link) || link<0 || !Number.isSafeInteger(check) || check<0 ||
        (link && check)) throw bad();
    return {service,link,check};
  });
  // Do not forward labels supplied by a caller. Relabel in encounter order.
  for(const key of ["link","check"] as const) {
    const names=new Map<number,number>();
    for(const r of rows)if(r[key]) {
      if(!names.has(r[key]))names.set(r[key],names.size+1);
      r[key]=names.get(r[key])!;
    }
  }
  return rows;
}

export function validateRelations(raw:unknown, rows:readonly Relation[], displayOnly=false):Advice {
  // Missing buckets can only be empty if the supplied ones account for
  // every row exactly once. Never infer a relationship for a missing row.
  if (record(raw)) raw = {together:[], confirm:[], separate:[], ...raw};
  if (!exact(raw,["together","confirm","separate"])) throw bad();
  if (!Array.isArray(raw.together) || !Array.isArray(raw.confirm) || !Array.isArray(raw.separate)) throw bad();
  // Count references before keeping any group. A conflict invalidates every
  // proposal using that row, even if the first occurrence looked valid.
  const mentions=new Map<number,number>();
  for (const ids of [...raw.together,...raw.confirm,raw.separate]) {
    if (!Array.isArray(ids)) throw bad();
    for (const id of ids) {
      if (!Number.isSafeInteger(id)) throw bad();
      mentions.set(id,(mentions.get(id)??0)+1);
    }
  }
  const unique=(id:number)=>!!rows[id-1] && mentions.get(id)===1;
  function linked(sets:number[][], key:"link"|"check") {
    return sets.filter(ids=>ids.length>=2 && ids.every(unique) && rows[ids[0]-1][key] &&
      ids.every(id=>rows[id-1][key]===rows[ids[0]-1][key]));
  }
  const together=linked(raw.together,"link"), confirm=linked(raw.confirm,"check");
  const separate=raw.separate.filter(unique);
  const used=new Set([...together.flat(),...confirm.flat(),...separate]);
  if(used.size!==rows.length || together.length!==raw.together.length ||
      confirm.length!==raw.confirm.length || separate.length!==raw.separate.length) {
    if(!displayOnly || !used.size) throw bad();
    // Advisory text only. No incomplete grouping enters the decision plan.
    return {together,confirm,separate,unresolved:rows.map((_,i)=>i+1).filter(n=>!used.has(n))};
  }
  return {together,confirm,separate};
}
