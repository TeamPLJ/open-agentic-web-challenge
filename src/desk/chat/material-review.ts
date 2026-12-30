import { exact } from "../../platform/common.ts";
import type { draftBook } from "../drafting/book.ts";

type Snapshot = ReturnType<ReturnType<typeof draftBook>["review"]>;
type Member = {ref:string;version:number};
export type Relation = Readonly<{service:string;link:number;check:number}>;
export type Advice = Readonly<{together:number[][];confirm:number[][];separate:number[]}>;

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

export function validateRelations(raw:unknown, rows:readonly Relation[]):Advice {
  if (!exact(raw,["together","confirm","separate"])) throw bad();
  const used=new Set<number>();
  function index(n:unknown) {
    if(typeof n!=="number" || !Number.isSafeInteger(n) || !rows[n-1] || used.has(n)) throw bad();
    used.add(n);
    return n;
  }
  function read(value:unknown, key:"link"|"check") {
    if(!Array.isArray(value))throw bad();
    return value.map(set=>{
      if(!Array.isArray(set)||set.length<2)throw bad();
      const ids=set.map(index);
      const label=rows[ids[0]-1][key];
      if(!label || ids.some(n=>rows[n-1][key]!==label))throw bad();
      return ids;
    });
  }
  const together=read(raw.together,"link"), confirm=read(raw.confirm,"check");
  if(!Array.isArray(raw.separate))throw bad();
  const separate=raw.separate.map(index);
  if(used.size!==rows.length)throw bad();
  return {together,confirm,separate};
}
