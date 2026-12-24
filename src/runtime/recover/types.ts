// Input and output shapes shared by the two R11 seams: planStatusCheck and settleStatusReply.

import type { Position, Site } from "../../platform/common.ts";
import type { Candidate } from "../../platform/notice/index.ts";
import type { Lookup } from "../../platform/status/index.ts";

export type NoticePosition = Position & { site: Site };

// A notification kept back, in the shape P13 takes it.
export type HeldNotice = { noticeFor: string; notice: NoticePosition };

// The latest lookup state of one request in this tab.
export type History =
  | "UNKNOWN" // sent, result not known
  | "RECEIVING"
  | "AWAITING_CLOSE"
  | "NOT_ACCEPTED_FINAL"
  | "CHECKING"
  | "PENDING"
  | "LOOKUP_FAILED"
  | "NOT_FOUND"
  | "NEED_INFO"
  | "RESOLVED"
  | "DECLINED"
  | "NO_ACTION";

// A verified original attempt, as listed in `requests`.
export type RequestRef = { site: string; requestId: string };

// The original attempt with the case and account it was sent under.
export type Attempt = RequestRef & { caseId: string; account: string };

// The auto-check window the visitor consented to for one request. `now`, `nextAt` and `expires` share one integer unit.
export type SessionScope = Attempt & {
  session: string;
  remaining: number;
  nextAt: number;
  expires: number;
  enabled: boolean;
  interval: number;
};

// The STATUS grant issued for this lookup.
export type StatusGrant = {
  caseId: string;
  sites: string[];
  grant: string;
  active: boolean;
  purposes: string[];
  requestIds: string[];
  sessionScope?: SessionScope;
};

export type PlanInput = RequestRef & {
  caseId: string;
  requests: RequestRef[];
  newGrant: StatusGrant;
  spent: string[];
  login: boolean;
  fresh: boolean;
  retry: boolean;
  history: History;
  retries: number;
  sameTab?: boolean;
  manualRecheck?: boolean;
  report?: boolean;
  manualFollowup?: boolean;
  attempt?: Attempt;
  sessionScope?: SessionScope;
  session?: string;
  account?: string;
  now?: number;
};

// The one status request handed to R08.
export type StatusCheck = {
  site: string;
  action: "report_status";
  args: { requestId: string };
  statusReads: 1;
  retries: number;
};

export type PlanStopped = { state: "STOP"; calls: 0 };
export type PlanResult = StatusCheck | PlanStopped;

// The P10 report_status reply. NOT_FOUND and LOOKUP_FAILED carry a code only.
export type StatusReply = {
  code: string;
  site?: string;
  requestId?: string;
  expiresAt?: number;
  registration?: string;
  enabled?: boolean;
};

export type SettleInput = {
  attempt: Attempt;
  history: History;
  report?: boolean;
  reply: StatusReply;
  // The rest is for a cancellation only, told apart by `registration`.
  registration?: string;
  held?: HeldNotice[];
  consented?: boolean; // consent to receive this registration's notices
  account?: string; // the account that read `current`
  protectionRequestId?: string; // number of the enrolment request, as the tab kept it
  current?: Lookup; // P10 lookup of the enrolment request
  existingPosts?: NoticePosition[]; // confirmed to still exist, within the allowed lookup
};

export type SettleResult = {
  history: History;
  autoCheck: boolean;
  holdSubmit: boolean;
  holdCancel?: boolean;
  held?: HeldNotice[];
  deliver?: Candidate[];
};
