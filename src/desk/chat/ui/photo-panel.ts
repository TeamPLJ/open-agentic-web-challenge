import { faceNotice } from "./permission-guide.ts";
import type { Desk } from "../../executor/bound-read.ts";
import { Device, type Kind, type ModelTransfer, type Progress } from "../../investigation/device.ts";
import { copyAdapter, type CopyCore } from "../../investigation/copy-adapter.ts";
import { faceAdapter, type FaceCore } from "../../investigation/face-adapter.ts";

const maxImage = 10 * 1024 * 1024;
export function photoSelection(files: readonly Pick<File,"type"|"size"|"name"|"lastModified">[], face: boolean) {
  if (!files.length) return "";
  if (!face && files.length!==1) return "Choose one copy at a time.";
  if (files.some(f=>!/^image\/(?:jpeg|png|webp)$/i.test(f.type) || !f.size)) return "Choose a non-empty JPEG, PNG or WebP image.";
  if (files.some(f=>f.size>maxImage) || files.reduce((sum,f)=>sum+f.size,0)>4*maxImage) return "Choose up to 10 MiB per photo and 40 MiB in total.";
  if (new Set(files.map(f=>JSON.stringify([f.name,f.size,f.lastModified]))).size!==files.length) return "Choose different photos. No photos were added because this selection contains a duplicate.";
  return "";
}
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

const MiB = 1024 * 1024;
// Updating the live region for every stream chunk would also rebuild the
// guided controls. Sample byte counts and report a quiet connection even
// if the stream has stopped producing events.
function modelDownload(show: (message: string) => void) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let latest: { verified: number; total: number; transfer: ModelTransfer } | undefined;
  let lastData = 0;
  function draw() {
    if (!latest) return;
    const { verified, total, transfer: { received, pending } } = latest;
    const amount = Math.floor(verified/MiB) + " of " + Math.ceil(total/MiB) + " MiB verified";
    const size = received < MiB ? Math.floor(received/1024) + " KiB" : (Math.floor(received*10/MiB)/10) + " MiB";
    const quiet = Math.floor((Date.now()-lastData)/10_000)*10;
    show("Downloading missing model parts · " + amount + " (includes cached parts). " +
      size + " received over the network." + (pending && quiet >= 10 ? " No new model data for " + quiet + "s." : ""));
  }
  function stop() {
    clearInterval(timer);
    timer = undefined;
    latest = undefined;
  }
  function update(verified: number, total: number, transfer: ModelTransfer) {
    if (!latest || latest.transfer.received !== transfer.received || !latest.transfer.pending) lastData = Date.now();
    const changed = latest?.verified !== verified;
    latest = { verified, total, transfer };
    timer ??= setInterval(draw, 2_000);
    if (changed) draw();
  }
  return { update, stop };
}

