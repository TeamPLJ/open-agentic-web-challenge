import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { gzipSync } from "node:zlib";
import { startInvestigation } from "../../investigation/investigation.ts";
import { Device, type DeviceModule, type LocalScope, type Receipt } from "../../investigation/device.ts";
import { photoDevice, photoPanel } from "./photo-panel.ts";

// Only the file controls use this document. No browser, storage, peer, or real photo.
class Control extends EventTarget {
  children: Control[] = [];
  className = "";
  dataset: Record<string,string> = {};
  focus() {}
  disabled = false;
  hidden = false;
  multiple = false;
  textContent = "";
  value = "";
  files: Blob[] = [];
  onclick!: () => Promise<void> | void;
  append(...items: Control[]) { this.children.push(...items); }
  insertBefore(item: Control, next: Control) { this.children.splice(this.children.indexOf(next),0,item); }
  replaceChildren() { this.children = []; }
  setAttribute() {}
}
function panel(t: TestContext, device = photoDevice(), access?: Parameters<typeof photoPanel>[7]) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: () => new Control() } });
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, "document", saved);
    else Reflect.deleteProperty(globalThis, "document");
  });
  const owner = { caseId: "c", person: "p" };
  const expires = Date.now() + 60_000;
  const desk = startInvestigation({ ...owner, type: "NCII", types: ["NCII"], subject: "SELF_ADULT",
    region: "US", intimate: true }, () => ({ ...owner, tab: "tab", space: 1, account: "a", session: "s",
    site: "VIDEO", origin: "https://video.example", expires }), undefined, device);
  assert.ok("authorize" in desk);
  t.after(() => desk.close());
  const root = new Control();
  const calls = { advance: 0, refresh: 0 };
  const ui = photoPanel(root as unknown as HTMLElement, desk, device, ["COPY", "FACE_PAST"],
    async () => { calls.advance++; }, () => { calls.refresh++; }, access ? ["VIDEO"] : [], access);
  function controls(i: number) {
    const nodes = root.children[i].children;
    const disclosure = nodes.findIndex(node => node.className === "face-notice");
    const confirm = nodes.findIndex(node => node.className === "confirm-photos");
    if (i === 1) {
      assert.ok(disclosure >= 0 && disclosure < confirm);
      const [english] = nodes[disclosure].children;
      assert.equal(nodes[disclosure].children.length, 1);
      assert.match(english.textContent, /lookalikes or miss you.*cannot establish harm/);
    } else assert.equal(disclosure, -1);
    const label = nodes[1];
    const [register, withdraw, status, skip] = nodes.slice(confirm);
    return { input: label.children[0], register, withdraw, status, skip };
  }
  return { desk, root, device, ui, calls, copy: controls(0), face: controls(1) };
}

function mockModule() {
  const prepared: LocalScope[] = [];
  const destroyed: LocalScope[] = [];
  let receipt: Receipt | undefined;
  function accept(scope: LocalScope) {
    prepared.push(scope);
    const module = scope.kind === "COPY" ? "HASH" : "FACE";
    receipt = { scope, revision: 1, expiresAt: Date.now() + 30_000, evaluation: { module, modelVersion: "v", ready: true },
      reference: { ref: "test", allowed: true, released: true, ready: true, consented: true, installed: "v", modelVersion: "v",
        module, ...(scope.kind === "COPY" ? { source: "COPY", purpose: "HASH" } :
          { source: "SELF", purpose: "FACE_PAST", case_id: "0123456789abcdef", faces: 1, from_records: 2, expires_in: 30 }) } };
    return true;
  }
  const module: DeviceModule = {
    current: () => receipt,
    prepareCopy: async scope => accept(scope),
    prepareFaces: async scope => accept(scope),
    photos: { compareCopy: async () => assert.fail(), compareFaces: async () => assert.fail() },
    compare: async () => assert.fail(),
    destroy(scope) { destroyed.push(scope); receipt = undefined; },
  };
  return { module, prepared, destroyed };
}
const file = () => new File(["test-image"], "private-name.png", { type: "image/png" });

