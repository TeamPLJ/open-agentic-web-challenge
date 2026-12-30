import { exact, versioned } from "../../platform/common.ts";
import { standalone } from "../../site-config.ts";
import { compatible } from "../../platform/web/write-version.mjs";
import type { StatusLogin } from "../restore/status-channel.ts";
import { report, requestNumber } from "../../platform/draft/index.ts";

// Retain the per-request ports and approval gates of readPreview, reportChannel
// and statusChannel. The token belongs only to this connection, never to a
// preview, stored receipt, public lookup or model request.
export function casePeer(login:StatusLogin, token:string, current:()=>boolean, expired:()=>void) {
  const life=new AbortController();
  const closed=()=>life.signal.aborted || !current() || Date.now()>=login.expires;
  function post(op:string, body:unknown, signal?:AbortSignal) {
    return fetch(login.origin+"/case-report/"+op,{
      method:"POST", credentials:"omit", cache:"no-store", redirect:"error", referrerPolicy:"no-referrer",
      headers:{"Content-Type":"application/json","X-Case-Link":token},body:JSON.stringify(body),
      signal,keepalive:op==="close"
    });
  }
  function revoke() {
    if (life.signal.aborted) return;
    life.abort();
    void post("close",{}).catch(()=>{});
  }
  function postMessage(raw:unknown,origin:string,ports:MessagePort[]) {
    const x=compatible(raw,!standalone);
    if (closed() || origin!==login.origin || ports.length!==1 || x?.site!==login.site ||
        typeof x.id!=="string" || !/^[a-f0-9-]{36}$/.test(x.id)) throw Error("Invalid connection");
    const [port]=ports;
    const {id,site}=x;
    const stop=new AbortController();
    const signal=AbortSignal.any([stop.signal,life.signal]);
    const alive=()=>!closed() && !signal.aborted;
    function close() {
      stop.abort();
      life.signal.removeEventListener("abort",close);
      port.close();
    }
    function fail() {
      if (!signal.aborted) port.postMessage({id,type:"expired"});
      close();
    }
    life.signal.addEventListener("abort",close,{once:true});
    port.onmessageerror=close;
    port.addEventListener("close",close,{once:true});
    async function call(op:string,body:unknown) {
      if (!alive()) throw Error();
      const response=await post(op,body,AbortSignal.any([signal,AbortSignal.timeout(5000)]));
      if (response.status===403 && alive()) expired();
      if (!alive() || response.status!==200) throw Error();
      const result:unknown=await response.json();
      if (!alive()) throw Error();
      return result;
    }
    const {account,session,space}=login;
    const target={service:x.service,postId:x.postId,version:x.version};
    const preview=x.type==="report-preview";
    const status=x.type==="report-status";
    if (!preview && (x.account!==account || x.session!==session)) return fail();
    let stage="waiting";
    let number:string|undefined;
    async function receive(data:unknown) {
      if (!alive() || data==="close") return close();
      const previous=stage;
      stage="busy";
      if (previous==="issue" && exact(data,["id","type"]) && data.id===id && data.type==="issue") {
        const ticket=await call("number",target);
        if (!exact(ticket,["requestId","expiresAt"]) || !requestNumber(ticket.requestId)) return fail();
        number=ticket.requestId;
        stage="issued";
        return port.postMessage({id,type:"number",value:ticket});
      }
      if ((previous==="issued" || previous==="status") && exact(data,["id","requestId"]) &&
          data.id===id && requestNumber(data.requestId)) {
        const query={requestId:data.requestId};
        if (previous==="status") {
          port.postMessage({id,type:"status",value:await call("status",query)});
          return close();
        }
        if (data.requestId!==number || await call("ready",query)!==true) return fail();
        stage="ready";
        return port.postMessage({id,type:"ready",value:true});
      }
      if (previous==="ready" && exact(data,["id","body"]) && data.id===id && report(data.body) &&
          data.body.requestId===number && data.body.postId===target.postId) {
        port.postMessage({id,type:"result",value:await call("send",data.body)});
        return close();
      }
      fail();
    }
    port.onmessage=event=>void receive(event.data).catch(fail);
    if (status && x.restored===false && exact(x,["id","type","site","restored","account","session"])) {
      stage="status";
      return port.postMessage({id,type:"ready"});
    }
    if (!versioned(target,site)) return fail();
    const keys=["type","id","site","service","postId","version"];
    if (preview && exact(x,keys)) {
      void call("preview",target).then(value=>{
        if (!exact(value,["previewRef"])) return fail();
        port.postMessage({id,type:"preview",site,...target,account,session,space,previewRef:value.previewRef});
      }).catch(fail);
    } else if (x.type==="report-number" && exact(x,[...keys,"account","session"])) {
      stage="issue";
      port.postMessage({id,type:"prepared",value:true});
    } else fail();
  }
  return {get closed(){return closed();},postMessage,revoke};
}
