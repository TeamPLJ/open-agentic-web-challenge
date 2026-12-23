import type { Service, Site } from "../../platform/common.ts";
import type { ProposalRequest, Selection } from "../../platform/public-tool.ts";
import { selectSocialTool } from "../../platform/social-agent/index.ts";
import { selectVideoTool } from "../../platform/video-agent/index.ts";
import type { ReadTrace } from "../../runtime/read/read-response.ts";
import { addEvidence, runWithdrawableRead, type WithdrawResult } from "../../runtime/read/read-withdraw.ts";
import type { startInvestigation, PublicPlan } from "../investigation/investigation.ts";
import { publicResponse } from "../investigation/public-response.ts";
import { createExecutor, type Binding, type Handoff } from "./action-binding.ts";
import { bounded, PeerError, type createPublicPeer } from "./public-peer.ts";
import type { ReadLedger } from "./read-ledger.ts";

export type Desk = Extract<ReturnType<typeof startInvestigation>, { authorize: unknown }>;
export type Access = NonNullable<ReturnType<Desk["access"]>>;
export type Peer = ReturnType<typeof createPublicPeer>;
export type Propose = (input: ProposalRequest<Service>, signal: AbortSignal) => Promise<unknown>;
export type Attempt = Readonly<{ requestId: string; attemptId: string }>;

type Dispatch = {
  desk: Desk; ledger: ReadLedger; site: Site; peer: Peer; binding: Binding; plan: PublicPlan;
  attempt: Attempt; access: Access; current: () => boolean; ready: () => boolean; sent: () => void;
  markers: readonly string[];
};

function tool(plan: PublicPlan): Selection<Service> {
  if (plan.purpose === "ACCOUNT") return { action: "lookup_profile", args: { alias: plan.alias! } };
  return { action: "get_post_public", args: { service: plan.service! as Service, postId: plan.postId! } };
}

export async function select(input: Dispatch, propose: Propose, connection: Awaited<ReturnType<Peer["connect"]>>) {
  const { plan, access, site, peer, ledger, ready } = input;
  const { agent, available, mcpUrl } = connection;
  const current = ready;
  const permitted = available.filter(name =>
    access.grant.purposes.includes(name === "lookup_profile" ? "ACCOUNT" : "PUBLIC"));
  let blocked: unknown;
  const runtime = {
    agent, mcpUrl, current, available: permitted,
    async propose(request: ProposalRequest<Service>) {
      try {
        if (!ready()) throw new PeerError("WITHDRAWN");
        ledger.internal("selection", peer.delegate, site);
        return await bounded(access.signal, ledger, signal => propose(request, signal));
      } catch (error) {
        blocked = error;
        throw error;
      }
    },
  };
  // D06 produced exactly the public fields. Internal references never enter the proposal.
  const target = { ...plan, remaining: ledger.tab.quota.remaining };
  const result = site === "SOCIAL" ? await selectSocialTool(target, runtime) : await selectVideoTool(target, runtime);
  if (blocked) throw blocked;
  return result;
}

// Store only validated D08 identities as evidence. Dropping a version or a grant
// invalidates this view too, including a previous result from another alias.
function remember(desk: Desk, ledger: ReadLedger, trace: ReadTrace, response: unknown, plan: PublicPlan) {
  const { tab } = ledger;
  const rows = desk.receiveLookup(plan, response);
  tab.results.forget(trace);
  if (!rows.length) return [];
  const pending = new Map(rows.map(row => [row.candidate, row.version]));
  const update = () => {
    tab.results.forget(trace);
    if (pending.size && !tab.withdrawn.has(trace.grant)) tab.results.add({ ...trace, body: [...pending.keys()] });
  };
  update();
  for (const row of rows) {
    const ref = row.candidate;
    addEvidence(tab, { ...trace, body: ref });
    desk.onDiscard(ref, row.version, () => {
      pending.delete(ref);
      update();
      tab.evidence = tab.evidence.filter(item => item.attemptId !== trace.attemptId || item.body !== ref);
    });
  }
  return rows;
}

export async function dispatch(input: Dispatch, choice: Selection<Service>) {
  const { desk, site, peer, ledger, current, ready, access, binding, plan, attempt } = input;
  const { context, grant } = access;
  const { caseId, origin, account, session } = context;
  const { tab } = ledger;
  const target = { caseId, source: site, ref: binding.ref,
    ...(binding.kind === "CANDIDATE" && { version: binding.version }) };
  const original = tool(plan);
  const trace: ReadTrace = { ...attempt, caseId, action: original.action, ...original.args,
    site, source: origin, grant: grant.grant, version: target.version?.toString() ?? "",
    candidateRef: binding.kind === "CANDIDATE" ? binding.ref : undefined };
  let pending: Promise<WithdrawResult> | undefined;
  let failure: unknown;

  function read({ tool, args }: Handoff) {
    if (!ready() || !peer.accepts(tool, args)) return false;
    return ledger.remote("tools/call", site, peer.delegate, () => {
      let started = false;
      pending = runWithdrawableRead({ action: tool, args, account, session, caseId, site, grantRecord: grant,
        restored: ledger.budget().restored, manifest: true, discovery: true, execute: true, bound: true,
        active: grant.active, ready: true, remaining: tab.quota.remaining }, tab, {
        current: () => (started ? current() : ready()),
        async callRemote(name, values) {
          started = true;
          input.sent();
          try {
            const body = await peer.call(name, values);
            const posts = publicResponse(plan, body);
            if (typeof posts === "string") {
              if (posts === "DENIED" || posts === "UNSUPPORTED" || posts === "EMPTY" || posts === "LOOKUP_FAILED") {
                failure = new PeerError(posts);
              } else failure = new PeerError("ERROR");
              throw failure;
            }
            return { ...trace, body };
          } catch (error) {
            failure = error;
            throw error;
          }
        },
      }, trace);
    });
  }

  const executor = createExecutor({
    permitted: grant.sites[0], read,
    port: { send() { throw new Error("Bound reads must use R08."); } },
    current: () => ({ tool: original.action, target, delegation: ready() ? "active" : "none",
      budget: tab.quota.remaining }),
  });
  const handle = executor.request({ caseId, source: site, tool: original.action, args: original.args, binding });
  const live = desk.access(site);
  const initial = binding.kind === "CLUE";
  const result = await executor.dispatch(handle, { tool: choice.action, args: choice.args,
    clue: initial ? target : undefined, clueRefs: live?.clues.map(item => item.clueRef),
    candidate: initial ? undefined : target, publicRefs: desk.plannerView(ledger.budget()).publicRefs,
    freeText: false, privateMarkers: input.markers });
  if (result.state !== "SENT" || !pending) return { state: "STOP" } as const;
  const outcome = await pending;
  // A superseded candidate cannot accept content, but the executor must
  // still classify transport errors under the original live permission.
  if (outcome.state === "FAILED") throw failure ?? new PeerError("ERROR");
  if (outcome.state !== "ACCEPTED" || !current()) {
    tab.results.forget(trace);
    return { state: "DISCARDED" } as const;
  }
  const response = tab.results.find(trace)[0]?.body;
  const rows = remember(desk, ledger, trace, response, plan);
  return rows.length ? { state: "MATCH", rows } as const : { state: "CHANGED" } as const;
}
