"""사진 두 장의 결과를 비교해 표의 한 행을 만들어요."""

import math

from .detect import NO_FACE
from .fingerprint.pdq import pdq_distance
from .fingerprint.sscd import sscd_distance

# 결과 표 옆에 함께 내는 문구예요.
NOTICE = "후보는 확률이 아니며 사람이 최종 확인해요."
# 얼굴 후보를 정하는 식별값 모델이에요. 표에 모델이 더 있어도 이 둘만 봐요.
FACE_CANDIDATE_MODELS = ("lvface_b", "adaface_r100")
# 모델을 올리지 못해 재지 못한 칸이에요.
UNMEASURED = "미측정"
# 기준값이 없어서 후보를 판정하지 않은 칸이에요.
NO_THRESHOLD = "기준값 없음"


def compare(photo_a, photo_b, models, thresholds):
    fingerprint_a, fingerprint_b = photo_a["fingerprint"], photo_b["fingerprint"]
    faceless = NO_FACE in (photo_a["face"], photo_b["face"])
    row = {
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
    row["face_candidate"] = _face_candidate(row["face_similarity"], faceless, thresholds)
    return row


def _face_candidate(similarity, faceless, thresholds):
    """두 모델의 유사도가 모두 기준값을 넘으면 True예요.

    한 모델이라도 "미측정"이면 "미측정"이에요. 이 판정이 "얼굴 없음"과 "기준값 없음"보다 먼저예요.
    검출기가 없어 유사도를 내지 못했으면 None이에요.
    """
    if any(similarity.get(name) == UNMEASURED for name in FACE_CANDIDATE_MODELS):
        return UNMEASURED
    if faceless:
        return NO_FACE
    limits = (thresholds or {}).get("face_similarity", {})
    if any(limits.get(name) is None for name in FACE_CANDIDATE_MODELS):
        return NO_THRESHOLD
    if not all(isinstance(similarity.get(name), float) for name in FACE_CANDIDATE_MODELS):
        return None
    return all(similarity[name] > limits[name] for name in FACE_CANDIDATE_MODELS)


def _cosine(vector_a, vector_b):
    """길이 1인 두 식별값의 코사인 유사도예요. 한쪽 식별값이 없으면 None이에요."""
    if vector_a is None or vector_b is None:
        return None
    return math.sumprod(vector_a, vector_b)
