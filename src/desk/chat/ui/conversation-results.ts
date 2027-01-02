import type { Desk } from "../../executor/bound-read.ts";
import type { Site } from "../../../platform/common.ts";
import { postTitle } from "./case-progress.ts";
import { element } from "./panel.ts";
import { countScope } from "../review-turn.ts";

type Report = ReturnType<Desk["finish"]>;
type Counts = NonNullable<import("../conversation-plan.ts").StepContext["result"]>;
export type Recovery = {
  photo?: "expired" | "unavailable";
  reasons?: string[];
  registration?: AbortSignal;
  renewable?: boolean;
};
let revision = 0;
const generations = new WeakMap<AbortSignal, number>();
function generation(signal?:AbortSignal) {
  if (!signal || signal.aborted) return 0;
  if (!generations.has(signal)) generations.set(signal, ++revision);
  return generations.get(signal)!;
}
const names = { SOCIAL:"Weave", VIDEO:"Frame" } as const;
export function totals(report: Pick<Report,"coverage"|"performed"|"skipped"|"investigated"|"representativeOnly"|"unchecked">) {
  const possible = new Set(report.performed.filter(x=>x.result==="MATCH").map(x=>x.candidateRef)).size;
  const held = report.coverage.length ? report.coverage.reduce((n,c)=>n+c.held,0) :
    new Set(report.skipped.filter(x=>!["PENDING","RUNNING"].includes(x.reason)).map(x=>x.candidateRef)).size;
  const checked=report.coverage.length ? report.coverage.reduce((n,c)=>n+c.checked,0) : report.investigated;
  const known = report.coverage.reduce((n,c)=>n+c.known,0);
  const completeList = !!known && report.coverage.every(c=>!c.moreUnknown);
  const percent = completeList ? Math.min(100,Math.floor(100*checked/known)) : undefined;
  return {checked, possible, held, representativeOnly:report.representativeOnly, known, percent};
}

