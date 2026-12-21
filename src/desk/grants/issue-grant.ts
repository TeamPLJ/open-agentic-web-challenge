/** The seven consent items. "lookup" is one item that allows two purposes. */
export type Consents = {
  lookup: boolean;
  report: boolean;
  fingerprint: boolean;
  pastFace: boolean;
  protect: boolean;
  notice: boolean;
  statusCheck: boolean;
};

export type Purpose = "ACCOUNT" | "PUBLIC" | "REPORT" | "STATUS" | "HASH" | "FACE_PAST" | "PROTECT" | "NOTICE";

export type IssueInput = {
  caseId: string;
  sites: string[];
  grant: string;
  purposes: Purpose[];
  consents?: Partial<Consents>;
  requestIds?: unknown[];
  /** Output only. Any value sent here is ignored and recomputed. */
  active?: unknown;
};

export type Grant = {
  caseId: string;
  sites: string[];
  grant: string;
  purposes: Purpose[];
  active: boolean;
  requestIds: string[];
};

const PURPOSES_BY_CONSENT: Record<keyof Consents, Purpose[]> = {
  lookup: ["ACCOUNT", "PUBLIC"],
  report: ["REPORT"],
  fingerprint: ["HASH"],
  pastFace: ["FACE_PAST"],
  protect: ["PROTECT"],
  notice: ["NOTICE"],
  statusCheck: ["STATUS"],
};

/** A fresh rejected result each time, so callers never share arrays between rejections. */
function rejected(): Grant {
  return { caseId: "", sites: [], grant: "", purposes: [], active: false, requestIds: [] };
}

/** The purposes the victim has consented to, with "lookup" expanded to both of its purposes. */
function consentedPurposes(consents: Partial<Consents> | undefined): Set<Purpose> {
  const allowed = new Set<Purpose>();
  for (const item of Object.keys(PURPOSES_BY_CONSENT) as (keyof Consents)[]) {
    if (consents?.[item] === true) {
      for (const purpose of PURPOSES_BY_CONSENT[item]) allowed.add(purpose);
    }
  }
  return allowed;
}

/**
 * The D05 issuance seam. Pure: it reads and writes nothing and makes no
 * external call. The result is always recomputed; any `active` in the input is ignored.
 */
export function issueGrant(input: IssueInput): Grant {
  if (typeof input.caseId !== "string" || input.caseId.trim() === "") return rejected();
  if (!Array.isArray(input.sites) || input.sites.length === 0) return rejected();

  const allowed = consentedPurposes(input.consents);
  const purposes = input.purposes.filter((purpose) => allowed.has(purpose));
  if (purposes.length === 0) return rejected();

  return {
    caseId: input.caseId,
    sites: [...input.sites],
    grant: input.grant,
    purposes,
    active: true,
    requestIds: [],
  };
}
