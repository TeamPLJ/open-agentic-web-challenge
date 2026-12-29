import type { Desk } from "../../executor/bound-read.ts";
import { Device, type Kind, type Progress } from "../../investigation/device.ts";
import { copyAdapter, type CopyCore } from "../../investigation/copy-adapter.ts";
import { faceAdapter, type FaceCore } from "../../investigation/face-adapter.ts";

const maxImage = 10 * 1024 * 1024;
const title = { COPY: "Copy", FACE_PAST: "Face" };

export function photoDevice(cores?: { copy?: CopyCore; face?: FaceCore }) {
  return new Device({
    COPY: cores?.copy && copyAdapter(cores.copy),
    FACE_PAST: cores?.face && faceAdapter(cores.face),
  });
}

export function canRegister(device: Device, kind: Kind) {
  const module = device.installed(kind);
  return kind === "COPY" ? !!module?.prepareCopy && !!module.photos?.compareCopy
    : !!module?.prepareFaces && !!module.photos?.compareFaces;
}

/** Permission is fixed before the first asynchronous file read. Never use a filename as a reference. */
async function readPhotos(desk: Desk, kind: Kind, files: Blob[], signal: AbortSignal, progress: Progress) {
  const photos: Uint8Array[] = [];
  const clear = () => {
    files.length = 0;
    for (const photo of photos) photo.fill(0);
  };
  signal.addEventListener("abort", clear, { once: true });
  try {
    if ((kind === "COPY" ? files.length !== 1 : files.length < 2) ||
        files.some(file => !file.type.startsWith("image/") || !file.size || file.size > maxImage) ||
        files.reduce((size, file) => size + file.size, 0) > 4 * maxImage) return false;
    for (const file of files) {
      signal.throwIfAborted();
      const photo = new Uint8Array(await file.arrayBuffer());
      photos.push(photo);
      signal.throwIfAborted();
      if (photo.length !== file.size) return false;
    }
    files.length = 0;
    const ready = kind === "COPY" ? await desk.prepareCopy(photos[0], progress) : await desk.prepareFaces(photos, progress);
    return ready && !signal.aborted;
  } catch { return false; }
  finally {
    signal.removeEventListener("abort", clear);
    clear();
  }
}

function control(text: string) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  return button;
}