type Snapshot = {
  owner: Desk; report: Report; running:boolean; settled:boolean; summary:Counts; fingerprint:string;
  rows: {site:Site; target:string; version:number; result:string; matched:boolean; valid:()=>boolean}[];
  bySite:Map<Site,string>; holds:Map<Site,number>; earlierMatches:number;
  restored:{site:Site; target:string; version:number; valid:()=>boolean}[];
};
let latest: Snapshot | undefined;
export function clearResults() { latest=undefined; }
export function publishResults(owner:Desk,report:Report,running:boolean,settled:boolean,
  inspect?:(site:Site)=>{current():boolean}|undefined,
  earlier?:(site:Site)=>{checked:number; matches:number; listed?:boolean}|undefined,
  locations?:(site:Site)=>{target:string; version:number; current:()=>boolean}[],
  recovery?:ReadonlyMap<Site,Recovery>) {
  if (!owner.candidateVersions || owner.closed?.aborted) return;
  const previous=latest?.owner===owner ? latest : undefined;
  const versions = owner.candidateVersions();
  const positives = new Set(report.performed.filter(x=>x.result==="MATCH").map(x=>x.candidateRef));
  const unresolved = new Set(report.skipped.filter(x=>!["PENDING","RUNNING"].includes(x.reason)).map(x=>x.candidateRef));
  let {checked,possible,held,representativeOnly}=totals(report);
  let earlierMatches=0;
  const bySite=new Map<Site,string>();
  const sites:NonNullable<Counts["sites"]>=[];
  const permissions:number[]=[];
  const restored:Snapshot["restored"]=[];
  const holds=new Map<Site,number>();
  for (const site of ["SOCIAL","VIDEO"] as const) {
    const c=report.coverage.find(item=>item.site===site);
    const prior=earlier?.(site);
    const health=recovery?.get(site);
    permissions.push(generation(owner.access?.(site)?.signal),generation(health?.registration),Number(!!health?.renewable));
    if(prior) {
      checked+=prior.checked;
      possible+=prior.matches;
      earlierMatches+=prior.matches;
      // Fresh locations are review-only. Never put a previous comparison
      // into rows, which can qualify a site for report preparation.
      if (!running && locations && prior.matches) {
        const access=inspect?.(site);
        for (const {target,version,current} of locations(site)) {
          restored.push({site,target,version,valid:()=>!!access?.current() && current()});
        }
      }
      if(site==="VIDEO") representativeOnly=true;
    }
    if(!c?.known && prior && !prior.listed && previous?.bySite.has(site)) {
      // A lost grant drops protected rows. Retain the last public counts
      // until the new listing establishes what work remains on this site.
      const retained=previous.holds.get(site) ?? 0;
      held+=retained-(c?.held ?? 0);
      holds.set(site,retained);
      bySite.set(site,previous.bySite.get(site)!);
      sites.push({site:names[site],checked:prior.checked,held:retained,possible:prior.matches,earlier:true,reasons:["SESSION_LOST"]});
      continue;
    }
    const inventory = versions.filter(row=>row.site===site);
    const available = new Set(inventory.map(row=>row.ref));
    const matches = inventory.filter(row=>positives.has(row.ref)).length;
    const siteChecks = report.performed.filter(check=>available.has(check.candidateRef));
    const noFace = siteChecks.filter(check=>check.result==="NO_FACE").length;
    const listOnly = report.unchecked.filter(item=>item.site===site && item.reason==="LIST_ONLY").length;
    const targetCount = inventory.filter(row=>!row.listedOnly).length;
    const targetHolds = inventory.filter(row=>unresolved.has(row.ref)).length;
    // A list counts distinct locations. A targeted-only site has no list
    // denominator and contributes its verified post details separately.
    if (!c && !inventory.length && !prior && !report.unchecked.some(r=>r.site===site)) continue;
    if (!c && report.coverage.length) { checked+=targetCount; held+=targetHolds; }
    holds.set(site,c?.held ?? targetHolds);
    const pending = c?.unchecked ?? report.unchecked.filter(row=>row.site===site).length;
    const issues=new Set<string>(health?.reasons);
    if(c?.cursorRejected) issues.add("LIST_REJECTED");
    if(c?.moreUnknown) issues.add("LIST_PENDING");
    if(listOnly) issues.add("LIST_ONLY");
    if(targetHolds) issues.add("UNRESOLVED");
    if(health?.photo) issues.add(health.photo==="expired"?"PHOTO_EXPIRED":"PHOTO_UNAVAILABLE");
    sites.push({site:names[site], checked:c?.checked ?? targetCount, held:c?.held ?? targetHolds,
      possible:matches, unchecked:pending, ...(c && {known:c.known,moreUnknown:c.moreUnknown}),
      ...(prior && {earlier:true}), ...(site==="VIDEO" && representativeOnly && {representativeOnly:true}),
      ...(health?.photo && {photo:health.photo}), ...(issues.size && {reasons:[...issues]})});
    const partial = (c?.held ?? targetHolds) || pending || c?.moreUnknown;
    const outcome = matches ? matches+" possible match"+(matches===1?"":"es") :
      (c?.checked ?? targetCount) && siteChecks.some(check=>check.result==="NO_MATCH" && !check.finding?.recheck) ?
        "No matches found in the posts checked" : "0 possible matches recorded";
    bySite.set(site,names[site]+" · "+
      (prior ? prior.checked+" previously checked, "+prior.matches+" earlier possible matches. Current scope: " : "")+
      (c ? c.checked+" checked of "+c.known : targetCount+" targeted posts checked")+
      ", "+(c?.held ?? targetHolds)+" on hold, "+pending+" unchecked"+(c?.moreUnknown?" (more pages possible)":"")+
      ". "+outcome+"."+(noFace?" No face detected in "+noFace+" local checks.":"")+(listOnly?" Locations only: "+listOnly+".":"")+(partial?" Some checks remain incomplete.":""));
  }
  const found=new Map(report.performed.map(c=>[c.candidateRef,c]));
  for(const row of report.performed) if(row.result==="MATCH") found.set(row.candidateRef,row);
  const heldReasons=new Map(report.skipped.map(c=>[c.candidateRef,c.reason]));
  const rows = running ? [] : versions.map(({site,ref,target,version,listedOnly})=>{
    const check=found.get(ref);
    const signal=owner.access(site)?.signal;
    const allowed=inspect?.(site);
    const result=check?.result==="MATCH"?"Possible match · local similarity only, harm unconfirmed":
      check?.result==="NO_FACE"?"No face detected":check?.result==="NO_MATCH"?"No match":
      [listedOnly?"Location only · details not checked":"",heldReasons.get(ref)?.replaceAll("_"," ").toLowerCase()].filter(Boolean).join(" · ") || "Not evaluated";
    return {site,target,version,result,matched:check?.result==="MATCH",
      valid:()=>!!signal && (!inspect || !!allowed?.current()) && !signal.aborted && owner.access(site)?.signal===signal && owner.candidate(ref)?.version===version};
  });
  const reasons:string[]=[...new Set(report.unchecked.map(x=>x.reason))];
  if(report.skipped.some(x=>x.reason!=="PENDING" && x.reason!=="RUNNING")) reasons.push("UNRESOLVED");
  for (const item of sites) for (const reason of item.reasons ?? []) if(!reasons.includes(reason)) reasons.push(reason);
  // Only the serial revision leaves this module. The local comparison key
  // includes opaque generations and post versions, never a capability value.
  const data={checked,possible,held,representativeOnly,sites,...(reasons.length && {reasons})};
  const fingerprint=JSON.stringify([data,permissions,running,settled,versions,report.state,
    rows.map(row=>row.matched),restored.map(({site,target,version})=>[site,target,version])]);
  const summary=previous?.fingerprint===fingerprint ? previous.summary : {...data,revision:++revision};
  latest={owner,report,running,settled,summary,fingerprint,bySite,rows,holds,earlierMatches,restored};
  if(!previous) owner.closed?.addEventListener("abort",()=>{if(latest?.owner===owner)clearResults();},{once:true});
}
export function previousMatches() {return latest?.earlierMatches ?? 0;}
export function canReviewMatches() {
  return !!latest && (latest.rows.some(row=>row.matched && row.valid()) || latest.restored.some(row=>row.valid()));
}
function previousStatus() {
  if (!latest?.earlierMatches) return "";
  const n=latest.restored.filter(row=>row.valid()).length;
  return n ? "Current list confirms locations for "+n+" of "+latest.earlierMatches+
    " earlier possible matches. These are for review only." :
    "Earlier matches are counts only until the same versions appear in a newly authorized list.";
}
export function currentSummary() {return latest?.summary;}
export function progressSummary(owner:Desk) {
  return latest?.owner===owner && (latest.running || resultReady()) ? latest.summary : undefined;
}
export function resultReady() {
  return latest?.settled && !latest.running && !!(latest.report.coverage.length || latest.report.performed.length || latest.report.emptyLists.length || latest.rows.length || latest.report.unchecked.length);
}
export function matchSite(site: Site) {
  return !!latest?.rows.some(r=>r.site===site && r.matched && r.valid());
}
export function matchVersion(site:Site):string {
  return JSON.stringify(latest?.rows.filter(row=>row.site===site && row.matched && row.valid())
    .map(row=>[row.target,row.version]) ?? []);
}
function obstacles() {
  return latest?.summary.sites?.flatMap(row=>{
    const lines:string[]=[];
    if(row.photo) lines.push(row.site+" photo access "+(row.photo==="expired"?"expired.":"is unavailable."));
    if(row.reasons?.includes("LIST_REJECTED")) lines.push(row.site+" results from this list are set aside until rechecked.");
    if(row.unchecked) lines.push(row.site+" still has "+(row.moreUnknown?"at least ":"")+row.unchecked+
      " unchecked "+(row.unchecked===1?"post.":"posts."));
    return lines;
  }) ?? [];
}
export function resultHeadline(headline?:string) {
  const s=latest?.summary;
  if (!s) return "";
  return [countScope(s)+(headline ?? "Checked: "+s.checked+" · Possible matches: "+s.possible+" · On hold: "+s.held+"."),
    s.representativeOnly?"Frame covers representative images only. Video footage remains unchecked.":"",
    ...obstacles(),previousStatus(),s.possible?"A possible match does not establish harm.":"",
    s.held && canReviewMatches()?"You can review possible matches while unresolved checks stay on hold.":""].filter(Boolean).join("\n");
}
export function summaryText(headline?:string) {
  return [resultHeadline(headline),resultBreakdown()].filter(Boolean).join("\n");
}
function resultBreakdown() {
  if(!latest)return "";
  const {report,bySite}=latest;
  const lines=Array.from(bySite.values());
  const locations=report.unchecked.filter(x=>x.reason==="LIST_ONLY").length;
  const noFace=report.performed.filter(x=>x.result==="NO_FACE").length;
  const noMatch=report.performed.filter(x=>x.result==="NO_MATCH").length;
  const unknown=report.skipped.filter(x=>!["PENDING","RUNNING"].includes(x.reason)).length;
  const missing=report.unchecked.filter(x=>x.reason!=="LIST_ONLY" && x.reason!=="LIST_REJECTED")
    .map(x=>names[x.site]+" · "+x.reason.replaceAll("_"," ").toLowerCase());
  return [...lines,report.performed.length ? report.performed.length+" local checks · "+noFace+" with no face detected · "+noMatch+" with no match.":"",
    locations ? locations+(locations===1?" location":" locations")+" without verified post details.":"",
    unknown ? unknown+(unknown===1?" local check":" local checks")+" unresolved. Counts may overlap.":"",
    ...new Set(missing)].filter(Boolean).join("\n");
}

