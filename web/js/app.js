import { analyze, MIN_PHOTOS, MAX_PHOTOS, unsupportedReason } from './analyze.js';
import { MODELS } from './config.js';

const ready = n => n >= MIN_PHOTOS && n <= MAX_PHOTOS;

const $ = id => document.getElementById(id);
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};

let files = [], lastReport = null;

const megabytes = bytes => Math.round(bytes / 1048576);
const totalBytes = Object.values(MODELS).reduce((s, m) => s + m.bytes, 0);
$('download-size').textContent = `about ${megabytes(totalBytes)} MB`;
for (const model of Object.values(MODELS)) $('licenses').append(el('li', `${model.label}: ${model.license}`));
$('licenses').append(el('li', 'PDQ hash (JavaScript port of the Meta reference): BSD'));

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
  section.append(el('h3', `Photo ${photo.index + 1}`), list);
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
  $('run').disabled = $('files').disabled = true;
  $('results').hidden = true;
  const started = performance.now();
  try {
    render(await analyze(files, { onProgress: progress }));
    status(`Done in ${((performance.now() - started) / 1000).toFixed(1)} s.`);
  } catch (error) {
    status(`Analysis failed: ${error.message} A desktop browser with more free memory may be needed.`);
  }
  $('bar').hidden = true;
  $('files').disabled = false;
  $('run').disabled = !ready(files.length);
}

$('files').addEventListener('change', event => {
  files = [...event.target.files];
  $('run').disabled = !ready(files.length);
  $('results').hidden = true;
  status(ready(files.length) ? 'Ready. The first photo is the front view.' : `Choose 1 to ${MAX_PHOTOS} photos (selected ${files.length}).`);
  preview();
});
$('run').addEventListener('click', run);

const unsupported = unsupportedReason();
if (unsupported) {
  status(`${unsupported} Please use a current desktop browser.`);
  $('files').disabled = true;
}
