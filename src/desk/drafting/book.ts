import type { Composition, DraftFailure, DraftInput, EvidenceKind } from "./drafter.ts";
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
import { formOptions, answerFields, assess, planFor, scope, type Field, type Edits, type Source, type Stage } from "./facts.ts";

export type Location = Versioned & { site: Site };
export type Preview = Location & {
  account: string; session: string; space: number; previewRef: string;
  /** A site session or post change revokes the reference even when its path looks identical. */
  signal: AbortSignal;
  peer?: import("./preview.ts").SitePeer;
};
export type Ticket = { requestId: string; expiresAt: number };
type Check =
  | { ref: string; readyToDraft: () => void }
  | { ref: string; checked: (item: Omit<Report, "requestId">, version: number) => Ticket | undefined };
export type Ports = {
  preview: (where: Location, signal: AbortSignal) => Promise<Preview | undefined>;
  refresh: (ref: string, signal: AbortSignal) => Promise<boolean>;
  // B05 supplies an issuer bound to the current site tag. No local fallback or write port.
  issue?: (where: Location, signal: AbortSignal) => string;
  number?: (preview: Preview, signal: AbortSignal) => Promise<Ticket | undefined>;
  suggest?: (where: Location, reasons: HarmType[]) => HarmType | undefined;
  // An active visitor restriction can only reduce this queue. It cannot
  // authorize a read, a draft or an approval.
  reviewStatus?: (post:Source["post"]) => "REVIEW_EXCLUDED" | "REVIEW_UNKNOWN" | undefined;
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
  composition?: Composition;
  // Scope for consecutive local Y1 answers, never a preference sent to the model.
  answerCategory?: HarmType;
  draftHeld?: DraftFailure;
  confirmedMaterial?: symbol;
  ownPermission?: boolean; shared: Map<Field, Confirmation>; clock: number; previous?: SharedTarget; ready?: Ready; preview?: Preview;
  pending?: AbortController; observed?: AbortController;
};
type Work = {
  source: Source; record: RecordState; stage: Stage; grant: Grant; target: DraftTarget; input: QuestionTarget;
};
export type Display = Item & {
  options?:ReturnType<typeof formOptions>; prioritized?:boolean;
  ref: string; version: number; site: Site; reasons: HarmType[]; reason?: HarmType;
  request?: string; draftFailure?: DraftFailure;
  questions: Field[]; editable: Field[]; draft?: Report; answerVersion?: number; expiresAt?: number; account?: string;
};
type PreparedDrafter = (input: DraftInput, signal: AbortSignal, current: () => boolean, failed:(reason:DraftFailure)=>void) => Promise<Composition | undefined>;
type Permission = { draft?:PreparedDrafter; grant: Grant; publicSignal: AbortSignal; life: AbortController };

function location(source: Source): Location | undefined {
  const { site, postId, version } = source.post;
  if ((site !== "VIDEO" && site !== "SOCIAL") || !versioned(source.post, site)) return;
  return { site, service: source.post.service, postId, version };
}

// A ranking cannot settle which reason a video description belongs to.
function fixedVideoReason(stage: Stage, preferred: HarmType | undefined, options: DraftInput["options"]) {
  return stage.type && options[stage.type] === "Y1" && (preferred === stage.type || Object.keys(options).length === 1);
}

