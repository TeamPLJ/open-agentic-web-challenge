"""명령줄 래퍼예요. 화면 출력과 파일 쓰기는 여기에서만 해요.

사용법: python -m face_search 사진1 사진2 사진3
모델 가중치 폴더는 --models-dir 또는 환경 변수 FACE_SEARCH_MODELS_DIR로 넘겨요.
"""

import argparse
import os

from .detect import NO_FACE
from .load_models import load_models
from .pipeline import run_pipeline


def main():
    parser = argparse.ArgumentParser(
        prog="python -m face_search",
        description="사진 3장의 쌍별 비교 표를 출력해요.",
    )
    parser.add_argument("photos", nargs=3, help="사진 파일 경로 3개")
    parser.add_argument("--models-dir", default=os.environ.get("FACE_SEARCH_MODELS_DIR"))
    args = parser.parse_args()

    result = run_pipeline(args.photos, load_models(args.models_dir))
    print(format_table(result))


def format_table(result):
    """실수는 소수 셋째 자리까지, 값이 없는 칸은 -로 보여줘요."""
    lines = [
        f"사진 {number}: {photo['path']}" + (f" ({NO_FACE})" if photo["face"] == NO_FACE else "")
        for number, photo in enumerate(result["photos"], start=1)
    ]
    rows = [_cells(row) for row in result["pairs"]]
    lines.append("")
    lines.append("| " + " | ".join(rows[0]) + " |")
    lines.append("|" + " --- |" * len(rows[0]))
    for cells in rows:
        lines.append("| " + " | ".join(cells.values()) + " |")
    lines.append("")
    lines.append(result["notice"])
    return "\n".join(lines)


def _cells(row):
    values = {
        **{f"얼굴 유사도 {name}": value for name, value in row["face_similarity"].items()},
        "PDQ 거리": row["pdq_distance"],
        "SSCD 거리": row["sscd_distance"],
    }
    return {
        "사진 쌍": f"{row['a'] + 1} - {row['b'] + 1}",
        **{column: _text(value) for column, value in values.items()},
    }


def _text(value):
    if value is None:
        return "-"
    return f"{value:.3f}" if isinstance(value, float) else str(value)


if __name__ == "__main__":
    main()
