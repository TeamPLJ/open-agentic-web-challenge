// Settings shared by the page and the worker.

const hf = (repo, rev, file) => `https://huggingface.co/${repo}/resolve/${rev}/${file}`;

// Pinned revisions; the SHA-256 of each download is checked before use.
export const MODELS = {
  yunet: {
    label: 'YuNet face detector', license: 'MIT', bytes: 232589,
    url: hf('opencv/face_detection_yunet', '3cc26e7f1014a5ee5d74a42acee58bafc9d0a310', 'face_detection_yunet_2023mar.onnx'),
    sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
  },
  auraface: {
    label: 'AuraFace glintr100 face descriptor', license: 'Apache-2.0 (model card)', bytes: 260694151,
    url: hf('fal/AuraFace-v1', 'af6d057c9b0ec4071d4c49c80e3539258798b609', 'glintr100.onnx'),
    sha256: 'a7933ea5330113b01c9b60351d8f4c33003f145d8470ac5f0e52ee2effe25c60',
  },
  sscd: {
    label: 'SSCD sscd_disc_mixup (third-party ONNX export of Meta weights)', license: 'MIT', bytes: 98152742,
    url: hf('chadloder/sscd-onnx', '9dbf06ea45677a87eec0222520fefa6c146872df', 'sscd_disc_mixup_fp32.onnx'),
    sha256: 'c3c0732a3113bf29858902431e3fdbf054687e3c6ad621954775797dfc9d656a',
  },
};

// null = no candidate decision is made for that column.
export const THRESHOLDS = {
  faceSimilarity: 0.4, // cosine, candidate when above (chosen from a small local measurement)
  imageSimilarity: 0.75, // SSCD cosine, candidate when above (SSCD README, 90% precision on DISC)
  hashDistance: 31, // PDQ Hamming distance, candidate when at or below (PDQ README)
};

export const DETECTION_THRESHOLD = 0.6;
export const ORT_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
export const CACHE_NAME = 'face-search-models-v1';