test("112 a duplicate in a new batch keeps the previous selection and announces the entire rejection", t => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, "DataTransfer");
  Object.defineProperty(globalThis, "DataTransfer", { configurable: true, value: class {
    files: File[] = [];
    items = { add: (file: File) => this.files.push(file) };
  } });
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, "DataTransfer", saved);
    else Reflect.deleteProperty(globalThis, "DataTransfer");
  });
  const { face: { input, status }, calls } = panel(t, new Device({ FACE_PAST: mockModule().module }));
  const a = new File(["a"], "first.jpg", { type: "image/jpeg" });
  const b = new File(["b"], "second.jpg", { type: "image/jpeg" });
  input.files = [a];
  input.dispatchEvent(new Event("change"));
  input.files = [a, a, b];
  input.dispatchEvent(new Event("change"));
  assert.deepEqual(input.files, [a]);
  assert.match(status.textContent, /duplicate/i);
  assert.match(status.textContent, /no photos were added/i);
  assert.equal(calls.advance, 0);
});

test("missing modules read no files, grant no comparison, and remain independently replaceable", async t => {
  const { device, copy, face, calls } = panel(t);
  assert.match(copy.status.textContent, /not performed: module unavailable/);
  assert.ok(copy.input.disabled && face.input.disabled);
  let reads = 0;
  const image = file();
  image.arrayBuffer = async () => { reads++; return new ArrayBuffer(10); };
  copy.input.files = [image];
  await copy.register.onclick();
  assert.equal(reads, 0);
  const { module, prepared } = mockModule();
  device.replace("COPY", module);
  assert.equal(calls.refresh, 1);
  assert.equal(copy.input.disabled, false);
  assert.ok(face.input.disabled);
  assert.equal(prepared.length, 0);
  assert.equal(calls.advance, 0);
});

test("face needs a live site, two images and direct action. Copy remains separate; end clears both", async t => {
  const a = mockModule(), b = mockModule();
  const { copy, face, desk, calls, root } = panel(t, new Device({ COPY: a.module, FACE_PAST: b.module }));
  assert.ok(face.input.multiple && !copy.input.multiple);
  face.input.files = [file(), file()];
  await face.register.onclick();
  assert.match(face.status.textContent, /Connect/);
  desk.authorize("VIDEO", { lookup: true, scope: "LIST", explore: true });
  face.input.files = [file()];
  await face.register.onclick();
  assert.equal(calls.advance, 0);
  assert.equal(b.prepared.length, 0);
  face.input.files = [file(), file()];
  copy.input.files = [file()];
  for (const slot of [face, copy]) {
    slot.input.value = "private-name.png";
    await slot.register.onclick();
    assert.equal(slot.input.value, "");
    assert.ok(slot.register.disabled);
    assert.doesNotMatch(slot.status.textContent, /private-name/);
  }
  assert.equal(calls.advance, 2);
  assert.deepEqual([a.prepared[0].kind, b.prepared[0].kind], ["COPY", "FACE_PAST"]);
  assert.notEqual(a.prepared[0].material, b.prepared[0].material);
  assert.doesNotMatch(JSON.stringify([a.prepared, b.prepared]), /private-name|test-image/);
  const before = calls.refresh;
  face.withdraw.onclick();
  assert.equal(calls.refresh, before + 1);
  assert.equal(a.destroyed.length, 0);
  assert.equal(b.destroyed.length, 1);
  assert.equal(calls.advance, 2);
  desk.close();
  assert.equal(root.children.length, 0);
  assert.equal(a.destroyed.length, 1);
  assert.equal(b.destroyed.length, 1);
});

