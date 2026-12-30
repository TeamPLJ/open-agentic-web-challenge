import { sites, standalone } from "../../../site-config.ts";
import { element } from "./panel.ts";

/** An optional reference. No access to the conversation, case or model. */
export function installGuide() {
  const guide = element<HTMLDialogElement>("#demo-guide");
  const open = element("#show-guide");
  const message = element<HTMLTextAreaElement>("#guide-message");
  const result = element("#copy-result");
  const resources = element<HTMLDetailsElement>("#guide-resources");
  const kit = element("#reference-kit");
  const feeds = element("#guide-feeds");
  element("#guide-connected").hidden = standalone;
  element("#guide-offline").hidden = !standalone;
  if (!standalone) for (const site of [sites.SOCIAL, sites.VIDEO]) {
    const link = document.createElement("a");
    link.href = site.origin + "/#home";
    link.rel = "noreferrer noopener";
    link.target = "_blank";
    link.textContent = site.site === "SOCIAL" ? "Open Weave ↗" : "Open Frame ↗";
    feeds.append(link);
  }

  let visit = 0;
  element("#copy-message").onclick = async () => {
    const current = visit;
    try {
      await navigator.clipboard.writeText(message.value);
      if (guide.open && current === visit) result.textContent = "Copied.";
    } catch {
      if (!guide.open || current !== visit) return;
      message.focus();
      message.select();
      result.textContent = "Copy manually from the selected text.";
    }
  };
  for (const link of Array.from(guide.querySelectorAll<HTMLAnchorElement>("a[download]"))) {
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    status.className = "download-status";
    link.append(status);
    const image = link.querySelector("img");
    if (image) image.onerror = () => { status.textContent = "Preview unavailable."; };
    link.onclick = async event => {
      event.preventDefault();
      const current = visit;
      status.textContent = "";
      try {
        const response = await fetch(link.href, {credentials:"omit", redirect:"error", mode:"same-origin", cache:"no-store"});
        if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "image/jpeg") throw Error();
        const file = await response.blob();
        if (!file.size) throw Error();
        if (!guide.open || current !== visit) return;
        const save = document.createElement("a");
        save.href = URL.createObjectURL(file);
        save.download = link.download;
        try { save.click(); } finally { setTimeout(() => URL.revokeObjectURL(save.href), 30000); }
      } catch {
        if (guide.open && current === visit) status.textContent = "Could not download this file. Please try again.";
      }
    };
  }
  element("#guide-close").onclick = () => guide.close();
  guide.addEventListener("close", () => {
    visit++;
    // The browser normally restores focus before dispatching close. Do not
    // take it back if the visitor has already moved to another control.
    if (!guide.open && document.activeElement === document.body && open.checkVisibility())
      open.focus({preventScroll:true});
  });
  open.onclick = () => {
    if (open.hidden || guide.open) return;
    visit++;
    resources.open = false;
    result.textContent = "";
    if (!kit.hidden) for (const image of Array.from(kit.querySelectorAll<HTMLImageElement>("img[data-sample]"))) {
      if (!image.naturalWidth) image.src = image.dataset.sample!;
    }
    guide.showModal();
    guide.scrollTop = 0;
  };
}
