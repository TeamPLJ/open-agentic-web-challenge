# Face Descriptor and Image Fingerprint

Photo in, face descriptor and image fingerprint out. A static page that does all the work in the visitor's
browser; nothing is uploaded. It has one slot for the front photo (required)
and two for side photos (left and right, optional).

## Run

```
python web/serve.py          # http://localhost:8766/
```

Any static HTTPS host works; there is no server code. The first visit downloads about 342 MB of models.

## What it computes

| Step | Output per photo | Model or code | License |
|---|---|---|---|
| 02-1 Face detection | box, 5 landmarks, score (the highest-scoring face) | YuNet (OpenCV Zoo) | MIT |
| 02-2 Face descriptor | 512 numbers, unit length | AuraFace `glintr100.onnx` | Apache-2.0 per model card |
| 02-3 Image fingerprint | 512 numbers, unit length | SSCD `sscd_disc_mixup`, third-party ONNX export (`chadloder/sscd-onnx`) | MIT ([maintainer's answer](https://github.com/facebookresearch/sscd-copy-detection/issues/12)) |
| 02-3 Image fingerprint | 256-bit hash of the photo and of its mirror image | PDQ, JavaScript port in `js/pdq.js` | BSD, `licenses/PDQ-LICENSE.txt` |

"Save as JSON" writes every value. A face descriptor is biometric data, so keep that file private.
Comparing photos is not part of this page.

Models are fetched from Hugging Face at pinned revisions and checked by SHA-256. No weights are in this repository.
ONNX Runtime Web (MIT) is loaded from jsDelivr.

## Checks (in a real browser, photos in `web/local/`, never committed)

- `test.html`: behaviour tests through `analyze`. Needs `local/photos.json`: `{"personA": "a1.jpg", "personAOther": "a2.jpg", "personB": "b1.jpg"}`.
- `parity.html`: compares with the official PDQ and SSCD (`tools/parity_reference.py` writes the reference).
- `measure.html`: score distributions, for later work on comparison.

## Checked and not checked

- PDQ: same 256 bits as `pdqhash` on 11 photos, for the plain and the mirrored hash. SSCD: cosine 0.9998 or higher against the official TorchScript model.
- Face descriptors: cosine 0.9999 or higher against the Python pipeline (OpenCV and onnxruntime) on 11 photos,
  from the photo file to the 512 numbers. The target set beforehand was 0.99. `js/resample.js` follows OpenCV's
  resizing and warping, because the browser's own canvas scaling gave 0.975 to 0.996.
- Not tested on phones.
