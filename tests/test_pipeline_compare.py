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


def test_each_pair_row_has_face_similarity_per_model_and_both_fingerprint_distances(
    models_dir, three_views
):
    result = run_pipeline(three_views, load_models(models_dir))

    # 따로 실행해 둔 값이에요. 순서는 사진 쌍(정면-사선, 정면-옆, 사선-옆)이에요.
    rows = result["pairs"]
    assert [set(row["face_similarity"]) for row in rows] == [{"lvface_b", "adaface_r100"}] * 3
    assert [row["face_similarity"]["lvface_b"] for row in rows] == pytest.approx(
        [0.5022, 0.4277, 0.4871], abs=1e-3
    )
    assert [row["face_similarity"]["adaface_r100"] for row in rows] == pytest.approx(
        [0.8068, 0.5651, 0.6491], abs=1e-3
    )
    assert [row["pdq_distance"] for row in rows] == [102, 126, 106]
    # SSCD 코사인 0.5723, 0.3031, 0.4730을 길이 1 벡터의 유클리드 거리로 바꾼 값이에요.
    assert [row["sscd_distance"] for row in rows] == pytest.approx(
        [0.9249, 1.1806, 1.0266], abs=1e-3
    )


def test_a_pair_with_a_faceless_photo_says_so_and_keeps_its_fingerprint_distances(
    models_dir, three_views, make_photo
):
    paths = [three_views[0], make_photo("blank", size=640), three_views[2]]

    result = run_pipeline(paths, load_models(models_dir))

    with_blank, faces_only, also_with_blank = result["pairs"]
    for row in (with_blank, also_with_blank):
        assert row["face_similarity"] == {"lvface_b": "얼굴 없음", "adaface_r100": "얼굴 없음"}
        assert 0 <= row["pdq_distance"] <= 256
        assert 0 <= row["sscd_distance"] <= 2
    assert all(isinstance(value, float) for value in faces_only["face_similarity"].values())


def test_the_result_says_candidates_are_not_probabilities_and_a_person_confirms(make_photo):
    photo = make_photo("front")

    result = run_pipeline([photo] * 3, load_models())

    assert result["notice"] == "후보는 확률이 아니며 사람이 최종 확인해요."


def test_an_embedder_added_to_the_loaded_models_gets_its_own_similarity(models_dir, three_views):
    # 재현 테스트처럼 식별값 모델을 하나 더 얹어요. 여기서는 LVFace-B를 다른 이름으로 한 번 더 써요.
    models = load_models(models_dir)
    models["embedders"]["extra"] = models["embedders"]["lvface_b"]

    result = run_pipeline(three_views, models)

    assert [row["face_similarity"]["extra"] for row in result["pairs"]] == pytest.approx(
        [0.5022, 0.4277, 0.4871], abs=1e-3
    )
