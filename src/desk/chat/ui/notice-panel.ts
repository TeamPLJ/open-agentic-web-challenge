import { exact, positive } from "../../../platform/common.ts";
import { requestNumber } from "../../../platform/draft/index.ts";
import type { Candidate } from "../../../platform/notice/index.ts";
import type { NoticeLookup } from "../../executor/notice-lookup.ts";
import { siteOrigin } from "../../executor/public-lookup.ts";
import { expireAt } from "../../investigation/checks.ts";
import { noticeFromDesk } from "../../../platform/notice/desk.ts";
import type { CancelScope } from "../../../runtime/read/cancel-reply.ts";
import { issueGrant, type Grant } from "../../grants/issue-grant.ts";
import { discardGrant } from "../../grants/discard-grant.ts";
import { withdrawGrant } from "../../revoke/withdraw-grant.ts";
import type { protectionStatus } from "../../restore/protection-status.ts";
import type { protectionPort } from "../../write/protection-channel.ts";

type Status = ReturnType<typeof protectionStatus>;
type Port = ReturnType<typeof protectionPort>;
type Subscription = { grant: Grant; current: () => boolean; hold: () => void; stop: () => void;
  buttons: Set<HTMLButtonElement> };

function button(label: string, act: () => void) {
  const node = document.createElement("button");
  node.type = "button";
  node.textContent = label;
  node.onclick = () => { if (node.isConnected && !node.disabled) act(); };
  return node;
}

