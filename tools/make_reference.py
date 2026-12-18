"""
브라우저 결과 확인용 기준값 만들기 — 기존 파이썬 시연 코드(face_embedding.py · intake.py)로
face/ 폴더 사진의 얼굴 상자·임베딩 2종·PDQ 지문을 계산해 web/tools/reference.json 에 저장.
web/tools/check.html 이 같은 사진을 브라우저에서 계산해 이 값과 비교함.
개발용 도구입니다 (사이트 실행에는 필요 없음). 사진·임베딩은 이 파일에만 남으니 확인 후 지우세요.
"""
import glob
import json
import os
import sys

import cv2
import numpy as np

APP = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def find(name):
    """앱 폴더 → 한 단계 위 폴더 순서로 찾음 (저장소 루트에 두든, 예전 시연 폴더 안 web/ 에 두든 동작)"""
    for base in (APP, os.path.dirname(APP)):
        p = os.path.join(base, name)
        if os.path.exists(p):
            return p
    return os.path.join(APP, name)


# 비교 대상: 예전 파이썬 시연 코드(face_embedding.py · intake.py) — 이 저장소에는 없으므로 그 폴더에서 찾음
sys.path.insert(0, os.path.dirname(find("face_embedding.py")))
from face_embedding import DualFaceEmbedder  # noqa: E402
from intake import pdq_hash  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), "reference.json")


def main():
    m = DualFaceEmbedder()
    onnx_path = os.path.join(find("models"), "adaface_ir101_webface12m.onnx")
    sess = None
    if os.path.exists(onnx_path):
        import onnxruntime as ort
        sess = ort.InferenceSession(onnx_path, providers=["CPUExecutionProvider"])
    ref, export_cos = {}, []
    for f in sorted(glob.glob(os.path.join(find("face"), "*"))):
        img = cv2.imdecode(np.fromfile(f, np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            continue
        faces = m.extract(img, with_crop=True)
        items = []
        for fc in faces:
            items.append({"bbox": fc["bbox"], "det_score": fc["det_score"],
                          "lvface": [round(float(v), 6) for v in fc["lvface"]],
                          "adaface": [round(float(v), 6) for v in fc["adaface"]]})
            if sess is not None:   # 같은 정렬 얼굴로 PyTorch AdaFace vs ONNX AdaFace
                x = (((fc["aligned"] / 255.0) - 0.5) / 0.5).transpose(2, 0, 1)[None].astype(np.float32)
                o = sess.run(None, {"input": x})[0][0]
                export_cos.append(float(np.dot(o, fc["adaface"]) / np.linalg.norm(o)))
        ref[os.path.basename(f)] = {"w": img.shape[1], "h": img.shape[0], "faces": items, "pdq": pdq_hash(img)[0]}
        print(os.path.basename(f), "얼굴", len(items))
    json.dump({"images": ref, "adaface_export_cos_min": min(export_cos) if export_cos else None},
              open(OUT, "w", encoding="utf-8"), ensure_ascii=False)
    print("저장:", OUT)
    if export_cos:
        print(f"실제 얼굴에서 PyTorch AdaFace vs ONNX AdaFace (코사인, 최저): {min(export_cos):.6f}")


if __name__ == "__main__":
    main()
