import pytest

from face_search.load_models import load_models
from face_search.pipeline import run_pipeline

# 기획서 §6.1 세 장의 유사도는 아래와 같아요. 순서는 (정면-사선, 정면-옆, 사선-옆)이에요.
#   lvface_b     0.502  0.428  0.487
#   adaface_r100 0.807  0.565  0.649
# 여기 기준값은 판정 규칙을 확인하려고 고른 값이고, 측정해서 정한 값이 아니에요.


@pytest.fixture
def three_views(photos_dir):
    """기획서 §6.1의 정면, 사선, 옆모습 사진이에요."""
    paths = [photos_dir / "frmdb" / "001" / f"mug_Img_{number}.JPG" for number in (33, 23, 13)]
    if not all(path.is_file() for path in paths):
        pytest.skip("개발 테스트 사진(frmdb/001)이 없어서 건너뛰어요.")
    return paths


def _face_thresholds(lvface_b, adaface_r100):
    return {"face_similarity": {"lvface_b": lvface_b, "adaface_r100": adaface_r100}}


def test_a_pair_above_both_thresholds_is_a_face_candidate(models_dir, three_views):
    result = run_pipeline(three_views, load_models(models_dir), _face_thresholds(0.3, 0.3))

    assert [row["face_candidate"] for row in result["pairs"]] == [True, True, True]


@pytest.mark.parametrize(
    "thresholds",
    [
        # 사선-옆 쌍은 lvface_b만 넘어요.
        _face_thresholds(0.45, 0.7),
        # 사선-옆 쌍은 adaface_r100만 넘어요.
        _face_thresholds(0.49, 0.6),
    ],
)
def test_a_pair_below_either_threshold_is_not_a_face_candidate(models_dir, three_views, thresholds):
    result = run_pipeline(three_views, load_models(models_dir), thresholds)

    assert [row["face_candidate"] for row in result["pairs"]] == [True, False, False]


@pytest.mark.parametrize(
    "thresholds",
    [
        None,
        {},
        {"face_similarity": {}},
        # 한 모델의 기준값만으로는 판정하지 않아요.
        {"face_similarity": {"lvface_b": 0.3}},
        {"face_similarity": {"lvface_b": 0.3, "adaface_r100": None}},
    ],
)
def test_without_both_thresholds_no_pair_is_judged_and_the_row_says_so(
    models_dir, three_views, thresholds
):
    result = run_pipeline(three_views, load_models(models_dir), thresholds)

    assert [row["face_candidate"] for row in result["pairs"]] == ["기준값 없음"] * 3


def test_a_pair_with_a_faceless_photo_is_not_judged_for_a_face_candidate(
    models_dir, three_views, make_photo
):
    paths = [three_views[0], make_photo("blank", size=640), three_views[2]]

    result = run_pipeline(paths, load_models(models_dir), _face_thresholds(0.3, 0.3))

    assert [row["face_candidate"] for row in result["pairs"]] == ["얼굴 없음", True, "얼굴 없음"]


def test_a_pair_with_one_candidate_model_unmeasured_is_marked_unmeasured(models_dir, three_views):
    models = load_models(models_dir)
    models["embedders"]["adaface_r100"] = None

    result = run_pipeline(three_views, models, _face_thresholds(0.3, 0.3))

    assert [row["face_candidate"] for row in result["pairs"]] == ["미측정"] * 3


def test_only_the_two_candidate_models_decide_the_face_candidate(models_dir, three_views):
    # 재현 테스트처럼 모델을 하나 더 얹고, 그 모델에는 넘을 수 없는 기준값을 줘요.
    models = load_models(models_dir)
    models["embedders"]["extra"] = models["embedders"]["lvface_b"]
    thresholds = _face_thresholds(0.3, 0.3)
    thresholds["face_similarity"]["extra"] = 1.0

    result = run_pipeline(three_views, models, thresholds)

    assert [row["face_candidate"] for row in result["pairs"]] == [True, True, True]
