"""측정 명령(python -m face_search.measure)의 출력을 확인해요."""

import json
import shutil
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from face_search.measure import main


@pytest.fixture
def make_dataset(tmp_path, make_photo):
    """dataset/person/파일 모양의 사진 폴더를 만들어요."""

    def make(*relative_paths):
        root = tmp_path / "photos"
        for number, relative in enumerate(relative_paths):
            target = root / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            Path(make_photo(f"p{number}", color=(number * 30, 90, 160))).rename(target)
        return root

    return make


@pytest.fixture
def run(tmp_path, capsys):
    """측정 명령을 돌리고 (화면에 낸 JSON, 화면 글자, 사진 목록 파일 내용)을 돌려줘요."""

    def run(photos_dir, models_dir=None):
        listing = tmp_path / "used.txt"
        argv = [str(photos_dir), "--list-out", str(listing)]
        argv += ["--models-dir", str(models_dir or tmp_path / "no-models")]
        main(argv)
        printed = capsys.readouterr().out
        return json.loads(printed), printed, listing.read_text(encoding="utf-8")

    return run


def test_counts_photos_per_dataset_and_keeps_file_names_in_the_local_list_only(make_dataset, run):
    photos = make_dataset("alpha/kim/front.ppm", "alpha/lee/front.ppm", "beta/park/side.ppm")

    report, printed, listing = run(photos)

    assert report["datasets"] == {
        "alpha": {"people": 2, "photos": 2, "duplicates": 0},
        "beta": {"people": 1, "photos": 1, "duplicates": 0},
    }
    for name in ("kim", "lee", "park", "front", "side"):
        assert name not in printed
    assert listing.splitlines() == [
        "사진 3장",
        "alpha/kim/front.ppm",
        "alpha/lee/front.ppm",
        "beta/park/side.ppm",
    ]


def test_detection_rate_is_counted_over_all_photos(make_dataset, run):
    # 단색 사진에는 얼굴이 없어요. 검출기 가중치가 없으면 재지 못해요.
    photos = make_dataset("alpha/kim/front.ppm", "alpha/kim/cropped_front.ppm")

    report, *_ = run(photos)

    assert report["detection"] == {
        "all": "미측정",
        "without_duplicates": "미측정",
        "alpha": "미측정",
    }


def test_detector_finds_no_face_in_plain_photos(make_dataset, run, models_dir):
    if not (models_dir / "buffalo_l" / "det_10g.onnx").is_file():
        pytest.skip("SCRFD-10GF 가중치가 없어서 건너뛰어요.")
    photos = make_dataset("alpha/kim/front.ppm", "alpha/kim/cropped_front.ppm")

    report, *_ = run(photos, models_dir)

    assert report["detection"] == {
        "all": {"photos": 2, "faces_found": 0},
        "without_duplicates": {"photos": 1, "faces_found": 0},
        "alpha": {"photos": 2, "faces_found": 0},
    }


def test_similarity_distributions_split_same_and_different_person_without_duplicates(
    tmp_path, run, models_dir, photos_dir
):
    # alpha의 한 사람은 §6.1의 3장과 그 정면의 중복본, 다른 데이터셋의 한 사람은 1장이에요.
    sources = {
        "alpha/kim/front.JPG": "frmdb/001/mug_Img_33.JPG",
        "alpha/kim/oblique.JPG": "frmdb/001/mug_Img_23.JPG",
        "alpha/kim/side.JPG": "frmdb/001/mug_Img_13.JPG",
        "alpha/kim/cropped_front.JPG": "frmdb/001/mug_Img_33.JPG",
        "beta/lee/front.JPG": "frmdb/003/mug_Img_33.JPG",
    }
    for target, source in sources.items():
        if not (photos_dir / source).is_file():
            pytest.skip("개발 테스트 사진(frmdb)이 없어서 건너뛰어요.")
        (tmp_path / "photos" / target).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(photos_dir / source, tmp_path / "photos" / target)
    weights = (
        "buffalo_l/det_10g.onnx",
        "lvface_b/LVFace-B_Glint360K.onnx",
        "adaface_ir101_ms1mv2/model.safetensors",
    )
    if not all((models_dir / weight).is_file() for weight in weights):
        pytest.skip("검출기나 식별값 모델 가중치가 없어서 건너뛰어요.")

    report, *_ = run(tmp_path / "photos", models_dir)

    assert report["detection"]["all"] == {"photos": 5, "faces_found": 5}
    # 같은 3장의 모델별 유사도는 조사 노트에 따로 적어 둔 값이에요.
    for model, (low, middle, high) in {
        "lvface_b": (0.4277, 0.4871, 0.5022),
        "adaface_r100": (0.5651, 0.6491, 0.8068),
    }.items():
        same = report["face_similarity"][model]["same_person"]
        assert same["all"]["count"] == 3
        assert [same["all"][key] for key in ("min", "median", "max")] == pytest.approx(
            [low, middle, high], abs=1e-3
        )
        assert sum(count for *_, count in same["all"]["histogram"]) == 3
        different = report["face_similarity"][model]["different_person"]
        assert different["all"]["count"] == 3
        assert different["all"]["max"] < low
        # 데이터셋 안에서는 다른 사람 쌍이 없어요.
        assert different["alpha"] == {"count": 0}
        assert same["alpha"]["count"] == 3


def test_fingerprint_distances_compare_other_photos_with_derived_copies(tmp_path, run):
    # 무늬가 있는 사진 두 장이에요. 지문은 얼굴이 없어도 재요.
    for number, person in enumerate(("kim", "lee")):
        folder = tmp_path / "photos" / "alpha" / person
        folder.mkdir(parents=True)
        noise = np.random.default_rng(number).integers(0, 256, (64, 64, 3), dtype=np.uint8)
        Image.fromarray(noise).resize((256, 256)).save(folder / "one.png")

    report, *_ = run(tmp_path / "photos")

    pdq = report["fingerprint"]["pdq_distance"]
    assert set(pdq["derived_copy"]) == {"same_file", "center_crop_70", "horizontal_flip"}
    assert pdq["derived_copy"]["same_file"]["count"] == 2
    assert pdq["derived_copy"]["same_file"]["max"] == 0
    for kind in ("center_crop_70", "horizontal_flip"):
        assert pdq["derived_copy"][kind]["count"] == 2
        assert pdq["derived_copy"][kind]["min"] > 0
    assert pdq["other_photo"]["different_person"]["all"]["count"] == 1
    assert pdq["other_photo"]["same_person"]["all"] == {"count": 0}
    # SSCD 가중치를 주지 않았어요.
    assert report["fingerprint"]["sscd_distance"] == "미측정"


def test_local_list_marks_the_duplicates_left_out_of_distributions(make_dataset, run):
    photos = make_dataset("alpha/kim/front.ppm", "alpha/kim/cropped_front.ppm")

    report, _, listing = run(photos)

    assert report["datasets"]["alpha"]["duplicates"] == 1
    assert listing.splitlines() == [
        "사진 2장",
        "alpha/kim/cropped_front.ppm (중복본, 분포에서 뺌)",
        "alpha/kim/front.ppm",
    ]
