// Reading this information never grants permission.
export const faceRisk = "On-device face comparison can include lookalikes or miss you. A match cannot establish harm or authorize a report.";
export function faceNotice() {
  const note = document.createElement("div");
  note.className = "face-notice";
  const disclosure = document.createElement("p");
  disclosure.textContent = faceRisk;
  note.append(disclosure);
  return note;
}

const notices = [
  ["lookup", "Find posts",
    "The site you choose uses your demo account and permitted post or account references to check public posts. Your AI may use the original requests it selected for this review, public handles, post IDs and excerpts that may include names. For impersonation checks, Desk masks the claimed name in public bios before model review. Access can continue after a report until withdrawal, case closure or session expiry. Decline to skip the site."],
  ["report", "Report a post",
    "With separate permission to prepare a draft, your AI receives the site, eligible categories, form IDs, category preference and kinds of confirmed evidence. The AI draft is for your review only. For each report you approve, the demo site receives the post ID, form ID, category and request ID. Your separate answers stay out of that submission. Decline and the report stays unsent."],
  ["fingerprint", "Submit a fingerprint",
    "The chosen site receives the fingerprint action, demo reference and request ID for copy matching. Your original photo stays on this device. Decline to skip registration."],
  ["pastFace", "Compare past posts",
    "The chosen site supplies processed public images under your site permission. This device compares them with at least two different photos of you. Photos and facial features stay here. Lookalikes and missed matches are possible. A match cannot establish harm. Decline to skip this comparison."],
  ["protect", "Register protection",
    "The chosen site receives a protection action, demo reference and request ID for future matching. Decline to skip new protection. Alerts are optional. You can cancel existing protection separately."],
  ["notice", "Receive alerts",
    "The chosen site uses your demo account and protection registration to provide alerts. Decline or withdraw alerts to stop receiving them while keeping protection active. Opening a detected post needs separate permission."],
  ["cancel", "Cancel protection",
    "The original site receives the cancellation action, registration reference and request ID. A confirmed cancellation ends future matching and its alerts, and clears matching data. Decline to keep protection."],
  ["statusCheck", "Check a request",
    "The original site checks one request number under your demo account. Decline to skip this check. Repeated checks require separate permission for this session. You can stop them at any time and they end when permission expires."],
] as const;

export function permissionGuide(root: HTMLElement, cutoff: string) {
  const expiry = new Date(cutoff).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "long" });
  for (const [id, title, text] of notices) {
    const details = document.createElement("details");
    details.dataset.purpose = id;
    const summary = document.createElement("summary");
    summary.textContent = title;
    const body = document.createElement("p");
    body.textContent = text;
    const retention = document.createElement("p");
    retention.textContent = "Weave or Frame may process site requests abroad. Tab permissions end on withdrawal, expiry, completion of their purpose or tab closure. The site keeps essential demo records until reset or " + expiry + ", whichever comes first. Withdrawal cannot recall data already sent.";
    details.append(summary, body, retention);
    root.append(details);
  }
}
