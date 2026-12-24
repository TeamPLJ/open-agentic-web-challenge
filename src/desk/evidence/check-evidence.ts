import { isCandidateNumber, isPostId, isSiteService, isVersion, sameKey } from "../candidates/dedup-candidate.ts";
import { isExactText, isRecord, isText, type HarmType } from "../eligibility/check-eligibility.ts";

/** `version` is the post version the reasons apply to. */
export type ReasonResult = { candidate: string; version: number; reasons: HarmType[] };

/** `facts` is the statement's `id` and `evidenceVersion` its `revision`. */
export type DraftResult = {
  qualified: true;
  basisFor: string;
  basisVersion: number;
  reasons: HarmType[];
  person: string;
  facts: string;
  evidenceVersion: number;
};

export type EvidenceResult = ReasonResult | DraftResult | { state: "HOLD" };

const HOLD = { state: "HOLD" } as const;

/** The evidence codes that stand for a reason. Any other code is ignored. */
const REASONS = new Map<unknown, HarmType>([
  ["NO_CONSENT", "NCII"],
  ["FALSE_BIO", "IMPERSONATION"],
  ["CHANGE_DESCRIPTION", "SYNTHETIC"],
]);

/** How the account may relate to the victim. `AUTHORIZED` and unknown values hold. */
const OPEN_RELATIONS: readonly unknown[] = [undefined, "OTHER", "COMPROMISED"];

/**
 * The rules both kinds of input share: no conflict, a known `relation`, and only
 * the reasons the victim named. Returns null when nothing may be reported.
 */
function narrowReasons(input: Record<string, unknown>, found: readonly HarmType[]): HarmType[] | null {
  const { conflict, relation, types } = input;
  if (conflict !== undefined && conflict !== false) return null;
  if (!OPEN_RELATIONS.includes(relation)) return null;
  if (types !== undefined && !Array.isArray(types)) return null;
  const reasons = [...new Set(found)].filter((reason) => {
    // The victim's own account, taken over, is not someone impersonating them.
    if (relation === "COMPROMISED" && reason === "IMPERSONATION") return false;
    return types === undefined || types.includes(reason);
  });
  return reasons.length > 0 ? reasons : null;
}

/** Classifies evidence codes. The reasons alone prepare no draft. */
function classifyReasons(input: Record<string, unknown>): EvidenceResult {
  const { candidate, basisFor, facts, version, basisVersion } = input;
  if (!isCandidateNumber(candidate) || basisFor !== candidate) return HOLD;
  if (!isVersion(version) || basisVersion !== version) return HOLD;
  if (!Array.isArray(facts)) return HOLD;
  const found = facts.flatMap((fact) => REASONS.get(fact) ?? []);
  const reasons = narrowReasons(input, found);
  return reasons ? { candidate, version, reasons } : HOLD;
}

/** Answers that describe no change, compared trimmed and lower-cased. */
const UNKNOWN_CHANGE: readonly string[] = ["", "모름", "미확인", "unknown", "not sure", "i don't know"];

function describesChange(change: unknown): boolean {
  return typeof change === "string" && !UNKNOWN_CHANGE.includes(change.trim().toLowerCase().replaceAll("’", "'"));
}

/** Ignores case and final periods. */
function foldSentence(text: string): string {
  return text.toLowerCase().replace(/\.+$/, "");
}

/**
 * True when the whole bio is one of the sentences that claim to be `identity`.
 * The bio is the other side's text: it is only compared, never followed.
 */
function claimsIdentity(bio: unknown, identity: unknown): boolean {
  if (typeof bio !== "string" || typeof identity !== "string" || foldSentence(identity).trim() === "") return false;
  const sentences = [`${identity} 본인입니다`, `I am ${identity}`, `Official account of ${identity}`];
  return sentences.map(foldSentence).includes(foldSentence(bio));
}

/**
 * The post as `"service/postId"`, if `key` and the looked-up `publication` are
 * that same post of this case and site, in the version being judged.
 */
function boundPost(input: Record<string, unknown>): string | null {
  const { key, version, site, caseId, publication } = input;
  if (!isText(caseId) || !isRecord(publication) || !isVersion(version) || publication.version !== version) return null;
  const { service, postId } = publication;
  if (!isSiteService(site, service) || !isPostId(postId) || !Array.isArray(key)) return null;
  // The site and service are known strings once they have passed the check above.
  const post = [caseId, site, service, postId] as string[];
  return sameKey(post, key) ? `${service}/${postId}` : null;
}

/** A field a reason is read from may be left out, but never read in another type: `"true"` is not a yes. */
function hasWellTypedReasonFields(claim: Record<string, unknown>): boolean {
  const flags = [claim.denied, claim.private, claim.unauthorized];
  const texts = [claim.change, claim.identity];
  return (
    flags.every((value) => value === undefined || typeof value === "boolean") &&
    texts.every((value) => value === undefined || typeof value === "string")
  );
}

/** Exclusions also take precedence over a newly verified material link. */
function permitsPost(claim: Record<string, unknown>, post: string): boolean {
  const { exceptions } = claim;
  if (exceptions === undefined) return true;
  // An entry that cannot be read might have meant this post.
  return Array.isArray(exceptions) && Array.from(exceptions).every(isExactText) && !exceptions.includes(post);
}

/** Issued inside the tab only, from an independent equality check. Neither a
 * K04 similarity nor a field in an incoming claim or model proposal can supply it. */
export type MaterialProof = {
  key: readonly string[]; version: number; candidate: string; person: string;
  facts: string; revision: number; material: string; reference: string;
  basis: "SAME_CONTENT"; materialRevision: number;
};