function invalidate(r: RecordState) {
  r.observed?.abort();
  r.pending?.abort();
  r.pending = undefined;
  r.observed = undefined;
  r.preview = undefined;
  r.ready?.controller.abort();
  r.ready = undefined;
  r.composition = undefined;
  r.answerCategory = undefined;
  delete r.draftHeld;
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
    r.confirmedMaterial = undefined;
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

  function allow(site: Site,draft?:PreparedDrafter) {
    const access = desk.access(site);
    if (closed || !access || access.signal.aborted) return false;
    if (permissions.get(site)?.publicSignal === access.signal) return true;
    withdraw(site);
    const { caseId, account, session } = access.context;
    const grant = issueGrant({ caseId, account, session, sites: [site], grant: crypto.randomUUID(),
      purposes: ["REPORT"], consents: { report: true } });
    if (!grant.active) return false;
    const life = new AbortController();
    permissions.set(site, { grant, life, draft, publicSignal: access.signal });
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

  function inspect(s: Source, r: RecordState): Stage & { suggested?: HarmType } {
    // Once a composition exists, its actual category governs questions,
    // preview, approval and delivery. A ranking is only a starting point.
    const category = r.preferred ?? r.composition?.category;
    const stage = assess(desk, s, r.edits, category);
    if (!category && !stage.questions.length && !stage.guide && stage.reasons.length > 1 && ports.suggest) {
      const where = location(s);
      let suggested: HarmType | undefined;
      try { suggested = where && ports.suggest(where, [...stage.reasons]); } catch { /* Keep all supported reasons. */ }
      const options = formOptions(s, stage);
      if (suggested && stage.reasons.includes(suggested) && options[suggested]) {
        // Preserve the local-only workflow. Do not turn live advice into a
        // permanent visitor choice when Drafter is connected.
        if (!permissions.get(r.site)?.draft) r.preferred = suggested;
        return { ...assess(desk, s, r.edits, suggested),
          suggested: Object.keys(options).length > 1 ? suggested : undefined };
      }
    }
    // The reason used to collect facts is not a choice between qualified forms.
    if (!stage.hold && !stage.guide && !stage.questions.length && stage.reasons.length > 1) {
      const options = formOptions(s, stage);
      if (Object.keys(options).length > 1 && !(category && options[category])) {
        return { ...stage, hold: "CHOOSE_REASON" as const };
      }
    }
    return stage;
  }

  function edit(ref: string, field: Field, value: Answer | null, group = true) {
    const r = records.get(ref);
    const before = r && current(r);
    if (!before || !r) return;
    const formAnswer = field === "description" || field === "medium" || field === "timeRange";
    const editing = (source:Source, item:RecordState) => formAnswer && item.answerCategory
      ? assess(desk, source, item.edits, item.answerCategory) : inspect(source, item);
    const original = editing(before.source, r);
    const reason = original.type;
    if (!reason) return;
    if (field === "operator") group = false;
    if (field === "consent") {
      if (value === "ORIGINAL_ONLY") {
        if (before.source.post.service !== "PROFILE" || original.answers.ageAtCreation !== "ADULT" ||
            original.facts.private !== true || !original.reasons.includes("SYNTHETIC")) return;
        group = false;
      }
      if (!group) r.ownPermission = true;
      if (r.ownPermission) group = false;
    }
    const key = field === "ageAtCreation" ? declaration(before.source, field) : scope(before.source, reason, field);
    const previous = r.shared.get(field);
    const existing = (item: RecordState, stage: ReturnType<typeof assess>) =>
      field === "consent" && item.edits.consent === "ORIGINAL_ONLY" ? item.edits.consent :
        field === "private" ? stage.facts.private : stage.answers[field];
    const unchanged = value !== null && value === existing(r, original);
    const confirmation = unchanged && previous ? previous : { scope: key };
    for (const item of records.values()) {
      const other = current(item);
      if (!other || item.edits.exception || other.source.excluded) continue;
      const currentStage = editing(other.source, item);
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
          else if (item.ready && !item.composition) item.preferred = currentStage.type;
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
      const prior = existing(item, currentStage);
      if (value !== null && prior === value) {
        if (group && item.edits[field] === value) item.shared.set(field, confirmation);
        else if (!group) item.shared.delete(field);
        continue;
      }
      invalidate(item);
      if (formAnswer && other.source.post.service==="VIDEO") item.answerCategory = reason;
      item.confirmedMaterial = undefined;
      item.edits[field] = value;
      if (field === "change" && item.edits.consent === "ORIGINAL_ONLY") {
        item.edits.consent = null;
        item.shared.delete("consent");
      }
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
      if (assess(desk, other.source, item.edits, item.preferred ?? item.answerCategory).type !== reason) {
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
      r.confirmedMaterial = undefined;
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
    if (!r || !active) return false;
    const stage = inspect(active.source,r);
    if (!stage.reasons.includes(type) || !formOptions(active.source,stage)[type]) return false;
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
  async function number(r: RecordState, preview: Preview, pending: AbortController, stillCurrent: () => boolean) {
    const ref = r.ref;
    let before: { item: Omit<Report, "requestId">; version: number } | undefined;
    evaluate({ ref, checked(item, version) {
      before = { item, version };
      return ports.number ? undefined : { requestId: ports.issue?.(preview, pending.signal) ?? "", expiresAt: Infinity };
    } }, pending);
    if (!before || !ports.number || pending.signal.aborted || r.preview !== preview) return;
    const ticket = await ports.number(preview, pending.signal);
    if (!ticket || preview !== r.preview || !stillCurrent() ||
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
    if (ports.reviewStatus?.(first.post)) return;
    const r = register(first, where.site);
    if (!current(r) || r.pending) return;
    if (validPreview(first, r, r.preview)) {
      if (!retry || (r.ready && r.ready.expiresAt > Date.now())) return;
      invalidate(r);
    }
    const draft=permissions.get(where.site)?.draft;
    const stage = inspect(first, r);
    const preferred = r.preferred;
    let composition: Composition | undefined;
    if (stage.questions.length || stage.guide || (stage.hold && !(draft && stage.hold==="CHOOSE_REASON"))) return;
    const pending = new AbortController();
    r.pending = pending;
    // Recheck authority and the visitor's selection across every await.
    // A changed model ranking alone cannot invalidate an eligible result.
    const stillCurrent = () => {
      if (pending.signal.aborted || r.pending !== pending) return false;
      const source = current(r)?.source;
      if (source && source.target===first.target && source.revision===first.revision &&
          source.correctionRevision===first.correctionRevision && permissions.get(where.site)?.draft===draft &&
          r.preferred===preferred && !ports.occupied?.(source.target) && !ports.reviewStatus?.(source.post)) return true;
      invalidate(r);
      return false;
    };
    const openPreview = async () => {
      if (where.service === "VIDEO" && !positive(first.post.duration)) {
        if (!await ports.refresh(ref, pending.signal)) return;
        if (pending.signal.aborted || !positive(current(r)?.source.post.duration)) return;
      }
      if (!stillCurrent()) return;
      const v = await ports.preview(where, pending.signal);
      if (!stillCurrent() || !validPreview(first, r, v)) return;
      r.preview = v;
      r.observed = pending;
      v.signal.addEventListener("abort", () => {
        invalidate(r);
        ports.changed?.();
      }, { once: true, signal: r.observed.signal });
      return v;
    };
    try {
      let v: Preview | undefined;
      if (draft) {
        const options=formOptions(first,stage);
        if (!Object.keys(options).length || (preferred && !options[preferred])) return;
        if (fixedVideoReason(stage, preferred, options)) {
          // Use the same live D10, shared answers and P07 checks as review.
          // Missing or invalid answers need only local questions, never wording.
          v = await openPreview();
          if (!v || !stillCurrent()) return;
          let ready = false;
          evaluate({ ref, readyToDraft() { ready = true; } });
          if (!ready) return;
        }
        r.draftHeld="unavailable";
        // D09 has already bound the statement to this publication. Keep private
        // evidence scoped to the forms that use it. An original-only permission
        // is not a declaration that all publication was denied.
        const confirmedEvidence: EvidenceKind[]=[];
        if (options.SYNTHETIC && stage.answers.change) confirmedEvidence.push("ALTERATION");
        if (options.IMPERSONATION) confirmedEvidence.push("OTHER_OPERATOR");
        if (options.NCII || options.SYNTHETIC==="F1") {
          if (stage.facts.private===true) confirmedEvidence.push("PRIVATE_MATERIAL");
          const denied="denied" in stage.facts ? stage.facts.denied : first.denied;
          if (denied===true) confirmedEvidence.push("SHARING_DENIED");
        }
        if (!stillCurrent()) return;
        const result=await draft({service:where.service,options,preferred,suggested:stage.suggested,confirmedEvidence},pending.signal,stillCurrent,
          reason=>{ if (stillCurrent()) r.draftHeld=reason; });
        const fresh=current(r)?.source;
        if (!fresh || !stillCurrent() || !result ||
            (preferred && preferred!==result.category) || options[result.category]!==result.formId) return;
        const selected=assess(desk,fresh,r.edits,result.category);
        if (selected.hold || selected.guide || selected.type!==result.category ||
            formOptions(fresh,selected)[result.category]!==result.formId) return;
        if (r.answerCategory && r.answerCategory!==result.category) {
          delete r.edits.description;
          r.shared.delete("description");
        }
        r.answerCategory=undefined;
        composition=result;
        delete r.draftHeld;
        if (selected.questions.length) {
          r.composition=result;
          return;
        }
      }
      v ??= await openPreview();
      if (!v || !stillCurrent() || !validPreview(first, r, v)) return;
      // A failed preview must not pin a new attempt to the previous answer.
      r.composition = composition;
      await number(r, v, pending, stillCurrent);
    } catch { /* No current preview means D10 holds just this item. */ }
    finally {
      if (r.pending === pending && r.composition && !r.ready) stillCurrent();
      if (r.pending === pending) r.pending = undefined;
      if (r.observed !== pending) pending.abort();
    }
  }

  function publish(work: Work, row: SharedTarget, out: Display, issue?: Check, pending?: AbortController) {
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
    if (issue && "readyToDraft" in issue) return issue.readyToDraft();
    if (permissions.get(r.site)?.draft && !r.composition) return held("DRAFT_NOT_READY");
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
    if (r.composition) out.request=r.composition.request;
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
    if (permissions.get(r.site)?.draft && (r.composition
      ? r.composition.formId !== plan.formId || r.composition.category !== target.type
      : !fixedVideoReason(stage, r.preferred, formOptions(s, stage)))) return;
    const input = { ...target, ...plan, target: s.target, answers: answerFields(plan, stage, s) };
    return { source: s, record: r, stage, grant, target, input };
  }

  function evaluate(issue?: Check, pending?: AbortController) {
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
      if (s.discovery && !s.askOperator && !s.pendingBio && !s.match && !s.applicable && !("qualified" in desk.evidence(ref))) continue;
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
      const restriction=ports.reviewStatus?.(s.post);
      if (restriction) {
        if (r.pending || r.ready || r.preview || r.composition || r.draftHeld) invalidate(r);
        out.reasonCode=restriction;
        if (restriction==="REVIEW_EXCLUDED") out.outcome="EXCLUDED";
        continue;
      }
      const stage = inspect(s, r);
      out.reasons = stage.reasons;
      out.reason = stage.hold === "CHOOSE_REASON" ? undefined : stage.type;
      if (stage.reasons.length>1 || stage.reasons.some(type=>type!==stage.type)) {
        out.options=formOptions(s,stage);
        out.prioritized=!!r.preferred && r.preferred===stage.type;
      }
      if (s.askOperator && typeof r.edits.operator === "boolean") out.editable.push("operator");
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
      } else if (r.draftHeld && !r.pending) {
        out.reasonCode = "DRAFT_MODEL_HELD";
        out.draftFailure=r.draftHeld;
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
    const stage = assess(desk, s, r.edits, r.preferred ?? r.composition?.category);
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
      const assessment = assess(desk, peer.source, other.edits, other.preferred ?? other.composition?.category);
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

  // Identical private descriptions can prompt a factual question, never a
  // shared allegation. The resulting link is local and conveys no approval.
  function relatedStatements() {
    function described(r: RecordState) {
      const source = current(r)?.source;
      if (!source || source.excluded || source.exception || source.materialBasis || source.denied === false ||
          r.edits.exception || r.edits.consent === true || r.ownPermission || recheckExceptions.has(r.site) ||
          typeof r.edits.change !== "string" || !r.edits.change.trim() ||
          !assess(desk,source,r.edits,r.preferred).reasons.includes("SYNTHETIC")) return;
      return {source,key:JSON.stringify([source.eligible.caseId,source.person,source.facts,
        source.correctionRevision,r.edits.change])};
    }
    const buckets = new Map<string,RecordState[]>();
    for (const r of records.values()) {
      if (!r.edits.change) continue;
      const facts=described(r);
      if (!facts) continue;
      const rows=buckets.get(facts.key) ?? [];
      rows.push(r);
      buckets.set(facts.key,rows);
    }
    function proposal(key:string,rows:RecordState[]) {
      const members=rows.map(r=>({ref:r.ref,version:r.version,site:r.site,target:current(r)!.source.target}));
      const previous=rows.map(r=>({link:r.confirmedMaterial,clock:r.clock}));
      function update(link?:symbol) {
        if (!rows.every((r,i)=>previous[i].clock===r.clock && previous[i].link===r.confirmedMaterial &&
            described(r)?.key===key)) return false;
        for (const r of rows) r.confirmedMaterial=link;
        return true;
      }
      const same=!!rows[0].confirmedMaterial && rows.every(r=>r.confirmedMaterial===rows[0].confirmedMaterial);
      return {members,same,confirm:()=>update(Symbol()),separate:()=>update()};
    }
    return [...buckets].flatMap(([key,rows])=>{
      if (rows.length<2) return [];
      const all=proposal(key,rows);
      if (all.same) return [all];
      // A later description must not dissolve or silently join a confirmed group.
      const prior=new Set(rows.map(r=>r.confirmedMaterial).filter(Boolean));
      return [...prior].flatMap(link=>{
        const subset=rows.filter(r=>r.confirmedMaterial===link);
        return subset.length>1 ? [proposal(key,subset)] : [];
      }).concat(all);
    });
  }

  function review() {
    const result = evaluate();
    const byRef = new Map(result.list.map(item=>[item.ref,item]));
    // A complete inventory is not an expansion of the draft or question queue.
    // This explains current material links only. D11 answer sharing still
    // checks the particular field, reason, version and consent scope.
    type Link = {basis:"SAME_CONTENT"|"DECLARED";permission:"DENIED"|"ALLOWED"|"UNCONFIRMED";
      members:{ref:string;version:number}[]};
    const links = new Map<string,Link>();
    const scopes: {ref:string;version:number;basis?:Link["basis"];exception?:Source["exception"]|"ACCOUNT";
      individual:boolean;permission:Link["permission"]}[] = [];
    const coverage = (closed ? [] : desk.candidateVersions()).map(row=>{
      const item = byRef.get(row.ref);
      if (ports.occupied?.(row.target)) return {...row,state:"OCCUPIED" as const};
      if (row.listedOnly) return {...row,state:"UNVERIFIED" as const};
      const source = desk.formSource(row.ref);
      if (!source || source.row.version !== row.version || source.target !== row.target)
        return {...row,state:"UNVERIFIED" as const};
      const record = records.get(row.ref);
      const active = record && current(record) ? record : undefined;
      const exception = source.exception ?? (active?.edits.exception ? "ACCOUNT" : undefined);
      const denied = active && "consent" in active.edits ? (typeof active.edits.consent === "boolean" ?
        !active.edits.consent : undefined) : source.denied;
      const permission = denied === true ? "DENIED" : denied === false ? "ALLOWED" : "UNCONFIRMED";
      if (item && item.version===row.version && permissions.has(row.site)) {
        scopes.push({ref:row.ref,version:row.version,basis:source.materialBasis,exception,
          individual:!!active?.ownPermission,permission});
      }
      if (source.excluded || item?.outcome === "EXCLUDED") return {...row,state:"EXCLUDED" as const};
      if (item?.reasonCode==="REVIEW_UNKNOWN") return {...row,state:"HELD" as const};
      if (!item || item.version !== row.version || item.target !== row.target)
        return {...row,state:"HELD" as const};
      if (source.materialBasis && source.material && source.applicable && active &&
          !active.ownPermission && item.reasonCode !== "CONFLICT" && item.reasonCode !== "CHECK_EXCEPTIONS") {
        const key = JSON.stringify([source.eligible.caseId,source.person,source.facts,source.revision,
          source.materialBasis,source.material,permission]);
        const link:Link = links.get(key) ?? {basis:source.materialBasis,permission,members:[]};
        link.members.push({ref:row.ref,version:row.version});
        links.set(key,link);
      }
      const ask = item.reasonCode === "INSUFFICIENT_EVIDENCE" && source.canDescribe;
      return {...row,state:ask || item.questions.length ? "QUESTION" as const : item.outcome};
    });
    const related=relatedStatements();
    const materialGroups=[...links.values()].filter(link=>link.members.length>1);
    for (const group of related) if (group.same) materialGroups.push({
      basis:"DECLARED",permission:"DENIED",members:group.members.map(({ref,version})=>({ref,version})),
    });
    return {...result,coverage,scopes,materialGroups,related};
  }

  // A cleared answer can restore the same visible fields without restoring the old review.
  const reviewRevision = (ref:string) => records.get(ref)?.clock;
  return { reviewRevision, supplement, discardNumber, allow, withdraw, edit, exceptAccounts, choose, prepare, review, approve, allowed: (site: Site) => permissions.has(site),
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
