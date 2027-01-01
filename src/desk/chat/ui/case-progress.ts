import { requestNumber } from "../../../platform/draft/index.ts";
import { serviceAt, validId } from "../../../platform/common.ts";
import { readReceipt } from "../../card/entry.ts";
import type { Delivery } from "../../card/report-delivery.ts";
import type { Site } from "../../investigation/intake.ts";

export const siteNames = { SOCIAL: "Weave", VIDEO: "Frame" };

// Keep the public locator distinct from request and receipt numbers.
export function postTitle(target: string, site?: Site) {
  const [service, id, ...extra] = target.split("/");
  const owner = site ?? (service === "VIDEO" ? "VIDEO" : "SOCIAL");
  if (!serviceAt(owner, service) || !validId(id) || extra.length) return "";
  const kind = { PROFILE: "profile", PHOTO: "photo", VIDEO: "video" }[service];
  return siteNames[owner] + " " + kind + " " + id;
}

const reasons = {
  AGE_RESTRICTION: "This form is unavailable because you were under 18 when the material was made.",
  PUBLICATION_ALLOWED: "You allowed publication, so this form is unavailable.",
  NO_SUPPORTED_FORM: "The site has no form for this type of report.",
  CHECK_EXCEPTIONS: "Confirm which accounts to exclude again.",
  EXCEPTION: "Excluded because of your account or sharing choices.",
  REVIEW_EXCLUDED: "Outside your current review criteria.",
  REVIEW_UNKNOWN: "On hold because the site label needed for review is missing.",
  INSUFFICIENT_EVIDENCE: "More evidence is needed for this post.",
  CHOOSE_REASON: "Choose a category in the draft panel to prepare one report for this post.",
  DRAFT_NOT_READY: "Check the current post and preview before preparing a draft.",
  MISSING_FIELDS: "Answer the remaining questions.",
  INVALID_FIELDS: "Correct the highlighted answers.",
  CONFLICT: "Check the answers that disagree.",
  NUMBER_EXPIRED: "The draft expired. Check the post again before approving a new draft.",
  NUMBER_UNAVAILABLE: "A request number is unavailable. This draft is on hold.",
  DRAFT_PREPARED: "Review this draft. It needs separate approval.",
  NO_EVIDENCE: "No evidence is available for this post.",
  CONSENTED_POST: "You allowed this post to be shared.",
  PRIVATE_POST: "This post is private.",
  EVIDENCE_CHECKED: "Evidence checked. Review the post before approval.",
  PUBLICATION_DENIED: "You did not allow this post to be shared.",
  POST_CHANGED: "The post changed. Check it again.",
  RECHECK_POST: "Check the current post on the site again.",
};

export function draftReason(code: string) {
  return Object.hasOwn(reasons, code) ? reasons[code as keyof typeof reasons] : "Check the post details.";
}

const refusals = {
  IN_PROGRESS: "A request is already in progress. Check the original number. Do not resend.",
  CONFLICT: "The request conflicts with an earlier one. Check the original number.",
  INVALID: "The site could not accept these details. Review the request.",
  NOT_FOUND: "The site could not find the item. Check the original request.",
  NOT_ACCEPTED_FINAL: "The report was not accepted. A new report requires new approval.",
  CANCEL_NOT_PROCESSED_FINAL: "The cancellation was not processed. Check protection on the site.",
};

export function refusalReason(code: Delivery["entry"]["rejectCode"]) {
  return code && Object.hasOwn(refusals, code) ? refusals[code] : "The site did not accept this request.";
}

type Search = { running: boolean; investigated: number; outstanding: number; state: string };
type Drafts = {
  prepare: Site[]; questions: number; invalid: boolean;
  ready: number; held: number; excluded: number; guidance: number;
};

