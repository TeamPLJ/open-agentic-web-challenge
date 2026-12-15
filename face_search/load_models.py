"""모델을 한 번 올려요. 나머지 함수는 여기서 만든 모델을 인자로 받아요."""

import contextlib
from pathlib import Path

import torch

from .embed import load_embedders


def load_models(models_dir=None):
    """models_dir의 가중치로 모델을 올려요. 가중치가 없는 자리는 None이에요.

    식별값 모델과 SSCD는 가중치를 올리다 실패해도 None이고, 나머지 모델은 계속 올려요.
    """
    return {
        # SCRFD-10GF
        "detector": _load_detector(models_dir),
        # 식별값 모델(LVFace-B, AdaFace R100). 이름마다 하나씩이에요.
        "embedders": load_embedders(models_dir),
        # SSCD
        "sscd": _load_sscd(models_dir),
    }


def _load_detector(models_dir):
    path = Path(models_dir or "", "buffalo_l", "det_10g.onnx")
    if not models_dir or not path.is_file():
        return None
    import numpy as np
    from insightface.model_zoo import get_model

    detector = get_model(str(path), providers=["CPUExecutionProvider"])
    detector.prepare(ctx_id=-1, input_size=(640, 640), det_thresh=0.5)
    # SCRFD는 첫 검출 때 가중치를 다시 읽어요. 빈 사진을 한 번 넣어 여기서 다 올려요.
    detector.detect(np.zeros((640, 640, 3), dtype=np.uint8))
    return detector


def _load_sscd(models_dir):
    """가중치 파일이 없거나 올리지 못하면 None이에요."""
    if models_dir is None:
        return None
    path = Path(models_dir) / "sscd" / "sscd_disc_mixup.torchscript.pt"
    if not path.is_file():
        return None
    # 경로를 직접 넘기지 않고 파일을 열어 넘겨서 한글 폴더 이름도 읽어요.
    with contextlib.suppress(Exception), path.open("rb") as file:
        return torch.jit.load(file, map_location="cpu").eval()
    return None
