import os
from pathlib import Path

import pytest


@pytest.fixture
def make_photo(tmp_path):
    """단색 사진 파일(PPM)을 만들고 경로를 돌려줘요. 얼굴은 없어요."""

    def make(name, color=(128, 128, 128), size=64):
        path = tmp_path / f"{name}.ppm"
        path.write_bytes(f"P6 {size} {size} 255\n".encode() + bytes(color) * size * size)
        return str(path)

    return make


def _dir_from_env(variable):
    value = os.environ.get(variable)
    if not value or not Path(value).is_dir():
        pytest.skip(f"환경 변수 {variable}에 폴더가 없어서 건너뛰어요.")
    return Path(value)


@pytest.fixture
def models_dir():
    """모델 가중치 폴더예요."""
    return _dir_from_env("FACE_SEARCH_MODELS_DIR")


@pytest.fixture
def photos_dir():
    """개발 테스트 사진 폴더예요."""
    return _dir_from_env("FACE_SEARCH_PHOTOS_DIR")
