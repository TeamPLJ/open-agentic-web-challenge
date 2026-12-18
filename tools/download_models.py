"""
모델 받기 — 서비스에 쓸 수 있는 라이선스의 공개 가중치를 공식 저장소에서 models/ 폴더로 내려받음
개발용 도구입니다. 사이트 자체는 이 스크립트 없이 정적 파일만으로 동작하고, 모델은 사용자가 고르거나 models/ 에 둠.

  YuNet  (얼굴 찾기 + 5점)  MIT         opencv/face_detection_yunet
  AuraFace v1 (주 임베딩)   Apache-2.0  fal/AuraFace-v1  (인식 모델 glintr100 만 받음 — 같이 들어 있는 SCRFD 는 비상업이라 받지 않음)
  SFace (교차 확인)         Apache-2.0  opencv/face_recognition_sface
"""
import os
import sys
import urllib.request

APP = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DEST = os.path.join(APP, "models") if os.path.isdir(os.path.join(APP, "models")) or not os.path.isdir(os.path.join(os.path.dirname(APP), "models")) \
    else os.path.join(os.path.dirname(APP), "models")

HF = "https://huggingface.co"
FILES = [
    ("face_detection_yunet_2023mar.onnx", f"{HF}/opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx", 200_000),
    ("face_recognition_sface_2021dec.onnx", f"{HF}/opencv/face_recognition_sface/resolve/main/face_recognition_sface_2021dec.onnx", 30_000_000),
    ("auraface_glintr100.onnx", f"{HF}/fal/AuraFace-v1/resolve/main/glintr100.onnx", 200_000_000),
    ("licenses/AuraFace-LICENSE.md", f"{HF}/fal/AuraFace-v1/resolve/main/LICENSE.md", 1_000),
    ("licenses/SFace-LICENSE", f"{HF}/opencv/face_recognition_sface/resolve/main/LICENSE", 1_000),
]


def get(url, path, min_size):
    if os.path.exists(path) and os.path.getsize(path) >= min_size:
        print("이미 있음:", os.path.relpath(path, DEST), f"{os.path.getsize(path) / 1048576:.1f}MB")
        return True
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".part"
    print("받는 중:", url)
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "face-embedding-demo"})
        with urllib.request.urlopen(req, timeout=60) as r, open(tmp, "wb") as f:
            total = int(r.headers.get("content-length") or 0)
            done = 0
            while True:
                chunk = r.read(1 << 20)
                if not chunk:
                    break
                f.write(chunk)
                done += len(chunk)
                if total:
                    print(f"\r  {done / 1048576:.0f} / {total / 1048576:.0f}MB", end="", flush=True)
        print()
        if os.path.getsize(tmp) < min_size:
            raise RuntimeError("받은 파일이 너무 작습니다 (주소가 바뀌었을 수 있음)")
        os.replace(tmp, path)
        print("저장:", os.path.relpath(path, DEST), f"{os.path.getsize(path) / 1048576:.1f}MB")
        return True
    except Exception as e:
        print("실패:", url, "-", e)
        if os.path.exists(tmp):
            os.remove(tmp)
        return False


if __name__ == "__main__":
    print("저장 위치:", DEST)
    ok = all([get(u, os.path.join(DEST, n), m) for n, u, m in FILES])
    print("완료" if ok else "일부 실패 — 다시 실행하면 받지 못한 파일만 받습니다")
    sys.exit(0 if ok else 1)
