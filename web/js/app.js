import { analyze, unsupportedReason } from './analyze.js';
import { MODELS } from './config.js';

// Upload slots in the order they are analyzed. Only the front photo is required.
const VIEWS = { front: 'Front', left: 'Left side', right: 'Right side' };

const $ = id => document.getElementById(id);
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};

const chosen = {}; // view -> File
let lastReport = null;

const megabytes = bytes => Math.round(bytes / 1048576);
const totalBytes = Object.values(MODELS).reduce((s, m) => s + m.bytes, 0);
$('download-size').textContent = `about ${megabytes(totalBytes)} MB`;
for (const model of Object.values(MODELS)) $('licenses').append(el('li', `${model.label}: ${model.license}`));
$('licenses').append(el('li', 'PDQ hash (JavaScript port of the Meta reference): BSD'));

function status(text) { $('status').textContent = text; }

function choose(view, file) {
  const img = $(`${view}-preview`);
  if (img.src) URL.revokeObjectURL(img.src);
  if (file) {
    chosen[view] = file;
    img.src = URL.createObjectURL(file);
    img.alt = `${VIEWS[view]} photo`;
  } else {
    delete chosen[view];
    img.removeAttribute('src');
    $(view).value = '';
  }
  $(`${view}-name`).textContent = file ? file.name : 'No photo chosen';
  img.hidden = $(`${view}-remove`).hidden = !file;
  $('run').disabled = !chosen.front;
  $('results').hidden = true;
  status(chosen.front ? 'Ready.' : 'Choose a front photo.');
}

function lock(locked) {
  for (const view of Object.keys(VIEWS)) $(`${view}-pick`).disabled = $(`${view}-remove`).disabled = locked;
  $('run').disabled = locked || !chosen.front;
}

const short = values => `[${values.slice(0, 4).map(v => v.toFixed(4)).join(', ')}, ...] (${values.length} numbers)`;

function card(photo) {
  const { face, faceDescriptor, fingerprint } = photo;
  const list = el('dl');
  const add = (name, text, ok = true) => list.append(el('dt', name), el('dd', text, ok ? 'value' : 'muted'));
  add('Face', { ok: `found, score ${face.score}, box ${face.box}`, no_face: 'no face found' }[face.status] ?? 'not measured', face.status === 'ok');
  for (const [name, part] of [['Face descriptor', faceDescriptor], ['Fingerprint: SSCD', fingerprint.sscd]]) {
    add(name, part.status === 'ok' ? short(part.values) : `not available: ${part.reason}`, part.status === 'ok');
  }
  add('Fingerprint: PDQ', fingerprint.pdq.hash);
  add('Fingerprint: PDQ, mirrored', fingerprint.pdq.mirroredHash);
  const section = el('section');
  section.append(el('h3', VIEWS[photo.view]), list);
  return section;
}

function render(report) {
  lastReport = report;
  $('cards').replaceChildren(...report.photos.map(card));
  $('results').hidden = false;
}

$('download').addEventListener('click', () => {
  const link = el('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(lastReport, null, 2)], { type: 'application/json' }));
  link.download = 'descriptors.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

function progress(p) {
  if (p.stage === 'download') status(`Downloading ${p.model}: ${megabytes(p.loaded)} / ${megabytes(p.total)} MB`);
  if (p.stage === 'start') status(`Starting ${p.model}...`);
  if (p.stage === 'photo') status(`Analyzing photo ${p.index + 1} of ${p.count}...`);
  $('bar').value = p.stage === 'download' ? p.loaded / p.total : $('bar').value;
  $('bar').hidden = p.stage !== 'download';
}

async function run() {
  lock(true);
  $('results').hidden = true;
  const started = performance.now();
  try {
    const views = Object.keys(VIEWS).filter(view => chosen[view]);
    const report = await analyze(views.map(view => chosen[view]), { onProgress: progress });
    report.photos = report.photos.map((photo, i) => ({ view: views[i], ...photo }));
    render(report);
    status(`Done in ${((performance.now() - started) / 1000).toFixed(1)} s.`);
  } catch (error) {
    status(`Analysis failed: ${error.message} A desktop browser with more free memory may be needed.`);
  }
  $('bar').hidden = true;
  lock(false);
}

for (const view of Object.keys(VIEWS)) {
  $(view).addEventListener('change', event => choose(view, event.target.files[0]));
  $(`${view}-pick`).addEventListener('click', () => $(view).click());
  $(`${view}-remove`).addEventListener('click', () => choose(view, null));
}
$('run').addEventListener('click', run);

const unsupported = unsupportedReason();
if (unsupported) {
  status(`${unsupported} Please use a current desktop browser.`);
  lock(true);
}