for (const mode of ["cancel", "settings", "replace"]) {
  test(mode + " during file read zeroes late bytes without registering or advancing", async t => {
    const a = mockModule();
    const { calls, copy, device, ui } = panel(t, new Device({ COPY: a.module }));
    let finish!: (bytes: ArrayBuffer) => void;
    const image = file();
    image.arrayBuffer = () => new Promise(done => { finish = done; });
    copy.input.files = [image];
    const work = copy.register.onclick();
    assert.equal(copy.withdraw.hidden, false);
    if (mode === "cancel") copy.withdraw.onclick();
    if (mode === "settings") ui.close();
    if (mode === "replace") device.replace("COPY", mockModule().module);
    const bytes = new Uint8Array(image.size).fill(5);
    finish(bytes.buffer);
    await work;
    assert.ok(bytes.every(b => !b));
    assert.equal(a.prepared.length, 0);
    assert.equal(a.destroyed.length, 1);
    assert.equal(calls.advance, 0);
  });
}

test("a stalled registration cannot retain bytes or block a new module", { timeout: 1000 }, async t => {
  const old = mockModule(), fresh = mockModule();
  let received!: Uint8Array;
  let started!: () => void;
  const pending = new Promise<void>(done => { started = done; });
  old.module.prepareCopy = (_scope, bytes) => {
    received = bytes;
    started();
    return new Promise(() => {});
  };
  const { device, copy, calls } = panel(t, new Device({ COPY: old.module }));
  copy.input.files = [file()];
  const work = copy.register.onclick();
  await pending;
  device.replace("COPY", fresh.module);
  await work;
  assert.ok(received.every(b => b === 0));
  assert.equal(old.destroyed.length, 1);
  assert.equal(calls.advance, 0);
  copy.input.files = [file()];
  await copy.register.onclick();
  assert.equal(calls.advance, 1);
  assert.equal(fresh.prepared.length, 1);
  assert.notEqual(fresh.prepared[0].grant, old.destroyed[0].grant);
});

for (const cancel of [true, false]) {
  test("model progress distinguishes new data, verified parts and expired access until " + (cancel ? "cancel" : "ready"), async t => {
    t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 1000 });
    const { module } = mockModule();
    const finish = module.prepareFaces!;
    const grant = new AbortController();
    const expires = Date.now() + 15_000;
    const { desk, face, calls } = panel(t, new Device({ FACE_PAST: module }), {
      reviewAccess: () => ({ signal: grant.signal, expiresAt: expires+60_000, current: () => true }),
      connectionStatus: () => ({
        active: true, expiresAt: expires+60_000, reason: undefined, imagesSelected: true, imagesAllowed: Date.now()<expires,
        photoExpiresAt: Date.now()<expires ? expires : undefined, needsPhotos: false, previous: undefined,
      }),
      photosReady: () => true,
      withdrawImages() {},
      observePhotos: () => () => true,
    });
    desk.authorize("VIDEO", { lookup: true, scope: "LIST", explore: true });
    const observed: string[] = [];
    module.prepareFaces = async (scope, bytes, progress) => {
      const mb = 1024*1024;
      progress!("DOWNLOAD",20*mb,40*mb,{received:0,pending:true});
      observed.push(face.status.textContent);
      progress!("DOWNLOAD",20*mb,40*mb,{received:mb/2,pending:true});
      t.mock.timers.tick(2_000);
      observed.push(face.status.textContent);
      t.mock.timers.tick(10_000);
      observed.push(face.status.textContent);
      progress!("DOWNLOAD",20*mb,40*mb,{received:mb*1.5,pending:true});
      t.mock.timers.tick(4_000);
      observed.push(face.status.textContent);
      if (cancel) {
        face.withdraw.onclick();
        progress!("DOWNLOAD",40*mb,40*mb,{received:20*mb,pending:false});
        return false;
      }
      progress!("MODELS",40*mb,40*mb);
      observed.push(face.status.textContent);
      return finish(scope, bytes, progress);
    };
    face.input.files = [file(),file()];
    await face.register.onclick();
    assert.match(observed[0],/20 of 40 MiB verified.*Frame until/);
    assert.match(observed[1],/20 of 40 MiB verified.*512 KiB received/);
    assert.match(observed[2],/No new model data for 10s/);
    assert.match(observed[3],/1.5 MiB received.*Frame needs new access/);
    assert.doesNotMatch(observed[3],/No new model data/);
    if (!cancel) assert.match(observed[4],/Preparing the verified model/);
    t.mock.timers.tick(30_000);
    assert.match(face.status.textContent,cancel ? /withdrawn/ : /registered/);
    assert.equal(calls.advance, cancel ? 0 : 1);
  });
}

