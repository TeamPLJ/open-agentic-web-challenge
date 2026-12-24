import { exact, positive } from "../../../platform/common.ts";
import { requestNumber } from "../../../platform/draft/index.ts";
import { noticeFromDesk } from "../../../platform/notice/desk.ts";
import type { CancelScope } from "../../../runtime/read/cancel-reply.ts";
import { issueGrant, type Grant } from "../../grants/issue-grant.ts";
import { discardGrant } from "../../grants/discard-grant.ts";
import { withdrawGrant } from "../../revoke/withdraw-grant.ts";
import type { protectionStatus } from "../../restore/protection-status.ts";
import type { protectionPort } from "../../write/protection-channel.ts";

type Status = ReturnType<typeof protectionStatus>;
type Port = ReturnType<typeof protectionPort>;
type Subscription = { grant: Grant; current: () => boolean; stop: () => void };

function button(label: string, act: () => void) {
  const node = document.createElement("button");
  node.type = "button";
  node.textContent = label;
  node.onclick = () => { if (node.isConnected && !node.disabled) act(); };
  return node;
}

export function noticePanel(root: HTMLElement, status: Status, summary?: import("./live-case.ts").LiveCase) {
  const seen = new Set<string>();
  const active = new Map<string, Subscription>();
  let revoked: string[] = [];
  const key = (s: CancelScope) => JSON.stringify([s.space, s.site, s.account, s.registration]);
  function end(scope: CancelScope) { active.get(key(scope))?.stop(); }
  function prune() {
    for (const sub of active.values()) if (!sub.current()) sub.stop();
  }
  function reset() {
    for (const sub of active.values()) sub.stop();
    root.replaceChildren();
  }
  // Selecting a different registration does not withdraw this one. Each
  // subsequent manual delivery has its own fresh one-number STATUS grant.
  function offer(selected: CancelScope, port: Port, live: () => boolean, expires: number) {
    const scope = { ...selected };
    const { site, account, session, registration: ref, caseId } = scope;
    const name = site === "SOCIAL" ? "Weave" : "Frame";
    const slot = key(scope);
    const allow = button("Allow alerts for this registration", () => {
      if (!live() || active.has(slot)) return;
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
      const timer = setTimeout(stop, Math.min(2147483647, expires - Date.now()));
      const current = () => live() && !task.signal.aborted && active.get(slot)?.grant === grant && grant.active;
      function stop() {
        if (active.get(slot)?.grant !== grant) return;
        task.abort();
        clearTimeout(timer);
        const decision = withdrawGrant({ withdraw: true, grant: grant.grant, current: grant.grant });
        if ("active" in decision) {
          revoked = discardGrant({ issued: grant, revoked, derived: [], answers: [], approvals: [] }).revoked;
          grant.active = false;
        }
        active.delete(slot);
        panel.remove();
        allow.disabled = false;
      }
      const withdraw = button("Withdraw alerts", async () => {
        const valid = current();
        stop();
        const line = document.createElement("p");
        line.textContent = name + " · " + ref + " · Alerts stopped in this tab. Protection is unchanged.";
        root.append(line);
        const discarded = valid && await port.read({ kind: "withdraw", ref }, AbortSignal.timeout(10000)).catch(() => false);
        line.textContent += discarded === true ? " Waiting alerts cleared." : " Could not confirm removal of waiting alerts.";
      });
      const check = button("Check protection and alerts once", () => {
        if (!current()) return stop();
        check.disabled = true;
        message.textContent = "Checking " + authority.requestId + "…";
        void receive().catch(() => {
          message.textContent = "Alerts unconfirmed. Use a fresh check when the site is available.";
        }).finally(() => { summary?.refresh(); if (current()) check.disabled = false; else stop(); });
      });
      async function receive() {
        const view = await status.check(scope, "PROTECT", port, task.signal, current);
        if (!current() || view?.kind !== "protection") throw Error();
        const { tag, context } = view;
        summary?.book.protection(scope, { site, registration: ref, requestId: scope.protectionRequestId,
          receiptId: scope.protectionReceiptId, version: context.version,
          state: context.pending ? "PENDING" : context.receipt.enabled ? "ACTIVE" : "INACTIVE" });
        if (!context.receipt.enabled) {
          stop();
          return;
        }
        if (context.pending) {
          message.textContent = "Alerts on hold. Check the cancellation separately.";
          return;
        }
        const batch = await port.read({ kind: "claim", tag, ref }, task.signal);
        if (!current() || !exact(batch, ["registration", "version", "events"]) ||
            batch.registration !== ref || batch.version !== context.version || !Array.isArray(batch.events)) throw Error();
        for (const event of batch.events) {
          if (!current() || !exact(event, ["id", "token", "expiresAt"]) ||
              !requestNumber(event.id) || !requestNumber(event.token) || !positive(event.expiresAt) ||
              Date.now() >= event.expiresAt) throw Error();
          const incoming = await port.read({ kind: "show", tag, ref, id: event.id, token: event.token }, task.signal);
          if (!current() || Date.now() >= event.expiresAt || !exact(incoming, ["noticeFor", "notice"])) throw Error();
          const candidate = noticeFromDesk(authority, grant, context.receipt, context.pending, incoming);
          if (candidate.state !== "CANDIDATE" || candidate.write !== false || !panel.isConnected) throw Error();
          const { id, token } = event;
          if (!seen.has(id)) {
            const row = document.createElement("li");
            row.textContent = "Candidate · " + name + " · " + candidate.service + "/" + candidate.postId;
            list.append(row);
            seen.add(id);
          }
          // Display before acknowledging. Repeated IDs are acknowledged but never rendered again.
          if (await port.read({ kind: "ack", tag, ref, id, token }, task.signal) !== true) throw Error();
        }
        message.textContent = "Check complete. No post opened or report sent.";
      }
      active.set(slot, { grant, stop, current });
      allow.disabled = true;
      panel.append(title, message, list, check, withdraw);
      root.append(panel);
    });
    allow.disabled = active.has(slot);
    return allow;
  }
  return { offer, reset, end, prune };
}
