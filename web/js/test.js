// Behaviour tests at the analyze seam, run in a real browser.
// web/local/photos.json: { "personA": "...", "personAOther": "...", "personB": "..." }
import { analyze } from './analyze.js';
import { createSiteActions } from './actions.js';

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

await test('rejects zero or more than three photos, accepts one front photo', async () => {
  const one = await blank();
  await analyze([]).then(() => { throw new Error('accepted zero photos'); }, () => {});
  await analyze([one, one, one, one]).then(() => { throw new Error('accepted four photos'); }, () => {});
  const r = await analyze([one]);
  assert(r.photos.length === 1 && r.pairs.length === 0, 'one photo gives no pairs');
});

await test('a photo without a face is reported as no face, other columns still measured', async () => {
  const b = await blank();
  const r = await analyze([b, b, b]);
  assert(r.photos.every(p => p.face.status === 'no_face'), 'face status');
  assert(r.pairs.length === 3 && r.pairs.every(p => p.face.status === 'no_face'), 'pair face status');
  assert(r.pairs.every(p => p.hash.distance === 0), 'identical files must have hash distance 0');
  assert(r.pairs.every(p => p.image.similarity > 0.999), 'identical files must have image similarity 1');
  assert(JSON.parse(JSON.stringify(r)).pairs.length === 3, 'JSON serializable');
});

await test('a model that cannot be downloaded leaves its column unmeasured with a reason', async () => {
  const b = await blank();
  const r = await analyze([b, b, b], { models: { sscd: { url: 'local/missing.onnx', sha256: null } } });
  assert(r.models.sscd.status === 'unmeasured', 'model status');
  assert(r.pairs.every(p => p.image.status === 'unmeasured' && /404/.test(p.image.reason)), 'reason');
  assert(r.pairs.every(p => p.hash.status === 'ok'), 'other columns');
});

await test('a corrupted download is rejected by its SHA-256', async () => {
  const b = await blank();
  const r = await analyze([b, b, b], { models: { sscd: { url: '../index.html', sha256: '0'.repeat(64) } } });
  assert(/SHA-256/.test(r.pairs[0].image.reason || ''), JSON.stringify(r.pairs[0].image));
});

await test('the site action runs only after the visitor approves', async () => {
  let ran = 0;
  const make = answer => createSiteActions({ confirm: async () => answer, run: async () => { ran++; return { ok: true }; } })[0];
  await make(false).handler({}).then(() => { throw new Error('ran without approval'); }, () => {});
  assert(ran === 0, 'declined call must not run');
  assert((await make(true).handler({})).ok && ran === 1, 'approved call runs');
  await make(true).handler({ path: 'x' }).then(() => { throw new Error('accepted arguments'); }, () => {});
});

if (!photos) {
  out.skipped = 3;
  log('SKIP photo tests: web/local/photos.json is missing');
} else {
  const report = await analyze([photos.personA, photos.personAOther, photos.personB]);
  const pair = (a, b) => report.pairs.find(p => p.a === a && p.b === b);

  await test('faces are found and the same person scores higher than a different person', async () => {
    assert(report.photos.every(p => p.face.status === 'ok' && p.face.score >= 0.6), 'detection');
    assert(pair(0, 1).face.similarity > pair(0, 2).face.similarity, 'same vs different (0-2)');
    assert(pair(0, 1).face.similarity > pair(1, 2).face.similarity, 'same vs different (1-2)');
  });

  await test('empty thresholds make no candidate decision', async () => {
    const r = await analyze([photos.personA, photos.personA, photos.personB],
      { thresholds: { faceSimilarity: null, imageSimilarity: null, hashDistance: null } });
    assert(r.pairs.every(p => p.face.candidate === null && p.image.candidate === null && p.hash.candidate === null), 'judged');
    assert(r.pairs[0].hash.distance === 0, 'same photo distance');
    const judged = await analyze([photos.personA, photos.personA, photos.personB], { thresholds: { faceSimilarity: 0.5 } });
    assert(judged.pairs[0].face.candidate === true && judged.pairs[1].face.candidate === false, 'threshold applied');
  });

  await test('the report carries no descriptors or hashes', async () => {
    const text = JSON.stringify(report);
    assert(!/"bits"|"descriptor"|\[(-?\d+\.\d+,){20}/.test(text), 'raw values present');
    assert(text.length < 3000, `unexpectedly large report (${text.length})`);
  });
  log(`same ${pair(0, 1).face.similarity}, different ${pair(0, 2).face.similarity} / ${pair(1, 2).face.similarity}`);
}

log(`DONE passed=${out.passed} failed=${out.failed} skipped=${out.skipped}`);
window.__result = out;
