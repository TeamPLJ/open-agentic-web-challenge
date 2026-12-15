# Face and Photo Candidate Search

A static page that compares three photos entirely in the visitor's browser. Nothing is uploaded.
Results are **candidates** for a person to check; the scores are not probabilities.

## Run

```
python web/serve.py          # http://localhost:8766/
```

Any static HTTPS host works; there is no server code. The first visit downloads about 342 MB of models.

## What it computes

| Column | Method | Model or code | License |
|---|---|---|---|
| Face | detection and 5-point alignment | YuNet (OpenCV Zoo) | MIT |
| Face similarity | cosine of 512-d descriptors | AuraFace `glintr100.onnx` | Apache-2.0 per model card |
| Image similarity | cosine of copy-detection descriptors | SSCD `sscd_disc_mixup`, third-party ONNX export (`chadloder/sscd-onnx`) | MIT ([maintainer's answer](https://github.com/facebookresearch/sscd-copy-detection/issues/12)) |
| Hash distance | Hamming distance of 256-bit hashes | PDQ, JavaScript port in `js/pdq.js` | BSD, `licenses/PDQ-LICENSE.txt` |

Models are fetched from Hugging Face at pinned revisions and checked by SHA-256. No weights are in this repository.
ONNX Runtime Web (MIT) is loaded from jsDelivr.

Candidate thresholds are in `js/config.js`. The face threshold is empty until it has been measured.

## For agents

`window.siteActions.list()` and `window.siteActions.call('analyze_selected_photos', {})`.
The visitor approves each call; the result holds scores only.

## Checks (in a real browser, photos in `web/local/`, never committed)

- `test.html`: behaviour tests through `analyze`. Needs `local/photos.json`: `{"personA": "a1.jpg", "personAOther": "a2.jpg", "personB": "b1.jpg"}`.
- `parity.html`: compares with the official PDQ and SSCD (`tools/parity_reference.py` writes the reference).
- `measure.html`: score distributions for choosing thresholds.

## Checked and not checked

- PDQ: same 256 bits as `pdqhash` on 9 photos. SSCD: cosine 0.9998 or higher against the official TorchScript model.
- Face descriptors have not yet been compared with a Python run of the same model.
- Not tested on phones.
