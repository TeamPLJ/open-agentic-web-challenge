import { showAllowance, siteResume } from "./allowance-controls.ts";
import { connectionControl } from "./connection-control.ts";
import { readReceipt, type Entry } from "../../card/entry.ts";
import { updateCard } from "../../card/update-card.ts";
import type { Site } from "../../../platform/common.ts";
import { settleDirectRejection, settleStatusReply } from "../../../runtime/recover/settle-status-reply.ts";
import type { CancelScope, CancelViewer } from "../../../runtime/read/cancel-reply.ts";
import type { StatusReply } from "../../../runtime/recover/types.ts";
import type { WriteOutcome } from "../../../runtime/outcome/judge-write-outcome.ts";
import { siteOrigin } from "../../executor/public-lookup.ts";
import type { purposeUsage } from "../../executor/purpose-usage.ts";
import type { LoginMap } from "../../restore/status-channel.ts";
import { protectionStatus, selectedRegistration } from "../../restore/protection-status.ts";
import { cancelFlow } from "../../write/cancel-flow.ts";
import { protectionPort } from "../../write/protection-channel.ts";
import type { ResetSignal } from "../../write/send-write.ts";
import type { NoticeLookup } from "../../executor/notice-lookup.ts";
import { noticePanel } from "./notice-panel.ts";
import type { Runtime } from "./lookup-panel.ts";

const names = { SOCIAL: "Weave", VIDEO: "Frame" };
// A well-formed receipt is not enough. The cancellation resolver also checks
// the viewer, registration, original protection and the local attempt.
export function cancellationReceipt(history: ReturnType<typeof settleStatusReply>["history"], reply: StatusReply) {
  if (history !== "PENDING" && history !== "DECLINED" && history !== "RESOLVED") return;
  if (history === reply.code) return readReceipt(reply);
}
export function cancellationWait(history: ReturnType<typeof settleStatusReply>["history"]) {
  return history === "PENDING" ? "Cancellation pending. Do not resend." : "Result unconfirmed. Do not resend.";
}
type Rejection = { sequence: number; viewer: CancelViewer } & ({ outcome: WriteOutcome } | { reply: StatusReply });
function note(text: string) {
  const item = document.createElement("p");
  item.textContent = text;
  return item;
}
function button(label: string, click: () => void) {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = label;
  el.onclick = () => { if (el.isConnected && !el.disabled) click(); };
  return el;
}

