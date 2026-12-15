import json
import shutil

import pytest

from face_search.load_models import load_models
from face_search.pipeline import run_pipeline


@pytest.fixture
def detector_models(models_dir):
    return load_models(models_dir)


@pytest.fixture
def front_photo(photos_dir):
    """기획서 §6.1의 정면 사진(972×544)이에요."""
    return str(photos_dir / "frmdb" / "001" / "mug_Img_33.JPG")


def test_a_front_photo_gets_a_face_box_five_points_and_a_score(detector_models, front_photo):
    result = run_pipeline([front_photo] * 3, detector_models)

    face = result["photos"][0]["face"]
    assert set(face) == {"box", "points", "score"}
    # 기획서 §6.1의 검출 점수(0.76~0.78)를 이 PC에서 다시 잰 값이에요.
    assert face["score"] == pytest.approx(0.7823, abs=0.001)
    left, top, right, bottom = face["box"]
    assert 0 <= left < right <= 972 and 0 <= top < bottom <= 544
    assert len(face["points"]) == 5
    assert all(left <= x <= right and top <= y <= bottom for x, y in face["points"])
    # 5점은 왼눈, 오른눈, 코, 왼쪽 입꼬리, 오른쪽 입꼬리 순서예요(사진에서 본 좌우).
    eye_l, eye_r, nose, mouth_l, mouth_r = face["points"]
    assert eye_l[0] < eye_r[0] and mouth_l[0] < mouth_r[0]
    assert max(eye_l[1], eye_r[1]) < nose[1] < min(mouth_l[1], mouth_r[1])


def test_a_photo_without_a_face_is_marked_and_the_others_go_on(
    detector_models, front_photo, make_photo
):
    paths = [front_photo, make_photo("blank", size=640), front_photo]

    result = run_pipeline(paths, detector_models)

    faces = [photo["face"] for photo in result["photos"]]
    assert faces[1] == "얼굴 없음"
    assert faces[0]["score"] == faces[2]["score"] > 0.5
    assert result["photos"][1]["fingerprint"]["pdq"]
    assert len(result["pairs"]) == 3
    assert json.loads(json.dumps(result)) == result


def test_the_next_stage_gets_a_112_by_112_aligned_face_per_found_face(
    detector_models, front_photo, make_photo, monkeypatch
):
    # 정렬한 얼굴은 결과(JSON)에 넣지 않아서, 파이프라인이 식별값 단계에 넘기는 값을 받아 봐요.
    received = []
    monkeypatch.setattr(
        "face_search.pipeline.embed_face", lambda face, model: received.append(face)
    )

    run_pipeline([front_photo, make_photo("blank", size=640), front_photo], detector_models)

    shapes = [None if face is None else face.shape for face in received]
    model_count = 2
    assert shapes == [(112, 112, 3)] * model_count + [None] * model_count + [(112, 112, 3)] * model_count


def test_a_photo_with_a_korean_file_name_gets_the_same_face(
    detector_models, front_photo, tmp_path
):
    korean = tmp_path / "정면.JPG"
    shutil.copy(front_photo, korean)

    result = run_pipeline([front_photo, str(korean), front_photo], detector_models)

    assert result["photos"][1]["face"] == result["photos"][0]["face"]
