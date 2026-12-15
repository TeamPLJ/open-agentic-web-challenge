"""모델을 한 번 올려요. 나머지 함수는 여기서 만든 모델을 인자로 받아요."""


def load_models(models_dir=None):
    """models_dir의 가중치로 모델을 올려요. 아직 올리는 모델이 없는 자리는 None이에요."""
    return {
        # SCRFD-10GF
        "detector": None,
        # LVFace-B
        "lvface_b": None,
        # AdaFace R100
        "adaface_r100": None,
        # SSCD
        "sscd": None,
    }
