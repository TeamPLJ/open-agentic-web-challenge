"""SSCD 벡터(512차원)와 거리예요."""

import math

import torch
from PIL import Image
from torchvision import transforms

from ..image import load_rgb

# 짧은 변을 288로 맞추는 SSCD README의 권장 전처리예요.
_PREPROCESS = transforms.Compose(
    [
        transforms.Resize(288),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ]
)


def sscd_vector(image_path, model):
    """길이 1인 512차원 벡터를 돌려줘요. 모델이 없으면 None이에요."""
    if model is None:
        return None
    photo = _PREPROCESS(Image.fromarray(load_rgb(image_path)))
    with torch.inference_mode():
        return model(photo[None])[0].tolist()


def sscd_distance(vector_a, vector_b):
    """두 벡터의 유클리드 거리(0~2)예요. 한쪽 벡터가 없으면 None이에요."""
    if vector_a is None or vector_b is None:
        return None
    return math.dist(vector_a, vector_b)
