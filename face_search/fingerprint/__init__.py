"""사진 전체에서 지문을 만들어요."""

from .pdq import pdq_hash
from .sscd import sscd_vector


def fingerprint(image_path, sscd_model):
    return {"pdq": pdq_hash(image_path), "sscd": sscd_vector(image_path, sscd_model)}