/** Separate from intake, OCR, the model prompt and the submission form. */
export function photoPanel(root: HTMLElement, desk: Desk, device: Device, kinds: Kind[], advance: () => Promise<void>,
  refresh: () => void = () => {}, copySites: readonly ("SOCIAL" | "VIDEO")[] = [],
  access?: Pick<ReturnType<typeof import("./lookup-panel.ts").lookupPanel>,"reviewAccess"|"photosReady"|"withdrawImages"|"connectionStatus"|"observePhotos">) {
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
    label.textContent = face ? "For a face search, attach at least two photos of yourself, one face per photo. Connect a site before comparing."
      : "Choose one shared image. A face is not required.";
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = face;
    input.id = face ? "face-photos" : "copy-photo";
    label.append(input);
    const limits = document.createElement("p");
    const requirements = "Up to 10 MiB per image, 40 MiB total. Only for this search. " +
      (face ? "First use may download about 239 MiB (286 MiB unpacked) and take several minutes. This browser can reuse saved parts after an interruption. " :
        "The desk may download public models. ") + "Your files stay in this tab.";
    limits.textContent = requirements;
    const register = control(face ? "I consent to face comparison on connected sites" : "Allow copy comparison");
    register.className = "confirm-photos";
    const stop = control("Withdraw " + name.toLowerCase() + " permission");
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    box.append(legend, label, limits);
    const disclosure = face ? faceNotice() : undefined;
    if (disclosure) box.append(disclosure);
    box.append(register, stop, status);
    const apply = document.createElement("input");
    apply.type = "checkbox";
    apply.name = "copyStatement";
    const scope = document.createElement("label");
    if (!face && copySites.length) {
      scope.append(apply);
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
      if (disclosure) disclosure.hidden = phase !== "choose";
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
        shown = undefined;
        syncSites();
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
    let selection: File[] = [];
    function reset(message: string, phase="notice") {
      box.dataset.notice=phase;
      revision++;
      selection=[];
      input.value = "";
      apply.checked = false;
      apply.disabled = register.disabled = input.disabled = !canRegister(device, kind);
      display("choose");
      shown = undefined;
      syncSites();
      stop.hidden = true;
      status.textContent = input.disabled ? name + " check not performed: module unavailable." : message;
    }
    // A statement is bound to the grants the visitor actually saw, including
    // their identities. Reconnecting to the same named site changes its grant.
    const currentGrants = () => copySites.flatMap(site => {
      const state = access?.connectionStatus(site);
      const grant = state?.imagesSelected && (state.imagesAllowed || state.photoDeferred) && access?.reviewAccess(site)?.signal;
      return grant && !grant.aborted ? [{site,grant}] : [];
    });
    let shown: ReturnType<typeof currentGrants> | undefined;
    const siteName = (site: "SOCIAL" | "VIDEO") => site === "SOCIAL" ? "Weave" : "Frame";
    function syncSites() {
      if (!access || closed || box.dataset.phase !== "choose") return true;
      const now = currentGrants();
      if (shown && shown.length === now.length && shown.every((row,i)=>row.grant===now[i].grant && row.site===now[i].site)) return true;
      shown = now;
      const names = now.map(({site})=>siteName(site)).join(" and ");
      const scopeText = names ? "Compare public posts on " + names + " only." :
        "No site has image access. Planned sites: " + copySites.map(siteName).join(" and ") + ".";
      box.dataset.targets = scopeText;
      limits.textContent = scopeText + " " + requirements;
      register.disabled = apply.disabled = !names || !canRegister(device,kind);
      apply.checked = false;
      if (!face && copySites.length) {
        scope.hidden = !names;
        scope.replaceChildren(apply, " Apply my statement to exact copies of this image on " + names +
          ". Similar images and faces alone do not qualify. I can exclude authorized posts before approval.");
      }
      return false;
    }
    reset("Waiting for reference material.","initial");
    if (access) clear.push(access.observePhotos(syncSites));
    input.addEventListener?.("change", () => {
      if (closed || input.disabled) return;
      const files=Array.from(input.files??[]);
      const error=photoSelection(files,face);
      if (error) {
        box.dataset.notice="error";
        const restore=new DataTransfer();
        for (const file of selection) restore.items.add(file);
        input.files=restore.files;
        status.textContent=error + " " + selection.length + " selected.";
      } else {
        box.dataset.notice=files.length?"selection":"initial";
        selection=files;
        status.textContent=files.length ? files.length + " selected. " + (face && files.length<2 ? "Add another different photo." : "Waiting for your comparison consent.") : "";
      }
      apply.checked=false;
    });
    clear.push(()=>{selection=[];});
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
    stop.dataset.cancelCheck=kind;
    stop.onclick = () => {
      if (closed || stop.hidden) return;
      // Leave manual re-registration available without prompting for it again.
      for(const site of copySites)access?.withdrawImages(site);
      reset("Permission withdrawn. No further comparisons will use these photos.");
      display("skipped");
      desk.revoke(kind);
      refresh();
    };
    register.onclick = async () => {
      if (closed || register.disabled || !canRegister(device, kind)) return;
      if (!syncSites() || (access && !shown?.length)) {
        status.textContent = "Site access changed. Review the sites before allowing comparison.";
        refresh();
        return;
      }
      const files = Array.from(input.files ?? []);
      if (face ? files.length < 2 : files.length !== 1) {
        status.textContent = face ? "Choose at least two reference photos." : "Choose one image.";
        return;
      }
      selection=[];
      input.value = "";
      const grants = shown ?? [];
      const active = ++revision;
      const sites = !face && apply.checked ? grants.map(({site})=>site) : [];
      const signal = desk.request(kind, { source, direct: face, consented: true, material: crypto.randomUUID() }, sites);
      if (!signal) {
        reset(face ? "Connect a site before allowing face comparison." : "Permission unavailable.");
        return;
      }
      const current = () => !closed && active === revision && !signal.aborted;
      const download = modelDownload(message => {
        if (!current()) return;
        const deadlines = grants.map(({site, grant}) => {
          const state = access?.connectionStatus(site);
          const expires = state?.photoExpiresAt;
          if (state?.photoDeferred && !grant.aborted && grant===access?.reviewAccess(site)?.signal)
            return siteName(site) + " starts at first comparison";
          if (!expires || expires <= Date.now() || grant.aborted || grant !== access?.reviewAccess(site)?.signal)
            return siteName(site) + " needs new access";
          return siteName(site) + " until " + new Date(expires).toLocaleTimeString("en-US");
        });
        if (!current()) return;
        const text = message + (deadlines.length ? " Photo access · " + deadlines.join(" · ") + "." : "");
        if (status.textContent !== text) detail.textContent = status.textContent = text;
      });
      let failure = "";
      let limited = false;
      signal.addEventListener("abort", () => {
        download.stop();
        if (closed || revision !== active) return;
        if (failure) reset(failure);
        else reset("Comparison permission ended. Reconnect the affected site and select the photos again if needed.","expired");
        // The owner may still be removing a permission during its abort event.
        queueMicrotask(() => { if (!closed) refresh(); });
      }, { once: true });
      apply.disabled = register.disabled = input.disabled = true;
      display("reading");
      stop.hidden = false;
      stop.textContent = "Cancel " + name.toLowerCase() + " check";
      status.textContent = "Reading photos on this device…";
      const progress: Progress = (step, done, total, transfer) => {
        if (!current()) return;
        if (step === "DOWNLOAD" && total && done !== undefined && transfer) {
          download.update(done, total, transfer);
          return;
        }
        download.stop();
        if (step === "COPY_LIMITED") { limited = true; return; }
        if (step === "MODEL_FAILED" || step === "PHOTO_REJECTED" || step === "REGISTRATION_FAILED" || step === "REGISTRATION_EXPIRED") {
          failure = {
            MODEL_FAILED: "The comparison model could not be prepared. Try again to reuse any verified parts saved in this browser.",
            PHOTO_REJECTED: "Photo registration failed. Use different photos with one face in each.",
            REGISTRATION_FAILED: "Registration could not finish on this device. Check the image format and try again.",
            REGISTRATION_EXPIRED: "Registration expired. Select the photos and confirm comparison again."
          }[step];
          return;
        }
        const label = { MODELS: "Preparing models", DOWNLOAD: "Downloading a public model", REGISTER: "Registering photos",
          TILES: "Checking image sections", COMPARE: "Checking a permitted post and comparing its image",
          RECHECK: "Rechecking a face", READY: "Ready" }[step];
        if ((step==="MODELS" || step==="DOWNLOAD") && total && done!==undefined) {
          const amount=Math.floor(done/MiB)+" of "+Math.ceil(total/MiB)+" MiB verified";
          detail.textContent=status.textContent=done===total ? "Preparing the verified model…" :
            (step==="DOWNLOAD" ? "Downloading missing model parts" : "Preparing on-device models")+" · "+amount+"…";
          return;
        }
        detail.textContent = label + (total ? " (" + done + " of " + total + ")" : "");
        if (box.dataset.phase === "ready") return;
        if (step === "READY") {
          display("ready");
          stop.textContent = "Withdraw " + name.toLowerCase() + " permission";
          if (limited) {
            box.dataset.notice = "limited";
            status.textContent = "Limited copy comparison. The SSCD model is unavailable. Possible matches can still be found, but negative results stay on hold.";
            detail.textContent = status.textContent;
          } else status.textContent = "Reference registered. " + (face ? "Face photos" : "Shared image") + " ready on this device.";
        } else if (step === "MODELS") status.textContent = "Preparing the on-device model…";
        else if (step === "DOWNLOAD") status.textContent = "Downloading a public model for on-device comparison…";
        else if (step === "REGISTER") status.textContent = "Preparing your photos on this device…";
      };
      const ready = await readPhotos(desk, kind, files, signal, progress).finally(download.stop);
      if (!current()) return;
      if (!ready) {
        reset(failure || "Registration on hold. Check the image format and file sizes, then try again.");
        desk.revoke(kind);
        refresh();
        return;
      }
      for(const {site,grant} of grants) if(grant)access?.photosReady(site,grant,signal);
      progress("READY");
      await advance();
    };
  }
  return { close };
}
