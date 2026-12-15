"""사진 두 장의 결과를 비교해 표의 한 행을 만들어요."""

import math

from .detect import NO_FACE
from .fingerprint.pdq import pdq_distance
from .fingerprint.sscd import sscd_distance

# 결과 표 옆에 함께 내는 문구예요.
NOTICE = "후보는 확률이 아니며 사람이 최종 확인해요."
# 모델을 올리지 못해 재지 못한 칸이에요.
UNMEASURED = "미측정"


def compare(photo_a, photo_b, models):
    fingerprint_a, fingerprint_b = photo_a["fingerprint"], photo_b["fingerprint"]
    faceless = NO_FACE in (photo_a["face"], photo_b["face"])
    return {
        # 식별값 모델마다 하나씩이에요. 못 올린 모델은 "미측정"이고,
        # 그 밖에는 얼굴이 없는 사진이 낀 쌍이 "얼굴 없음"이에요.
        "face_similarity": {
            name: UNMEASURED
            if models["embedders"][name] is None
            else NO_FACE
            if faceless
            else _cosine(vector, photo_b["embeddings"][name])
            for name, vector in photo_a["embeddings"].items()
        },
        "pdq_distance": pdq_distance(fingerprint_a["pdq"], fingerprint_b["pdq"]),
        "sscd_distance": UNMEASURED
        if models["sscd"] is None
        else sscd_distance(fingerprint_a["sscd"], fingerprint_b["sscd"]),
    }


def _cosine(vector_a, vector_b):
    """길이 1인 두 식별값의 코사인 유사도예요. 한쪽 식별값이 없으면 None이에요."""
    if vector_a is None or vector_b is None:
        return None
    return math.sumprod(vector_a, vector_b)
