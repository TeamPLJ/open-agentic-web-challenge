"""사진 폴더 전체를 재서 집계값만 화면에 내는 명령이에요.

사용법: python -m face_search.measure 사진폴더 --models-dir 가중치폴더 [--list-out 목록파일]
사진폴더 안은 데이터셋/사람/사진 모양이에요. 화면에는 집계값만 JSON으로 내요.
사진 이름은 --list-out으로 준 로컬 파일에만 적어요.
"""

import argparse
import json
import os
import shutil
import tempfile
from fnmatch import fnmatch
from itertools import combinations
from pathlib import Path
from typing import NamedTuple

import cv2
import numpy as np

from .compare import UNMEASURED
from .detect import NO_FACE
from .fingerprint import fingerprint
from .fingerprint.pdq import pdq_distance
from .fingerprint.sscd import sscd_distance
from .image import load_bgr
from .load_models import load_models
from .pipeline import run_pipeline

PHOTO_SUFFIXES = {".jpg", ".jpeg", ".png", ".bmp", ".webp", ".ppm"}
# 원본과 사실상 같은 사진의 파일 이름이에요. 분포에서는 빼요.
DUPLICATE_PATTERNS = ("cropped_*",)
# 히스토그램 칸의 경계예요. 기준값이 아니에요.
SIMILARITY_EDGES = [edge / 10 for edge in range(-10, 11)]
PDQ_EDGES = list(range(0, 257, 16))
SSCD_EDGES = [edge / 10 for edge in range(21)]
# 70% 중앙 크롭은 가로와 세로를 각각 70%로 남겨요(넓이는 49%).
CROP_KEEP = 0.7


class Photo(NamedTuple):
    path: str  # 사진 폴더에서 본 상대 경로
    dataset: str
    person: str
    duplicate: bool


def find_photos(photos_dir, duplicate_patterns):
    """사진 폴더의 Photo 목록을 경로 순서로 돌려줘요."""
    found = []
    for path in sorted(Path(photos_dir).glob("*/*/*")):
        if path.suffix.lower() in PHOTO_SUFFIXES:
            dataset, person, name = path.relative_to(photos_dir).parts
            duplicate = any(fnmatch(name, pattern) for pattern in duplicate_patterns)
            found.append(Photo(f"{dataset}/{person}/{name}", dataset, person, duplicate))
    return found


def measure(photos_dir, photos, models):
    """find_photos의 결과를 재서 집계값을 돌려줘요. 파일 이름은 넣지 않아요."""
    result = run_pipeline([Path(photos_dir, photo.path) for photo in photos], models)
    datasets = {}
    for dataset in sorted({photo.dataset for photo in photos}):
        members = [photo for photo in photos if photo.dataset == dataset]
        datasets[dataset] = {
            "people": len({photo.person for photo in members}),
            "photos": len(members),
            "duplicates": sum(photo.duplicate for photo in members),
        }
    pairs = _pairs(photos, result["pairs"])
    return {
        "datasets": datasets,
        "detection": _detection(photos, result["photos"], datasets, models),
        "face_similarity": {
            name: UNMEASURED
            if model is None
            else _by_person(
                pairs, datasets, lambda row: row["face_similarity"][name], SIMILARITY_EDGES
            )
            for name, model in models["embedders"].items()
        },
        "fingerprint": _fingerprints(photos_dir, photos, result["photos"], pairs, datasets, models),
    }


def _fingerprints(photos_dir, photos, results, pairs, datasets, models):
    """다른 사진끼리의 지문 거리와, 원본과 파생 복사본의 지문 거리를 요약해요."""
    derived = {}
    for photo, result in zip(photos, results):
        if photo.duplicate:
            continue
        for kind, copy in _derived_fingerprints(Path(photos_dir, photo.path), models["sscd"]):
            derived.setdefault(kind, []).append((result["fingerprint"], copy))
    columns = {
        "pdq_distance": ("pdq", pdq_distance, PDQ_EDGES),
        "sscd_distance": ("sscd", sscd_distance, SSCD_EDGES),
    }
    return {
        column: UNMEASURED
        if key == "sscd" and models["sscd"] is None
        else {
            "derived_copy": {
                kind: _summary([distance(a[key], b[key]) for a, b in copies], edges)
                for kind, copies in derived.items()
            },
            "other_photo": _by_person(pairs, datasets, lambda row: row[column], edges),
        }
        for column, (key, distance, edges) in columns.items()
    }


