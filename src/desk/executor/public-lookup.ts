import { exact, validSite, type Service, type Site } from "../../platform/common.ts";
import { pageLimit, pageRequest, pageTool, type PageRequest } from "../../platform/public-page.ts";
import { checkBeforeSend } from "../../runtime/read/read-check.ts";
import { filterPage, filterLookupRequest } from "../profile-filter/filter-lookup-request.ts";
import { receivePhoto, type ScopeReader } from "./receive-photo.ts";
import { scopePattern } from "../../platform/compare/contracts.ts";
import type { Selection } from "../../platform/public-tool.ts";
import { nextAction, type LookupFailure } from "../../runtime/engine/next-action.ts";
import type { BudgetBlocked } from "../../runtime/engine/check-budget.ts";
import { withdrawGrant } from "../../runtime/read/read-withdraw.ts";
import { ALLOWED } from "../address/check-address.ts";
import { isHarmType, isPlainRecord } from "../eligibility/check-eligibility.ts";
import type { Consent, ListRestart, PublicPlan } from "../investigation/investigation.ts";
import { replanAfterFailure } from "../replan/replan-after-failure.ts";
import type { Binding } from "./action-binding.ts";
import { dispatch, select, type Attempt, type Desk, type Peer, type Propose } from "./bound-read.ts";
import { bounded, createPublicPeer, PeerError, validDemoView, type DemoViewReader } from "./public-peer.ts";
import { Blocked, createReadLedger, localLimits, type Extension, type Limits, type ReadLedger } from "./read-ledger.ts";

type Channel = {
  listing?: boolean; pageSize?: number; uncertain?: boolean;
  site: Site; grant: string; signal: AbortSignal; peer: Peer;
  latest: Map<string, Job>; tried: Set<string>; blocked?: "DENIED" | "RATE_LIMIT" | "MODEL_CHANGE"; message?: string;
};
type Status = "NEW" | "ACTIVE" | "PAUSED" | "CLOSED" | "ERROR" | LookupFailure | "MATCH" | "CHANGED";
type Job = {
  channel: Channel; handle: Attempt; binding: Binding; answer: Record<string, unknown>; key: string;
  reason: "FIRST" | "RECHECK" | "RETRY"; status: Status; sent: boolean; plan?: PublicPlan;
  choice?: Selection<Service>; limit?: BudgetBlocked["limit"]; prior?: Job; receivedVersion?: number;
};
type Event = { site: Site; tool: "lookup_profile" | "get_post_public"; requestId: string; attemptId: string; reason: Job["reason"]; outcome: Status };
type Offer = { change: Extension; site: Site; next: string; completed: string[]; remainingWork: number };
type Pause = Readonly<{ sites: readonly Site[] }>;
export type ReadOutcome = { status: "MATCH" | "CHANGED" | "EMPTY"; count: number };
type Options = {
  review?: (outcome: ReadOutcome, signal: AbortSignal) => Promise<void>;
  propose: Propose; config?: Limits; ledger?: ReadLedger; privateMarkers?: readonly string[];
  photoScope?: ScopeReader;
  demoView?: DemoViewReader;
  onViewRejected?: (site: Site) => void;
  /** A peer's public file named a model setting. The owner of the settings passes it to R04. */
  onPeerChange?: () => void;
};
const stop = { state: "STOP" } as const;
const held = { state: "HOLD" } as const;
const confirmed = (value: unknown): value is LookupFailure =>
  value === "EMPTY" || value === "UNSUPPORTED" || value === "LOOKUP_FAILED" || value === "DENIED";

function blockedMessage(reason: BudgetBlocked) {
  if (reason.state === "CYCLE") return "This path returns to an active agent.";
  if (reason.state === "INVALID" || !reason.limit) return "The execution limits are invalid.";
  return {
    agent: "Too few agent calls remain to finish another lookup.",
    remote: "Too few remote calls remain for setup and a lookup.",
    seconds: "The investigation time limit has been reached.",
    depth: "This step exceeds the delegation depth limit.",
    parallel: "Waiting for an active lookup to finish.",
  }[reason.limit];
}

export function siteOrigin(site: Site) {
  const entry = ALLOWED.find(value => value.site === site);
  return entry ? entry.origin : "";
}

function keyFor(clue: { alias?: string; service?: string; postId?: string }) {
  return JSON.stringify(clue.alias === undefined ? ["PUBLIC", clue.service, clue.postId] : ["ACCOUNT", clue.alias]);
}

/** Only view() and a single model answer cross the planner boundary. Consent,
 * trusted failure confirmation, settings and continuation belong to the tab. */
