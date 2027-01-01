import type { ReviewLimit, ReviewRequest } from "./types.ts";

// The model interprets the language. The device can only narrow review on
// these public attributes, never infer them from captions or grant access.
export function selectReview(current:string, prior:ReviewRequest, refs:unknown, limit:unknown):ReviewRequest|undefined {
  const originals=[current,...prior];
  if (!Array.isArray(refs) || new Set(refs).size!==refs.length ||
      !refs.every(i=>Number.isSafeInteger(i) && i>=0 && i<originals.length)) return;
  const selected=refs.map(i=>originals[i]);
  let only=prior.only;
  if (limit!==undefined) {
    if (!refs.includes(0) || !Array.isArray(limit) || limit.length>2 ||
        !limit.every(code=>code==="PAID" || code==="UNMARKED" || code==="PHOTO" || code==="VIDEO") ||
        new Set(limit.map(code=>code==="PHOTO" || code==="VIDEO")).size!==limit.length) return;
    only=Object.freeze([...limit]);
  }
  if (selected.length && only?.length) Object.assign(selected,{only});
  return Object.freeze(selected);
}

export function reviewStatus(only:readonly ReviewLimit[]|undefined, post:{service:string; tag?:string; sponsored?:boolean}) {
  if (!only?.length) return;
  const medium=only.find(code=>code==="PHOTO" || code==="VIDEO");
  if (medium && medium!==post.service) return "REVIEW_EXCLUDED";
  const label=only.find(code=>code==="PAID" || code==="UNMARKED");
  if (!label) return;
  if (typeof post.sponsored!=="boolean" && !post.tag?.trim()) return "REVIEW_UNKNOWN";
  const marked=post.sponsored===true || post.tag==="Paid partnership";
  if (marked!==(label==="PAID")) return "REVIEW_EXCLUDED";
}
