"""PDQ 해시(256비트)와 해밍 거리예요."""

import cv2
import numpy as np
import pdqhash

from ..image import load_bgr


def pdq_hash(image_path):
    """해시를 16진수 64자 문자열로 돌려줘요. 사진은 크기 조절이나 정렬 없이 그대로 넣어요."""
    bits, _quality = pdqhash.compute(_load_rgb(image_path))
    return np.packbits(bits.astype(np.uint8)).tobytes().hex()


def pdq_distance(hash_a, hash_b):
    """두 해시에서 서로 다른 비트 수(0~256)예요."""
    return (int(hash_a, 16) ^ int(hash_b, 16)).bit_count()


def _load_rgb(image_path):
    return cv2.cvtColor(load_bgr(image_path), cv2.COLOR_BGR2RGB)
