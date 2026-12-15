import json
import shutil

import pytest

from face_search.__main__ import main
from face_search.load_models import load_models
from face_search.pipeline import run_pipeline


def test_without_weights_each_model_column_says_unmeasured_and_pdq_is_still_computed(
    tmp_path, make_photo
):
    photo = make_photo("front")

    result = run_pipeline([photo] * 3, load_models(tmp_path))

    for row in result["pairs"]:
        assert row["face_similarity"] == {"lvface_b": "미측정", "adaface_r100": "미측정"}
        assert row["sscd_distance"] == "미측정"
        assert row["pdq_distance"] == 0


def test_weights_that_fail_to_load_leave_their_columns_unmeasured_instead_of_stopping(
    tmp_path, make_photo
):
    # 내려받다 만 파일처럼 내용이 깨진 가중치예요.
    for name in (
        "lvface_b/LVFace-B_Glint360K.onnx",
        "adaface_ir101_ms1mv2/model.safetensors",
        "sscd/sscd_disc_mixup.torchscript.pt",
    ):
        broken = tmp_path / name
        broken.parent.mkdir(parents=True)
        broken.write_bytes(b"broken")
    photo = make_photo("front")

    result = run_pipeline([photo] * 3, load_models(tmp_path))

    for row in result["pairs"]:
        assert row["face_similarity"] == {"lvface_b": "미측정", "adaface_r100": "미측정"}
        assert row["sscd_distance"] == "미측정"
        assert row["pdq_distance"] == 0


def test_the_cli_shows_the_face_candidate_as_unmeasured(
    tmp_path, make_photo, monkeypatch, capsys
):
    photo = make_photo("front")
    monkeypatch.setattr(
        "sys.argv", ["face_search", photo, photo, photo, "--models-dir", str(tmp_path)]
    )

    main()

    table = [line for line in capsys.readouterr().out.splitlines() if line.startswith("| ")]
    header, _, *rows = [[cell.strip() for cell in line.strip("|").split("|")] for line in table]
    assert [dict(zip(header, row))["얼굴 후보"] for row in rows] == ["미측정"] * 3


_WEIGHTS = {
    "lvface_b": "lvface_b/LVFace-B_Glint360K.onnx",
    "adaface_r100": "adaface_ir101_ms1mv2/model.safetensors",
    "sscd": "sscd/sscd_disc_mixup.torchscript.pt",
}


@pytest.mark.parametrize("broken", _WEIGHTS)
def test_one_model_that_fails_to_load_leaves_every_other_column_and_row_measured(
    models_dir, photos_dir, tmp_path, make_photo, broken
):
    for name in ["buffalo_l/det_10g.onnx", *_WEIGHTS.values()]:
        copy = tmp_path / "models" / name
        copy.parent.mkdir(parents=True)
        if name == _WEIGHTS[broken]:
            copy.write_bytes(b"broken")
        else:
            shutil.copy(models_dir / name, copy)
    front, oblique = (photos_dir / "frmdb" / "001" / f"mug_Img_{number}.JPG" for number in (33, 23))
    if not (front.is_file() and oblique.is_file()):
        pytest.skip("개발 테스트 사진(frmdb/001)이 없어서 건너뛰어요.")

    result = run_pipeline(
        [front, oblique, make_photo("blank", size=640)], load_models(tmp_path / "models")
    )

    # 행마다 모델 열만 모아요.
    rows = [{**row["face_similarity"], "sscd": row["sscd_distance"]} for row in result["pairs"]]
    assert [row.pop(broken) for row in rows] == ["미측정"] * 3
    # 후보를 정하는 모델이 빠지면 얼굴이 없는 사진이 낀 쌍도 후보 칸이 "미측정"이에요.
    assert [row["face_candidate"] for row in result["pairs"]] == (
        ["기준값 없음", "얼굴 없음", "얼굴 없음"] if broken == "sscd" else ["미측정"] * 3
    )
    both_faces, *with_blank = rows
    assert all(isinstance(value, float) for value in both_faces.values())
    for row in with_blank:
        assert isinstance(row.pop("sscd", 0.0), float)
        assert set(row.values()) == {"얼굴 없음"}
    assert all(isinstance(row["pdq_distance"], int) for row in result["pairs"])
    assert json.loads(json.dumps(result, allow_nan=False)) == result
