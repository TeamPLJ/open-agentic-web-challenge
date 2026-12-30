import type { Allowance, siteLimits } from "../../executor/allowance.ts";
import type { Site } from "../../../platform/common.ts";

function button(label: string, click: () => void) {
  const control = document.createElement("button");
  control.type = "button";
  control.textContent = label;
  control.onclick = () => { if (control.isConnected && !control.disabled) click(); };
  return control;
}

export function showAllowance(area: HTMLElement, title: string, balance: Allowance, draw: () => void, allowed = () => true) {
  const line = document.createElement("p");
  line.textContent = title + " remaining across this case · " + balance.remaining();
  area.append(line);
  const offer = balance.extension();
  if (!offer || !allowed()) return;
  line.textContent += " · " + offer.used + " used. Adding more does not send a request.";
  area.append(button("Allow " + offer.amount + " more " + title.toLowerCase(), () => {
    if (allowed()) offer.approve();
    draw();
  }));
}

export function siteResume(area: HTMLElement, sites: ReturnType<typeof siteLimits>, site: Site, draw: () => void) {
  const hold = sites.hold(site);
  if (!hold) return;
  const name = site === "SOCIAL" ? "Weave" : "Frame";
  const line = document.createElement("p");
  const time = new Date(hold.until).toLocaleString("en-US");
  line.textContent = name + " limited requests. " + (hold.until
    ? "Resume manually after " + time + "."
    : "No reset time was provided. Resume manually once the site lifts the limit.") + " No automatic retry.";
  const resume = button("Resume " + name + " requests", () => {
    if (sites.resume(hold)) draw();
    else line.textContent = name + " requests are still paused. Check the current limit.";
  });
  area.append(line, resume);
}