export function noticePanel(root: HTMLElement, status: Status, summary?: Pick<import("./live-case.ts").LiveCase, "book" | "checkedAlert" | "refresh">,
    lookup?: NoticeLookup, recipient?: () => string | undefined) {
  let investigating = false;
  const seen = new Set<string>();
  const active = new Map<string, Subscription>();
  const withdrawing = new Map<string, { task: AbortController; buttons: Set<HTMLButtonElement>; current: () => boolean }>();
  let revoked: string[] = [];
  const key = (s: CancelScope) => JSON.stringify([s.space, s.site, s.account, s.registration]);
  function hold(scope: CancelScope) { active.get(key(scope))?.hold(); }
  function end(scope: CancelScope) {
    const slot = key(scope);
    active.get(slot)?.stop();
    withdrawing.get(slot)?.task.abort();
    withdrawing.delete(slot);
  }
  function prune() {
    for (const sub of active.values()) if (!sub.current()) sub.stop();
    for (const [slot, item] of withdrawing) {
      if (item.current()) continue;
      withdrawing.delete(slot);
      item.task.abort();
    }
  }
  function reset() {
    for (const sub of active.values()) sub.stop();
    for (const item of withdrawing.values()) item.task.abort();
    withdrawing.clear();
    root.replaceChildren();
  }
  // Selecting a different registration does not withdraw this one. Each
  // subsequent manual delivery has its own fresh one-number STATUS grant.
  function offer(selected: CancelScope, port: Port, live: () => boolean, expires: number, reason: string) {
    const scope = { ...selected };
    const { site, account, session, registration: ref, caseId } = scope;
    const name = site === "SOCIAL" ? "Weave" : "Frame";
    const slot = key(scope);
    const available = () => live() && Date.now() < expires;
    // A new selection replaces the visible button, while the grant or its
    // pending withdrawal may still belong to the previous selection.
    const buttons = active.get(slot)?.buttons ?? withdrawing.get(slot)?.buttons ?? new Set<HTMLButtonElement>();
    for (const old of buttons) if (!old.isConnected) buttons.delete(old);
    const disable = (disabled: boolean) => { for (const node of buttons) node.disabled = disabled; };
    const allow = button("Allow alerts for this registration", () => {
      if (!available() || active.has(slot) || withdrawing.has(slot)) return;
      const grant = issueGrant({ caseId, account, session, sites: [site], grant: crypto.randomUUID(),
        purposes: ["NOTICE"], consents: { notice: true }, revoked });
      if (!grant.active) return;
      const authority = { caseId, site, registration: ref, grant: grant.grant,
        requestId: scope.protectionRequestId, receiptId: scope.protectionReceiptId };
      const panel = document.createElement("article");
      const title = document.createElement("strong");
      title.textContent = name + " · " + ref;
      const message = document.createElement("p");
      message.setAttribute("role", "status");
      message.textContent = "Alerts allowed in this tab. Each check reads protection " + authority.requestId +
        " once. Opening or investigating a post requires separate permission.";
      const list = document.createElement("ul");
      const task = new AbortController();
      const clearExpiry = expireAt(expires, stop);
      let candidates = new AbortController();
      function hold() {
        candidates.abort();
        candidates = new AbortController();
        list.replaceChildren();
        message.textContent = "Alerts on hold. Check the cancellation separately.";
      }
      const current = () => available() && !task.signal.aborted && active.get(slot)?.grant === grant && grant.active;
      function stop() {
        if (active.get(slot)?.grant !== grant) return;
        task.abort();
        clearExpiry();
        candidates.abort();
        const decision = withdrawGrant({ withdraw: true, grant: grant.grant, current: grant.grant });
        if ("active" in decision) {
          revoked = discardGrant({ issued: grant, revoked, derived: [], answers: [], approvals: [] }).revoked;
          grant.active = false;
        }
        active.delete(slot);
        panel.remove();
        disable(withdrawing.has(slot) || !available());
      }
      const withdraw = button("Withdraw alerts", async () => {
        const valid = current();
        // Withdraw the local grant immediately. A delayed server-side discard
        // must finish before another grant can claim this registration.
        const item = { task: new AbortController(), buttons, current: available };
        if (valid) withdrawing.set(slot, item);
        stop();
        const line = document.createElement("p");
        line.textContent = name + " · " + ref + " · Alerts stopped in this tab. Protection is unchanged.";
        root.append(line);
        let discarded: unknown = false;
        if (valid) {
          try {
            const signal = AbortSignal.any([item.task.signal, AbortSignal.timeout(Math.max(0, Math.min(10000, expires - Date.now())))]);
            discarded = await port.read({ kind: "withdraw", ref }, signal);
          } catch { /* The local grant stays withdrawn. */ }
          if (withdrawing.get(slot) !== item) return;
          withdrawing.delete(slot);
          disable(!available());
        }
        line.textContent += discarded === true ? " Waiting alerts cleared." : " Could not confirm removal of waiting alerts.";
      });
      const check = button("Check protection and alerts once", () => {
        if (!current()) return stop();
        check.disabled = true;
        message.textContent = "Checking " + authority.requestId + "…";
        const request = candidates;
        void receive().catch(() => {
          if (current() && request === candidates)
            message.textContent = "Alerts unconfirmed. Use a fresh check when the site is available.";
        }).finally(() => { summary?.refresh(); if (current()) check.disabled = false; else stop(); });
      });
      async function protection(signal: AbortSignal, valid: () => boolean) {
        const view = await status.check(scope, "PROTECT", port, signal, valid);
        if (!valid() || view?.kind !== "protection") throw Error();
        const { tag, context } = view;
        summary?.book.protection(scope, { site, registration: ref, requestId: scope.protectionRequestId,
          receiptId: scope.protectionReceiptId, version: context.version,
          state: context.pending ? "PENDING" : context.receipt.enabled ? "ACTIVE" : "INACTIVE" });
        if (!context.receipt.enabled) {
          stop();
          // The original offer was based on an active registration. A fresh
          // selection is required before a new grant can be offered.
          disable(true);
          const line = document.createElement("p");
          line.textContent = name + " · " + ref + " · Protection is inactive. Alerts stopped in this tab.";
          root.append(line);
          return;
        }
        if (context.pending) {
          hold();
          return;
        }
        return { tag, context };
      }

      // The server's ACK selects a single receiving tab. An alert only
      // supplies a location. A later user decision authorizes one status
      // recheck and a new D06 lookup, never a report or image transfer.
      function offerLookup(row: HTMLElement, candidate: Candidate, version: number, until: number) {
        if (!lookup) return;
        const run = lookup;
        const controls = document.createElement("div");
        const confirm = document.createElement("label");
        const adult = document.createElement("input");
        adult.type = "checkbox";
        confirm.append(adult, " I am the affected adult and live in the US.");
        const note = document.createElement("p");
        note.textContent = "Decide by " + new Date(until).toLocaleTimeString("en-US") + ". Check protection again and look up only this post on " + siteOrigin(site) +
          ". If a site window opens, check protection before and after connecting. " +
          (recipient?.() ? "Destination · " + recipient() + ". " : "") +
          "Your selected model can receive the site, public post ID, clue type, temporary reference, delegation target, lookup instructions, status and candidate count. Charges may apply. " +
          "No images or report will be sent.";
        row.append(controls);
        let decided = false;
        const request = new AbortController();
        const signal = AbortSignal.any([candidates.signal, request.signal]);
        const valid = () => current() && !signal.aborted && row.isConnected && Date.now() < until;
        const cancelTimer = expireAt(until, () => finish("Lookup permission expired."));
        function finish(text: string) {
          request.abort();
          controls.replaceChildren(text);
        }
        signal.addEventListener("abort", cancelTimer, { once: true });
        const busy = document.createElement("p");
        const decline = button("Decline lookup", () => finish("Lookup declined. No post opened."));
        const cancel = button("Withdraw post lookup", () => finish("Lookup stopped. No report sent."));
        const accept = button("Allow one post lookup", async () => {
          if (decided || !adult.checked || !valid()) return;
          if (investigating || check.disabled) {
            busy.textContent = "A check is in progress. Wait for it to finish before allowing this lookup.";
            return;
          }
          decided = investigating = check.disabled = true;
          controls.replaceChildren("Checking this candidate…", cancel);
          try {
            const result = await run({ scope, candidate, reason, signal, current: valid, async confirm() {
              const fresh = await protection(signal, valid);
              return valid() && fresh?.context.version === version;
            } });
            if (!valid()) return;
            if (result === "MATCH" || result === "EMPTY") summary?.checkedAlert();
            finish(result === "MATCH" ? "Public post verified. No report sent." :
              result === "EMPTY" ? "No public post found. No report sent." :
              "Lookup on hold. Check protection, login, model settings and limits. No report sent.");
          } catch {
            if (valid()) finish("Lookup unconfirmed. No report sent.");
          } finally {
            investigating = false;
            if (current()) check.disabled = false;
            summary?.refresh();
          }
        });
        accept.disabled = true;
        adult.onchange = () => { accept.disabled = !adult.checked; };
        controls.append(note, confirm, accept, decline, busy);
      }
      async function receive() {
        const { signal } = candidates;
        const valid = () => !signal.aborted && current();
        const view = await protection(signal, valid);
        if (!view || !valid()) return;
        const { tag, context } = view;
        const batch = await port.read({ kind: "claim", tag, ref }, signal);
        if (!valid() || !exact(batch, ["registration", "version", "events"]) ||
            batch.registration !== ref || batch.version !== context.version || !Array.isArray(batch.events)) throw Error();
        for (const event of batch.events) {
          if (!valid() || !exact(event, ["id", "token", "expiresAt"]) ||
              !requestNumber(event.id) || !requestNumber(event.token) || !positive(event.expiresAt) ||
              Date.now() >= event.expiresAt) throw Error();
          const incoming = await port.read({ kind: "show", tag, ref, id: event.id, token: event.token }, signal);
          if (!valid() || Date.now() >= event.expiresAt || !exact(incoming, ["noticeFor", "notice"])) throw Error();
          const candidate = noticeFromDesk(authority, grant, context.receipt, context.pending, incoming);
          if (candidate.state !== "CANDIDATE" || candidate.write !== false || !panel.isConnected) throw Error();
          const { id, token } = event;
          const eventKey = JSON.stringify([slot, id]);
          const row = seen.has(eventKey) ? undefined : document.createElement("li");
          if (row) {
            row.textContent = "Candidate · " + name + " · " + candidate.service + "/" + candidate.postId;
            list.append(row);
          }
          // Display before acknowledging. Never unlock a stale or unacknowledged delivery.
          try {
            const ack = await port.read({ kind: "ack", tag, ref, id, token }, signal);
            if (ack !== true || !valid() || Date.now() >= event.expiresAt) throw Error();
          } catch (error) {
            row?.remove();
            throw error;
          }
          if (row && row.isConnected) {
            seen.add(eventKey);
            offerLookup(row, candidate, context.version, event.expiresAt);
          }
        }
        message.textContent = "Check complete. No post opened or report sent.";
      }
      active.set(slot, { grant, stop, hold, current, buttons });
      disable(true);
      panel.append(title, message, list, check, withdraw);
      root.append(panel);
    });
    buttons.add(allow);
    allow.disabled = !available() || active.has(slot) || withdrawing.has(slot);
    return allow;
  }
  return { offer, reset, end, hold, prune };
}
