// Static, same-origin reference only. No conversation or session access.
const url = document.getElementById("definition-url");
url.value = document.getElementById("manifest-link").href;
const status = document.getElementById("copied");
document.getElementById("copy-network").onclick = async () => {
  try {
    await navigator.clipboard.writeText(url.value);
    status.textContent = "Manifest URL copied.";
  } catch {
    url.focus();
    url.select();
    status.textContent = "Copy the selected URL manually.";
  }
};
const dialog = document.querySelector("dialog");
const full = dialog.querySelector("img");
const viewer = dialog.querySelector(".viewport");
let trigger;
for (const button of document.querySelectorAll("#story button")) {
  button.onclick = () => {
    const shot = button.querySelector("img");
    trigger = button;
    full.src = shot.src;
    full.alt = shot.alt;
    dialog.showModal();
    viewer.scrollTo(0, 0);
  };
}
dialog.querySelector("button").onclick = () => dialog.close();
dialog.onclose = () => trigger?.focus({preventScroll:true});
