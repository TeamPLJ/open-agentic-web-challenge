import assert from "node:assert/strict";
import { test } from "node:test";
import { services, supports, type Form } from "../../platform/forms/index.ts";
import { approveDraft } from "../approval/approve-draft.ts";
import { sendWrite, type Binding, type TabOriginal, type WriteInput, type WritePorts } from "./send-write.ts";

/** A report of post 17 with this form, approved with a target that names the form's service. */
function report(formId: Form, site: string, reason: string): WriteInput {
  const binding: Binding = {
    reason, caseId: "C6", site, account: "U1", origin: `${site.toLowerCase()}.example`, session: "S1", grant: "G1",
    purpose: "REPORT", action: "report", target: `${services[formId]}/17`, version: 1, answerVersion: 1,
  };
  const body = { postId: "17", formId, category: reason, requestId: "QF1" };
  return {
    restored: false,
    grantRecord: { caseId: "C6", sites: [site], grant: "G1", purposes: ["REPORT"], active: true, requestIds: [] },
    postVersion: 1,
    approval: { once: true, binding, body },
    body: { ...body },
    active: true,
    current: { ...binding },
    attempted: false,
    unresolved: [],
    remaining: 1,
  };
}

function ports(input: WriteInput): WritePorts {
  const tab: TabOriginal = {
    restored: input.restored,
    grantRecord: input.grantRecord,
    postVersion: input.postVersion,
    current: input.current,
    unresolved: input.unresolved,
    remaining: input.remaining,
  };
  return { readTab: () => tab, reserve: () => ({ remaining: 0 }), send: async (args) => ({ site: input.approval.binding.site, requestId: args.requestId, receiptId: "R-1", code: "PENDING", revision: 1 }) };
}

// The #39 decision as P06 holds it: the service of each form and the reasons it takes.
const SITE_OF_SERVICE = { PROFILE: "SOCIAL", PHOTO: "SOCIAL", VIDEO: "VIDEO" } as const;

for (const formId of Object.keys(services) as Form[]) {
  for (const site of ["SOCIAL", "VIDEO"]) {
    for (const reason of ["NCII", "SYNTHETIC", "IMPERSONATION"]) {
      const allowed = SITE_OF_SERVICE[services[formId]] === site && supports(formId, reason);
      test(`${formId} on ${site} for ${reason}: D12 and R09 ${allowed ? "accept" : "refuse"} it`, async () => {
        const input = report(formId, site, reason);
        const approval = approveDraft({
          grantRecord: input.grantRecord, binding: input.approval.binding, body: input.body,
          approved: true, postVersion: 1, restored: false, active: true, sent: false,
        });
        assert.equal("once" in approval, allowed);
        assert.equal((await sendWrite(input, ports(input))).state, allowed ? "SENT" : "STOP");
      });
    }
  }
}
