import type { Candidate } from "../../platform/notice/index.ts";
import { canProtect } from "../../platform/enroll/index.ts";
import type { CancelScope } from "../../runtime/read/cancel-reply.ts";
import { checkAddress } from "../address/check-address.ts";
import { isHarmType } from "../eligibility/check-eligibility.ts";
import { startInvestigation } from "../investigation/investigation.ts";
import type { caseModel } from "../chat/case-model.ts";
import type { DemoConnections } from "./demo-connections.ts";
import type { DeskNetwork } from "./desk-network.ts";
import { createPublicLookup, siteOrigin } from "./public-lookup.ts";
import type { ReadLedger } from "./read-ledger.ts";

type Input = {
  candidate: Candidate;
  scope: CancelScope;
  reason: string;
  signal: AbortSignal;
  current(): boolean;
  confirm(): Promise<boolean>;
};
export type NoticeLookup = (input: Input) => Promise<"MATCH" | "EMPTY" | "HOLD">;
type Links = Pick<DemoConnections, "sessions" | "demoView" | "disconnect" | "open" | "subscribe">;

// A login-only protection window has no MCP view. Keep it alive for the
// original registration and get a short-lived public view in a separate window.
function connect(links: Links, ledger: ReadLedger, input: Input, valid: () => boolean) {
  const { candidate: { site }, signal } = input;
  return new Promise<boolean>(resolve => {
    const unsubscribe = links.subscribe((source, state) => {
      if (source === site && state !== "waiting") finish(state === "connected");
    });
    function abort() { finish(false); }
    function finish(ok: boolean) {
      unsubscribe();
      signal.removeEventListener("abort", abort);
      resolve(ok);
    }
    signal.addEventListener("abort", abort, { once: true });
    links.open(site, "lookup", false, send => valid() &&
      ledger.remote("space", site, siteOrigin(site) + "/" + site, send));
  });
}

/** Only the explicit one-post decision enters here. Reuse the case's limits,
 * never its clues, statements, grants, photos, approvals or draft machinery. */
export function noticeLookup(network: DeskNetwork, model: ReturnType<typeof caseModel>, ledger: ReadLedger,
    primary: Links, extra: Links, ready: () => boolean, onPeerChange: () => void): NoticeLookup {
  return async input => {
    const { candidate, scope, reason, signal, current } = input;
    const { caseId, site, account, session, space } = scope;
    const origin = siteOrigin(site);
    const address = origin + "/" + candidate.service + "/" + candidate.postId;
    const clue = checkAddress(address);
    const valid = () => !signal.aborted && current() && ready() && ledger.allows(site);
    if (!valid() || candidate.state !== "CANDIDATE" || candidate.write !== false || candidate.clue !== "URL" ||
        candidate.site !== site || !("site" in clue) || clue.site !== site || clue.service !== candidate.service ||
        clue.postId !== candidate.postId || !isHarmType(reason) || !canProtect(site, reason)) return "HOLD";
    const links = primary.demoView(site) ? primary : extra;
    const person = crypto.randomUUID();
    const context = () => {
      const login = links.sessions.get(site);
      if (valid() && login?.site === site && login.origin === origin && login.account === account &&
          login.session === session && login.space === space && links.demoView(site)) return { ...login, caseId, person };
    };
    try {
      if (links === extra) {
        // Even creating a separate space spends a remote call. Recheck first
        // and again after connection, as protection may change in that window.
        if (!await input.confirm() || !valid() || !await connect(extra, ledger, input, valid)) return "HOLD";
      }
      if (!context() || !await input.confirm() || !context()) return "HOLD";
      const desk = startInvestigation({ caseId, person, subject: "SELF_ADULT", region: "US", intimate: null,
        type: reason, types: [reason], addresses: [address] }, context, network);
      if ("state" in desk) return "HOLD";
      signal.addEventListener("abort", desk.close, { once: true });
      try {
        const reads = createPublicLookup(desk, { ...model, ledger, demoView: links.demoView,
          onViewRejected: links.disconnect, onPeerChange });
        if (!reads.approve(site, origin, { lookup: true, scope: "TARGETS" })) return "HOLD";
        const reply = await reads.step(model.choose);
        if (!context()) return "HOLD";
        if (reply.state === "MATCH" && "rows" in reply && reply.rows.length === 1) {
          const [, source, service, post] = reply.rows[0].key;
          if (source === site && service === candidate.service && post === candidate.postId) return "MATCH";
        }
        return "code" in reply && reply.code === "EMPTY" ? "EMPTY" : "HOLD";
      } finally {
        signal.removeEventListener("abort", desk.close);
        desk.close();
      }
    } catch { return "HOLD"; }
    finally { if (links === extra) extra.disconnect(site); }
  };
}
