"""정렬한 얼굴(112×112 BGR)을 모델별 512차원 식별값으로 바꿔요.

모델을 더하려면 가중치를 읽는 함수를 만들어 _MODELS에 한 줄 적어요. 읽는 함수는
(1, 3, 112, 112) 입력을 받아 512차원 값을 돌려주는 함수를 만들어요.
"""

import contextlib
from pathlib import Path

import numpy as np
import onnxruntime
import torch
from safetensors.torch import load_file

from .iresnet import IR_101


def _load_lvface(path):
    session = onnxruntime.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name
    return lambda batch: session.run(None, {input_name: batch})[0][0]


def _load_adaface(path):
    net = IR_101(input_size=(112, 112), output_dim=512)
    weights = load_file(str(path))
    net.load_state_dict({key.removeprefix("model.net."): value for key, value in weights.items()})
    net.eval()

    def run(batch):
        with torch.inference_mode():
            return net(torch.from_numpy(batch))[0].numpy()

    return run


# 모델 이름: (가중치 폴더 안의 파일, 읽는 함수)
_MODELS = {
    "lvface_b": ("lvface_b/LVFace-B_Glint360K.onnx", _load_lvface),
    "adaface_r100": ("adaface_ir101_ms1mv2/model.safetensors", _load_adaface),
}

# 결과에 넣는 모델이에요.
MODEL_NAMES = tuple(_MODELS)


def load_embedders(models_dir=None):
    """모델 이름마다 올린 모델을 돌려줘요. 가중치 파일이 없거나 올리지 못한 모델은 None이에요."""
    embedders = {}
    for name in MODEL_NAMES:
        file, load = _MODELS[name]
        path = Path(models_dir or "", file)
        embedders[name] = None
        if models_dir and path.is_file():
            # 깨진 가중치 하나 때문에 나머지 결과까지 못 내면 안 돼서, 오류는 가리지 않아요.
            with contextlib.suppress(Exception):
                embedders[name] = load(path)
    return embedders


def embed_face(face, model):
    """길이 1인 512차원 식별값을 돌려줘요. 얼굴이나 모델이 없으면 None이에요."""
    if face is None or model is None:
        return None
    # 두 모델 모두 RGB를 [-1, 1]로 맞춘 NCHW 입력을 써요.
    rgb = face[:, :, ::-1].astype(np.float32)
    batch = ((rgb / 255 - 0.5) / 0.5).transpose(2, 0, 1)[None].copy()
    vector = model(batch)
    return (vector / np.linalg.norm(vector)).tolist()