test("skipping a reference clears only its selection and reopening grants no permission", t => {
  const a = mockModule(), b = mockModule();
  const { copy, face, calls } = panel(t, new Device({ COPY: a.module, FACE_PAST: b.module }));
  copy.input.value = face.input.value = "private.png";
  copy.skip.onclick();
  assert.equal(copy.input.value, "");
  assert.equal(face.input.value, "private.png");
  assert.ok(copy.register.hidden && !face.register.hidden);
  assert.match(copy.skip.textContent, /Choose copy photos/);
  copy.skip.onclick();
  assert.equal(copy.register.hidden, false);
  face.skip.onclick();
  assert.equal(face.input.value, "");
  assert.ok(face.register.hidden && !copy.register.hidden);
  face.skip.onclick();
  assert.equal(a.prepared.length + b.prepared.length + calls.advance, 0);
});

for (const kind of ["FACE_PAST", "COPY"] as const) for (const mode of ["cache", "fetch", "expire", "offline"]) {
  test("112 model status during " + kind + " " + mode, { timeout: 2000 }, async t => {
    const { models } = await import("../../investigation/model-versions.ts");
    const { copyAdapter } = await import("../../investigation/copy-adapter.ts");
    const { faceAdapter } = await import("../../investigation/face-adapter.ts");
    function stub(target: object, key: string, value: unknown) {
      const saved = Object.getOwnPropertyDescriptor(target, key);
      Object.defineProperty(target, key, { configurable: true, value });
      t.after(() => {
        if (saved) Object.defineProperty(target, key, saved);
        else Reflect.deleteProperty(target, key);
      });
    }
    // Replace only the first public part with a tiny signed fixture. Stop at local loading.
    const data = Uint8Array.of(5);
    const id = Buffer.from(await crypto.subtle.digest("SHA-256", data)).toString("hex");
    stub(models, kind === "COPY" ? "sscd" : "det", { size: 1, id, parts: [id] });
    stub(globalThis, "location", { origin: "https://models.invalid" });
    const statuses: string[] = [];
    const dir = { getFileHandle() {
      statuses.push(slot.status.textContent);
      if (mode !== "cache") throw Error("miss");
      return { getFile: () => new Blob([data]) };
    } };
    stub(navigator, "storage", { getDirectory: () => ({ getDirectoryHandle: () => dir }) });
    let fetched = 0;
    let loaded = "";
    let late = "";
    stub(globalThis, "fetch", async (url: URL) => {
      fetched++;
      await Promise.resolve();
      statuses.push(slot.status.textContent);
      if (mode === "offline") throw Error("network unavailable");
      const response = new Response(new ReadableStream({ async start(controller) {
        await new Promise(resolve => setTimeout(resolve, 5));
        statuses.push(slot.status.textContent);
        if (mode === "expire") {
          desk.revoke(kind);
          late = slot.status.textContent;
        }
        // A single byte has identical lane order. OPFS still holds the raw byte.
        controller.enqueue(gzipSync(data));
        controller.close();
      } }));
      Object.defineProperty(response, "url", { value: url.href });
      return response;
    });
    const approved = () => ({ ready: true, modelVersion: "v", installed: "v",
      copyValidation: true, requiresSSCD: true, faceValidation: true });
    const load = async () => { loaded = slot.status.textContent; throw Error("stop at local loading"); };
    const unused = (): never => { throw Error("outside model test"); };
    const device = new Device({
      COPY: copyAdapter({ approved, loadSSCD: load, dispose() {},
        async prepareCopy(_, scope, _signal, loaded) {
          if (mode !== "offline" || loaded) return unused();
          return { accepted: true, receipt: { scope, revision: 1, expiresAt: Date.now()+60_000, requiresSSCD: true,
            evaluation: { module: "HASH", modelVersion: "v", ready: true },
            reference: { ref: "test", allowed: true, released: true, ready: true, consented: true, installed: "v",
              modelVersion: "v", module: "HASH", source: "COPY", purpose: "HASH" } } };
        },
        freeOriginal: async () => ({original_destroyed: true}), compareCopy: unused }),
      FACE_PAST: faceAdapter({ approved, loadModel: load, createCase: unused, intake: unused,
        makeRecord: unused, faceStatus: unused, compareFaces: unused, destroy: unused })
    });
    const { desk, copy, face, calls, root } = panel(t, device);
    desk.authorize("VIDEO", { lookup: true, scope: "LIST", explore: true });
    const slot = kind === "COPY" ? copy : face;
    slot.input.files = kind === "COPY" ? [file()] : [file(), file()];
    await slot.register.onclick();
    assert.equal(fetched, Number(mode !== "cache"));
    assert.match(statuses[0], /Preparing/);
    if (mode !== "cache") {
      assert.match(statuses[1], /Downloading/);
      if (mode === "offline") {
        if (kind === "FACE_PAST") {
          assert.equal(calls.advance, 0);
          assert.match(slot.status.textContent, /model.*try again/i);
        } else {
          assert.equal(calls.advance, 1);
          assert.equal(root.children[0].dataset.notice, "limited");
          assert.match(slot.status.textContent, /limited.*SSCD.*on hold/i);
        }
        return;
      }
      assert.match(statuses[2], /Downloading/);
    }
    if (mode === "expire") {
      assert.equal(loaded, "");
      assert.match(late, /permission ended/);
      assert.equal(slot.status.textContent, late);
    } else if (kind === "FACE_PAST" && mode === "fetch") {
      // Only the one-byte detector is verified. Two face models are still outstanding.
      assert.match(loaded, /Downloading missing model parts · 0 of [1-9]\d* MiB verified/);
    } else assert.match(loaded, /Preparing/);
  });
}

