// Behaviour tests at the analyze seam, run in a real browser.
// web/local/photos.json: { "personA": "...", "personAOther": "...", "personB": "..." }
import { analyze } from './analyze.js';

const out = { passed: 0, failed: 0, skipped: 0, failures: [] };
const log = text => { document.getElementById('log').textContent += `${text}\n`; console.log(`[test] ${text}`); };
const assert = (ok, message) => { if (!ok) throw new Error(message); };

async function test(name, fn) {
  try {
    await fn();
    out.passed++;
    log(`PASS ${name}`);
  } catch (error) {
    out.failed++;
    out.failures.push(`${name}: ${error.message}`);
    log(`FAIL ${name}: ${error.message}`);
  }
}

async function blank() {
  const canvas = new OffscreenCanvas(640, 480);
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 640, 480);
  gradient.addColorStop(0, '#123');
  gradient.addColorStop(1, '#dce');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 640, 480);
  return canvas.convertToBlob({ type: 'image/png' });
}

async function loadPhotos() {
  const res = await fetch('local/photos.json');
  if (!res.ok) return null;
  const names = await res.json();
  const entries = await Promise.all(Object.entries(names).map(async ([key, path]) =>
    [key, await (await fetch(`local/${path}`)).blob()]));
  return Object.fromEntries(entries);
}

const photos = await loadPhotos();

const dot = (x, y) => x.reduce((sum, v, i) => sum + v * y[i], 0);
const unit = values => values.length === 512 && Math.abs(Math.hypot(...values) - 1) < 1e-4;

await test('accepts one to three photos only', async () => {
  const b = await blank();
  for (const bad of [[], [b, b, b, b]]) {
    let error = null;
    await analyze(bad).catch(e => { error = e; });
    assert(/1 to 3/.test(error?.message), `accepted ${bad.length} photos`);
  }
  assert((await analyze([b])).photos.length === 1, 'one photo');
});

await test('a photo without a face still gets a fingerprint', async () => {
  const [p] = (await analyze([await blank()])).photos;
  assert(p.face.status === 'no_face' && p.faceDescriptor.status === 'no_face', 'face status');
  assert(/^[0-9a-f]{64}$/.test(p.fingerprint.pdq.hash) && unit(p.fingerprint.sscd.values), 'fingerprint');
});

await test('a model that cannot be used leaves only its own output unmeasured', async () => {
  const b = await blank();
  const missing = (await analyze([b], { models: { sscd: { url: 'local/missing.onnx', sha256: null } } })).photos[0];
  assert(missing.fingerprint.sscd.status === 'unmeasured' && /404/.test(missing.fingerprint.sscd.reason), 'missing model');
  assert(missing.fingerprint.pdq.status === 'ok', 'PDQ still available');
  const corrupt = (await analyze([b], { models: { sscd: { url: '../index.html', sha256: '0'.repeat(64) } } })).photos[0];
  assert(/SHA-256/.test(corrupt.fingerprint.sscd.reason || ''), 'corrupted model');
});

if (!photos) {
  out.skipped = 3;
  log('SKIP photo tests: web/local/photos.json is missing');
} else {
  const report = await analyze([photos.personA, photos.personAOther, photos.personB]);
  const [a1, a2, b1] = report.photos;

  await test('each face photo gives a face box, a descriptor and a fingerprint', async () => {
    for (const p of report.photos) {
      assert(p.face.status === 'ok' && p.face.box.length === 4 && p.face.landmarks.length === 5, 'face');
      const [x, y, w, h] = p.face.box;
      assert(p.face.landmarks.every(([u, v]) => u > x && u < x + w && v > y && v < y + h), 'landmarks inside the box');
      assert(unit(p.faceDescriptor.values) && unit(p.fingerprint.sscd.values), 'vectors');
    }
    assert(JSON.parse(JSON.stringify(report)).photos[0].faceDescriptor.values.length === 512, 'JSON');
  });

  await test('descriptors carry identity and are repeatable', async () => {
    const d = p => p.faceDescriptor.values;
    assert(dot(d(a1), d(a2)) > dot(d(a1), d(b1)), 'same person should be closer');
    const again = (await analyze([photos.personA])).photos[0];
    assert(dot(d(again), d(a1)) > 0.99999 && again.fingerprint.pdq.hash === a1.fingerprint.pdq.hash, 'repeatable');
  });

  await test('the mirrored PDQ hash matches the hash of the mirrored photo', async () => {
    const bitmap = await createImageBitmap(photos.personA);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), ctx = canvas.getContext('2d');
    ctx.translate(bitmap.width, 0); ctx.scale(-1, 1); ctx.drawImage(bitmap, 0, 0);
    const flipped = (await analyze([await canvas.convertToBlob({ type: 'image/png' })])).photos[0];
    const bits = hex => [...hex].flatMap(c => [8, 4, 2, 1].map(m => (parseInt(c, 16) & m ? 1 : 0)));
    const far = (x, y) => bits(x).reduce((n, v, i) => n + (v !== bits(y)[i]), 0);
    const matched = far(a1.fingerprint.pdq.mirroredHash, flipped.fingerprint.pdq.hash);
    const plain = far(a1.fingerprint.pdq.hash, flipped.fingerprint.pdq.hash);
    log(`mirrored distance ${matched}, plain distance ${plain}`);
    assert(matched <= 31 && plain > 31, `distance ${matched}`);
  });
}

log(`DONE passed=${out.passed} failed=${out.failed} skipped=${out.skipped}`);
window.__result = out;
