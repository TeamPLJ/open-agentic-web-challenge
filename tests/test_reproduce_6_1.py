"""기획서 §6.1의 첫 시험 결과를 같은 사진 3장으로 재현해요.

§6.1의 얼굴 유사도는 ArcFace R50(InsightFace buffalo_l) 값이에요. 이 모델은 재현에만 써서
여기에서만 식별값 모델 자리에 얹어요. 후보 판정과 기본 결과 표에는 넣지 않아요.
"""

import onnxruntime
import pytest

from face_search.load_models import load_models
from face_search.pipeline import run_pipeline

# 결과의 사진 번호예요. three_views의 순서와 같아요.
FRONT, OBLIQUE, SIDE = 0, 1, 2


@pytest.fixture
def three_views(photos_dir):
    """§6.1의 정면, 사선(-45°), 옆모습(-90°) 사진이에요."""
    paths = [photos_dir / "frmdb" / "001" / f"mug_Img_{number}.JPG" for number in (33, 23, 13)]
    if not all(path.is_file() for path in paths):
        pytest.skip("개발 테스트 사진(frmdb/001)이 없어서 건너뛰어요.")
    return paths


@pytest.fixture
def load_6_1_models(models_dir):
    """파이프라인의 모델에 ArcFace R50를 더해 올리는 함수예요."""
    detector = models_dir / "buffalo_l" / "det_10g.onnx"
    arcface = models_dir / "buffalo_l" / "w600k_r50.onnx"
    if not (detector.is_file() and arcface.is_file()):
        pytest.skip("SCRFD-10GF나 ArcFace R50 가중치(buffalo_l)가 없어서 건너뛰어요.")

    def load():
        models = load_models(models_dir)
        # ArcFace의 입력(정렬한 112×112, RGB, (x-127.5)/127.5)은 다른 식별값 모델과 같아요.
        session = onnxruntime.InferenceSession(str(arcface), providers=["CPUExecutionProvider"])
        input_name = session.get_inputs()[0].name
        models["embedders"]["arcface_r50"] = lambda batch: session.run(
            None, {input_name: batch}
        )[0][0]
        return models

    return load


@pytest.fixture
def result(load_6_1_models, three_views):
    return run_pipeline(three_views, load_6_1_models())


def by_pair(result, value_of):
    return {(row["a"], row["b"]): value_of(row) for row in result["pairs"]}


def test_scrfd_finds_a_face_in_all_three_views(result):
    # §6.1의 검출 점수는 0.76~0.78이에요(소수 둘째 자리).
    for photo in result["photos"]:
        assert photo["face"] != "얼굴 없음"
        assert 0.76 <= round(photo["face"]["score"], 2) <= 0.78


def test_arcface_r50_face_similarities_match_6_1(result):
    assert by_pair(result, lambda row: row["face_similarity"]["arcface_r50"]) == pytest.approx(
        {(FRONT, OBLIQUE): 0.758, (OBLIQUE, SIDE): 0.641, (FRONT, SIDE): 0.552}, abs=1e-3
    )


def test_pdq_distances_match_6_1(result):
    assert by_pair(result, lambda row: row["pdq_distance"]) == {
        (FRONT, OBLIQUE): 102,
        (OBLIQUE, SIDE): 106,
        (FRONT, SIDE): 126,
    }


def test_running_again_with_freshly_loaded_models_gives_the_same_numbers(
    load_6_1_models, three_views
):
    first = run_pipeline(three_views, load_6_1_models())
    again = run_pipeline(three_views, load_6_1_models())

    assert again == first
