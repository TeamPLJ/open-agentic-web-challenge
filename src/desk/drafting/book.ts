import { bindingHost } from "../address/check-address.ts";
import { positive, validAlias, versioned, type Site, type Versioned } from "../../platform/common.ts";
import { checkDeskDraft } from "../../platform/draft/desk.ts";
import { issueDraft, report, type Report } from "../../platform/draft/index.ts";
import { approveDraft, type Binding } from "../approval/approve-draft.ts";
import type { Entry } from "../card/entry.ts";
import { reportCase, type ReportOutput } from "../card/report.ts";
import type { HarmType } from "../eligibility/check-eligibility.ts";
import type { Desk } from "../executor/bound-read.ts";
import { prepareSupplement } from "../followup/prepare-supplement.ts";
import { issueGrant, type Grant } from "../grants/issue-grant.ts";
import { retire } from "../investigation/checks.ts";
import { shareAnswers, type Answer, type QuestionTarget, type SharedTarget } from "../questions/share-answers.ts";
import type { DraftTarget } from "../selection/select-draft-target.ts";
import { answerFields, assess, planFor, scope, type Field, type Edits, type Source, type Stage } from "./facts.ts";

export type Location = Versioned & { site: Site };
export type Preview = Location & {
  account: string; session: string; space: number; previewRef: string;
  /** A site session or post change revokes the reference even when its path looks identical. */
  signal: AbortSignal;
  peer?: Window;
};
export type Ticket = { requestId: string; expiresAt: number };
type Issue = { ref: string; checked: (item: Omit<Report, "requestId">, version: number) => Ticket | undefined };
export type Ports = {
  preview: (where: Location, signal: AbortSignal) => Promise<Preview | undefined>;
  refresh: (ref: string, signal: AbortSignal) => Promise<boolean>;
  // B05 supplies an issuer bound to the current site tag. No local fallback or write port.
  issue?: (where: Location, signal: AbortSignal) => string;
  number?: (preview: Preview, signal: AbortSignal) => Promise<Ticket | undefined>;
  suggest?: (where: Location, reasons: HarmType[]) => HarmType | undefined;
  occupied?: (target: string) => boolean;
  changed?: () => void;
};
type Item = ReportOutput["report"]["items"][number];
type Ready = { body: Report; expiresAt: number; binding: Binding; controller: AbortController; scope: string };
// Scope controls reuse. Object identity records which posts received a single
// confirmation, even when their proposed categories later diverge.
type Confirmation = Readonly<{ scope: string }>;
type RecordState = {
  site: Site; ref: string; version: number; edits: Edits; preferred?: HarmType;
  ownPermission?: boolean; shared: Map<Field, Confirmation>; clock: number; previous?: SharedTarget; ready?: Ready; preview?: Preview;
  pending?: AbortController; observed?: AbortController;
};
type Work = {
  source: Source; record: RecordState; stage: Stage; grant: Grant; target: DraftTarget; input: QuestionTarget;
};
export type Display = Item & {
  ref: string; version: number; site: Site; reasons: HarmType[]; reason?: HarmType;
  questions: Field[]; editable: Field[]; draft?: Report; answerVersion?: number; expiresAt?: number; account?: string;
};
type Permission = { grant: Grant; publicSignal: AbortSignal; life: AbortController };

function location(source: Source): Location | undefined {
  const { site, postId, version } = source.post;
  if ((site !== "VIDEO" && site !== "SOCIAL") || !versioned(source.post, site)) return;
  return { site, service: source.post.service, postId, version };
}

function invalidate(r: RecordState) {
  r.observed?.abort();
  r.pending?.abort();
  r.pending = undefined;
  r.observed = undefined;
  r.preview = undefined;
  r.ready?.controller.abort();
  r.ready = undefined;
  r.previous = undefined;
  r.clock++;
}