/** Separate from intake, OCR, the model prompt and the submission form. */
export function photoPanel(root: HTMLElement, desk: Desk, device: Device, kinds: Kind[], advance: () => Promise<void>,
  refresh: () => void = () => {}, copySites: readonly ("SOCIAL" | "VIDEO")[] = []) {
  const clear: (() => void)[] = [];
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    for (const reset of clear) reset();
    root.replaceChildren();
    desk.closed.removeEventListener("abort", close);
  }
  desk.closed.addEventListener("abort", close, { once: true });
  for (const kind of kinds) {
    const face = kind === "FACE_PAST";
    const source = face ? "SELF" : "COPY";
    const name = title[kind];
    desk.request(kind, { consented: true, source, direct: face });
    const box = document.createElement("fieldset");
    box.dataset.kind = kind;
    const legend = document.createElement("legend");
    legend.textContent = name + " comparison on this device";
    const label = document.createElement("label");
    label.textContent = face ? "Connect the sites first. Choose at least two photos of yourself, one face per photo."
      : "Choose one shared image. A face is not required.";
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = face;
    input.id = face ? "face-photos" : "copy-photo";
    label.append(input);
    const limits = document.createElement("p");
    limits.textContent = "Up to 10 MiB per image, 40 MiB total. Only for this search. " +
      "The desk may download public models. Your files stay in this tab.";
    const register = control(face ? "I consent to face comparison on connected sites" : "Allow copy comparison");
    const stop = control("Withdraw " + name.toLowerCase() + " permission");
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    box.append(legend, label, limits, register, stop, status);
    const apply = document.createElement("input");
    apply.type = "checkbox";
    apply.name = "copyStatement";
    const scope = document.createElement("label");
    if (!face && copySites.length) {
      const names = copySites.map(site => site === "SOCIAL" ? "Weave" : "Frame").join(" and ");
      scope.append(apply, " Apply my statement to exact copies of this image on " + names +
        ". Similar images and faces alone do not qualify. I can exclude authorized posts before approval.");
      box.insertBefore(scope, register);
      input.onchange = () => { apply.checked = false; };
    }
    const skip = control("Skip " + name.toLowerCase() + " comparison");
    skip.dataset.skip = kind;
    const details = document.createElement("details");
    const detailLabel = document.createElement("summary");
    detailLabel.textContent = "Photo processing details";
    const detail = document.createElement("p");
    details.append(detailLabel, detail);
    box.append(skip, details);
    root.append(box);
    function display(phase: "choose" | "reading" | "ready" | "skipped") {
      box.dataset.phase = phase;
      details.hidden = phase !== "reading" && phase !== "ready";
      if (details.hidden) { details.open = false; detail.textContent = ""; }
      scope.hidden = label.hidden = register.hidden = limits.hidden = phase !== "choose";
      skip.hidden = phase === "ready" || phase === "reading" || !canRegister(device, kind);
      skip.textContent = phase === "skipped" ? "Choose " + name.toLowerCase() + " photos" : "Skip " + name.toLowerCase() + " comparison";
    }
    skip.onclick = () => {
      if (closed || skip.hidden) return;
      if (box.dataset.phase === "skipped") {
        desk.request(kind, { consented:true, source, direct:face });
        display("choose");
        status.textContent = "";
        refresh();
        input.focus();
      } else {
        reset("Skipped. You can add photos later.");
        display("skipped");
        desk.skipPhoto(kind);
        refresh();
      }
    };
    let revision = 0;
    function reset(message: string) {
      revision++;
      input.value = "";
      apply.checked = false;
      apply.disabled = register.disabled = input.disabled = !canRegister(device, kind);
      display("choose");
      stop.hidden = true;
      status.textContent = input.disabled ? name + " check not performed: module unavailable." : message;
    }
    reset("Waiting for reference material.");
    const unsubscribe = device.onChange(changed => {
      if (kind === changed) {
        const skipped = box.dataset.phase === "skipped";
        reset("Module changed. Select photos and renew site permission before comparing.");
        if (skipped) display("skipped");
        refresh();
      }
    });
    clear.push(() => {
      unsubscribe();
      reset("");
      desk.revoke(kind);
    });
    stop.onclick = () => {
      if (closed || stop.hidden) return;
      // Leave manual re-registration available without prompting for it again.
      reset("Permission withdrawn. No further comparisons will use these photos.");
      display("skipped");
      desk.revoke(kind);
      refresh();
    };
    register.onclick = async () => {
      if (closed || register.disabled || !canRegister(device, kind)) return;
      const files = Array.from(input.files ?? []);
      input.value = "";
      if (face ? files.length < 2 : files.length !== 1) {
        status.textContent = face ? "Choose at least two reference photos." : "Choose one image.";
        return;
      }
      const active = ++revision;
      const sites = !face && apply.checked ? copySites : [];
      const signal = desk.request(kind, { source, direct: face, consented: true, material: crypto.randomUUID() }, sites);
      if (!signal) {
        reset(face ? "Connect a site before allowing face comparison." : "Permission unavailable.");
        return;
      }
      const current = () => !closed && active === revision && !signal.aborted;
      signal.addEventListener("abort", () => {
        if (closed || revision !== active) return;
        reset("Reference unavailable or expired. Check your files and permission.");
        // The owner may still be removing a permission during its abort event.
        queueMicrotask(() => { if (!closed) refresh(); });
      }, { once: true });
      apply.disabled = register.disabled = input.disabled = true;
      display("reading");
      stop.hidden = false;
      stop.textContent = "Cancel " + name.toLowerCase() + " check";
      status.textContent = "Reading photos on this device…";
      const progress: Progress = (step, done, total) => {
        if (!current()) return;
        const label = { MODELS: "Preparing models", REGISTER: "Registering photos",
          TILES: "Checking image sections", COMPARE: "Checking a permitted post and comparing its image",
          RECHECK: "Rechecking a face", READY: "Ready" }[step];
        detail.textContent = label + (total ? " (" + done + " of " + total + ")" : "");
        if (box.dataset.phase === "ready") return;
        if (step === "READY") {
          display("ready");
          stop.textContent = "Withdraw " + name.toLowerCase() + " permission";
          status.textContent = "Reference registered. " + (face ? "Face photos" : "Shared image") + " ready on this device.";
        } else if (step === "REGISTER") status.textContent = "Preparing your photos on this device…";
      };
      const ready = await readPhotos(desk, kind, files, signal, progress);
      if (!current()) return;
      if (!ready) {
        reset("Registration on hold. Check the image type, file sizes and permission.");
        desk.revoke(kind);
        refresh();
        return;
      }
      progress("READY");
      await advance();
    };
  }
  return { close };
}
