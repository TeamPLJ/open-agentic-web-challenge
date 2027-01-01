import type { ReviewLimit, ReviewRequest } from "./types.ts";

export type ReviewMode = "ORDER" | "LIMIT" | "RESET";
export function reviewMode(value:unknown):value is ReviewMode {
  return value==="ORDER" || value==="LIMIT" || value==="RESET";
}

function publicGroup(code:unknown):code is ReviewLimit {
  return code==="PAID" || code==="UNMARKED" || code==="PHOTO" || code==="VIDEO";
}
const medium=(code:ReviewLimit)=>code==="PHOTO" || code==="VIDEO";

// The model interprets the language. The device can only narrow review on
// these public attributes, never infer them from captions or grant access.
export function selectReview(current:string, prior:ReviewRequest, refs:unknown, limit:unknown,
  first?:unknown, mode?:ReviewMode):ReviewRequest|undefined {
  const originals=[current,...prior];
  if (!Array.isArray(refs) || new Set(refs).size!==refs.length ||
      !refs.every(i=>Number.isSafeInteger(i) && i>=0 && i<originals.length)) return;
  const keepsPrior=prior.every((_,i)=>refs.includes(i+1));
  // An order change cannot drop earlier exclusions, including free text.
  if (mode==="ORDER" && (limit!==undefined || !keepsPrior)) return;
  const selected=refs.map(i=>originals[i]);
  let only=prior.only;
  if (limit!==undefined) {
    if (!refs.includes(0) || !Array.isArray(limit) || limit.length>2 ||
        !limit.every(publicGroup) || new Set(limit.map(medium)).size!==limit.length) return;
    // Keeping the previous requests also keeps their independent filters.
    // Numeric references and APPEND must mean the same thing.
    const merged=mode==="LIMIT" && keepsPrior && only ?
      [...limit,...only.filter(code=>!limit.includes(code))] : [...limit];
    if (new Set(merged.map(medium)).size!==merged.length) return;
    only=Object.freeze(merged);
  }
  if (selected.length && only?.length) Object.assign(selected,{only});
  if (first!==undefined) {
    if (!publicGroup(first) || (mode!=="ORDER" && mode!=="RESET") || !refs.includes(0) ||
        only?.some(code=>medium(code)===medium(first) && code!==first)) return;
    Object.assign(selected,{first});
  } else if (prior.first && keepsPrior && ((!mode && limit===undefined) ||
      (mode==="LIMIT" && !only?.some(code=>medium(code)===medium(prior.first!))))) {
    Object.assign(selected,{first:prior.first});
  }
  return Object.freeze(selected);
}

function describe(groups:readonly ReviewLimit[]) {
  const posts=groups.includes("PHOTO") ? "photos" : groups.includes("VIDEO") ? "videos" : "posts";
  return groups.includes("PAID") ? posts+" marked as paid partnerships" :
    groups.includes("UNMARKED") ? posts+" without a paid partnership label" : posts;
}

// Show the actual proposed controls even if provider prose says "first"
// for an exclusion or claims the order has already changed.
export function reviewSummary(request:ReviewRequest, prior:ReviewRequest|undefined, mode?:ReviewMode) {
  const scope=request.only?.length ? "Limit review and drafts to "+describe(request.only)+"." :
    prior?.only?.length ? "Remove the previous format or partnership filter." : "";
  if (!request.first && mode!=="ORDER") return scope;
  if (request.first && request.only?.includes(request.first))
    return "Your current filter already limits review and drafts to "+describe(request.only)+".";
  const order=request.first ? "Review "+describe([request.first])+" first." :
    "Use your latest request to order the review.";
  return order+" Keep the other eligible posts for later."+(scope ? " "+scope : "");
}

export function paidLabel(post:{tag?:string; sponsored?:boolean}) {
  if (typeof post.sponsored==="boolean" || typeof post.tag==="string" && post.tag.trim())
    return post.sponsored===true || post.tag==="Paid partnership";
}

export function reviewStatus(only:readonly ReviewLimit[]|undefined, post:{service:string; tag?:string; sponsored?:boolean}) {
  if (!only?.length) return;
  const medium=only.find(code=>code==="PHOTO" || code==="VIDEO");
  if (medium && medium!==post.service) return "REVIEW_EXCLUDED";
  const label=only.find(code=>code==="PAID" || code==="UNMARKED");
  if (!label) return;
  const marked=paidLabel(post);
  if (marked===undefined) return "REVIEW_UNKNOWN";
  if (marked!==(label==="PAID")) return "REVIEW_EXCLUDED";
}