for (const mode of ["expired", "image", "approval"]) {
  test("112 face registration status " + mode, async t => {
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    const { faceAdapter } = await import("../../investigation/face-adapter.ts");
    const unused = (): never => { throw Error("outside registration test"); };
    let ready = true;
    const adapter = faceAdapter({
      approved: () => ({ ready, modelVersion: "v", installed: "v", faceValidation: true }),
      async loadModel() { if (mode === "approval") ready = false; },
      async createCase() { return {case_id: "0123456789abcdef", ttl_sec: 1}; },
      async intake() {
        if (mode === "expired") now += 1001;
        return { accepted: false, faces: 0, original_destroyed: true, record_id: "x" };
      },
      makeRecord: unused, faceStatus: unused, compareFaces: unused, destroy() {}
    }, async (_permit, load) => {
      for (const name of ["det", "auraface", "sface"] as const) await load(name, new ArrayBuffer(1));
    });
    const { desk, face, calls } = panel(t, new Device({ FACE_PAST: adapter }));
    desk.authorize("VIDEO", {lookup: true, scope: "LIST", explore: true});
    face.input.files = [file(), file()];
    await face.register.onclick();
    assert.equal(calls.advance, 0);
    assert.match(face.status.textContent, mode === "expired" ? /registration expired/i :
      mode === "approval" ? /model.*try again/i : /one face/i);
  });
}
