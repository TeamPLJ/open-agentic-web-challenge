import type { Site } from "../../../platform/common.ts";
import { createDemoConnections, type DemoConnections } from "../../executor/demo-connections.ts";

// Separate protection operations and older sites without a case link
// still use a same-account window. Never recreate a lookup grant here.
export function reportWindow(links:DemoConnections, changed:()=>void) {
  let reports:DemoConnections|undefined;
  const owners = new Map<Site,ReturnType<typeof links.sessions.get>>();
  function sessionMatches(site:Site) {
    const expected=owners.get(site);
    const actual=reports?.sessions.get(site);
    return !!expected && links.sessions.get(site)===expected && !!actual &&
      actual.site===site && expected.session===actual.session && expected.space===actual.space &&
      expected.account===actual.account && expected.origin===actual.origin;
  }
  function peer(site:Site) {
    return links.siteWindow(site) ?? (sessionMatches(site) ? reports!.siteWindow(site) : null);
  }
  function open(site:Site) {
    const owner=links.sessions.get(site);
    if(!owner || !links.demoView(site) || peer(site) || reports?.state(site)==="waiting")return;
    if(!reports) {
      reports=createDemoConnections();
      reports.subscribe((key,state)=>{
        if(state==="connected" && !sessionMatches(key))reports?.disconnect(key);
        queueMicrotask(changed);
      });
    }
    owners.set(site,owner);
    reports.open(site,"login");
  }
  function reset(site?:Site) {
    if(site){owners.delete(site);reports?.disconnect(site);}
    else{owners.clear();reports?.reset();}
  }
  return {peer,open,reset,waiting:(site:Site)=>reports?.state(site)==="waiting"};
}
