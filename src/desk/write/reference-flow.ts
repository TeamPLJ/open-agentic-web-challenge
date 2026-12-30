import { bindingHost } from "../address/check-address.ts";
import { validSite, type Site } from "../../platform/common.ts";
import { enrollmentFromDesk } from "../../platform/enroll/desk.ts";
import { canProtect } from "../../platform/enroll/index.ts";
import { hashFromDesk } from "../../platform/hash/desk.ts";
import { isHarmType, isExactText, isPlainRecord, type Eligible, type HarmType } from "../eligibility/check-eligibility.ts";
import { siteOrigin } from "../executor/public-lookup.ts";
import { validDirectReply } from "../card/reference-delivery.ts";
import { issueGrant } from "../grants/issue-grant.ts";
import type { SiteWindow } from "../drafting/preview.ts";
import type { LoginMap, StatusLogin } from "../restore/status-channel.ts";
import { materialBook, selectRow, type Proof, type Purpose, type Row, type Scope } from "./material.ts";
import type { Channel } from "./reference-channel.ts";
import { referenceWrites, type Options } from "./report-flow.ts";
import type { Binding, HashBody, ProtectBody, WriteResult } from "./send-write.ts";

export type Choice = { site: Site; reason: HarmType; purpose: Purpose };
export type Draft = { binding: Binding; body: HashBody | ProtectBody; expiresAt: number };
export type Device = {
  prepare(scope: Scope, row: Row, signal: AbortSignal): Promise<void>;
  current(grant: string): Proof | undefined;
  destroy(grant: string): void;
};
type Ports = Options & {
  sessions: LoginMap;
  peer?: SiteWindow;
  device?: Device;
  open(login: StatusLogin, site: Site, purpose: Purpose, signal: AbortSignal): Promise<Channel | undefined>;
  number?: () => string;
};

export function supports({ site, reason, purpose }: Choice) {
  return validSite(site) && isHarmType(reason) && (purpose === "HASH"
    ? site === "SOCIAL" && reason !== "IMPERSONATION" : purpose === "PROTECT" && canProtect(site, reason));
}

const stop = (): WriteResult => ({ state: "STOP", attempted: false, calls: 0 });

// Compare the displayed fields themselves. No accessor or custom serializer can stand in for them.
function matches(original: object, submitted: unknown): boolean {
  if (!isPlainRecord(submitted) || Reflect.ownKeys(submitted).length !== Object.keys(original).length) return false;
  return Object.entries(original).every(([key, value]) => {
    const field = Object.getOwnPropertyDescriptor(submitted, key);
    if (!field?.enumerable || !Object.hasOwn(field, "value")) return false;
    return typeof value === "object" ? matches(value, field.value) : field.value === value;
  });
}

