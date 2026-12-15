import json
import shutil

import pytest

from face_search.load_models import load_models
from face_search.pipeline import run_pipeline


@pytest.fixture
def front_photo(photos_dir):
    """기획서 §6.1의 정면 사진이에요. 경로는 Path로 줘요."""
    return photos_dir / "frmdb" / "001" / "mug_Img_33.JPG"


def test_models_loaded_once_serve_every_later_photo(
    models_dir, front_photo, tmp_path, make_photo
):
    copies = []
    for name in (
        "buffalo_l/det_10g.onnx",
        "lvface_b/LVFace-B_Glint360K.onnx",
        "adaface_ir101_ms1mv2/model.safetensors",
        "sscd/sscd_disc_mixup.torchscript.pt",
    ):
        copy = tmp_path / "models" / name
        copy.parent.mkdir(parents=True)
        shutil.copy(models_dir / name, copy)
        copies.append(copy)
    models = load_models(tmp_path / "models")
    # 가중치를 지워서, 이 뒤에 다시 읽으려 하면 실패하게 해요.
    for copy in copies:
        copy.unlink()
    blank = make_photo("blank", size=640)

    results = [run_pipeline([blank] * 3, models) for _ in range(2)]

    # "얼굴 없음"은 검출기가 실제로 돌았을 때만 나와요.
    faces = [photo["face"] for result in results for photo in result["photos"]]
    assert faces == ["얼굴 없음"] * 6
    vectors = [photo["fingerprint"]["sscd"] for result in results for photo in result["photos"]]
    assert [len(vector) for vector in vectors] == [512] * 6

    # 식별값 모델은 얼굴이 있어야 돌아요.
    photos = run_pipeline([front_photo] * 3, models)["photos"]
    embeddings = [vector for photo in photos for vector in photo["embeddings"].values()]
    assert [len(vector) for vector in embeddings] == [512] * 6


def test_a_photo_gets_the_same_result_whatever_was_processed_before(
    models_dir, front_photo, make_photo
):
    models = load_models(models_dir)
    paths = [front_photo, make_photo("blank", size=640), make_photo("small")]

    first = run_pipeline(paths, models)
    reordered = run_pipeline(paths[::-1], models)
    again = run_pipeline(paths, models)

    assert again == first
    assert reordered["photos"] == first["photos"][::-1]


def test_a_result_with_a_found_face_survives_a_json_round_trip(
    models_dir, front_photo, make_photo
):
    paths = [front_photo, make_photo("blank", size=640), front_photo]

    result = run_pipeline(paths, load_models(models_dir))

    assert result["photos"][0]["face"]["score"] > 0.5
    assert json.loads(json.dumps(result, allow_nan=False)) == result
