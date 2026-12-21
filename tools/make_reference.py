"""
브라우저 결과 확인용 기준값 만들기 — OpenCV 공식 구현으로 같은 사진을 계산해 tools/reference.json 에 저장
  얼굴 찾기 : cv2.FaceDetectorYN (YuNet)          — 브라우저와 같은 640×640 입력으로
  정렬      : cv2.FaceRecognizerSF.alignCrop       — OpenCV 의 112×112 5점 정렬
  SFace     : cv2.FaceRecognizerSF.feature
  AuraFace  : onnxruntime (insightface ArcFace 와 같은 전처리)
  SSCD      : onnxruntime + Pillow (공식 예시와 같은 전처리: 사진 전체를 BILINEAR 320×320 → ImageNet 정규화)
              models/ 에 sscd_disc_mixup_fp32.onnx 가 있을 때만
  PDQ       : pdqhash (Meta 공식 C++ 구현의 파이썬 바인딩, 설치돼 있을 때만) — 원본과 회전·반전 8가지
tools/check.html 이 같은 사진을 브라우저에서 계산해 이 값과 비교함. 개발용 도구입니다 (사이트 실행에는 필요 없음).
사진은 face/ 폴더(앱 폴더 또는 한 단계 위)에서 읽음. 결과 파일에는 테스트 얼굴의 임베딩이 들어 있으니 올리지 마세요(.gitignore 로 막혀 있음).
"""
import glob
import json
import os

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

APP = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT = os.path.join(os.path.dirname(__file__), "reference.json")
SIZE = 640
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)


def pdq_ref(path):
    """공식 PDQ: 256비트(0/1 목록) · 품질 · 회전·반전 8가지. pdqhash 가 없으면 None"""
    try:
        import pdqhash
    except ImportError:
        return None
    with Image.open(path) as im:
        rgb = np.ascontiguousarray(np.asarray(ImageOps.exif_transpose(im).convert("RGB")))
    bits, quality = pdqhash.compute(rgb)
    dihedral, _ = pdqhash.compute_dihedral(rgb)
    return {"bits": [int(b) for b in bits], "quality": int(quality), "dihedral": [[int(b) for b in v] for v in dihedral]}


def sscd_vec(sess, path):
    """사진 파일 → SSCD 512차원 (EXIF 회전 반영, 길이 1)"""
    with Image.open(path) as im:
        rgb = ImageOps.exif_transpose(im).convert("RGB")
    x = (np.asarray(rgb.resize((320, 320), Image.BILINEAR), np.float32) / 255 - MEAN) / STD
    v = sess.run(None, {sess.get_inputs()[0].name: x.transpose(2, 0, 1)[None].astype(np.float32)})[0].reshape(-1)
    return v / np.linalg.norm(v)


def find(name):
    for base in (APP, os.path.dirname(APP)):
        p = os.path.join(base, name)
        if os.path.exists(p):
            return p
    raise SystemExit(f"{name} 을(를) 찾지 못했습니다 (앱 폴더나 한 단계 위에 두세요)")


def letterbox(img):
    """브라우저(js/face.js)와 같은 방식: 비율 유지 축소 → 640×640 왼쪽 위에 붙임"""
    h, w = img.shape[:2]
    if h / w > 1:
        nh, nw = SIZE, int(SIZE / (h / w))
    else:
        nw, nh = SIZE, int(SIZE * (h / w))
    canvas = np.zeros((SIZE, SIZE, 3), np.uint8)
    canvas[:nh, :nw] = cv2.resize(img, (nw, nh))
    return canvas, nh / h


def main():
    md = find("models")
    # 윈도우에서 OpenCV 는 한글이 들어간 경로의 모델을 열지 못하므로 파일을 직접 읽어 메모리로 넘김
    raw = lambda n: np.fromfile(os.path.join(md, n), np.uint8)
    empty = np.array([], np.uint8)
    det = cv2.FaceDetectorYN.create("onnx", raw("face_detection_yunet_2023mar.onnx"), empty, (SIZE, SIZE), 0.6, 0.3, 5000)
    sf = cv2.FaceRecognizerSF.create("onnx", raw("face_recognition_sface_2021dec.onnx"), empty)
    aura = ort.InferenceSession(os.path.join(md, "auraface_glintr100.onnx"), providers=["CPUExecutionProvider"])
    sp = os.path.join(md, "sscd_disc_mixup_fp32.onnx")
    sscd = ort.InferenceSession(sp, providers=["CPUExecutionProvider"]) if os.path.exists(sp) else None
    ref = {}
    for f in sorted(glob.glob(os.path.join(find("face"), "*"))):
        img = cv2.imdecode(np.fromfile(f, np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            continue
        canvas, scale = letterbox(img)
        _, faces = det.detect(canvas)
        items = []
        for row in (faces if faces is not None else []):
            row = row.copy()
            row[:14] /= scale                      # 원본 좌표로
            aligned = sf.alignCrop(img, row)        # 112×112 BGR
            s = sf.feature(aligned).reshape(-1)
            x = ((cv2.cvtColor(aligned, cv2.COLOR_BGR2RGB).astype(np.float32) - 127.5) / 127.5).transpose(2, 0, 1)[None]
            a = aura.run(None, {aura.get_inputs()[0].name: x})[0].reshape(-1)
            items.append({"bbox": [float(row[0]), float(row[1]), float(row[0] + row[2]), float(row[1] + row[3])],
                          "kps": row[4:14].reshape(5, 2).tolist(), "det_score": float(row[14]),
                          "auraface": (a / np.linalg.norm(a)).round(6).tolist(), "sface": (s / np.linalg.norm(s)).round(6).tolist()})
        ref[os.path.basename(f)] = {"w": img.shape[1], "h": img.shape[0], "faces": items,
                                    "sscd": sscd_vec(sscd, f).round(6).tolist() if sscd else None, "pdq": pdq_ref(f)}
        print(os.path.basename(f), "얼굴", len(items), [round(i["det_score"], 3) for i in items])
    json.dump({"images": ref, "opencv": cv2.__version__}, open(OUT, "w", encoding="utf-8"), ensure_ascii=False)
    print("저장:", OUT)


if __name__ == "__main__":
    main()