// Keep the conversation local. Only counts, known sites and verified status
// codes may contribute text. Never copy text from the model or a form.
function draftTurn(view: Drafts) {
  const lines: string[] = [];
  if (view.held) lines.push(view.held === 1 ? "One post is on hold." : "Some posts are on hold.");
  if (view.excluded) lines.push(view.excluded === 1 ? "One post is excluded from reporting." : "Some posts are excluded from reporting.");
  if (view.guidance) lines.push("A report form is unavailable for part of this case.");
  if (view.questions) {
    if (view.ready) lines.push("Each ready draft needs separate approval.");
    lines.push(view.invalid ? "Please correct the highlighted answers." :
      "Can you fill in the missing details for the post you want to report? Leave anything uncertain blank. Your answers stay on this device.");
  } else if (view.ready) {
    lines.push("Check the destination and category of each ready draft. Each report needs separate approval.");
  } else if (view.prepare.length) {
    const names = view.prepare.map(site => siteNames[site]).join(" or ");
    lines.push("May I prepare drafts for " + names + "? Allow each site separately. This checks the current posts without submitting a report.");
  } else if (view.held || view.guidance) {
    lines.push("Check the reason on each card.");
  }
  return lines.join(" ");
}

function deliveryTurn(site: Site, result: Delivery) {
  const name = siteNames[site];
  const { entry, progress } = result;
  const unknown = "I could not verify a receipt from " + name + ". Check the original request number. Do not resend.";
  if (entry.site !== site || !requestNumber(entry.requestId)) return unknown;
  if (progress === "RECEIVING") return name + " is processing the request. Wait for a receipt. Do not resend.";
  if (progress === "AWAITING_CLOSE") return "Delivery to " + name + " is still pending. Do not resend.";
  if (entry.code === "REJECTED") return name + " rejected this request. " + refusalReason(entry.rejectCode);
  if (entry.code === "UNKNOWN_OUTCOME" || !requestNumber(entry.receiptId) || !readReceipt(entry)) return unknown;
  switch (entry.code) {
    case "PENDING": return name + " confirmed receipt of your demo report. Review is pending. Save the case file to check again later.";
    case "NEED_INFO": return name + " requested more information. Review the follow-up on the report card.";
    case "DECLINED": return name + " received the report and declined it during review.";
    case "RESOLVED": return name + " marked the report resolved. This does not verify removal.";
    case "NO_ACTION": return name + " completed its review without taking action.";
  }
}

// One per live case. Repainting panels or checking a long list should never
// produce a fresh chat turn for each frame, draft or repeated observation.
export function caseProgress(say: (message: string) => void) {
  let lastSearch = "";
  let lastDraft = "";
  const deliveries = new Map<number, string>();
  return {
    reset() {
      // Keep the delivery dedupe map. Repainting the same ledger entry
      // after loss of access must never announce a fresh receipt.
      lastDraft = lastSearch = "";
      say("");
    },
    search(view: Search) {
      if (view.running || view.state === "WAIT") {
        lastSearch = lastDraft = "";
        return;
      }
      const line = view.state === "CONTINUE" ?
        "I reached the current limit. Review the extra allowance before choosing Continue." :
        view.state === "PAUSED" ? "The investigation is paused. Resume when you are ready." :
        view.state === "STOPPED" || view.state === "STOP" ? "The investigation stopped. Review the results so far." :
        view.state === "REPLAN" ? "" :
        view.state === "HOLD" || view.outstanding ?
          (view.investigated ? "Some results are incomplete. Review the limits on this search." :
            "I couldn’t verify a post. Check the search limits and permissions.") :
        view.state === "CHECKED" ? "I finished the checks you allowed. You can review the results." : "";
      if (line && line !== lastSearch) say(line);
      lastSearch = line;
    },
    drafts(view: Drafts) {
      const line = draftTurn(view);
      if (line && line !== lastDraft) say(line);
      lastDraft = line;
    },
    // Index in this case's append-only attempt ledger. The index must be
    // assigned before filtering out accounts with expired or missing logins.
    delivery(slot: number, site: Site, result: Delivery, previous = false) {
      const line = previous ?
        "Check the latest status on the report card. A previous result is still shown. Do not resend." :
        deliveryTurn(site, result);
      if (line === deliveries.get(slot)) return;
      deliveries.set(slot, line);
      say(line);
    },
  };
}
export function guideCase(message: string) {
  const line = document.querySelector<HTMLElement>("#case-guidance");
  if (!line || line.textContent === message) return;
  line.textContent = message;
  line.hidden = !message;
}

export function comparisonMilestone(rows: readonly { candidateRef: string }[]) {
  return Math.floor(new Set(rows.map(row => row.candidateRef)).size / 10) * 10;
}
