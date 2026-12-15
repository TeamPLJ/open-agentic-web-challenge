import json

from face_search.load_models import load_models
from face_search.pipeline import run_pipeline


def test_three_photos_give_a_result_table(make_photo):
    paths = [make_photo("front"), make_photo("oblique"), make_photo("profile")]

    result = run_pipeline(paths, load_models())

    assert [photo["path"] for photo in result["photos"]] == paths
    for photo in result["photos"]:
        assert set(photo) == {"path", "face", "embeddings", "fingerprint"}
        assert set(photo["embeddings"]) == {"lvface_b", "adaface_r100"}
        assert set(photo["fingerprint"]) == {"pdq", "sscd"}
    assert [(row["a"], row["b"]) for row in result["pairs"]] == [(0, 1), (0, 2), (1, 2)]
    for row in result["pairs"]:
        assert set(row) == {
            "a", "b", "face_similarity", "pdq_distance", "sscd_distance", "face_candidate",
        }
        assert set(row["face_similarity"]) == {"lvface_b", "adaface_r100"}
    assert json.loads(json.dumps(result)) == result
