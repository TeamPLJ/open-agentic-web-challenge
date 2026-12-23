// Input and output shapes shared by the two R11 seams: planStatusCheck and settleStatusReply.

// The latest lookup state of one request in this tab.
export type History =
  | "UNKNOWN" // sent, result not known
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
  registration?: string;
  enabled?: boolean;
};

export type SettleInput = {
  attempt: Attempt;
  history: History;
  reply: StatusReply;
};

export type SettleResult = {
  history: History;
  autoCheck: boolean;
  holdSubmit: boolean;
};
