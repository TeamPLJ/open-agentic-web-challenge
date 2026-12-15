import json
import shutil

import numpy as np
import pytest

from face_search.load_models import load_models
from face_search.pipeline import run_pipeline


@pytest.fixture
def three_views(photos_dir):
    """기획서 §6.1의 정면, 사선, 옆모습 사진이에요."""
    paths = [photos_dir / "frmdb" / "001" / f"mug_Img_{number}.JPG" for number in (33, 23, 13)]
    if not all(path.is_file() for path in paths):
        pytest.skip("개발 테스트 사진(frmdb/001)이 없어서 건너뛰어요.")
    return paths


# 따로 실행해 둔 코사인 유사도예요. 순서는 결과의 사진 쌍(정면-사선, 정면-옆, 사선-옆)과 같아요.
@pytest.mark.parametrize(
    "name, cosines",
    [
        ("lvface_b", [0.5022, 0.4277, 0.4871]),
        ("adaface_r100", [0.8068, 0.5651, 0.6491]),
    ],
)
def test_each_face_gets_a_512_dimension_embedding_per_model(models_dir, three_views, name, cosines):
    result = run_pipeline(three_views, load_models(models_dir))

    vectors = [np.array(photo["embeddings"][name]) for photo in result["photos"]]
    assert [vector.shape for vector in vectors] == [(512,)] * 3
    assert [np.linalg.norm(vector) for vector in vectors] == pytest.approx([1] * 3, abs=1e-5)
    assert [
        vectors[row["a"]] @ vectors[row["b"]] for row in result["pairs"]
    ] == pytest.approx(cosines, abs=1e-3)


def test_a_photo_without_a_face_gets_no_embedding(models_dir, three_views, make_photo):
    paths = [three_views[0], make_photo("blank", size=640), three_views[2]]

    result = run_pipeline(paths, load_models(models_dir))

    blank = result["photos"][1]
    assert blank["face"] == "얼굴 없음"
    assert blank["embeddings"] == {"lvface_b": None, "adaface_r100": None}
    for photo in (result["photos"][0], result["photos"][2]):
        assert [len(vector) for vector in photo["embeddings"].values()] == [512, 512]
    assert json.loads(json.dumps(result, allow_nan=False)) == result


def test_without_its_weights_a_model_leaves_only_its_own_embedding_empty(
    models_dir, three_views, tmp_path
):
    # LVFace-B 가중치만 없는 폴더예요. 다른 모델로 대신 채우지 않아요.
    for name in ("buffalo_l/det_10g.onnx", "adaface_ir101_ms1mv2/model.safetensors"):
        copy = tmp_path / "models" / name
        copy.parent.mkdir(parents=True)
        shutil.copy(models_dir / name, copy)

    result = run_pipeline(three_views, load_models(tmp_path / "models"))

    for photo in result["photos"]:
        assert photo["embeddings"]["lvface_b"] is None
        assert len(photo["embeddings"]["adaface_r100"]) == 512
