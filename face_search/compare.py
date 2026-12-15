"""사진 두 장의 결과를 비교해 표의 한 행을 만들어요."""

from .embed import MODEL_NAMES
from .fingerprint.pdq import pdq_distance
from .fingerprint.sscd import sscd_distance


def compare(photo_a, photo_b):
    fingerprint_a, fingerprint_b = photo_a["fingerprint"], photo_b["fingerprint"]
    return {
        # 아직 유사도를 계산하지 않아요.
        "face_similarity": {name: None for name in MODEL_NAMES},
        "pdq_distance": pdq_distance(fingerprint_a["pdq"], fingerprint_b["pdq"]),
        "sscd_distance": sscd_distance(fingerprint_a["sscd"], fingerprint_b["sscd"]),
    }
