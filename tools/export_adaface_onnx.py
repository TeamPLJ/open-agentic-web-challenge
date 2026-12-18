"""
AdaFace R100 (.ckpt, PyTorch) → ONNX 변환 — 브라우저(onnxruntime-web)에서 돌리기 위해 한 번만 실행
개발용 도구입니다. 사이트 자체는 이 스크립트 없이 정적 파일만으로 동작합니다.

  입력 : models/*.ckpt (AdaFace README 의 R100 WebFace12M 등), AdaFace/net.py
  출력 : models/adaface_ir101_webface12m.onnx  (입력 1×3×112×112 BGR (x/255−0.5)/0.5 → 출력 512차원, 길이 1로 정규화)
  확인 : 같은 입력에서 PyTorch 결과와 ONNX 결과의 코사인 유사도 (0.9999 이상이어야 정상)

실행 : tools\\prepare.bat  (또는  .venv\\Scripts\\python web\\tools\\export_adaface_onnx.py)
"""
import glob
import os
import sys

import numpy as np
import torch

APP = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def find(name):
    """앱 폴더 → 한 단계 위 폴더 순서로 찾음 (저장소 루트에 두든, 예전 시연 폴더 안 web/ 에 두든 동작)"""
    for base in (APP, os.path.dirname(APP)):
        p = os.path.join(base, name)
        if os.path.exists(p):
            return p
    return os.path.join(APP, name)


MODEL_DIR = find("models")
REPO = find("AdaFace")
OUT = os.path.join(MODEL_DIR, "adaface_ir101_webface12m.onnx")


class Normalized(torch.nn.Module):
    """AdaFace 는 (특징, 길이)를 돌려줌 → 특징만 길이 1로 맞춰 내보냄"""
    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, x):
        f, _ = self.m(x)
        return f / torch.linalg.vector_norm(f, dim=1, keepdim=True).clamp_min(1e-12)


def main():
    ckpts = sorted(glob.glob(os.path.join(MODEL_DIR, "*.ckpt")))
    if not ckpts:
        sys.exit("models 폴더에 AdaFace .ckpt 파일이 없습니다")
    if not os.path.exists(os.path.join(REPO, "net.py")):
        sys.exit("AdaFace 폴더(net.py)가 없습니다")
    sys.path.insert(0, REPO)
    import net

    print("불러오는 중:", os.path.basename(ckpts[0]))
    model = net.build_model("ir_101")
    state = torch.load(ckpts[0], map_location="cpu", weights_only=False)["state_dict"]
    model.load_state_dict({k[6:]: v for k, v in state.items() if k.startswith("model.")})
    model = Normalized(model).eval()   # 감싼 모듈까지 평가 모드 (내보낸 뒤 학습 모드로 돌아가지 않게)

    x = torch.randn(1, 3, 112, 112)
    kw = dict(input_names=["input"], output_names=["embedding"],
              dynamic_axes={"input": {0: "batch"}, "embedding": {0: "batch"}}, opset_version=17)
    with torch.no_grad():
        try:
            torch.onnx.export(model, (x,), OUT, dynamo=False, **kw)       # TorchScript 방식 (가중치가 파일 하나에 들어감)
        except Exception as e:
            print("기본 방식 실패 → 새 방식으로 다시 시도:", type(e).__name__, str(e)[:200])
            torch.onnx.export(model, (x,), OUT, dynamo=True, external_data=False, **kw)

    # 브라우저용 onnxruntime-web 이 읽을 수 있게 IR 버전을 낮춤
    import onnx
    m = onnx.load(OUT)
    opset = max(o.version for o in m.opset_import if o.domain in ("", "ai.onnx"))
    target = 8 if opset <= 18 else 9
    if m.ir_version > target:
        m.ir_version = target
    onnx.checker.check_model(m)
    onnx.save(m, OUT)
    print(f"저장: {OUT}  ({os.path.getsize(OUT) / 1048576:.0f}MB, IR {m.ir_version}, opset {opset})")

    # 확인: PyTorch vs ONNX
    import onnxruntime as ort
    sess = ort.InferenceSession(OUT, providers=["CPUExecutionProvider"])
    worst = 1.0
    for seed in range(5):
        torch.manual_seed(seed)
        x = torch.rand(1, 3, 112, 112) * 2 - 1
        with torch.no_grad():
            a = model(x).numpy()[0]
        b = sess.run(None, {"input": x.numpy()})[0][0]
        worst = min(worst, float(np.dot(a, b) / np.linalg.norm(a) / np.linalg.norm(b)))
    print(f"PyTorch 와 ONNX 결과 일치도(코사인, 최저): {worst:.6f}", "→ 정상" if worst > 0.9999 else "→ 확인 필요")

    for f in glob.glob(os.path.join(MODEL_DIR, "*.onnx")):
        mm = onnx.load(f, load_external_data=False)
        print(f"  {os.path.basename(f)}: IR {mm.ir_version}, opset {[o.version for o in mm.opset_import]}, {os.path.getsize(f) / 1048576:.0f}MB")


if __name__ == "__main__":
    main()