export function createPublicLookup(desk: Desk, options: Options) {
  const ledger = options.ledger ?? createReadLedger(options.config ?? localLimits());
  const channels = new Map<Site, Channel>();
  const jobs = new Map<Attempt, Job>();
  const events: Event[] = [];
  let planning: AbortController | undefined;
  let reviewing = false;
  let reviewUnavailable = false;
  let tabId: string | undefined;
  const markers = [...(options.privateMarkers ?? [])];
  let offer: { item: Offer; channel: Channel; job?: Job } | undefined;
  let paused: Pause | undefined;
  let changing = false;
  let hardLimit = false;
  let concluding = false;
  let closed = false;

  async function connect(channel: Channel) {
    const { site, peer } = channel;
    const connection = await peer.connect();
    const access = live(channel);
    if (!access) throw new PeerError("WITHDRAWN");
    if (desk.network && !desk.network.accepts(site, access.context.origin, peer.delegate, connection.agent.name, connection.mcpUrl)) {
      throw new PeerError("ERROR");
    }
    return connection;
  }

  function live(channel: Channel) {
    if (closed || channel.signal.aborted || channels.get(channel.site) !== channel) return;
    const access = desk.access(channel.site);
    if (!access?.grant.active || access.grant.grant !== channel.grant || access.signal !== channel.signal) return;
    // A still-live login cannot extend the separate, pinned public view.
    // Withdraw only this delegation. The abort handler also replaces any
    // pause handle, leaving the other sites paused until the next click.
    if (!channel.peer.authorizedView()) {
      withdraw(channel.site);
      return;
    }
    return access;
  }
  function refreshAccess() {
    for (const channel of channels.values()) live(channel);
  }
  function unresolved() {
    if ([...channels.values()].some(c => c.uncertain && live(c))) return true;
    return [...jobs.values()].some(job => job.status === "ERROR" && live(job.channel));
  }
  function permitted(channel: Channel) {
    return !paused && !concluding && photoAllowed(channel);
  }

  // A pause stops new dispatches. Finish accounting for an in-flight reply
  // under its original grant, never replay a possibly spent cursor or ticket.
  function pauseLookup() {
    if (closed || hardLimit || paused || unresolved()) return;
    const sites = [...channels.values()].filter(channel => live(channel)).map(channel => channel.site);
    if (!sites.length) return;
    paused = Object.freeze({ sites: Object.freeze(sites) });
    offer = undefined;
    planning?.abort();
    return paused;
  }

  function resumePaused(item: Pause) {
    if (!item || paused !== item || closed || hardLimit || unresolved() ||
        planning || ledger.budget().projected.parallel > 0) return false;
    for (const site of item.sites) {
      const channel = channels.get(site);
      if (!channel || !live(channel)) return false;
    }
    if (paused !== item) return false;
    paused = undefined;
    return true;
  }

  function listRestart(site: Site) {
    const channel = channels.get(site);
    if (!channel || !permitted(channel) || channel.listing || ledger.budget().projected.parallel ||
        ledger.obstacle(channel.peer.delegate, 1, 0)) return;
    return desk.listRestart(site);
  }

  function restartList(item: ListRestart, consent: Consent) {
    if (!item || listRestart(item.site) !== item || !desk.restartList(item, consent)) return false;
    channels.get(item.site)!.message = undefined;
    offer = undefined;
    return true;
  }

  // A single peer setup may have several waiters. Report its attempted
  // settings change once, no matter which approved lookup started setup.
  function modelChange(channel: Channel, error: unknown) {
    if (!(error instanceof PeerError) || error.code !== "MODEL_CHANGE") return false;
    if (channel.blocked !== "MODEL_CHANGE") {
      channel.blocked = "MODEL_CHANGE";
      channel.message = error.message;
      options.onPeerChange?.();
    }
    return true;
  }

  function withdraw(site: Site) {
    desk.withdraw(site);
  }

  function approve(site: Site, origin: string, consent: Consent, occupied?: (target: string) => boolean) {
    if (closed || hardLimit || !validSite(site)) return false;
    if (consent?.lookup !== true || origin !== siteOrigin(site) || (consent.scope === "LIST" && consent.explore !== true)) {
      withdraw(site);
      return false;
    }
    const existing = channels.get(site);
    if (existing && live(existing)?.scope === consent.scope) return true;
    if (paused) return false;
    // A rejected new delegation must not reopen a finished plan or consume
    // an outstanding allowance decision belonging to another site.
    if (options.demoView && !validDemoView(options.demoView(site), site, origin)) return false;
    desk.authorize(site, consent, occupied);
    const access = desk.access(site);
    if (!access || access.context.origin !== origin) return false;
    if (tabId && access.context.tab !== tabId) {
      withdraw(site);
      return false;
    }
    const { signal } = access;
    const grant = access.grant.grant;
    const peer = createPublicPeer(site, origin, signal, ledger, () => !!live(channel), () => permitted(channel),
      options.demoView, options.onViewRejected);
    const channel: Channel = { site, grant, signal, peer, latest: new Map(), tried: new Set() };
    if (!peer.authorizedView() || signal.aborted) {
      peer.discard(false);
      withdraw(site);
      return false;
    }
    tabId = access.context.tab;
    if (!ledger.allows(site)) {
      channel.blocked = "RATE_LIMIT";
      channel.message = "This site has limited requests. Try again later.";
    }
    channels.set(site, channel);
    concluding = false;
    signal.addEventListener("abort", () => {
      channels.delete(site);
      if (!channels.size) reviewUnavailable = false;
      if (paused) {
        // A stale Resume button must not apply to a different set of grants.
        const sites = paused.sites.filter(key => key !== site);
        paused = sites.length ? Object.freeze({ sites: Object.freeze(sites) }) : undefined;
      }
      planning?.abort();
      peer.discard(changing);
      void withdrawGrant(ledger.tab, grant, {});
      for (const [attempt, job] of jobs) if (job.channel === channel) jobs.delete(attempt);
      channel.latest.clear();
      channel.tried.clear();
      offer = undefined;
    }, { once: true });
    offer = undefined;
    return !!live(channel);
  }

  /** Ends every delegation this tab's lookups and on-device checks hold (D16). */
  function changeSettings() {
    changing = true;
    paused = undefined;
    planning?.abort();
    offer = undefined;
    try {
      desk.revoke("COPY");
      desk.revoke("FACE_PAST");
      for (const site of channels.keys()) withdraw(site);
    } finally { changing = false; }
  }

  function current(job: Job) {
    const { channel, binding } = job;
    const access = live(channel);
    if (!access || jobs.get(job.handle) !== job || channel.latest.get(job.key) !== job) return false;
    if (job.plan && !desk.valid(job.plan)) return false;
    if (binding.kind === "CANDIDATE") {
      const row = desk.candidate(binding.ref);
      return row?.version === binding.version && row.key[1] === channel.site &&
        keyFor({ service: row.key[2], postId: row.key[3] }) === job.key;
    }
    return access.clues.some(item => item.clueRef === binding.ref && keyFor(item) === job.key);
  }

  function pendingPages() {
    return [...channels.values()].filter(channel => {
      const { site, peer } = channel;
      return permitted(channel) && !channel.listing && desk.pageState(site) === "PENDING" &&
          peer.supports(pageTool) && !ledger.obstacle(peer.delegate, peer.callsToResult(), 0);
    });
  }

  // The executor owns the page size and cursor. No planner input can enter this request.
  async function list(site: Site, limit?: number) {
    const channel = channels.get(site);
    const size = limit === undefined ? channel?.pageSize ?? pageLimit : limit;
    if (!channel || channel.listing || !permitted(channel) || desk.pageState(site) !== "PENDING" ||
        !pageRequest({ cursor: null, limit: size }) || (channel.pageSize && channel.pageSize !== size)) return stop;
    const { peer, signal } = channel;
    let page: PageRequest | undefined;
    let dispatched = false;
    channel.listing = true;
    channel.pageSize = size;
    try {
      return await ledger.run(signal, async () => {
        if (!permitted(channel) || desk.pageState(site) !== "PENDING") return stop;
        await connect(channel);
        const access = live(channel);
        if (!access || !permitted(channel) || access.scope !== "LIST") return stop;
        if (!peer.supports(pageTool)) throw new PeerError("UNSUPPORTED");
        const { context, grant } = access;
        page = desk.nextPage(site, size, ledger.preview("list", site, peer.delegate));
        if (!page) return stop;
        const original = page;
        const current = () => permitted(channel) && desk.pageCurrent(site, original);
        const args = filterPage(site, context.site, original, { ...original }, markers);
        if (!args || !peer.accepts(pageTool, args) ||
            !checkBeforeSend({ ...context, action: pageTool, args, remaining: ledger.tab.quota.remaining,
              restored: ledger.budget().restored, manifest: true, discovery: true, execute: true,
              active: grant.active, bound: current(), ready: true, grantRecord: grant,
              page: { original, scope: access.scope, grant: channel.grant, current } })) {
          desk.receivePage(site, original, undefined);
          return stop;
        }
        let sent!: ReturnType<Peer["call"]>;
        if (!ledger.remote("list", site, peer.delegate, () => {
          dispatched = true;
          sent = peer.call(pageTool, args);
        })) {
          desk.receivePage(site, original, undefined);
          return stop;
        }
        const reply = await sent;
        if (!live(channel)) return stop;
        const valid = !concluding && photoAllowed(channel) && desk.pageCurrent(site, original);
        if (valid && exact(reply, ["code"]) &&
            (reply.code === "LOOKUP_FAILED" || reply.code === "DENIED" || reply.code === "UNSUPPORTED")) {
          throw new PeerError(reply.code);
        }
        const rows = desk.receivePage(site, original, valid ? reply : undefined);
        if (rows === "UNKNOWN") throw new PeerError("ERROR");
        if (!rows) {
          if (live(channel)) channel.message = "Could not confirm the full public page. Some posts remain unchecked.";
          return held;
        }
        return { state: "MATCH", rows } as const;
      });
    } catch (error) {
      if (modelChange(channel, error)) return stop;
      if (!live(channel)) return stop;
      if (paused && !dispatched && error instanceof PeerError && error.code === "WITHDRAWN") {
        if (page) desk.releasePage(site, page);
        return held;
      }
      if (error instanceof Blocked && !dispatched) {
        if (page) desk.releasePage(site, page);
        return error.reason;
      }
      // Replan after ledger.run releases the active slot, never during WAIT.
      const code = error instanceof PeerError ? error.code : undefined;
      if (code === "SITE_DENIED" || code === "UNSUPPORTED" || code === "DENIED" || code === "LOOKUP_FAILED") {
        if (code === "SITE_DENIED") channel.blocked = "DENIED";
        desk.holdPage(site, page, code === "SITE_DENIED" ? "DENIED" : code);
        channel.message = "The public list could not be checked. Some posts remain unchecked.";
        return progress().state === "REPLAN" ? { state: "REPLAN" } as const : held;
      }
      if (page && code === "PAGE_REJECTED") {
        if (desk.rejectCursor(site, page)) {
          channel.message = "The page expired or the catalog changed. Checking again from the first page requires fresh permission.";
        } else {
          desk.receivePage(site, page, undefined);
          channel.message = "The site declined the first page. Its posts remain unchecked.";
        }
        return progress().state === "REPLAN" ? { state: "REPLAN" } as const : held;
      }
      if (page) desk.receivePage(site, page, undefined);
      channel.message = "The public page could not be confirmed. Some posts remain unchecked.";
      if (error instanceof PeerError && error.code === "RATE_LIMIT") {
        channel.blocked = "RATE_LIMIT";
        ledger.limit(site);
        return { state: "RATE_LIMIT" } as const;
      }
      channel.uncertain = true;
      return held;
    } finally {
      channel.listing = false;
    }
  }

  function routes() {
    return desk.plannerView(ledger.budget()).clues.flatMap(item => {
      const channel = channels.get(item.site);
      if (!channel || !permitted(channel)) return [];
      if (!channel.peer.supports(item.clue === "ACCOUNT" ? "lookup_profile" : "get_post_public")) return [];
      const clue = live(channel)?.clues.find(c => c.clueRef === item.clueRef);
      if (!clue) return [];
      const key = keyFor(clue);
      if (channel.latest.has(key) || channel.tried.has(key)) return [];
      const tried = [...channels.values()].filter(other => other.tried.has(key)).map(other => other.site);
      return [{ item, channel, tried, key }];
    });
  }

  function view(available = routes()) {
    refreshAccess();
    const base = desk.plannerView(ledger.budget());
    const history = [...jobs.values()].filter(job => job.sent || confirmed(job.status))
      .map(job => ({ site: job.channel.site, ref: job.binding.ref, status: job.status, sent: job.sent }));
    const candidates = base.publicRefs.flatMap(candidateRef => {
      const row = desk.candidate(candidateRef);
      return row ? [{ candidateRef, site: row.key[1] }] : [];
    });
    return { ...base, candidates, clues: available.map(({ item, tried }) => ({ ...item, tried })), history,
      remaining: ledger.tab.quota.remaining };
  }

  function possible(answer: unknown, snapshot?: ReturnType<Desk["plannerView"]>) {
    if (!isPlainRecord(answer) || !validSite(answer.site) || !isHarmType(answer.type)) return;
    const { site, type } = answer;
    const channel = channels.get(site);
    if (!channel || !permitted(channel)) return;
    const data = snapshot ?? desk.plannerView(ledger.budget());
    if (!data.types.includes(type)) return;
    if (exact(answer, ["site", "type", "candidateRef"]) && typeof answer.candidateRef === "string") {
      if (!channel.peer.supports("get_post_public")) return;
      const ref = answer.candidateRef;
      const row = desk.candidate(ref);
      if (!row || row.key[1] !== site || !data.publicRefs.includes(ref)) return;
      const key = keyFor({ service: row.key[2], postId: row.key[3] });
      const prior = channel.latest.get(key);
      if (prior) {
        const superseded = prior.binding.kind === "CANDIDATE" &&
          (prior.receivedVersion ?? prior.binding.version) < row.version;
        if (prior.status === "ACTIVE" || ((prior.status === "NEW" || prior.status === "PAUSED") && current(prior)) ||
            (!superseded && (prior.status !== "MATCH" || prior.binding.kind === "CANDIDATE"))) return;
      }
      const binding: Binding = { kind: "CANDIDATE", ref, version: row.version };
      return { channel, key, binding, prior };
    }
    if (!exact(answer, ["site", "type", "clue", "clueRef"])) return;
    const available = routes();
    const route = available.find(({ item }) => item.site === site && item.clueRef === answer.clueRef &&
      item.clue === answer.clue);
    if (!route) return;
    const last = [...jobs.values()].reverse().find(job => confirmed(job.status));
    if (last && ledger.tab.quota.remaining > 0) {
      const result = replanAfterFailure({ code: last.status, selected: site, tried: route.tried,
        allowed: available.filter(item => item.key === route.key).map(item => item.channel.site),
        remaining: ledger.tab.quota.remaining });
      if (result.state !== "REPLAN" || result.site !== site) return;
    }
    const binding: Binding = { kind: "CLUE", ref: route.item.clueRef };
    return { channel, key: route.key, binding };
  }

  function issue(answer: Record<string, unknown>, selected: { channel: Channel; key: string; binding: Binding; prior?: Job },
    reason: Job["reason"]) {
    const { channel, key, binding, prior } = selected;
    const handle = Object.freeze({ requestId: prior?.handle.requestId ?? crypto.randomUUID(), attemptId: crypto.randomUUID() });
    const job: Job = { channel, key, binding, handle, answer: { ...answer }, status: "NEW", reason, sent: false, prior };
    channel.latest.set(key, job);
    jobs.set(handle, job);
    offer = undefined;
    return handle;
  }

  function request(answer: unknown) {
    const selection = possible(answer);
    if (selection) return issue(answer as Record<string, unknown>, selection,
      selection.binding.kind === "CANDIDATE" ? "RECHECK" : "FIRST");
  }

  /** Explicitly authorized retry of a confirmed failed lookup only. */
  function retry(handle: Attempt) {
    const prior = jobs.get(handle);
    if (!prior || prior.status !== "LOOKUP_FAILED" || prior.reason === "RETRY" || !prior.sent ||
        !current(prior) || !permitted(prior.channel)) return;
    return issue(prior.answer, { ...prior, prior }, "RETRY");
  }

  // Unlike retry, this needs a verified change in the tab. A model cannot
  // manufacture a refresh simply by resubmitting a successful clue.
  function recheck(handle: Attempt) {
    const prior = jobs.get(handle);
    if (!prior || prior.binding.kind !== "CLUE" || prior.reason === "RECHECK" ||
        !["MATCH", "CHANGED"].includes(prior.status) || !current(prior) || !permitted(prior.channel) ||
        !desk.changedClue(prior.channel.site, prior.binding.ref)) return;
    return issue(prior.answer, { ...prior, prior }, "RECHECK");
  }

  function status(job: Job, state: Status) {
    job.status = state;
    const event = events.find(item => item.attemptId === job.handle.attemptId);
    if (event) event.outcome = state;
  }

  function failure(job: Job, code: LookupFailure) {
    if (job.plan) desk.failed(job.plan, code);
    job.plan = undefined;
    status(job, code);
    const result = nextAction({ start: "Intake", agent: "Planner", instructions: desk.network?.plannerInstructions ?? "Choose another confirmed clue",
      browser: true, budgetAllowed: true, message: "", ready: true, toolCode: code, allowed: [] });
    const alternatives = routes().filter(route => replanAfterFailure({ code, allowed: [route.item.site],
      tried: route.tried, remaining: ledger.tab.quota.remaining, selected: route.item.site }).state === "REPLAN");
    if ("state" in result && result.state === "REPLAN" && alternatives.length) return { state: "REPLAN", code } as const;
    return { state: continuation() ? "CONTINUE" : "END_CLUE", code } as const;
  }

  /** The trusted transport owner must first establish that the ambiguous
   * attempt was a failed read. The planner has no access to this operation. */
  function confirmFailure(handle: Attempt, cause: "LOOKUP_FAILED") {
    const job = jobs.get(handle);
    if (cause !== "LOOKUP_FAILED" || !job || job.status !== "ERROR" || !job.sent || !live(job.channel)) return stop;
    if (!job.channel.blocked && ![...jobs.values()].some(other => other !== job &&
        other.channel === job.channel && other.status === "ERROR")) job.channel.message = undefined;
    return failure(job, cause);
  }

  function refuse(job: Job) {
    status(job, "CLOSED");
    if (!job.sent && job.channel.latest.get(job.key) === job) {
      if (job.prior) job.channel.latest.set(job.key, job.prior);
      else job.channel.latest.delete(job.key);
    }
    jobs.delete(job.handle);
    return stop;
  }

  function pause(job: Job, reason: BudgetBlocked) {
    const addition = ledger.extension(reason.limit);
    if (reason.state === "OVER_BUDGET" && addition) {
      status(job, "PAUSED");
      job.limit = reason.limit;
    } else {
      status(job, "CLOSED");
      job.channel.message = blockedMessage(reason);
    }
    return reason;
  }

  function project(job: Job) {
    const { peer, site } = job.channel;
    return ledger.preview(peer.next(), site, peer.delegate);
  }

  async function execute(job: Job) {
    const { channel, binding, handle } = job;
    const { site, peer } = channel;
    const access = live(channel);
    if (!access || !current(job) || !permitted(channel)) return refuse(job);
    const projection = project(job);
    if (!job.plan) {
      const plan = desk.plan(job.answer, projection, job.reason === "RETRY" ? "CONFIRMED_FAILURE" : undefined);
      if (!("purpose" in plan)) return refuse(job);
      job.plan = plan;
    }
    const bound = {
      desk, ledger, site, peer, access, binding, attempt: handle, plan: job.plan, markers,
      current: () => current(job) && job.status === "ACTIVE",
      ready: () => current(job) && job.status === "ACTIVE" && permitted(channel),
      sent() {
        job.sent = true;
        channel.tried.add(job.key);
        events.push({ site, ...handle, reason: job.reason, outcome: "ACTIVE",
          tool: job.plan?.purpose === "ACCOUNT" ? "lookup_profile" : "get_post_public" });
      },
    };
    if (!job.choice) {
      const connection = await connect(channel);
      if (!bound.ready()) return refuse(job);
      const name = job.plan.purpose === "ACCOUNT" ? "lookup_profile" : "get_post_public";
      if (!connection.available.includes(name)) return failure(job, "UNSUPPORTED");
      project(job);
      let chosen;
      try { chosen = await select(bound, options.propose, connection); }
      catch (error) {
        if (error instanceof Blocked || error instanceof PeerError || !bound.ready()) throw error;
        // A failed provider selection has no ambiguous MCP outcome. Remove only
        // the unsent proposal, leaving accepted evidence and other sites usable.
        refuse(job);
        return { ...held, plannerFailed: true } as const;
      }
      if (!bound.ready()) return refuse(job);
      if ("code" in chosen) {
        if (chosen.code === "OVER_BUDGET") return pause(job, { state: "OVER_BUDGET", limit: "remote" });
        if (chosen.code === "UNSUPPORTED") return failure(job, chosen.code);
        return refuse(job);
      }
      job.choice = chosen;
    }
    const result = await dispatch(bound, job.choice);
    if (!job.sent) {
      if (current(job) && permitted(channel)) project(job);
      return refuse(job);
    }
    job.plan = undefined;
    // Count the revision returned by this follow-up as already consumed.
    // Only an independent newer observation can make the location eligible again.
    if (binding.kind === "CANDIDATE" && result.state === "MATCH") {
      job.receivedVersion = result.rows.find(row => row.candidate === binding.ref)?.version;
    }
    status(job, result.state === "MATCH" || result.state === "CHANGED" ? result.state : "CLOSED");
    return result;
  }

  function failed(job: Job, error: unknown) {
    const { channel } = job;
    // The try was made, whatever became of this job meanwhile.
    if (modelChange(channel, error)) return refuse(job);
    // 429, a site refusal and an unknown transport outcome belong to a
    // live channel, even if the post version changed in another response.
    const transport = job.sent && !(error instanceof Blocked) &&
      !(error instanceof PeerError && (confirmed(error.code) || error.code === "WITHDRAWN"));
    if (!current(job) && (!transport || !live(channel))) {
      status(job, "CLOSED");
      return job.sent ? { state: "DISCARDED" } as const : refuse(job);
    }
    if (error instanceof Blocked) return pause(job, error.reason);
    if (error instanceof PeerError && confirmed(error.code)) return failure(job, error.code);
    if (error instanceof PeerError && error.code === "WITHDRAWN") return refuse(job);
    if (!channel.blocked || (error instanceof PeerError && error.code === "RATE_LIMIT")) {
      channel.message = error instanceof PeerError ? error.message : "Could not verify this lookup. Further calls are on hold.";
    }
    if (error instanceof PeerError && (error.code === "RATE_LIMIT" || error.code === "SITE_DENIED")) {
      if (error.code === "SITE_DENIED") {
        channel.blocked ??= "DENIED";
        return failure(job, "DENIED");
      }
      channel.blocked = "RATE_LIMIT";
      ledger.limit(channel.site);
      status(job, "CLOSED");
      return { state: "RATE_LIMIT" } as const;
    }
    status(job, "ERROR");
    return held;
  }

  // Review only individual reads. R08 removes discarded revisions and grants
  // from evidence, while multiple clues may still point to the same candidate.
  // Neither local comparisons nor public-list discoveries enter this summary.
  async function reviewResults(review: NonNullable<Options["review"]>) {
    if (reviewing || paused || hardLimit || unresolved() || routes().length) return;
    refreshAccess();
    const batch = [...jobs.values()];
    if (batch.some(job => ["ACTIVE", "NEW", "PAUSED"].includes(job.status))) return;
    const outcomes = batch.filter(job => job.sent &&
      (job.status === "MATCH" || job.status === "CHANGED" || job.status === "EMPTY"));
    if (!outcomes.length) return;
    const sources = [...new Set(outcomes.map(job => job.channel))];
    const grants = AbortSignal.any(sources.map(source => source.signal));
    reviewing = true;
    try {
      await ledger.run(grants, () => {
        // Leave at least half the remaining runtime for local checks and submission.
        const ms = Math.min(15_000, Math.floor(ledger.remainingMs() / 2));
        if (!ms) throw new PeerError("WITHDRAWN");
        return bounded(AbortSignal.any([grants, AbortSignal.timeout(ms)]), ledger, signal => {
          if (paused || hardLimit || sources.some(source => !live(source))) throw new PeerError("WITHDRAWN");
          const attempts = new Set(outcomes.map(job => job.handle.attemptId));
          const refs = new Set<string>();
          for (const { attemptId, body, grant, site } of ledger.tab.evidence) {
            if (attemptId && attempts.has(attemptId) && typeof body === "string" &&
                sources.some(source => source.site === site && source.grant === grant)) refs.add(body);
          }
          const status = refs.size ? "MATCH" : outcomes.some(job => job.status !== "EMPTY") ? "CHANGED" : "EMPTY";
          ledger.internal("planning");
          return review({ status, count: refs.size }, signal);
        }, false);
      });
      reviewUnavailable = false;
    } catch {
      // Review is advisory. Preserve the actual lookup response and any remaining work.
      if (!grants.aborted && !paused) reviewUnavailable = true;
    } finally {
      reviewing = false;
    }
  }

  async function run(handle: Attempt | undefined) {
    const job = handle && jobs.get(handle);
    if (paused || !job || job.status !== "NEW") return stop;
    if (!current(job) || !permitted(job.channel)) return refuse(job);
    status(job, "ACTIVE");
    try {
      // Classify the response before releasing the slot. In particular a
      // queued setup must see a preceding 429 or unknown outcome.
      const reply = await ledger.run(job.channel.signal, async () => {
        try { return await execute(job); }
        catch (error) { return failed(job, error); }
      });
      if (options.review && job.sent && live(job.channel) &&
          (reply.state === "MATCH" || reply.state === "CHANGED" || reply.state === "END_CLUE")) {
        await reviewResults(options.review);
        if (!live(job.channel)) return held;
      }
      return reply.state === "END_CLUE" && continuation() ? { state: "CONTINUE", code: reply.code } as const : reply;
    } catch (error) {
      return failed(job, error);
    }
  }

  function unfinished() {
    // An unplanned route needs R05 and the peer selector. A queued job
    // already has its plan and may also have paid for the selection.
    const blocked = new Map<Channel, BudgetBlocked>();
    function feasible(channel: Channel, agents: number) {
      const { peer } = channel;
      const problem = ledger.obstacle(peer.delegate, peer.callsToResult(), agents);
      if (problem) blocked.set(channel, problem);
      return !problem;
    }
    const pending = [...jobs.values()].filter(job => {
      if (!(job.status === "PAUSED" || job.status === "NEW") || !current(job) || !permitted(job.channel)) return false;
      const { peer } = job.channel;
      return peer.supports(job.answer.clue === "ACCOUNT" ? "lookup_profile" : "get_post_public") &&
        feasible(job.channel, job.choice ? 0 : 1);
    });
    const clues = routes().filter(({ channel }) => feasible(channel, 2));
    // An approved impersonation investigation needs the current account and
    // bio even without a photo. Use the same bound candidate path as R05.
    const listed = desk.identityLookups();
    const snapshot = listed.length ? desk.plannerView(ledger.budget()) : undefined;
    const details = listed.flatMap(answer => {
      const selected = possible(answer, snapshot);
      if (!selected || !feasible(selected.channel, 1)) return [];
      return [{ answer, channel: selected.channel }];
    });
    for (const { channel } of [...pending, ...clues, ...details]) blocked.delete(channel);
    return { pending, clues, details, blocked };
  }

  function photoAllowed(channel: Channel) {
    return !!live(channel) && ledger.allows(channel.site) && !channel.blocked && !hardLimit && !unresolved();
  }

  type Check = ReturnType<Desk["progress"]>["skipped"][number];
  function photoStatus(check: Check) {
    if ((check.reason !== "PENDING" && check.reason !== "BUDGET") || !check.next) return;
    const row = desk.candidate(check.candidateRef);
    const channel = row && channels.get(row.key[1] as Site);
    if (!channel || !photoAllowed(channel) || !channel.peer.supports("get_post_public")) return;
    const calls = check.next === "photo permission" ? 3 : check.next === "photo" ? 2 : 1;
    const access = live(channel);
    let scope;
    try { scope = options.photoScope?.(channel.site); } catch { /* no verified photo scope */ }
    const active = access && scope && scope.site === channel.site && scope.grant === channel.grant &&
      scope.origin === access.context.origin && scope.session === access.context.session &&
      scope.space === access.context.space && scope.expiresAt > Date.now() && scopePattern.test(scope.scope);
    const warning = !active ? "Photo permission is unavailable." : ledger.obstacle(channel.peer.delegate, calls, 0)
      ? "The remaining budget cannot cover the image check." : undefined;
    return { channel, check, next: check.next, warning };
  }

  function pendingPhoto() {
    if (paused) return;
    for (const check of desk.progress(ledger.budget()).skipped) {
      const status = photoStatus(check);
      if (status && !status.warning) return status;
    }
  }

  function continuation(): Offer | undefined {
    if (closed || hardLimit || paused || unresolved() || ledger.budget().projected.parallel > 0) return;
    const { pending, clues, details } = unfinished();
    const outstanding = desk.progress(ledger.budget()).skipped.filter(check =>
      check.reason === "PENDING" || check.reason === "BUDGET");
    const checks = outstanding.filter(check => !check.next);
    const picture = pendingPhoto();
    const pages = pendingPages();
    const page = !picture && !pending.length && !clues.length && pages[0];
    const detail = !picture && !pending.length && !clues.length && !page ? details[0] : undefined;
    const local = checks.length && !ledger.obstacle(undefined, 0, concluding ? 0 : 1)
      ? desk.candidate(checks[0].candidateRef) : undefined;
    const localChoice = local && !pending.length && !clues.length && !page && !picture && !detail;
    const job = picture ? undefined : pending[0];
    const channel = picture?.channel ?? job?.channel ?? clues[0]?.channel ?? (page || undefined) ??
      detail?.channel ?? (local && channels.get(local.key[1] as Site));
    if (!channel) return;
    const next = picture?.next ?? (localChoice ? "on-device check" : page && page.peer.next() === "tools/call" ? "list" : channel.peer.next());
    const projection = localChoice ? ledger.project(undefined, false, !concluding) : ledger.project(channel.peer.delegate, true);
    const decision = ledger.judge(projection);
    if (concluding && "allowed" in decision) return;
    const limit = "allowed" in decision ? job?.limit ?? (job?.choice || page || picture ? undefined : "agent") : decision.limit;
    if (!job && !picture && local && !localChoice && limit === "remote" && checks.some(check => check.reason === "PENDING") &&
        "allowed" in ledger.judge(ledger.project(undefined, false, true))) return;
    const change = ledger.extension(limit);
    if (!change || !(localChoice ? live(channel) : picture ? photoAllowed(channel) : permitted(channel))) return;
    // Each pending photo includes its own post refresh. Do not count that
    // refresh twice if the same post also needs account details.
    const refreshing = new Set(outstanding.filter(c => c.next).map(c => c.candidateRef));
    const remainingWork = pending.length + clues.length + pages.length + outstanding.length +
      details.filter(d => !refreshing.has(d.answer.candidateRef)).length;
    if (offer?.channel === channel && offer.job === job && offer.item.next === next &&
        offer.item.change.cap === change.cap && offer.item.change.limit === change.limit &&
        offer.item.change.used === change.used && offer.item.remainingWork === remainingWork) return offer.item;
    const item = Object.freeze({ change: Object.freeze(change), site: channel.site, next,
      completed: channel.peer.completed(), remainingWork });
    offer = { item, channel, job };
    return item;
  }

  async function resume(item: Offer) {
    if (!item || item !== continuation() || !offer) return stop;
    const { job, channel } = offer;
    offer = undefined;
    if (!(item.next === "on-device check" ? live(channel) :
        ["photo", "verify post", "photo permission"].includes(item.next) ? photoAllowed(channel) : permitted(channel)) ||
        (job && !current(job)) || !ledger.extend(item.change)) return stop;
    for (const queued of jobs.values()) {
      if (queued.status !== "PAUSED" || queued.limit !== item.change.limit) continue;
      queued.limit = undefined;
      queued.status = "NEW";
    }
    if (concluding) return completeChecks();
    if (!job || job.status !== "NEW") return { state: "REPLAN" } as const;
    return plannedRun(job.handle);
  }

  function progress() {
    refreshAccess();
    const report = desk.progress(ledger.budget());
    if (paused && !unresolved()) return { ...report, state: "PAUSED" };
    if (ledger.budget().projected.parallel > 0) return { ...report, state: "WAIT" };
    if (hardLimit || unresolved()) return { ...report, state: "HOLD" };
    if (continuation()) return { ...report, state: "CONTINUE" };
    if (pendingPhoto()) return { ...report, state: "REPLAN" };
    if (concluding) {
      if (report.skipped.some(item => !item.next && item.reason === "PENDING")) {
        return { ...report, state: "REPLAN" };
      }
      const missing = report.unchecked.length || report.skipped.length || !report.investigated ||
        report.performed.some(item => item.finding?.recheck);
      return { ...report, state: missing ? "HOLD" : "CHECKED" };
    }
    const page = pendingPages()[0];
    if (page && "allowed" in ledger.judge(ledger.project(page.peer.delegate, true))) return { ...report, state: "REPLAN" };
    const { pending, clues, details } = unfinished();
    if (pending.length || clues.length || details.length) {
      const source = pending[0]?.channel ?? clues[0]?.channel ?? details[0].channel;
      const next = ledger.judge(ledger.project(source.peer.delegate, true));
      if ("allowed" in next && (pending[0]?.choice || "allowed" in ledger.judge(ledger.project(undefined, false, true)))) {
        return { ...report, state: "REPLAN" };
      }
    }
    const local = report.skipped.some(check => check.reason === "RUNNING" ||
      (!check.next && check.reason === "PENDING" && !ledger.obstacle(undefined, 0, 1)));
    const unavailable = [...channels.values()].some(channel => channel.blocked);
    if (!local && (unavailable || report.state === "CONTINUE" || report.state === "REPLAN")) {
      return { ...report, state: "HOLD" };
    }
    return report;
  }

  function finish(choice?: "STOP" | "VIEW") {
    const report = progress();
    if (choice === "VIEW") return { ...report, state: "HOLD" };
    if (choice === "STOP" || report.state === "CHECKED" || report.state === "HOLD") {
      closed = true;
      planning?.abort();
      desk.close();
      return { ...report, state: choice === "STOP" ? "STOPPED" : report.state };
    }
    return report;
  }

  function report() {
    const warnings = [...channels.values()].flatMap(channel => live(channel) && channel.message
      ? [{ site: channel.site, message: channel.message }] : []);
    if (!closed && !ledger.budget().projected.parallel) {
      // Scope and budget are transient. Never persist them over a cursor
      // warning, and never leave a stale warning after consent is restored.
      for (const check of desk.progress(ledger.budget()).skipped) {
        const status = photoStatus(check);
        if (status?.warning && !warnings.some(w => w.site === status.channel.site))
          warnings.push({ site: status.channel.site, message: status.warning });
      }
      for (const [channel, reason] of unfinished().blocked) {
        if (!warnings.some(w => w.site === channel.site)) warnings.push({ site: channel.site, message: blockedMessage(reason) });
      }
    }
    return { ...ledger.report(), warnings, hardLimit, reviewUnavailable, attempts: structuredClone(events),
      evidence: ledger.tab.evidence.length };
  }

  // A proposed end concerns discovery only. Finish the mandatory, currently
  // executable B01 checks, leave every other gap visible and keep evidence
  // revocable until the user closes the case. Never ask R05 to repeat itself.
  async function completeChecks() {
    const { skipped } = desk.progress(ledger.budget());
    for (const check of skipped) {
      if (paused || !concluding || closed || hardLimit || unresolved()) break;
      if (check.reason !== "PENDING") continue;
      if (check.next) {
        const status = photoStatus(check);
        if (!status || status.warning) continue;
      }
      await match({ kind: check.kind, candidateRef: check.candidateRef });
    }
    return { ...progress(), finishProposed: true } as const;
  }

  function afterLoss() {
    return !closed && !hardLimit && !unresolved() && progress().state === "REPLAN"
      ? { state: "REPLAN" } as const : stop;
  }

  async function plannedRun(handle?: Attempt) {
    const signal = handle && jobs.get(handle)?.channel.signal;
    const reply = await run(handle);
    return signal?.aborted ? afterLoss() : reply;
  }

  async function plannedPage(channel: Channel) {
    const reply = await list(channel.site);
    // Wait for the list slot to be released before projecting the next site.
    if (channel.signal.aborted) return afterLoss();
    if (reply.state === "HOLD" && desk.pageState(channel.site) !== "PENDING" &&
        progress().state === "REPLAN") return { state: "REPLAN" } as const;
    return reply;
  }

  // One R05 proposal at a time. A resumed job already has a choice and never pays
  // for a second planner call. Only this redacted view is passed to the planner.
  async function step(choose?: (context: ReturnType<typeof view>, signal: AbortSignal) => Promise<unknown>) {
    if (closed || hardLimit || paused || planning || unresolved()) return held;
    if (concluding) {
      const report = progress();
      return report.state === "REPLAN" ? completeChecks() : report;
    }
    if (continuation()) return { state: "CONTINUE" } as const;
    if (ledger.budget().projected.parallel > 0) return { state: "WAIT" } as const;
    const picture = pendingPhoto();
    if (picture) {
      const { kind, candidateRef } = picture.check;
      await match({ kind, candidateRef });
      return { state: "REPLAN" } as const;
    }
    if (!choose) {
      // Without provider consent only follow the executor's own page cursor or photo queue.
      const page = pendingPages()[0];
      return page ? plannedPage(page) : stop;
    }
    const queued = unfinished().pending.find(job => job.status === "NEW");
    if (queued) return plannedRun(queued.handle);
    const report = progress();
    if (report.state !== "REPLAN") return report;
    const page = pendingPages()[0];
    const { clues, details } = unfinished();
    if (!clues.length && !report.skipped.some(item => item.reason === "PENDING" && !item.next)) {
      if (page) return plannedPage(page);
      if (details.length) return plannedRun(request(details[0].answer));
    }
    const action = new AbortController();
    planning = action;
    // Pin the actual R05 allowlist before handing out the mutable, redacted
    // view. D08 can keep the same reference after a version change.
    const offeredClues = new Set<string>();
    const pendingChecks = new Set<string>();
    const versions = new Map<string, number>();
    let remoteAvailable = false;
    let answer: unknown;
    try {
      answer = await ledger.run(action.signal, async () => {
        action.signal.throwIfAborted();
        // With no remote call left, only an internal check or a proposed
        // finish is selectable. Keep D08 references for the local checks.
        remoteAvailable = ledger.tab.quota.remaining > 0;
        const context = view(remoteAvailable ? unfinished().clues : []);
        if (!remoteAvailable) context.candidates = [];
        for (const clue of context.clues) offeredClues.add(clue.clueRef);
        for (const check of context.checks) {
          if (check.status === "PENDING") pendingChecks.add(JSON.stringify([check.kind, check.candidateRef]));
        }
        for (const ref of context.publicRefs) {
          const row = desk.candidate(ref);
          if (row) versions.set(ref, row.version);
        }
        ledger.internal("planning");
        return structuredClone(await bounded(action.signal, ledger, signal => choose(context, signal)));
      });
    } catch (error) {
      if (action.signal.aborted) return afterLoss();
      return error instanceof Blocked ? error.reason : { ...held, plannerFailed: true } as const;
    } finally {
      planning = undefined;
    }
    if (action.signal.aborted) return afterLoss();
    if (closed || !isPlainRecord(answer)) return stop;
    if ("clueRef" in answer && (typeof answer.clueRef !== "string" || !offeredClues.has(answer.clueRef))) return stop;
    if ("candidateRef" in answer) {
      const ref = answer.candidateRef;
      if (typeof ref !== "string" || !versions.has(ref) || desk.candidate(ref)?.version !== versions.get(ref)) return stop;
    }
    if (exact(answer, ["finish"]) && answer.finish === true) {
      const latest = progress();
      if (latest.state === "WAIT" || unresolved() ||
          (!latest.investigated && ![...jobs.values()].some(job => confirmed(job.status)))) {
        return { ...latest, finishProposed: true } as const;
      }
      concluding = true;
      offer = undefined;
      return completeChecks();
    }
    if (exact(answer, ["kind", "candidateRef"])) {
      if ((answer.kind !== "COPY" && answer.kind !== "FACE_PAST") ||
          !pendingChecks.has(JSON.stringify([answer.kind, answer.candidateRef])) ||
          !desk.progress(ledger.budget()).skipped.some(check => check.reason === "PENDING" &&
            check.kind === answer.kind && check.candidateRef === answer.candidateRef)) return stop;
      const done = await match(answer);
      return done ? { state: "CHECKED_LOCAL" } as const : held;
    }
    return remoteAvailable ? plannedRun(request(answer)) : stop;
  }

  async function match(proposal: unknown) {
    if (closed || paused || hardLimit) return;
    try {
      return await ledger.run(new AbortController().signal, async () => {
        if (closed || paused || hardLimit) return;
        ledger.internal("local");
        return desk.match(proposal, ledger.budget(), async task => {
          const site = task.row.key[1] as Site;
          const channel = channels.get(site);
          const access = channel && live(channel);
          if (!channel || !access || !options.photoScope || !photoAllowed(channel)) {
            return { finding: { code: "HOLD", recheck: false }, same: false };
          }
          try {
            return await receivePhoto({ site, desk, access, scope: options.photoScope, peer: channel.peer, ledger,
              markers, permitted: () => photoAllowed(channel), paused: () => !!paused }, task);
          } catch (error) {
            if (!modelChange(channel, error) && live(channel) && error instanceof PeerError) {
              if (error.code === "RATE_LIMIT") {
                ledger.limit(site);
                channel.blocked = "RATE_LIMIT";
                channel.message = "This site has limited requests. Further image checks are on hold.";
              } else if (error.code === "ERROR") {
                channel.uncertain = true;
                channel.message = "Could not verify the image request or post refresh. Further calls are on hold.";
              } else channel.message = "The site declined this image check.";
            }
            return { finding: { code: "ERROR", recheck: false }, same: false };
          }
        });
      });
    } catch { return; }
  }

  // B04 rechecks only a missing P05 length, never a location supplied by the model.
  async function refreshVideo(ref: string, stop: AbortSignal) {
    const channel = channels.get("VIDEO");
    const row = desk.candidate(ref);
    if (!row || !channel || row.key[1] !== "VIDEO" || row.key[2] !== "VIDEO") return false;
    const { peer, site } = channel;
    const args = { service: "VIDEO", postId: row.key[3] };
    const action = "get_post_public";
    const signal = AbortSignal.any([stop, channel.signal]);
    let dispatched = false;
    try {
      return await ledger.run(signal, async () => {
        const access = live(channel);
        if (paused || !access || !photoAllowed(channel) || desk.candidate(ref)?.version !== row.version ||
            !peer.accepts(action, args) || signal.aborted) return false;
        const checked = filterLookupRequest({ network: site, permitted: site, action, args,
          fields: ["service", "postId"], privateMarkers: markers, freeText: false }, { port: { send() {} } });
        const { caseId, account, session } = access.context;
        if ("state" in checked || !checkBeforeSend({ caseId, account, session, site, action, args, active: true,
            ready: true, bound: true, discovery: true, execute: true, manifest: true, grantRecord: access.grant,
            remaining: ledger.tab.quota.remaining, restored: ledger.budget().restored })) return false;
        let pending!: ReturnType<Peer["call"]>;
        if (!ledger.remote("verify post", site, peer.delegate, () => {
          dispatched = true;
          pending = peer.call(action, args);
        })) return false;
        const result = await pending;
        if (signal.aborted || !photoAllowed(channel)) return false;
        const confirmed = desk.confirmPublication(row, result);
        if (confirmed === "UNKNOWN") throw new PeerError("ERROR");
        return confirmed;
      });
    } catch (error) {
      if (!live(channel) || !dispatched || signal.aborted) return false;
      if (error instanceof PeerError && error.code === "RATE_LIMIT") {
        ledger.limit(site);
        channel.blocked = "RATE_LIMIT";
        channel.message = "This site has limited requests. Try again later.";
      } else if (error instanceof PeerError && error.code === "SITE_DENIED") {
        channel.blocked = "DENIED";
        channel.message = "The site declined the video refresh.";
      } else {
        channel.uncertain = true;
        channel.message = "Could not verify the video refresh. Further calls are on hold.";
      }
      return false;
    }
  }

  async function reportContext<T>(site: Site, signal: AbortSignal, read: (stop: AbortSignal, lifetime: AbortSignal) => Promise<T>) {
    const channel = channels.get(site);
    if (paused || !channel || !photoAllowed(channel)) return;
    const lifetime = AbortSignal.any([signal, channel.signal]);
    return ledger.run(lifetime, () => bounded(lifetime, ledger, async stop => {
      if (paused || !photoAllowed(channel) || stop.aborted) return;
      let pending!: Promise<T>;
      if (!ledger.remote("report context", site, channel.peer.delegate, () => { pending = read(stop, lifetime); })) return;
      const result = await pending;
      if (!stop.aborted && live(channel)) return result;
    }));
  }

  return { refreshVideo, reportContext, approve, withdraw, changeSettings, view: () => view(), request, run, retry, recheck, confirmFailure, report, step, list,
    // Public pagination uses an executor-owned cursor and needs no model proposal.
    nextList: () => pendingPages()[0]?.site,
    hasPhotoCheck: () => !!pendingPhoto(),
    reopenTarget(site: Site, target: string) {
      if (!closed && desk.reopenTarget(site, target)) concluding = false;
    },
    continuation, resume, progress, finish,
    // Hold the checkpoint internally while the outcome is uncertain. After
    // revoking that site the user must still resume any remaining grants.
    pause: pauseLookup, paused: () => { refreshAccess(); return unresolved() ? undefined : paused; },
    resumePaused, listRestart, restartList,
    stopWorkers: () => {
      hardLimit = true;
      paused = undefined;
      ledger.limit("SOCIAL");
      ledger.limit("VIDEO");
      offer = undefined;
      planning?.abort();
    }, match };
}
