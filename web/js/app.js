import { analyze, MIN_PHOTOS, MAX_PHOTOS, unsupportedReason } from './analyze.js';

const ready = n => n >= MIN_PHOTOS && n <= MAX_PHOTOS;
import { createSiteActions, register } from './actions.js';
import { MODELS, THRESHOLDS } from './config.js';

const $ = id => document.getElementById(id);
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};

let files = [], running = null;

const megabytes = bytes => Math.round(bytes / 1048576);
const totalBytes = Object.values(MODELS).reduce((s, m) => s + m.bytes, 0);
$('download-size').textContent = `about ${megabytes(totalBytes)} MB`;
for (const model of Object.values(MODELS)) $('licenses').append(el('li', `${model.label}: ${model.license}`));
$('licenses').append(el('li', 'PDQ hash (JavaScript port of the Meta reference): BSD'));

const threshold = (value, text) => (value === null ? 'no threshold yet' : `${text} ${value}`);
$('criteria').textContent = `Candidate rules: face similarity ${threshold(THRESHOLDS.faceSimilarity, 'above')}; `
  + `image similarity ${threshold(THRESHOLDS.imageSimilarity, 'above')}; `
  + `hash distance ${threshold(THRESHOLDS.hashDistance, 'at or below')}.`;

function status(text) { $('status').textContent = text; }

function preview() {
  const list = $('previews');
  for (const img of list.querySelectorAll('img')) URL.revokeObjectURL(img.src);
  list.replaceChildren(...files.map((file, i) => {
    const figure = el('figure'), img = el('img');
    img.src = URL.createObjectURL(file);
    img.alt = `Photo ${i + 1}`;
    figure.append(img, el('figcaption', `Photo ${i + 1}`));
    return figure;
  }));
}

function cell(pair, value) {
  if (pair.status === 'no_face') return el('td', 'no face', 'muted');
  if (pair.status === 'unmeasured') {
    const td = el('td', 'not measured', 'muted');
    td.title = pair.reason;
    return td;
  }
  const td = el('td', String(value));
  if (pair.candidate === true) td.append(el('span', 'candidate', 'badge'));
  if (pair.candidate === null) td.append(el('span', 'not judged', 'badge off'));
  return td;
}

function row(cells, header) {
  const tr = el('tr');
  tr.append(...cells.map(c => (c instanceof Node ? c : el(header ? 'th' : 'td', c))));
  return tr;
}

function render(report) {
  $('photo-table').replaceChildren(
    row(['Photo', 'Size', 'Face', 'Detection score', 'Hash quality'], true),
    ...report.photos.map(p => row([
      `Photo ${p.index + 1}`, `${p.width} x ${p.height}`,
      { ok: 'found', no_face: 'no face', unmeasured: 'not measured' }[p.face.status],
      p.face.score === undefined ? '-' : String(p.face.score), String(p.hashQuality),
    ])));
  $('pair-table').replaceChildren(
    row(['Pair', 'Face similarity', 'Image similarity (SSCD)', 'Hash distance (PDQ)'], true),
    ...report.pairs.map(p => row([
      `${p.a + 1} and ${p.b + 1}`, cell(p.face, p.face.similarity),
      cell(p.image, p.image.similarity), cell(p.hash, p.hash.distance),
    ])));
  const problems = Object.values(report.models).filter(m => m.status !== 'ok').map(m => m.reason);
  $('problems').textContent = problems.length ? `Not measured: ${problems.join('; ')}` : '';
  $('results').hidden = false;
}

function progress(p) {
  if (p.stage === 'download') status(`Downloading ${p.model}: ${megabytes(p.loaded)} / ${megabytes(p.total)} MB`);
  if (p.stage === 'start') status(`Starting ${p.model}...`);
  if (p.stage === 'photo') status(`Analyzing photo ${p.index + 1} of ${p.count}...`);
  $('bar').value = p.stage === 'download' ? p.loaded / p.total : $('bar').value;
  $('bar').hidden = p.stage !== 'download';
}

function run() {
  if (running) return running;
  $('run').disabled = $('files').disabled = true;
  $('results').hidden = true;
  const started = performance.now();
  running = analyze(files, { onProgress: progress })
    .then(report => {
      render(report);
      status(`Done in ${((performance.now() - started) / 1000).toFixed(1)} s.`);
      return report;
    })
    .catch(error => {
      status(`Analysis failed: ${error.message} A desktop browser with more free memory may be needed.`);
      throw error;
    })
    .finally(() => {
      running = null;
      $('bar').hidden = true;
      $('files').disabled = false;
      $('run').disabled = !ready(files.length);
    });
  return running;
}

$('files').addEventListener('change', event => {
  files = [...event.target.files];
  $('run').disabled = !ready(files.length);
  $('results').hidden = true;
  status(ready(files.length) ? 'Ready. The first photo is the front view.' : `Choose 1 to ${MAX_PHOTOS} photos (selected ${files.length}).`);
  preview();
});
$('run').addEventListener('click', () => run().catch(() => {}));

function confirmAction(message) {
  const dialog = $('confirm');
  $('confirm-text').textContent = message;
  dialog.returnValue = 'no';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true }));
}

register(createSiteActions({
  confirm: confirmAction,
  run: () => {
    if (!ready(files.length)) throw new Error(`The visitor has not selected 1 to ${MAX_PHOTOS} photos.`);
    return run();
  },
}));

const unsupported = unsupportedReason();
if (unsupported) {
  status(`${unsupported} Please use a current desktop browser.`);
  $('files').disabled = true;
}