def _derived_fingerprints(path, sscd_model):
    """(종류, 지문)을 차례로 내요. 파생 복사본은 임시 폴더에만 두고 바로 지워요."""
    bgr = load_bgr(path)
    height, width = bgr.shape[:2]
    keep_height, keep_width = round(height * CROP_KEEP), round(width * CROP_KEEP)
    top, left = (height - keep_height) // 2, (width - keep_width) // 2
    edited = {
        "center_crop_70": bgr[top : top + keep_height, left : left + keep_width],
        "horizontal_flip": bgr[:, ::-1],
    }
    with tempfile.TemporaryDirectory() as folder:
        same = Path(folder, "same" + path.suffix)
        shutil.copyfile(path, same)
        yield "same_file", fingerprint(same, sscd_model)
        for kind, image in edited.items():
            # 압축 손실이 섞이지 않게 PNG로 적어요. imencode는 한글 경로에도 써져요.
            target = Path(folder, kind + ".png")
            cv2.imencode(".png", np.ascontiguousarray(image))[1].tofile(target)
            yield kind, fingerprint(target, sscd_model)


def _pairs(photos, rows):
    """중복본이 낀 쌍을 뺀 [(같은 사람 여부, 두 사진의 데이터셋, 표의 행)]이에요."""
    kept = []
    for row in rows:
        a, b = photos[row["a"]], photos[row["b"]]
        if not (a.duplicate or b.duplicate):
            same = (a.dataset, a.person) == (b.dataset, b.person)
            kept.append((same, {a.dataset, b.dataset}, row))
    return kept


def _by_person(pairs, datasets, value_of, edges):
    """같은 사람 쌍과 다른 사람 쌍을 전체와 데이터셋 안으로 나눠 요약해요."""
    return {
        label: {
            scope: _summary(
                [
                    value_of(row)
                    for same, members, row in pairs
                    if same == wanted and (scope == "all" or members == {scope})
                ],
                edges,
            )
            for scope in ("all", *datasets)
        }
        for label, wanted in (("same_person", True), ("different_person", False))
    }


def _summary(values, edges):
    """개수, 대푯값, 값이 있는 칸만 적은 히스토그램 [아래, 위, 개수]예요.

    얼굴이 없는 쌍처럼 수치가 아닌 칸은 세지 않아요.
    """
    values = np.array([value for value in values if isinstance(value, int | float)], dtype=float)
    if not values.size:
        return {"count": 0}
    points = np.percentile(values, [0, 5, 50, 95, 100])
    counts, _ = np.histogram(values, bins=edges)
    return {
        "count": int(values.size),
        **{key: round(float(x), 4) for key, x in zip(("min", "p5", "median", "p95", "max"), points)},
        "mean": round(float(values.mean()), 4),
        "histogram": [
            [edges[i], edges[i + 1], int(count)] for i, count in enumerate(counts) if count
        ],
    }


def _detection(photos, results, datasets, models):
    """전체, 중복본을 뺀 것, 데이터셋별(중복본 포함)로 얼굴을 찾은 사진을 세요."""
    scopes = {
        "all": lambda photo: True,
        "without_duplicates": lambda photo: not photo.duplicate,
        **{name: lambda photo, name=name: photo.dataset == name for name in datasets},
    }
    counts = {}
    for scope, included in scopes.items():
        faces = [result["face"] for photo, result in zip(photos, results) if included(photo)]
        counts[scope] = (
            UNMEASURED
            if models["detector"] is None
            else {"photos": len(faces), "faces_found": sum(face != NO_FACE for face in faces)}
        )
    return counts


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="python -m face_search.measure",
        description="데이터셋/사람 폴더의 사진 전체를 재서 집계값을 출력해요.",
    )
    parser.add_argument("photos_dir", help="데이터셋/사람/사진 모양의 폴더")
    parser.add_argument("--models-dir", default=os.environ.get("FACE_SEARCH_MODELS_DIR"))
    parser.add_argument("--list-out", help="쓴 사진 목록을 적을 로컬 파일. 저장소 밖에 두세요.")
    args = parser.parse_args(argv)

    photos = find_photos(args.photos_dir, DUPLICATE_PATTERNS)
    if not photos:
        parser.error("데이터셋/사람/사진 모양의 사진이 없어요.")
    report = measure(args.photos_dir, photos, load_models(args.models_dir))
    if args.list_out:
        lines = [f"사진 {len(photos)}장"]
        lines += [
            photo.path + (" (중복본, 분포에서 뺌)" if photo.duplicate else "") for photo in photos
        ]
        Path(args.list_out).write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