/** These facts come from the subject, never from the similarity of two aliases. */
export function accountFacts(claim: Record<string, unknown>, site: string, alias: unknown) {
  if (claim.accounts === undefined) return;
  if (!Array.isArray(claim.accounts)) return "UNKNOWN";
  const seen = new Set<string>();
  let result: "AUTHORIZED" | "OTHER" | "COMPROMISED" | "UNKNOWN" | undefined;
  for (const fact of claim.accounts) {
    if (!isRecord(fact) || (fact.site !== "VIDEO" && fact.site !== "SOCIAL") || !isExactText(fact.alias) ||
        !/^[A-Za-z0-9_.]{1,30}$/.test(fact.alias) || typeof fact.own !== "boolean" ||
        typeof fact.allowed !== "boolean" || typeof fact.takenOver !== "boolean" ||
        (fact.takenOver && (!fact.own || fact.allowed))) return "UNKNOWN";
    const ref = fact.site + "/" + fact.alias;
    if (seen.has(ref)) return "UNKNOWN";
    seen.add(ref);
    // A listing has no alias. It cannot rule out a declared account exception
    // until the current version's public post identifies the account.
    if (site === fact.site && !isExactText(alias)) return "UNKNOWN";
    if (site === fact.site && alias === fact.alias) {
      result = fact.takenOver ? "COMPROMISED" : fact.own || fact.allowed ? "AUTHORIZED" : "OTHER";
    }
  }
  return result;
}

function extendedReasons(input: Record<string, unknown>, claim: Record<string, unknown>, publication: Record<string, unknown>,
  reasons: HarmType[], proof?: MaterialProof) {
  if (!Array.isArray(input.types) || !Array.isArray(claim.targets) || !Array.from(claim.targets).every(isExactText) ||
      input.conflict !== false || publication.public !== true || publication.code !== "MATCH" ||
      publication.site !== input.site || !isExactText(publication.alias)) return [];
  const relation = accountFacts(claim, String(input.site), publication.alias);
  const scope = claim.copies;
  const same = proof?.basis === "SAME_CONTENT" && isRecord(scope) && isExactText(scope.material) &&
    proof.material === scope.material && isExactText(proof.reference) && isVersion(proof.materialRevision) &&
    proof.person === input.person && proof.revision === claim.revision && proof.facts === claim.id &&
    proof.candidate === input.candidate && proof.version === input.version && Array.isArray(proof.key) &&
    Array.isArray(input.key) && sameKey(proof.key, input.key);
  return reasons.filter(reason => {
    if (reason === "IMPERSONATION") return relation === "OTHER" && input.relation === relation;
    if (!same || !isRecord(scope) || !Array.isArray(scope.sites) ||
        !scope.sites.every(site => site === "SOCIAL" || site === "VIDEO") || !scope.sites.includes(input.site)) return false;
    if (reason === "NCII") return scope.denied === true;
    return describesChange(scope.change) && scope.change === claim.change;
  });
}

/** The reasons the statement and the public post support, in a fixed order. */
function statedReasons(claim: Record<string, unknown>, relation: unknown, bio: unknown): HarmType[] {
  const reasons: HarmType[] = [];
  if (claim.denied === true && claim.private === true) reasons.push("NCII");
  if (describesChange(claim.change)) reasons.push("SYNTHETIC");
  if (claim.unauthorized === true && relation === "OTHER" && claimsIdentity(bio, claim.identity)) {
    reasons.push("IMPERSONATION");
  }
  return reasons;
}

/** Connects a statement to the post looked up now, to say what a draft may cover. */
function connectStatement(input: Record<string, unknown>, proof?: MaterialProof): EvidenceResult {
  const { candidate, version, person, claim, publication, relation } = input;
  if (!isCandidateNumber(candidate) || !isText(person) || !isRecord(claim) || !isRecord(publication)) return HOLD;
  if (!hasWellTypedReasonFields(claim)) return HOLD;
  const post = boundPost(input);
  if (post === null || !isVersion(version) || !Array.isArray(claim.targets) || !permitsPost(claim, post)) return HOLD;
  const { id, revision } = claim;
  if (!isText(id) || !isVersion(revision)) return HOLD;
  const facts = accountFacts(claim, String(input.site), publication.alias);
  if (facts === "AUTHORIZED" || facts === "UNKNOWN" ||
      (facts && relation !== undefined && relation !== facts)) return HOLD;
  const found = statedReasons(claim, relation, publication.bio);
  const applicable = claim.targets.includes(post) ? found : extendedReasons(input, claim, publication, found, proof);
  const reasons = narrowReasons(input, applicable);
  if (!reasons) return HOLD;
  return { qualified: true, basisFor: candidate, basisVersion: version, reasons, person, facts: id, evidenceVersion: revision };
}

/**
 * Says which report reasons the evidence on one candidate post supports. Pure: it
 * neither calls a tool nor stores anything. Input it cannot read is HOLD.
 *
 * With a `claim` the statement is connected to the post and `facts` is ignored;
 * without one the evidence codes in `facts` are only classified.
 *
 * The caller's part:
 * - `publication` is the allowed public material of the post, looked up now.
 *   Hand on the `key`, `candidate` and `version` D08 gave for that lookup.
 * - `claim` is the statement of this case's own victim.
 * - The eligibility check (D02) returns no `types` with a statement. Add the
 *   victim's `types` to the input itself: `claim.types` is not read.
 * - Work out `relation` and `conflict` by comparing with the source state. They
 *   are only checked here, and prove no permission.
 * - A `HOLD` carries no candidate number: keep it with its input to report it.
 * - A result is derived data: discard it on withdrawal or at the end of the case.
 */
export function checkEvidence(input: unknown, proof?: MaterialProof): EvidenceResult {
  if (!isRecord(input)) return HOLD;
  return input.claim === undefined ? classifyReasons(input) : connectStatement(input, proof);
}