// Only the adjacent Desk reply can already contain the verified totals.
// Never edit the conversation or use a visitor's text to hide a result.
export function showBreakdown(question:HTMLElement,log:HTMLElement) {
  const details=document.createElement("details");
  details.className="result-breakdown";
  const label=document.createElement("summary");
  label.textContent="Results by site and reasons for holds";
  const body=document.createElement("p");
  body.textContent=resultBreakdown();
  details.append(label,body);
  question.after(details);
  const heading=question.textContent!.split("\n");
  const keys=(s:string)=>{
    const fields=s.split(" — ");
    const counts=fields.pop()!.replace(/\.$/,"").split(" · ").sort();
    return [...fields,...counts].join("|");
  };
  function sync(){
    const last=log.lastElementChild?.querySelector(":scope > p:last-child:not(.visitor)");
    const reply=last?.textContent?.split("\n") ?? [];
    const same=!!reply.length && keys(heading[0])===keys(reply[0]) &&
      heading.slice(1).every(line=>reply.includes(line));
    question.hidden=same;
  }
  const observer=new MutationObserver(sync);
  observer.observe(log,{subtree:true,childList:true,characterData:true});
  sync();
  return ()=>{observer.disconnect();question.hidden=false;details.remove();};
}

// The investigation panel keeps its own photo-check meter. In chat, count
// posts on a labelled ruler until the list has an actual denominator.
export function updateConversationMeter(local: HTMLElement, step?:string) {
  let track=local.querySelector<HTMLElement>(".post-track");
  const visible=step==="progress" && !element("#photo-checks").querySelector('[data-phase="reading"]') &&
    !!element("#site-access").querySelector(".working");
  if(!visible) {
    track?.remove();
    local.querySelector(".checked-count")?.remove();
    return;
  }
  if (!track) {
    track=document.createElement("div");
    track.className="post-track";
    track.setAttribute("aria-hidden","true");
    const fill=document.createElement("span");
    fill.className="post-fill";
    const scale=document.createElement("div");
    scale.className="post-scale";
    for (const tick of ["0","50","100","150","200+"]) {
      const label=document.createElement("span");
      label.textContent=tick;
      scale.append(label);
    }
    track.append(fill,scale);
    const count=document.createElement("p");
    count.className="checked-count";
    element("#local-choices").before(track,count);
  }
  const data=latest?.running ? totals(latest.report) : undefined;
  const checked=data?.checked ?? 0;
  const known=data?.percent!==undefined;
  const fraction=known ? checked/data.known : checked/200;
  track.querySelector<HTMLElement>(".post-fill")!.style.transform="scaleX("+Math.min(1,fraction)+")";
  track.querySelector<HTMLElement>(".post-scale")!.hidden=known;
  local.querySelector<HTMLElement>(".checked-count")!.textContent=data ?
    checked+" posts checked · "+latest!.report.performed.length+" local checks"+
    (known?" · "+data.percent+"% of listed posts checked":" · Total still unknown") : "Waiting for the first posts…";
}

