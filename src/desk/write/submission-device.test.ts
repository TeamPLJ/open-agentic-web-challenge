import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleRef, submissionDevice } from "./submission-device.ts";
import type { Scope } from "./material.ts";

test("submission never treats arbitrary data, a single face, repeated photos or a search reference as a site record", () => {
  const face = "b36fd0f858ce9f16227bbb181a90134dbe1dbf7994b16ea590e9ed95ca04eb9d";
  const copy = "1e5082280166673c251a82cb71f2c1c5ed6f77b38a1caf6e0b85826e11295160";
  const second = "3651d26af7ebcac703e5e52e9d8327bf376a8e67e16ef8b7309d504dca8677c3";
  const scene = "38366e5aa75ef614f98790487a4e733ef20ed62a5b4155dcbc2be754c3de5986";
  assert.equal(sampleRef("HASH", "NCII", [scene]), "H1");
  assert.equal(sampleRef("PROTECT", "SYNTHETIC", [face, second]), "T1");
  assert.equal(sampleRef("PROTECT", "IMPERSONATION", [second, face]), "T2");
  assert.equal(sampleRef("HASH", "SYNTHETIC", [copy]), "H2");
  assert.equal(sampleRef("HASH", "NCII", [copy]), undefined);
  assert.equal(sampleRef("HASH", "SYNTHETIC", [face]), undefined);
  for (const ids of [[face], [face, face], [face, copy], ["FACE_PAST", "T2"]])
    assert.equal(sampleRef("PROTECT", "IMPERSONATION", ids), undefined);
});

test("an unapproved sample and an interrupted grant cannot yield a submission", async () => {
  const device = submissionDevice();
  const owner = { account: "U1", session: "S1" };
  const row = { ref: "H2", reason: "SYNTHETIC", version: 1, expiresAt: new Date(Date.now() + 60000).toISOString() };
  const scope: Scope = { caseId:"C1", site:"SOCIAL", purpose:"HASH", reason:row.reason, answerVersion:1,
    grant: { ...owner, grant:"G1", caseId:"C1", sites:["SOCIAL"], purposes:["HASH"], active:true, requestIds:[] },
    context: { ...owner, site:"SOCIAL", purpose:"HASH", rows:[row], tag:"edition" } };
  for (const cancel of [true, false]) {
    const stop = new AbortController();
    const file = new File(["not the designated file"], "original.jpg", {type:"image/jpeg"});
    device.selectSamples!("HASH", [file]);
    const pending = device.prepare(scope, row, stop.signal);
    if (cancel) stop.abort();
    await pending;
    assert.equal(device.current("G1"), undefined);
    device.destroy("G1");
  }
});
