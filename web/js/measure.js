// Distributions of same-person, different-person and copy pairs, to choose the thresholds.
import { extractRaw } from './analyze.js';
import { hammingDistance } from './pdq.js';

const log = t => { document.getElementById('log').textContent += `${t}\n`; console.log(`[measure] ${t}`); };
const cos = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const round = v => Math.round(v * 1000) / 1000;

function summary(values) {
  if (!values.length) return { n: 0 };
  const s = [...values].sort((a, b) => a - b);
  const at = q => round(s[Math.min(s.length - 1, Math.floor(q * s.length))]);
  return { n: s.length, min: at(0), p1: at(0.01), p5: at(0.05), median: at(0.5), p95: at(0.95), p99: at(0.99), max: round(s.at(-1)) };
}

async function canvasBlob(bitmap, { keep = 1, mirror = false }) {
  const w = Math.round(bitmap.width * keep), h = Math.round(bitmap.height * keep);
  const canvas = new OffscreenCanvas(w, h), ctx = canvas.getContext('2d');
  if (mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(bitmap, (bitmap.width - w) / 2, (bitmap.height - h) / 2, w, h, 0, 0, w, h);
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}

const COPIES = { crop90: { keep: 0.9 }, crop80: { keep: 0.8 }, crop70: { keep: 0.7 }, crop50: { keep: 0.5 }, mirrored: { mirror: true } };

async function measure(items) {
  const started = performance.now();
  const files = items.map(i => i.blob);
  const originals = await extractRaw(files, {
    onProgress: p => { if (p.stage === 'photo' && p.index % 10 === 0) log(`photo ${p.index + 1}/${p.count}`); },
  });
  const same = { face: [], image: [], hash: [] }, different = { face: [], image: [], hash: [] };
  for (let a = 0; a < items.length; a++) {
    for (let b = a + 1; b < items.length; b++) {
      const bucket = items[a].person === items[b].person ? same : different;
      const x = originals[a], y = originals[b];
      if (x.face && y.face) bucket.face.push(cos(x.face, y.face));
      bucket.image.push(cos(x.image, y.image));
      bucket.hash.push(hammingDistance(x.hash, y.hash));
    }
  }
  const report = {
    photos: items.length,
    people: new Set(items.map(i => i.person)).size,
    facesFound: originals.filter(o => o.face).length,
    samePerson: Object.fromEntries(Object.entries(same).map(([k, v]) => [k, summary(v)])),
    differentPerson: Object.fromEntries(Object.entries(different).map(([k, v]) => [k, summary(v)])),
    copies: {},
  };
  log(JSON.stringify({ ...report, copies: undefined }));
  const sample = files.map((blob, i) => ({ blob, i })).filter(s => s.i % 3 === 0);
  for (const [name, transform] of Object.entries(COPIES)) {
    const blobs = [];
    for (const s of sample) blobs.push(await canvasBlob(await createImageBitmap(s.blob), transform));
    const copies = await extractRaw(blobs, { faces: false });
    const image = copies.map((c, k) => cos(c.image, originals[sample[k].i].image));
    const hash = copies.map((c, k) => hammingDistance(c.hash, originals[sample[k].i].hash));
    report.copies[name] = {
      image: summary(image), hash: summary(hash),
      imageAbove075: image.filter(v => v > 0.75).length, hashAtMost31: hash.filter(v => v <= 31).length,
    };
    log(`${name} ${JSON.stringify(report.copies[name])}`);
  }
  const negatives = [...same.image, ...different.image];
  report.distinctPhotosImageAbove = Object.fromEntries([0.5, 0.6, 0.65, 0.7, 0.75].map(t => [t, negatives.filter(v => v > t).length]));
  report.distinctPhotoPairs = negatives.length;
  report.seconds = Math.round((performance.now() - started) / 1000);
  log(`distinct photos above threshold ${JSON.stringify(report.distinctPhotosImageAbove)} of ${negatives.length}`);
  window.__result = report;
  log(`DONE in ${report.seconds} s`);
}

document.getElementById('folder').addEventListener('change', event => {
  const items = [...event.target.files].filter(f => f.type.startsWith('image/'))
    .map(f => ({ person: f.webkitRelativePath.split('/').slice(0, -1).join('/'), blob: f }));
  measure(items).catch(e => log(`ERROR ${e.stack || e}`));
});

const list = await fetch('local/measure.json');
if (list.ok) {
  const items = await Promise.all((await list.json()).map(async i =>
    ({ person: i.person, blob: await (await fetch(`local/${i.path}`)).blob() })));
  await measure(items);
}