// Independent slots share a tab ledger. No lookup ticket, search material or report enters this path.
export function referenceFlow(input: Eligible, options: Ports) {
  const eligible = structuredClone(input);
  const { caseId } = eligible;
  const writes = referenceWrites(options);
  const used = new Map<string, HarmType>();
  let ended = false;

  function slot(purpose: Purpose) {
    const book = materialBook();
    let version = 0;
    let cancel: (() => void) | undefined;
    let submit: ((approval: Draft) => Promise<WriteResult>) | undefined;

    function withdraw() {
      version++;
      submit = undefined;
      book.clear();
      const cleanup = cancel;
      cancel = undefined;
      cleanup?.();
    }

    function alreadySent({ site, reason }: Choice, account: string) {
      return writes.attempts().some(({ attempt, result }) => attempt.site === site && attempt.account === account &&
        attempt.purpose === purpose && used.get(attempt.requestId) === reason &&
        (result?.state !== "SENT" || "response" in result.outcome));
    }

    async function prepare(choice: Choice, consented: boolean): Promise<Draft | undefined> {
      withdraw();
      const { site, reason } = choice;
      const device = options.device;
      const reset = options.resetSignal();
      const now = Date.now();
      const available = Math.floor(options.availableMs());
      if (ended || !device || consented !== true || choice.purpose !== purpose || !supports(choice) ||
          !isExactText(caseId) || eligible.subject !== "SELF_ADULT" || eligible.region !== "US" ||
          !eligible.types.includes(reason) || reset.fired() || !writes.remaining() || !(available > 0)) return;
      const login = structuredClone(options.sessions.get(site));
      const host = login && bindingHost(site, login.origin);
      if (!host || !login || login.site !== site || login.origin !== siteOrigin(site) || !isExactText(login.tab) ||
          !isExactText(login.account) || !isExactText(login.session) || !Number.isSafeInteger(login.space) || login.space < 1 ||
          !Number.isSafeInteger(login.expires) || login.expires <= now) return;
      const { account, session, space } = login;
      const target = options.peer?.(site);
      if (options.peer && (!target || target.closed)) return;
      if (alreadySent(choice, account)) return;
      const grant = issueGrant({ caseId, account, session, sites: [site], purposes: [purpose],
        grant: crypto.randomUUID(), consents: purpose === "HASH" ? { fingerprint: true } : { protect: true } });
      if (!grant.active) return;
      const controller = new AbortController();
      const signal = controller.signal;
      const answerVersion = version;
      const expires = Math.min(login.expires, now + available);
      const valid = () => {
        const live = options.sessions.get(site);
        return (!options.peer || (!!target && !target.closed && target === options.peer(site))) &&
          !ended && version === answerVersion && !reset.fired() && !signal.aborted && grant.active &&
          !!live && live.account === account && live.session === session && live.tab === login.tab &&
          live.site === site && live.origin === login.origin && live.space === space &&
          live.expires === login.expires && Date.now() < expires && options.availableMs() > 0;
      };
      const retire = () => { if (version === answerVersion) withdraw(); };
      let timer = setTimeout(retire, Math.min(available, login.expires - now, 2147483647));
      const destroy = () => {
        try { device.destroy(grant.grant); } catch { /* The device cannot restore local authority. */ }
      };
      cancel = () => {
        clearTimeout(timer);
        grant.active = false;
        controller.abort();
        destroy();
      };
      void reset.once.then(retire);
      const action = { site, purpose, requestId: "", valid, expires };
      const open = (signal: AbortSignal) => options.open({ ...login }, site, purpose, signal);
      let ready = false;
      try {
        if (!options.usage.prepare(action, "session")) return;
        const first = await open(signal);
        if (!first) return;
        first.close();
        const scope: Scope = { caseId, site, purpose, reason, answerVersion, grant, context: first.context };
        const row = selectRow(scope);
        if (!valid() || !row) return;
        const aborted = new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
        const task = device.prepare(structuredClone(scope), { ...row }, signal).finally(() => {
          // An adapter may finish after withdrawal. Discard that grant's late output too.
          if (signal.aborted) destroy();
        });
        await Promise.race([task, aborted]);
        if (!valid() || !options.usage.prepare(action, "reservation")) return;
        // K preparation may outlive a catalog edition. No number is issued until the site agrees again.
        const confirmed = await open(signal);
        if (!confirmed) return;
        confirmed.close();
        if (!valid() || confirmed.context.tag !== scope.context.tag) return;
        scope.context = confirmed.context;
        const proof = device.current(grant.grant);
        if (!proof || !valid()) return;
        const material = book.issue(scope, proof);
        if (!material || !options.usage.prepare(action, "number")) return;
        const issue = options.number ?? (() => crypto.randomUUID());
        const selection = { ...eligible, type: reason };
        const body = purpose === "HASH" ? hashFromDesk(selection, grant, site, proof.result, issue)
          : enrollmentFromDesk(selection, grant, site, proof.result, issue);
        if ("state" in body || !valid() || body.requestId.startsWith("RQ_") || used.has(body.requestId)) return;
        used.set(body.requestId, reason);
        const binding = { caseId, site, reason, account, session, origin: host,
          purpose, action: purpose === "HASH" ? "submit_hash" : "protect", grant: grant.grant,
          target: material.ref, version: material.version, answerVersion };
        const expiresAt = Math.min(Date.parse(material.expiresAt), Date.parse(proof.expiresAt), expires);
        const draft = { binding, body, expiresAt };
        clearTimeout(timer);
        timer = setTimeout(retire, Math.max(0, Math.min(expiresAt - Date.now(), 2147483647)));

        function read() {
          if (!valid()) return;
          const proof = device?.current(grant.grant);
          const checked = proof && book.read(scope, proof);
          if (!checked || !valid() || checked.material.version !== binding.version) return;
          return { ...checked, grantRecord: grant, signal, expiresAt, space, approval: { once: true, binding, body: draft.body } };
        }
        // The final recheck and the write use the same port and edition.
        async function refresh(signal: AbortSignal) {
          if (!read()) return;
          const port = await open(signal);
          if (!port) return;
          scope.context = port.context;
          if (!read() || signal.aborted) { port.close(); return; }
          return port;
        }
        if (!read()) return;
        submit = async approval => {
          try {
            if (!matches(draft, approval) || !read()) return stop();
            return await writes.submit(read, async signal => {
              const port = await refresh(signal);
              if (port) return async args => {
                const raw = await port.send(args).finally(port.close);
                return validDirectReply(purpose, raw) ? raw : null;
              };
            });
          } catch { return stop(); }
          finally { retire(); }
        };
        ready = true;
        return structuredClone(draft);
      } catch { return; }
      finally { if (!ready) retire(); }
    }

    return { withdraw, prepare, alreadySent, approve(draft: Draft) {
      const current = submit;
      submit = undefined;
      return current ? current(draft) : Promise.resolve(stop());
    } };
  }

  const HASH = slot("HASH"), PROTECT = slot("PROTECT");
  const reset = () => { HASH.withdraw(); PROTECT.withdraw(); };
  return { HASH, PROTECT, reset, allowance: writes.allowance, attempts: writes.attempts, close() { ended = true; reset(); } };
}
