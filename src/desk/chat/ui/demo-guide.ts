import { sites, standalone } from "../../../site-config.ts";
import { element } from "./panel.ts";

/** A local walkthrough. Opening it never switches modes, edits a case, grants access or calls a provider. */
export function installGuide() {
  const guide = element<HTMLDialogElement>("#demo-guide");
  const links = [
    sites.SOCIAL.origin + "/PROFILE/17",
    sites.VIDEO.origin + "/VIDEO/51",
    sites.VIDEO.origin + "/VIDEO/52",
  ];
  const examples = element<HTMLTextAreaElement>("#example-links");
  const confirmation = element("#copy-result");
  const manifest = element<HTMLInputElement>("#definition-url");
  manifest.value = new URL("/agent-manifest.json", location.origin).href;
  const copy = async (box: HTMLInputElement | HTMLTextAreaElement) => {
    try {
      await navigator.clipboard.writeText(box.value);
      confirmation.textContent = "Copied.";
    } catch {
      box.select();
      confirmation.textContent = "Select Copy to use the highlighted text.";
    }
  };
  element("#copy-links").onclick = () => void copy(examples);
  element("#copy-network").onclick = () => void copy(manifest);
  element("#guide-close").onclick = () => guide.close();
  element("#guide-action").onclick = () => {
    guide.close();
    const start = element("#start-intake");
    if (element("main").dataset.home === "true" && element("#resume-case").hidden) start.click();
  };
  const feeds = element("#guide-feeds");
  if (standalone) {
    element("#guide-connected").hidden = true;
    element("#guide-offline").hidden = false;
  } else {
    for (const site of [sites.SOCIAL, sites.VIDEO]) {
      const link = document.createElement("a");
      link.href = site.origin + "/#home";
      link.rel = "noreferrer noopener";
      link.target = "_blank";
      link.textContent = site.site === "SOCIAL" ? "Open Weave" : "Open Frame";
      feeds.append(link);
    }
  }
  const path = element<HTMLSelectElement>("#guide-path");
  function update() {
    const short = path.value === "first";
    examples.value = short ? links[1] : links.join("\n");
    examples.rows = short ? 1 : 3;
    element("#guide-three").hidden = short;
    element("#guide-one").hidden = !short;
    confirmation.textContent = "";
  }
  path.onchange = update;
  update();
  element("#show-guide").onclick = () => {
    const home = element("main").dataset.home === "true";
    element("#guide-action").textContent = home && element("#resume-case").hidden ? "New case" : "Close guide";
    guide.showModal();
  };
}