// Scoped to one case and person. Only the trusted desk screen can edit or request preparation.
// The model receives neither the book nor any of its answers, questions or credentials.
export function draftBook(desk: Desk, ports: Ports) {
  const records = new Map<string, RecordState>();
  const permissions = new Map<Site, Permission>();
  const sequences = new Map<string, number>();
  const exceptions = new Map<Site, Set<string>>();
  const recheckExceptions = new Set<Site>();
  // No target, account or answer survives withdrawal. Keep only which initial fields
  // stopped being authoritative for a site when the user corrected their statement.
  const corrected = new Map<Site, Set<Field>>();
  // Withdrawing an initial fact affects its declaration even if the draft category
  // changes or all of its current posts are refreshed. Store field names, never values.
  const suppressed = new Map<Site, Map<string, Field>>();
  function declaration(s: Source, field: Field) {
    return scope(s, s.eligible.type, field);
  }
  // Only suppress previously corrected fields across an account-only edit.
  // Positive answers and approvals remain bound to their evidence revisions.
  function correctionKey(s: Source, field: Field) {
    return declaration({ ...s, revision: s.correctionRevision }, field);
  }
  function suppress(s: Source, site: Site, field: Field) {
    // "private" describes the material on both sites. Only invalidate the initial
    // fact on the other site. A service-specific permission never crosses sites.
    const sites: Site[] = field === "private" && s.material?.[0] !== s.target ? ["SOCIAL", "VIDEO"] : [site];
    for (const destination of sites) {
      const fields = suppressed.get(destination) ?? new Map<string, Field>();
      fields.set(correctionKey(s, field), field);
      suppressed.set(destination, fields);
    }
  }
  // A post refresh drops the answers, but must not make the initial statement
  // authoritative again. A new statement revision has a different key.
  type Correction = { fields: Set<Field>; ownPermission?: boolean };
  const replaced = new Map<Site, Map<string, Correction>>();
  function changedFields(r: RecordState, fields: Set<Field>) {
    // A narrower permission scope is itself a change, even when the answer agrees.
    if (r.ownPermission) fields.add("consent");
    for (const field of ["ageAtCreation", "consent", "private", "change"] as const) {
      if (field in r.edits) fields.add(field);
    }
  }
  let closed = false;

  function forget(r: RecordState) {
    invalidate(r);
    r.edits = {};
    r.shared.clear();
    if (records.get(r.ref) === r) records.delete(r.ref);
    ports.changed?.();
  }

  function withdraw(site: Site) {
    const permission = permissions.get(site);
    if (!permission) return;
    permissions.delete(site);
    if (exceptions.get(site)?.size) recheckExceptions.add(site);
    exceptions.delete(site);
    permission.life.abort();
    retire(permission.grant);
    const fields = corrected.get(site) ?? new Set<Field>();
    for (const field of suppressed.get(site)?.values() ?? []) fields.add(field);
    suppressed.delete(site);
    for (const previous of replaced.get(site)?.values() ?? []) {
      for (const field of previous.fields) fields.add(field);
    }
    replaced.delete(site);
    for (const r of records.values()) {
      if (r.site !== site) continue;
      changedFields(r, fields);
      forget(r);
    }
    if (fields.size) corrected.set(site, fields);
    for (const key of sequences.keys()) if ((key.startsWith("VIDEO/") ? "VIDEO" : "SOCIAL") === site) sequences.delete(key);
    ports.changed?.();
  }

  function allow(site: Site) {
    const access = desk.access(site);
    if (closed || !access || access.signal.aborted) return false;
    if (permissions.get(site)?.publicSignal === access.signal) return true;
    withdraw(site);
    const { caseId, account, session } = access.context;
    const grant = issueGrant({ caseId, account, session, sites: [site], grant: crypto.randomUUID(),
      purposes: ["REPORT"], consents: { report: true } });
    if (!grant.active) return false;
    const life = new AbortController();
    permissions.set(site, { grant, life, publicSignal: access.signal });
    access.signal.addEventListener("abort", () => withdraw(site), { once: true, signal: life.signal });
    return true;
  }

  function current(r: RecordState) {
    const { site, ref } = r;
    const access = desk.access(site);
    const p = permissions.get(site);
    const s = desk.formSource(ref);
    if (closed || !access || !p || p.publicSignal !== access.signal || p.publicSignal.aborted ||
        !p.grant.active || !s || s.row.version !== r.version || records.get(ref) !== r) return;
    return { source: s, grant: p.grant, context: access.context };
  }

  // New, refreshed and re-included posts all rejoin through this one path.
  function inheritCurrentAnswers(source: Source, r: RecordState) {
    if (!source.applicable || r.edits.exception) return;
    const { site } = r;
    for (const field of ["ageAtCreation", "private", "consent"] as const) {
      if (suppressed.get(site)?.has(correctionKey(source, field))) r.edits[field] = null;
    }
    const reason = assess(desk, source, r.edits).type;
    if (reason) {
      for (const field of ["ageAtCreation", "private", "consent", "description"] as const) {
        if (field === "consent" && r.ownPermission) continue;
        const category = field === "description" ? assess(desk, source, r.edits).type : reason;
        if (!category) continue;
        // Age is a local fact about this material, independent of F1 category.
        // D11 common answers still require a matching reason.
        const key = field === "ageAtCreation" ? declaration(source, field) : scope(source, category, field);
        const values = new Map<Answer, Confirmation>();
        for (const other of records.values()) {
          const confirmation = other.shared.get(field);
          if (confirmation?.scope !== key || other.edits.exception || !current(other)) continue;
          const value = other.edits[field];
          // Suppression is applied above. A cleared field is not an answer.
          if (value != null) values.set(value, confirmation);
        }
        if (values.size !== 1) continue;
        const [value, confirmation] = [...values][0];
        if (field === "consent" && source.post.service === "PROFILE" &&
            assess(desk, source, r.edits).answers.ageAtCreation !== "ADULT") continue;
        r.edits[field] = value;
        r.shared.set(field, confirmation);
      }
    }
  }

  function register(source: Source, site: Site) {
    const { candidate: ref, version } = source.row;
    let r = records.get(ref);
    if (!r) {
      r = { ref, site, version, shared: new Map(), clock: sequences.get(source.target) ?? 0, edits: {} };
      const key = JSON.stringify([source.target, source.facts, source.correctionRevision]);
      for (const field of corrected.get(site) ?? []) r.edits[field] = null;
      const previous = replaced.get(site)?.get(key);
      r.ownPermission = previous?.ownPermission;
      for (const field of previous?.fields ?? []) r.edits[field] = null;
      const excepted = exceptions.get(site);
      if (excepted?.size && (!source.post.alias || excepted.has(source.post.alias))) r.edits.exception = true;
      inheritCurrentAnswers(source, r);
      records.set(ref, r);
      const owned = r;
      desk.onDiscard(ref, version, () => {
        if (records.get(ref) !== owned) return;
        const fields = new Set<Field>();
        changedFields(owned, fields);
        if (fields.size) {
          const posts = replaced.get(site) ?? new Map<string, Correction>();
          posts.set(key, { fields, ownPermission: owned.ownPermission });
          replaced.set(site, posts);
        }
        forget(owned);
      });
    }
    return r;
  }

  function inspect(s: Source, r: RecordState) {
    const stage = assess(desk, s, r.edits, r.preferred);
    if (!r.preferred && !stage.questions.length && !stage.guide && stage.reasons.length > 1 && ports.suggest) {
      const where = location(s);
      let suggested: HarmType | undefined;
      try { suggested = where && ports.suggest(where, [...stage.reasons]); } catch { /* Keep all supported reasons. */ }
      if (suggested && stage.reasons.includes(suggested) && !(where?.site === "VIDEO" && suggested === "IMPERSONATION")) {
        r.preferred = suggested;
        return assess(desk, s, r.edits, suggested);
      }
    }
    return stage;
  }

  function edit(ref: string, field: Field, value: Answer | null, group = true) {
    const r = records.get(ref);
    const before = r && current(r);
    if (!before || !r) return;
    const original = inspect(before.source, r);
    const reason = original.type;
    if (!reason) return;
    if (field === "consent") {
      if (!group) r.ownPermission = true;
      if (r.ownPermission) group = false;
    }
    const key = field === "ageAtCreation" ? declaration(before.source, field) : scope(before.source, reason, field);
    const previous = r.shared.get(field);
    const unchanged = value !== null && value === (field === "private" ? original.facts.private : original.answers[field]);
    const confirmation = unchanged && previous ? previous : { scope: key };
    for (const item of records.values()) {
      const other = current(item);
      if (!other || item.edits.exception || other.source.excluded) continue;
      const currentStage = inspect(other.source, item);
      if (item !== r) {
        if (!group || !before.source.applicable || !other.source.applicable) continue;
        if (field === "ageAtCreation") {
          if (key !== declaration(other.source, field)) continue;
        } else if (scope(other.source, reason, field) !== key) continue;
        // A later category choice never joins two separate confirmations.
        // Only an unanswered item can join a new group at this point.
        if ((field === "consent" || field === "private") && item.edits[field] != null &&
            (!previous || item.shared.get(field) !== previous)) continue;
        if (currentStage.type !== reason) {
          if (unchanged) continue;
          // A different active form cannot continue relying on a retracted
          // declaration later. Do not copy a D11 answer between reasons.
          if (field !== "private" && field !== "ageAtCreation" && field !== "consent") continue;
          if (field === "consent" && item.ownPermission) continue;
          if (field !== "ageAtCreation" && item.edits[field] === null) continue;
          const independent = currentStage.type === "IMPERSONATION" ||
            (currentStage.type === "SYNTHETIC" && other.source.post.service !== "PROFILE");
          if (!independent) invalidate(item);
          else if (item.ready) item.preferred = currentStage.type;
          item.edits[field] = field === "ageAtCreation" ? value : null;
          item.shared.delete(field);
          if (field === "ageAtCreation" && value !== "ADULT") {
            item.edits.consent = null;
            item.shared.delete("consent");
          }
          continue;
        }
      }
      if (item !== r && field === "consent" && (item.ownPermission ||
          (original.answers.consent === true) !== (currentStage.answers.consent === true))) continue;
      const prior = field === "private" ? currentStage.facts.private : currentStage.answers[field];
      if (value !== null && prior === value) {
        if (group && item.edits[field] === value) item.shared.set(field, confirmation);
        else if (!group) item.shared.delete(field);
        continue;
      }
      invalidate(item);
      item.edits[field] = value;
      if (group && (field === "ageAtCreation" || field === "private" || field === "consent")) {
        suppress(other.source, item.site, field);
      }
      if (group) item.shared.set(field, confirmation);
      else item.shared.delete(field);
      if (field === "ageAtCreation" && value !== "ADULT") {
        item.edits.consent = null;
        if (group) suppress(other.source, item.site, "consent");
        if (group && !item.ownPermission) {
          item.shared.set("consent", { scope: scope(other.source, reason, "consent") });
        } else item.shared.delete("consent");
      }
      if (assess(desk, other.source, item.edits, item.preferred).type !== reason) {
        item.preferred = undefined;
        delete item.edits.description;
        item.shared.delete("description");
      }
    }
  }

  // This is invoked only when the user volunteers exceptions. It does not prompt for an account list.
  function exceptAccounts(site: Site, aliases: string[]) {
    if (!permissions.has(site) || !aliases.every(validAlias)) return;
    recheckExceptions.delete(site);
    exceptions.set(site, new Set(aliases));
    const rejoin: RecordState[] = [];
    for (const r of records.values()) {
      if (r.site !== site) continue;
      const s = current(r)?.source;
      if (!s || s.excluded) continue;
      const exception = aliases.length > 0 && (!s.post.alias || aliases.includes(s.post.alias));
      if (exception === !!r.edits.exception) continue;
      invalidate(r);
      // A cleared/corrected field must never fall back to the original claim on re-entry.
      for (const field of Object.keys(r.edits)) {
        if (field !== "exception") r.edits[field as Field] = null;
      }
      r.edits.exception = exception;
      r.preferred = undefined;
      r.shared.clear();
      if (!exception) rejoin.push(r);
    }
    // Finish excluding newly disallowed sources before reading any remaining answers.
    for (const r of rejoin) {
      const s = current(r)?.source;
      if (s) inheritCurrentAnswers(s, r);
    }
  }

  function choose(ref: string, type: HarmType) {
    const r = records.get(ref);
    const active = r && current(r);
    if (!r || !active || !inspect(active.source, r).reasons.includes(type)) return false;
    invalidate(r);
    r.preferred = type;
    delete r.edits.description;
    r.shared.delete("description");
    return true;
  }

  function validPreview(s: Source, r: RecordState, v?: Preview): v is Preview {
    const a = current(r);
    return !!a && !!v && !v.signal.aborted && v.site === r.site && v.session === a.context.session &&
      v.account === a.context.account && v.space === a.context.space && v.version === r.version &&
      v.service === s.post.service && v.postId === s.post.postId &&
      v.previewRef === "/preview/" + s.target + "/" + r.version;
  }

  // Run the same group and form checks on both sides of the asynchronous number request.
  async function number(r: RecordState, preview: Preview, pending: AbortController) {
    const ref = r.ref;
    let before: { item: Omit<Report, "requestId">; version: number } | undefined;
    evaluate({ ref, checked(item, version) {
      before = { item, version };
      return ports.number ? undefined : { requestId: ports.issue?.(preview, pending.signal) ?? "", expiresAt: Infinity };
    } }, pending);
    if (!before || !ports.number || pending.signal.aborted || r.preview !== preview) return;
    const ticket = await ports.number(preview, pending.signal);
    if (!ticket || pending.signal.aborted || preview !== r.preview || !current(r) ||
        !/^RQ_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(ticket.requestId) ||
        !Number.isSafeInteger(ticket.expiresAt) || Date.now() >= ticket.expiresAt) return;
    const { item, version } = before;
    evaluate({ ref, checked(now, answer) {
      if (answer === version && now.postId === item.postId && now.category === item.category &&
          now.formId === item.formId) return ticket;
    } }, pending);
  }

  async function prepare(ref: string, retry = false) {
    const first = desk.formSource(ref);
    const where = first && location(first);
    if (!first || ports.occupied?.(first.target) || !where || !permissions.has(where.site) || recheckExceptions.has(where.site)) return;
    const r = register(first, where.site);
    if (!current(r) || r.pending) return;
    if (validPreview(first, r, r.preview)) {
      if (!retry || (r.ready && r.ready.expiresAt > Date.now())) return;
      invalidate(r);
    }
    const stage = inspect(first, r);
    if (stage.questions.length || stage.hold || stage.guide) return;
    const pending = new AbortController();
    r.pending = pending;
    try {
      if (where.service === "VIDEO" && !positive(first.post.duration)) {
        if (!await ports.refresh(ref, pending.signal)) return;
        if (pending.signal.aborted || !positive(current(r)?.source.post.duration)) return;
      }
      if (pending.signal.aborted || !current(r)) return;
      const v = await ports.preview(where, pending.signal);
      if (pending.signal.aborted || !validPreview(first, r, v)) return;
      r.preview = v;
      r.observed = pending;
      v.signal.addEventListener("abort", () => {
        invalidate(r);
        ports.changed?.();
      }, { once: true, signal: r.observed.signal });
      await number(r, v, pending);
    } catch { /* No current preview means D10 holds just this item. */ }
    finally {
      if (r.pending === pending) r.pending = undefined;
      if (r.observed !== pending) pending.abort();
    }
  }

  function publish(work: Work, row: SharedTarget, out: Display, issue?: Issue, pending?: AbortController) {
    const { source: s, record: r, stage, target, grant } = work;
    const where = location(s);
    const eligible = { ...s.eligible, intimate: stage.facts.private ?? s.eligible.intimate };
    const held = (reason: string) => {
      if (r.ready) invalidate(r);
      out.outcome = "HELD";
      out.reasonCode = reason;
    };
    if (!where || !validPreview(s, r, r.preview)) return held("DRAFT_NOT_READY");
    row.answerVersion = Math.max(row.answerVersion, r.clock + 1);
    r.previous = row;
    sequences.set(s.target, row.answerVersion);
    r.clock = row.answerVersion - 1;
    const checked = checkDeskDraft(eligible, target, { targets: [row], questions: [] }, false, [whereWithPost(s, where)]);
    if ("state" in checked) {
      if (r.ready) invalidate(r);
      if (checked.state === "GUIDANCE") {
        out.outcome = "UNAVAILABLE";
        out.reasonCode = "NO_SUPPORTED_FORM";
      } else if (checked.missing?.length && checked.target === s.target &&
                 checked.missing.every(name => editableFields.includes(name as Field))) {
        out.outcome = "WAITING";
        out.reasonCode = checked.state === "INVALID" ? "INVALID_FIELDS" : "MISSING_FIELDS";
        out.questions = checked.missing as Field[];
      } else held("DRAFT_NOT_READY");
      return;
    }
    out.answerVersion = row.answerVersion;
    if (r.ready && (r.ready.binding.answerVersion !== row.answerVersion || r.ready.binding.reason !== target.type)) {
      return held("DRAFT_NOT_READY");
    }
    if (r.ready && Date.now() >= r.ready.expiresAt) return held("NUMBER_EXPIRED");
    if (!r.ready) {
      if (!issue || !pending) return held("NUMBER_UNAVAILABLE");
      const active = current(r);
      if (!active) return held("NUMBER_UNAVAILABLE");
      const controller = pending;
      const preview = r.preview;
      const ticket = issue.checked(checked, row.answerVersion);
      if (!ticket) return held("NUMBER_UNAVAILABLE");
      const body = issueDraft(checked, () => ticket.requestId);
      if ("state" in body || preview !== r.preview || !validPreview(s, r, preview) || r.previous !== row) {
        controller.abort();
        return held("NUMBER_UNAVAILABLE");
      }
      const { caseId, account, origin, session } = active.context;
      const host = bindingHost(where.site, origin);
      if (!host) { controller.abort(); return held("NUMBER_UNAVAILABLE"); }
      const binding = { caseId, account, origin: host, session, site: where.site,
        grant: grant.grant, purpose: "REPORT", action: "report", target: s.target, version: r.version,
        reason: target.type, answerVersion: row.answerVersion };
      r.ready = { binding, body, controller, expiresAt: ticket.expiresAt, scope: scope(s, target.type, "description") };
      if (Number.isFinite(ticket.expiresAt)) {
        const timeout = setTimeout(() => {
          if (r.ready?.controller === controller) ports.changed?.();
        }, Math.max(1, ticket.expiresAt - Date.now() + 1));
        controller.signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
      }
    }
    out.account = r.ready.binding.account;
    out.expiresAt = r.ready.expiresAt;
    out.draft = { ...r.ready.body };
    out.outcome = "READY";
    out.reasonCode = "DRAFT_PREPARED";
  }

  function workFor(s: Source, r: RecordState, stage: Stage, grant: Grant) {
    if (!stage.type || stage.questions.length || stage.hold || stage.guide || !validPreview(s, r, r.preview)) return;
    const preview = r.preview;
    const target = desk.prepare(r.ref, stage.type, preview.previewRef, () => current(r)?.grant,
      () => validPreview(s, r, preview) ? preview.previewRef : undefined, stage.facts);
    if (!("purpose" in target)) return;
    const plan = planFor(s, stage, target);
    if ("state" in plan) return plan;
    const input = { ...target, ...plan, target: s.target, answers: answerFields(plan, stage, s) };
    return { source: s, record: r, stage, grant, target, input };
  }

  function evaluate(issue?: Issue, pending?: AbortController) {
    const list: Display[] = [];
    const groups = new Map<string, Work[]>();
    const outputs = new Map<string, Display>();
    // Include answers whose previews are still pending. Never issue on a partial group
    // when another member has already given a contradictory answer.
    const conflicts = new Set<string>();
    const values = new Map<string, Answer>();
    for (const record of records.values()) {
      const s = current(record)?.source;
      if (!s || ports.occupied?.(s.target) || !s.applicable || s.excluded || record.edits.exception) continue;
      const stage = inspect(s, record);
      if (!stage.type || stage.guide || stage.hold) continue;
      const field = s.post.service === "VIDEO" ? "description" : "consent";
      const value = stage.answers[field];
      if (value === undefined) continue;
      const key = scope(s, stage.type, field);
      if (values.has(key) && values.get(key) !== value) conflicts.add(key);
      values.set(key, value);
    }
    let caseId = "";
    for (const ref of desk.formRefs()) {
      const s = desk.formSource(ref);
      const where = s && location(s);
      if (!s || !where || closed || ports.occupied?.(s.target)) continue;
      // Do not turn every location on a public page into a draft. Preserve
      // independently substantiated claims and directly supplied clues.
      if (s.discovery && !s.match && !s.applicable && !("qualified" in desk.evidence(ref))) continue;
      caseId = s.eligible.caseId;
      const out: Display = { ref, site: where.site, version: where.version, target: s.target,
        outcome: "HELD", reasonCode: "DRAFT_NOT_READY", questions: [], reasons: [], editable: [] };
      list.push(out);
      outputs.set(ref, out);
      if (!permissions.has(where.site)) continue;
      if (recheckExceptions.has(where.site)) {
        out.reasonCode = "CHECK_EXCEPTIONS";
        continue;
      }
      const r = register(s, where.site);
      const active = current(r);
      if (!active) continue;
      const stage = inspect(s, r);
      out.reasons = stage.reasons;
      out.reason = stage.type;
      if (s.canDescribe && stage.facts.forPost) out.editable.push("change");
      if (s.applicable && stage.type !== "IMPERSONATION" && !r.edits.exception) {
        if (where.service === "PROFILE" || stage.type === "NCII") out.editable.push("private");
        if (where.service === "PROFILE") out.editable.push("ageAtCreation");
        if (stage.guide !== "AGE_RESTRICTION" &&
            (stage.answers.consent !== undefined || stage.questions.includes("consent"))) out.editable.push("consent");
        if (stage.type === "SYNTHETIC") out.editable.push("change");
      }
      const sharedField = s.post.service === "VIDEO" ? "description" : "consent";
      if (stage.type && conflicts.has(scope(s, stage.type, sharedField)) && !stage.hold && !stage.guide) {
        if (r.preview || r.ready) invalidate(r);
        out.reasonCode = "CONFLICT";
        out.questions = [sharedField];
      } else if (stage.hold) {
        out.reasonCode = stage.hold;
        if (stage.hold === "EXCEPTION") out.outcome = "EXCLUDED";
      } else if (stage.guide) {
        out.outcome = "UNAVAILABLE";
        out.reasonCode = stage.guide;
      } else if (stage.questions.length) {
        out.outcome = "WAITING";
        out.reasonCode = stage.invalidAge && stage.questions.includes("ageAtCreation") ? "INVALID_FIELDS" : "MISSING_FIELDS";
        out.questions = stage.questions;
      } else {
        const work = workFor(s, r, stage, active.grant);
        if (!work) continue;
        if ("state" in work) {
          out.outcome = "UNAVAILABLE";
          out.reasonCode = "NO_SUPPORTED_FORM";
          continue;
        }
        if (where.service === "VIDEO") out.editable.push("medium", "description", "timeRange");
        const key = scope(s, work.target.type, "description");
        const bucket = groups.get(key) ?? [];
        bucket.push(work);
        groups.set(key, bucket);
      }
    }
    for (const group of groups.values()) {
      const previous = Object.fromEntries(group.flatMap(w => w.record.previous ? [[w.source.target, w.record.previous]] : []));
      const shared = shareAnswers({ targets: group.map(w => w.input), previous });
      for (const w of group) {
        const out = outputs.get(w.record.ref)!;
        const row = "targets" in shared && shared.targets.find(item => item.target === w.source.target);
        if (row) publish(w, row, out, w.record.ref === issue?.ref ? issue : undefined, pending);
        else {
          if (w.record.preview || w.record.ready) invalidate(w.record);
          out.reasonCode = "CONFLICT";
        }
      }
    }
    const questions = new Map<string, { field: Field; refs: string[]; targets: string[] }>();
    for (const out of list) {
      const s = desk.formSource(out.ref);
      if (!s || !out.reason) continue;
      for (const field of out.questions) {
        const key = field === "consent" && records.get(out.ref)?.ownPermission
          ? JSON.stringify([out.ref, field]) : field === "ageAtCreation"
          ? declaration(s, field) : scope(s, out.reason, field);
        const q = questions.get(key) ?? { field, refs: [], targets: [] };
        q.refs.push(out.ref);
        q.targets.push(out.target);
        questions.set(key, q);
      }
    }
    const result = reportCase({ caseId, entries: [] }, list.map(({ target, outcome, reasonCode }) =>
      ({ target, outcome, reasonCode })), []);
    return { list, questions: [...questions.values()], report: "report" in result ? result.report : undefined };
  }

  // B05 must still atomically reserve and consume this approval at send time.
  function approve(ref: string, shown: Report, version: number) {
    const displayed = evaluate().list.find(item => item.ref === ref);
    if (displayed?.draft?.requestId !== shown.requestId) return;
    const r = records.get(ref);
    const active = r && current(r);
    if (!r?.ready || !active || Date.now() >= r.ready.expiresAt || r.ready.controller.signal.aborted || !validPreview(active.source, r, r.preview) ||
        version !== r.ready.binding.answerVersion || shown.requestId !== r.ready.body.requestId) return;
    const { binding, controller, body } = r.ready;
    if (shown.formId !== body.formId || shown.category !== body.category || shown.postId !== body.postId) return;
    const result = approveDraft({ binding, body: shown, postVersion: r.version, grantRecord: active.grant,
      approved: true, active: true, restored: false, sent: false });
    if ("once" in result) return { ...result, signal: controller.signal, preview: r.preview,
      grantRecord: structuredClone(active.grant), expiresAt: r.ready.expiresAt };
  }

  function discardNumber(ref: string, requestId: string) {
    const r = records.get(ref);
    if (r?.ready?.body.requestId === requestId) invalidate(r);
  }

  // D13 owns the latest receipt. Sent posts are absent from evaluate(), and the
  // delivery ticket's deadline no longer limits a local check of an existing report.
  function supplement(target: string, body: Report, entry: Entry, answers?: Record<string, Answer>) {
    if (closed || entry?.code !== "NEED_INFO" || !report(body) || (ports.occupied && !ports.occupied(target))) return;
    const r = [...records.values()].find(item => item.ready?.binding.target === target);
    const active = r && current(r);
    if (!r?.ready || !active || !r.previous || r.ready.controller.signal.aborted || recheckExceptions.has(r.site)) return;
    const { source: s, context, grant } = active;
    const { ready, previous } = r;
    const { binding, body: original, scope: group } = ready;
    if (body.requestId !== original.requestId || body.postId !== original.postId ||
        body.formId !== original.formId || body.category !== original.category ||
        s.target !== target || binding.site !== r.site || binding.version !== r.version ||
        binding.caseId !== context.caseId || binding.account !== context.account ||
        binding.session !== context.session || binding.origin !== bindingHost(r.site, context.origin) ||
        binding.grant !== grant.grant || binding.answerVersion !== previous.answerVersion ||
        group !== scope(s, binding.reason, "description")) return;
    const stage = assess(desk, s, r.edits, r.preferred);
    const work = workFor(s, r, stage, grant);
    const where = location(s);
    if (!where || !work || "state" in work || work.target.type !== binding.reason) return;

    // D11 can have supplied a common answer from a neighbour at preparation time.
    // Use only still-qualified sources in that same group, never a cached answer.
    const peers: QuestionTarget[] = [];
    for (const other of work.input.common.length ? records.values() : []) {
      if (other === r || other.site !== r.site) continue;
      const peer = current(other);
      if (!peer || scope(peer.source, binding.reason, "description") !== group) continue;
      const assessment = assess(desk, peer.source, other.edits, other.preferred);
      if (assessment.type !== binding.reason || assessment.guide || assessment.hold) continue;
      // As in evaluate(), a conflicting edit matters even before the next preview.
      for (const field of work.input.common) {
        const value = assessment.answers[field];
        if (value !== undefined && value !== previous.answers[field]) return;
      }
      const member = workFor(peer.source, other, assessment, peer.grant);
      if (member && "input" in member) peers.push(member.input);
    }
    const eligible = { ...s.eligible, intimate: stage.facts.private ?? s.eligible.intimate };
    const result = prepareSupplement({ eligible, target: work.target, post: whereWithPost(s, where),
      input: work.input, peers, previous, body: original, entry, answers });
    if (result && result.questions.every(field => editableFields.includes(field as Field)) &&
        r.ready === ready && r.previous === previous && validPreview(s, r, r.preview)) return result;
  }

  return { supplement, discardNumber, allow, withdraw, edit, exceptAccounts, choose, prepare, review: () => evaluate(), approve, allowed: (site: Site) => permissions.has(site),
    close() {
      closed = true;
      for (const site of permissions.keys()) withdraw(site);
      sequences.clear();
      recheckExceptions.clear();
      suppressed.clear();
      corrected.clear();
      replaced.clear();
    } };
}

const editableFields: Field[] = ["ageAtCreation", "consent", "description", "change", "medium", "timeRange"];
function whereWithPost(source: Source, where: Location) {
  const { duration, alias, displayName } = source.post;
  return { ...where, duration, alias, displayName };
}
