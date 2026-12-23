import type { ReportView } from "../types.ts";
import { element, type Panel } from "./panel.ts";

/** Text goes in through `textContent` only, so nothing received is run or fetched. */
function node(tag: string, text: string): HTMLElement {
  const made = document.createElement(tag);
  made.textContent = text;
  return made;
}

/** A heading with its lines, or with "None". */
function group(title: string, lines: string[]): Node[] {
  if (lines.length === 0) return [node("h3", title), node("p", "None")];
  const list = document.createElement("ul");
  list.append(...lines.map((line) => node("li", line)));
  return [node("h3", title), list];
}

const itemLines = (items: ReportView["excluded"]) => items.map(({ target, reasonCode }) => `${target}: ${reasonCode}`);

/** A receipt says where it was sent, not which post it is about, so it is not tied to a target. */
const receiptLines = (receipts: ReportView["receipts"]) =>
  receipts.map(({ site, requestId, code, receiptId }) => {
    const receipt = receiptId ? `, receipt ${receiptId}` : "";
    return `${site}: ${code}, request ${requestId}${receipt}`;
  });

function draw(report: ReportView): Node[] {
  return [
    node("h2", "Case report"),
    node("p", `${report.investigated} investigated, ${report.submitted}`),
    ...group("Send results", report.sends),
    ...group("Excluded", itemLines(report.excluded)),
    ...group("Held", itemLines(report.held)),
    ...group("Ready for your approval", itemLines(report.ready)),
    ...group("Receipts", receiptLines(report.receipts)),
    ...group("No confirmed receipt", receiptLines(report.unconfirmed)),
    ...group("Waiting for information", itemLines(report.waiting)),
    ...group("Unavailable", itemLines(report.unavailable)),
  ];
}

export const reportPanel: Panel = () => {
  const section = element("#case-report");
  return (view) => section.replaceChildren(...(view.report ? draw(view.report) : []));
};
