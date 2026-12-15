"""모델을 한 번 올려요. 나머지 함수는 여기서 만든 모델을 인자로 받아요."""

from pathlib import Path


def load_models(models_dir=None):
    """models_dir의 가중치로 모델을 올려요. 아직 올리는 모델이 없는 자리는 None이에요."""
    return {
        # SCRFD-10GF
        "detector": _load_detector(models_dir),
        # LVFace-B
        "lvface_b": None,
        # AdaFace R100
        "adaface_r100": None,
        # SSCD
        "sscd": None,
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