export function protectionPanel(root: HTMLElement, caseId: string, sessions: LoginMap, usage: ReturnType<typeof purposeUsage>,
    resetSignal: () => ResetSignal, runtime?: Runtime, summary?: import("./live-case.ts").LiveCase, lookup?: NoticeLookup,
    recipient?: () => string | undefined) {
  summary?.track(usage);
  const peer = runtime?.drafts?.siteWindow;
  const status = protectionStatus(usage);
  const alerts = document.createElement("div");
  const notices = noticePanel(alerts, status, summary, lookup, recipient);
  let selection: AbortController | undefined;
  let selectedSite: Site | undefined;
  let reserve: ReturnType<typeof protectionPort>["reserve"] | undefined;
  let sequence = 0;
  const flow = cancelFlow({ usage, resetSignal, remaining: 12, restored: false,
    changed(row) {
      drawLimits();
      if (!summary || !row.space || !row.version) return;
      const { site, target, account } = row.attempt;
      if (site !== "SOCIAL" && site !== "VIDEO") return;
      const card = row.result && updateCard({ caseId, accountVerified: true, attempts: [row.attempt],
        sites: [site], entries: [], waiting: [], ...row.result.outcome });
      const entry = card && "entries" in card ? card.entries[0] : undefined;
      summary.book.observe(row, entry && { entry });
      summary.book.protection({ caseId, account, site, space: row.space }, {
        site, registration: target, requestId: row.protectionRequestId, receiptId: row.protectionReceiptId,
        version: row.version, state: entry?.code === "RESOLVED" ? "CANCELLED" : "PENDING" });
      summary.refresh();
    },
    reserve: (...args) => reserve?.(...args) ?? Promise.resolve(undefined) });
  const limits = document.createElement("div");
  function drawLimits() {
    limits.replaceChildren();
    if (!selectedSite) {
      for (const site of ["SOCIAL", "VIDEO"] as const) siteResume(limits, usage.sites, site, drawLimits);
      return;
    }
    const site = selectedSite;
    if (!usage.sites.allows(site)) return siteResume(limits, usage.sites, site, drawLimits);
    const active = () => selectedSite === site && usage.sites.allows(site);
    showAllowance(limits, "Status checks", usage.checks, drawLimits, active);
    showAllowance(limits, "Cancellation requests", flow.allowance, drawLimits, active);
  }
  drawLimits();
  const unsubscribeStatus = usage.onStatusChange(drawLimits);
  const unsubscribeSites = usage.sites.subscribe(drawLimits);
  const area = document.createElement("article");
  area.setAttribute("aria-live", "polite");
  const show = (message: string, ...controls: HTMLElement[]) => area.replaceChildren(note(message), ...controls);
  function reset() {
    notices.reset();
    clearSelection();
  }
  function clearSelection() {
    selection?.abort();
    selection = undefined;
    selectedSite = undefined;
    drawLimits();
    reserve = undefined;
    flow.withdraw();
    show("Select a registration again. Previous permissions have ended.");
  }
  async function select(site: Site) {
    clearSelection();
    notices.prune();
    const target = peer?.(site);
    const login = sessions.get(site);
    const origin = siteOrigin(site);
    if (!peer || !target || !("focus" in target) || target.closed || !login || login.origin !== origin || login.site !== site ||
        !Number.isSafeInteger(login.expires) || Date.now() >= login.expires) {
      const open = runtime?.openPeer;
      return show("Sign in to the demo site as a viewer. Choose the site again after connecting.",
        ...(open ? [button("Open " + names[site], () => open(site, origin))] : []));
    }
    const saved = { ...login };
    const { account, session, space } = saved;
    const resetAtStart = resetSignal();
    selectedSite = site;
    drawLimits();
    selection = new AbortController();
    const { signal } = selection;
    const liveLogin = () => {
      const live = sessions.get(site);
      return !resetAtStart.fired() && peer(site) === target && !target.closed && !!live &&
        live.account === account && live.session === session && live.space === space && live.tab === saved.tab &&
        live.site === site && live.origin === origin && live.expires === saved.expires && Date.now() < saved.expires;
    };
    const current = () => !signal.aborted && liveLogin();
    // A failed selection never withdraws other live registrations. The
    // session-wide reset listener above the panel owns full revocation.
    function expire() {
      if (signal.aborted) return;
      notices.prune();
      clearSelection();
    }
    const timer = setTimeout(expire, Math.min(2147483647, saved.expires - Date.now()));
    signal.addEventListener("abort", () => clearTimeout(timer), {once:true});
    void resetAtStart.once.then(expire);
    const port = protectionPort(peer, saved, site);
    reserve = port.reserve;
    show("Choose one registration in the " + names[site] + " window. Your list stays there.");
    target.focus();
    const choice = await port.read({ kind: "choose" }, signal).catch(() => undefined);
    const selected = selectedRegistration(choice, saved, site, caseId);
    if (!current()) return expire();
    if (!selected) return show("No registration shared. Nothing sent.");
    const { reason } = selected;
    const scope: CancelScope = selected.scope;
    const { registration, protectionRequestId, protectionReceiptId } = scope;
    if (summary && !summary.bind(site)) return show("Return to the original account and demo space.");
    function coverage(state: "PENDING" | "INACTIVE" | "ACTIVE", version: number) {
      summary?.book.protection(scope, { site, registration, requestId: protectionRequestId,
        receiptId: protectionReceiptId, state, version });
      summary?.refresh();
    }
    const title = names[site] + " · Account " + account + " · Registration " + registration + " · Protection request " + protectionRequestId;
    const requestTitle = () => title + (scope.cancelRequestId ? " · Cancellation request " + scope.cancelRequestId : "");
    const attempt = () => flow.attempts().find(e => e.attempt.requestId === scope.cancelRequestId &&
      e.attempt.account === account && e.attempt.site === site && e.attempt.target === registration &&
      e.protectionRequestId === protectionRequestId && e.protectionReceiptId === protectionReceiptId)?.attempt;
    const checkButton = () => button("Check " + (scope.cancelRequestId && !rejection ? "cancellation" : "protection") +
      " once", () => { void check().catch(() => {
        if (!current()) return expire();
        ask("Result unconfirmed. Do not resend.");
      }); });
    let rejection: Rejection | undefined;
    function ask(message: string) {
      const number = (!rejection && scope.cancelRequestId) || protectionRequestId;
      show(requestTitle() + " · " + message, note("Allow one status check for " + number + " on " + siteOrigin(site) + "?"), checkButton());
    }
    async function check() {
      if (!usage.sites.allows(site) || !usage.checks.remaining()) return drawLimits();
      if (!current()) return expire();
      flow.withdraw();
      const qc = !!scope.cancelRequestId && !rejection;
      const contextSequence = ++sequence;
      show("Checking the selected number…");
      const result = await status.check(scope, qc ? "CANCEL" : "PROTECT", port, signal, current, qc ? attempt() : undefined);
      if (!current()) return expire();
      summary?.refresh();
      if (!result || result.kind === "failed") {
        const known = qc && attempt();
        if (known) summary?.book.markFailed({ attempt: known, space });
      }
      if (!result) return ask("Result unconfirmed. Do not resend.");
      if (result.kind === "blocked" || result.kind === "failed") {
        if (result.kind === "failed" && result.retry) return ask("No confirmed result. You can check once more.");
        if (result.kind === "failed" && !usage.checks.remaining())
          return ask("No status checks left. Adding more does not renew a used recheck.");
        return show(requestTitle() + " · Check directly on the site. Do not resend.");
      }
      const known = attempt();
      const base = { registration, account, protectionRequestId, protectionReceiptId,
        scope, attempt: known, readOnly: !known, history: "UNKNOWN" as const };
      if (result.kind === "cancellation") {
        const { viewer, reply } = result;
        const settled = settleStatusReply({ ...base, viewer, reply });
        if (known) {
          const pending: Entry = { site, requestId: known.requestId, code: "UNKNOWN_OUTCOME", revision: 0 };
          const entry = settled.history === "CANCEL_NOT_PROCESSED_FINAL" ?
            { ...pending, code: "REJECTED" as const, rejectCode: settled.history } : cancellationReceipt(settled.history, reply);
          if (entry) summary?.book.observe({ attempt: known, space }, { entry });
          else if (settled.history === "AWAITING_CLOSE" && reply.code === "AWAITING_CLOSE")
            summary?.book.observe({ attempt: known, space }, { entry: pending, progress: reply.code, expiresAt: reply.expiresAt });
        }
        if (settled.history === "RESOLVED" && "receiptId" in reply) {
          summary?.book.protection(scope, { site, registration, requestId: protectionRequestId,
            receiptId: protectionReceiptId, state: "CANCELLED" });
          notices.end(scope);
          return show(requestTitle() + " · Cancellation confirmed. Receipt " + reply.receiptId);
        }
        if (settled.history === "AWAITING_CLOSE" && reply.code === "AWAITING_CLOSE")
          return ask(Date.now() < reply.expiresAt ? "Waiting for cancellation delivery. Do not resend."
            : "Checking cancellation closure. Do not resend.");
        if (!settled.rejection) {
          if (known && settled.history !== "PENDING") summary?.book.markFailed({ attempt: known, space });
          return ask(cancellationWait(settled.history));
        }
        rejection = { viewer, reply, sequence: ++sequence };
        return ask("Cancellation was not processed. Check the original protection before a new request.");
      }
      const { context, tag } = result;
      coverage(context.pending ? "PENDING" : context.receipt.enabled ? "ACTIVE" : "INACTIVE", context.version);
      if (!context.receipt.enabled) {
        notices.end(scope);
        return show(title + " · Protection is inactive. This does not confirm a cancellation request.");
      }
      if (context.pending) {
        notices.hold(scope);
        return show(title + " · Cancellation pending. Select this registration again to check the cancellation number.");
      }
      if (rejection) {
        const viewer = rejection.viewer;
        const input = { ...base, viewer, current: context, currentViewer: result.viewer,
          cancelSequence: rejection.sequence, contextSequence };
        const settled = "outcome" in rejection ? settleDirectRejection({ ...input, outcome: rejection.outcome })
          : settleStatusReply({ ...input, reply: rejection.reply });
        if (settled.holdCancel !== false) return expire();
      }
      if (!reason) return expire();
      const original = { caseId, site, account, session, registration, requestId: protectionRequestId, receiptId: protectionReceiptId };
      const consent = button("Consent to cancellation", () => {
        if (!flow.allowance.remaining() || !usage.sites.allows(site)) return drawLimits();
        const draft = flow.prepare({ scope: original, space, reason, context, tag, valid: current,
          expiresAt: Math.min(Date.now() + 120000, saved.expires) }, true);
        if (!draft) return expire();
        const approve = button("Approve cancellation", async () => {
          if (!current()) return expire();
          notices.hold(scope);
          show(title + " · Checking the reservation…", withdraw);
          const sent = await flow.approve(draft);
          if (!current()) return expire();
          if (sent.state === "STOP") return show(title + " · Nothing sent. Check the registration again.");
          scope.cancelRequestId = sent.requestId;
          rejection = undefined;
          const { outcome } = sent;
          if ("response" in outcome) {
            notices.end(scope);
            return show(requestTitle() + " · Cancellation confirmed. Receipt " + outcome.response.receiptId);
          }
          if (outcome.state === "REJECTED") {
            const viewer: CancelViewer = { caseId, account, session, site, registration, space, role: "VIEWER",
              owner: account, epoch: scope.epoch };
            rejection = { viewer, outcome, sequence: ++sequence };
            return ask("Cancellation refused (" + outcome.code + "). Check protection again.");
          }
          ask("Cancellation result unknown. Do not resend.");
        });
        const withdraw = button("Withdraw cancellation consent", () => {
          flow.withdraw();
          if (!approve.isConnected) show("Consent ended. Check the site for any attempted request.");
          else ask("Consent ended.");
        });
        show(title + " · " + reason + " · This ends protection and clears pending alerts for this registration only.",
          note("Send to " + origin + " · " + JSON.stringify(draft.body)), approve, withdraw);
      });
      show(title + " · Protection is active. Cancellation ends this registration and its alerts only.", consent,
        notices.offer(scope, port, liveLogin, saved.expires, reason));
    }
    ask("Status not checked yet. No permission or approval yet.");
  }
  const sites = (["SOCIAL", "VIDEO"] as const).map(site => button("Choose on " + names[site] + " (" + siteOrigin(site) + ")",
    () => { void select(site).catch(() => { notices.prune(); clearSelection(); }); }));
  const connections = document.createElement("div");
  const links = runtime?.links;
  function drawConnections() {
    connections.replaceChildren();
    if (!links) return;
    for (const site of ["SOCIAL", "VIDEO"] as const) {
      const row = note("");
      row.append(connectionControl(links, site));
      connections.append(row);
    }
  }
  const unsubscribe = links?.subscribe(drawConnections);
  drawConnections();
  root.hidden = false;
  root.replaceChildren(note("Manage an existing registration. Connect to one fictional site, then choose a registration there. Checking or withdrawing alerts does not cancel protection. No real report or cancellation."),
    connections, ...sites, limits, area, alerts);
  return { reset, lost(site: Site) {
    notices.prune();
    if (site === selectedSite) clearSelection();
  }, close() { unsubscribe?.(); unsubscribeStatus(); unsubscribeSites(); reset(); root.replaceChildren(); root.hidden = true; } };
}
