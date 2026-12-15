"""진입점이에요. 사진 3장을 받아 결과 표 전체를 돌려줘요."""

from itertools import combinations

from .compare import NOTICE, compare
from .detect import detect_faces
from .embed import embed_face
from .fingerprint import fingerprint


def run_pipeline(photo_paths, models, thresholds=None):
    """models는 load_models의 결과예요. 반환값은 JSON으로 바꿀 수 있어요.

    thresholds는 후보 기준값이에요. 비워 두면 후보를 판정하지 않아요. 열 이름마다 적어요.
    얼굴 후보: {"face_similarity": {"lvface_b": 값, "adaface_r100": 값}}
    """
    photos = [_process_photo(str(path), models) for path in photo_paths]
    pairs = [
        {"a": a, "b": b, **compare(photos[a], photos[b], models, thresholds)}
        for a, b in combinations(range(len(photos)), 2)
    ]
    return {"photos": photos, "pairs": pairs, "notice": NOTICE}


def _process_photo(path, models):
    face, aligned = detect_faces(path, models["detector"])
    return {
        "path": path,
        "face": face,
        "embeddings": {
            name: embed_face(aligned, model) for name, model in models["embedders"].items()
        },
        "fingerprint": fingerprint(path, models["sscd"]),
    }
