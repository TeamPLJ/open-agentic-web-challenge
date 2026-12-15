"""Computes reference values for web/parity.html with the official implementations.

    python tools/parity_reference.py --photos web/local --sscd sscd_disc_mixup.torchscript.pt \
        [--yunet face_detection_yunet_2023mar.onnx --auraface glintr100.onnx]

Needs numpy, Pillow, pdqhash, torch, torchvision. The face part also needs opencv-python and onnxruntime.
Writes <photos>/reference.json (kept out of git with the photos).
"""
import argparse
import json
import pathlib

import numpy as np
import pdqhash
from PIL import Image, ImageOps

TEMPLATE = np.array([[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366],
                     [41.5493, 92.3655], [70.7299, 92.2041]], dtype=np.float64)


def read(path):
    return ImageOps.exif_transpose(Image.open(path)).convert("RGB")


def unit(v):
    return (v / np.linalg.norm(v)).tolist()


def similarity(src, dst):
    """Least-squares similarity transform, the same formula as web/js/detect.js."""
    a0, b0 = src.mean(axis=0), dst.mean(axis=0)
    x, u = src - a0, dst - b0
    d = (x ** 2).sum()
    a = (x * u).sum() / d
    b = (x[:, 0] * u[:, 1] - x[:, 1] * u[:, 0]).sum() / d
    rot = np.array([[a, -b], [b, a]])
    return np.hstack([rot, (b0 - rot @ a0)[:, None]])


def sscd_model(path):
    import torch

    model = torch.jit.load(path, map_location="cpu").eval()
    mean = torch.tensor([0.485, 0.456, 0.406]).view(3, 1, 1)
    std = torch.tensor([0.229, 0.224, 0.225]).view(3, 1, 1)

    def run(image):
        small = np.array(image.resize((320, 320), Image.BILINEAR), dtype=np.float32) / 255
        x = (torch.from_numpy(small).permute(2, 0, 1) - mean) / std
        with torch.no_grad():
            return unit(model(x[None])[0].numpy())

    return run


def face_model(yunet_path, auraface_path):
    import cv2
    import onnxruntime as ort

    session = ort.InferenceSession(auraface_path, providers=["CPUExecutionProvider"])

    def run(image):
        bgr = np.array(image)[:, :, ::-1].copy()
        scale = min(640 / image.width, 640 / image.height)
        size = (round(image.width * scale), round(image.height * scale))
        small = cv2.resize(bgr, size, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
        canvas = np.zeros((640, 640, 3), np.uint8)
        canvas[:small.shape[0], :small.shape[1]] = small
        detector = cv2.FaceDetectorYN.create(yunet_path, "", (640, 640), 0.6)
        _, faces = detector.detect(canvas)
        if faces is None:
            return None
        face = max(faces, key=lambda f: f[-1])
        points = face[4:14].reshape(5, 2).astype(np.float64) / scale
        matrix = similarity(points, TEMPLATE)
        # Shrink first so the warp does not alias, as the browser's smoothing does not either.
        shrink = min(1.0, float(np.hypot(matrix[0, 0], matrix[1, 0])))
        rgb = np.array(image)
        if shrink < 1:
            rgb = cv2.resize(rgb, None, fx=shrink, fy=shrink, interpolation=cv2.INTER_AREA)
            matrix[:, :2] /= shrink
        aligned = cv2.warpAffine(rgb, matrix, (112, 112))
        x = ((aligned.astype(np.float32) - 127.5) / 127.5).transpose(2, 0, 1)[None]
        return unit(session.run(None, {session.get_inputs()[0].name: x})[0][0])

    return run


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--photos", required=True, type=pathlib.Path)
    parser.add_argument("--sscd", required=True)
    parser.add_argument("--yunet")
    parser.add_argument("--auraface")
    args = parser.parse_args()

    sscd = sscd_model(args.sscd)
    face = face_model(args.yunet, args.auraface) if args.yunet and args.auraface else None
    out = []
    for path in sorted(args.photos.iterdir()):
        if path.suffix.lower() not in {".jpg", ".jpeg", ".png"}:
            continue
        image = read(path)
        vector, quality = pdqhash.compute(np.array(image))
        dihedral, _ = pdqhash.compute_dihedral(np.array(image))
        out.append({"file": path.name, "hash": [int(b) for b in vector], "quality": int(quality),
                    "dihedral": [[int(b) for b in v] for v in dihedral],
                    "image": sscd(image), "face": face(image) if face else None})
    (args.photos / "reference.json").write_text(json.dumps(out))
    print(f"wrote {len(out)} references, face={'yes' if face else 'no'}")


if __name__ == "__main__":
    main()