export function showConversationResults(local:HTMLElement) {
  const container=document.createElement("section");
  container.id="conversation-results";
  container.tabIndex=0;
  container.hidden=true;
  local.append(container);
  let current:"matches"|"all"|undefined;
  let back:HTMLButtonElement|undefined;
  let review:readonly (readonly [string,()=>unknown])[]|undefined;
  let requested:Counts|undefined;
  let last:Snapshot|undefined;
  let position=0;
  let pageOffset=0;
  container.addEventListener("keydown",event=>{
    if(event.key!=="Escape" || !current || container.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  });
  function close() {
    current=undefined;review=undefined;requested=undefined;
    container.replaceChildren();container.hidden=true;
    if(back?.isConnected && back.checkVisibility()) back.focus({preventScroll:true});
    else element("#chat-message").focus({preventScroll:true});
    window.scrollTo(0,pageOffset);
    back=undefined;
  }
  function rememberPosition(){
    // A permission notice can shrink the list and clamp scrollTop.
    // Keep the offset at a clamped bottom, but respect a new scroll up.
    if (!last || container.hidden || !container.clientHeight) return;
    const bottom=container.scrollHeight-container.clientHeight;
    if (position>bottom && container.scrollTop>=bottom-1) return;
    position=container.scrollTop;
  }
  function draw(){
    if(!current || !latest)return;
    last=latest;
    const title=document.createElement("h3");
    title.textContent=current==="matches"?"Possible matches":"Investigation details";
    const dismiss=document.createElement("button");dismiss.type="button";
    dismiss.textContent="Back to conversation";dismiss.onclick=close;
    container.replaceChildren(title,dismiss);
    const say=(text:string)=>{const row=document.createElement("p");row.textContent=text;container.append(row);};
    if(current==="matches" && requested===latest.summary) for(const [label,action] of review ?? []) {
      const start=document.createElement("button");start.type="button";start.textContent=label;
      start.onclick=()=>{if(start.isConnected && requested===latest?.summary){close();action();}};
      container.append(start);
    }
    const count=latest.rows.filter(row=>(current==="all" || row.matched) && row.valid()).length+
      latest.restored.filter(row=>row.valid()).length;
    if (count) say(count+" "+(count===1?"entry":"entries")+" below. Scroll inside this panel or use the arrow keys to see the full list.");
    for(const line of obstacles()) say(line);
    for (const [site,line] of latest.bySite) {
      say(line);
      if(!latest.owner.publicScope(site)) say("Reconnect "+names[site]+" to review protected details. Your last counts are shown above.");
    }
    if(latest.earlierMatches) say(previousStatus());
    for (const row of latest.restored) if (row.valid())
      say(postTitle(row.target,row.site)+" · v"+row.version+" — Earlier possible match · location only, no new comparison.");
    for (const row of latest.rows) {
      if ((current==="matches" && !row.matched) || !row.valid()) continue;
      say(postTitle(row.target,row.site)+" · v"+row.version+" — "+row.result);
    }
    if(current==="all") {
      const detail=element("#checks");
      for(const row of Array.from(detail.querySelectorAll(":scope > p"))) if(row.textContent) say(row.textContent);
    }
    container.hidden=false;
    container.scrollTop=position;
  }
  return {show(kind:"matches"|"all",origin:HTMLButtonElement,actions?:readonly (readonly [string,()=>unknown])[]){
    if (!latest || !resultReady() || (kind==="matches" && !canReviewMatches())) return;
    if (!current) pageOffset=window.scrollY;
    review=actions;requested=latest.summary;
    current=kind;back=origin;position=0;last=undefined;draw();container.querySelector("button")?.focus();
  },open:()=>!!current,
  refresh(step:string|undefined, live:boolean) {
    const hidden=container.hidden;
    if(current) rememberPosition();
    if(!live){container.hidden=true;container.replaceChildren();last=undefined;return;}
    if(current && last!==latest) {
      if (latest)draw(); else close();
    }
    if(current) container.hidden=!latest || !(step==="matches" || step?.startsWith("connect-") ||
      (latest.earlierMatches && step?.startsWith("face-photos")));
    if(current && hidden && !container.hidden) container.scrollTop=position;
  },
  reset(){current=undefined;last=undefined;back=undefined;position=0;container.hidden=true;container.replaceChildren();}};
}
