import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { startInvestigation } from "../../investigation/investigation.ts";
import { Device, type DeviceModule, type LocalScope, type Receipt } from "../../investigation/device.ts";
import { photoDevice, photoPanel } from "./photo-panel.ts";

// Only the file controls use this document. No browser, storage, peer, or real photo.
class Control {
  children: Control[] = [];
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
  replaceChildren() { this.children = []; }
  setAttribute() {}
}
function panel(t: TestContext, device = photoDevice()) {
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
    async () => { calls.advance++; }, () => { calls.refresh++; });
  function controls(i: number) {
    const [, label, , register, withdraw, status, skip] = root.children[i].children;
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
