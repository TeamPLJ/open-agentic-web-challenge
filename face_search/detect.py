"""얼굴 상자, 5개 점, 검출 점수를 찾고 얼굴을 정렬해요."""

from insightface.utils import face_align

from .image import load_bgr

NO_FACE = "얼굴 없음"


def detect_faces(image_path, detector):
    """(얼굴, 정렬한 얼굴)을 돌려줘요.

    얼굴은 {"box": [x1, y1, x2, y2], "points": [[x, y] 5개], "score": 점수}이고,
    정렬한 얼굴은 112×112 BGR 배열이에요. 얼굴이 없으면 (NO_FACE, None),
    검출기가 없어 찾아보지 못했으면 (None, None)이에요.
    여러 얼굴이 있으면 검출 점수가 가장 높은 하나만 써요.
    """
    if detector is None:
        return None, None
    bgr = load_bgr(image_path)
    boxes, points = detector.detect(bgr, max_num=0, metric="default")
    if len(boxes) == 0:
        return NO_FACE, None
    face = {
        "box": boxes[0, :4].tolist(),
        "points": points[0].tolist(),
        "score": float(boxes[0, 4]),
    }
    # InsightFace의 인식 모델과 같은 5점 정렬이에요.
    return face, face_align.norm_crop(bgr, points[0], image_size=112)
