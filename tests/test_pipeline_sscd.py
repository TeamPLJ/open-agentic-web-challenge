import json

import numpy as np
import pytest

from face_search.load_models import load_models
from face_search.pipeline import run_pipeline


def test_each_photo_gets_a_512_dimension_sscd_vector(models_dir, make_photo):
    paths = [make_photo("front"), make_photo("oblique", (200, 40, 40)), make_photo("profile")]

    result = run_pipeline(paths, load_models(models_dir))

    for photo in result["photos"]:
        vector = photo["fingerprint"]["sscd"]
        assert len(vector) == 512
        assert np.linalg.norm(vector) == pytest.approx(1, abs=1e-4)
    assert json.loads(json.dumps(result)) == result


def test_the_same_photo_twice_has_sscd_distance_near_zero(models_dir, make_photo):
    front = make_photo("front")
    other = make_photo("other", (200, 40, 40))

    result = run_pipeline([front, front, other], load_models(models_dir))

    distances = [row["sscd_distance"] for row in result["pairs"]]
    assert distances[0] == pytest.approx(0, abs=1e-4)
    assert all(distance > 0.1 for distance in distances[1:])


def test_sscd_distances_match_the_reference_run(models_dir, photos_dir):
    # 정면, 사선, 옆모습 순서예요.
    paths = [photos_dir / "frmdb" / "001" / f"mug_Img_{number}.JPG" for number in (33, 23, 13)]
    if not all(path.is_file() for path in paths):
        pytest.skip("개발 테스트 사진(frmdb/001)이 없어서 건너뛰어요.")

    result = run_pipeline(paths, load_models(models_dir))

    # 따로 실행해 둔 SSCD 코사인 유사도예요. 길이 1 벡터의 유클리드 거리는 sqrt(2 - 2cos)예요.
    cosines = [0.5723, 0.3031, 0.4730]
    assert [row["sscd_distance"] for row in result["pairs"]] == pytest.approx(
        [(2 - 2 * cosine) ** 0.5 for cosine in cosines], abs=1e-3
    )


def test_without_the_sscd_weights_only_sscd_is_unmeasured(tmp_path, make_photo):
    photo = make_photo("front")

    result = run_pipeline([photo, photo, photo], load_models(tmp_path))

    assert [photo["fingerprint"]["sscd"] for photo in result["photos"]] == [None] * 3
    assert [row["sscd_distance"] for row in result["pairs"]] == ["미측정"] * 3
    assert [row["pdq_distance"] for row in result["pairs"]] == [0, 0, 0]
