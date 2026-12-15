import numpy as np
import pdqhash
import pytest

from face_search.load_models import load_models
from face_search.pipeline import run_pipeline


def _pattern(seed):
    """PDQ가 구분할 수 있는 무늬 사진(RGB 배열)이에요. 단색 사진은 해시에 쓸 수 없어요."""
    blocks = np.random.default_rng(seed).integers(0, 256, (8, 8, 3), dtype=np.uint8)
    return blocks.repeat(32, axis=0).repeat(32, axis=1)


@pytest.fixture
def save_photo(tmp_path):
    """RGB 배열을 무손실 사진 파일(PPM)로 저장하고 경로를 돌려줘요."""

    def save(name, pixels):
        height, width, _ = pixels.shape
        path = tmp_path / f"{name}.ppm"
        path.write_bytes(f"P6 {width} {height} 255\n".encode() + pixels.tobytes())
        return str(path)

    return save


def test_each_photo_gets_the_pdq_hash_of_its_pixels(save_photo):
    pictures = [_pattern(seed) for seed in (1, 2, 3)]
    paths = [save_photo(f"photo{i}", pixels) for i, pixels in enumerate(pictures)]

    result = run_pipeline(paths, load_models())

    for photo, pixels in zip(result["photos"], pictures):
        digest = photo["fingerprint"]["pdq"]
        assert len(digest) == 64
        # 크기 조절이나 정렬 없이 pdqhash에 바로 넣은 값과 같아야 해요.
        expected_bits, _quality = pdqhash.compute(pixels)
        assert f"{int(digest, 16):0256b}" == "".join(map(str, expected_bits))


def test_the_same_photo_twice_has_pdq_distance_zero(save_photo):
    front = save_photo("front", _pattern(1))
    other = save_photo("other", _pattern(2))

    result = run_pipeline([front, front, other], load_models())

    distances = [row["pdq_distance"] for row in result["pairs"]]
    assert distances[0] == 0
    # 무관한 사진은 같은 사진 후보 기준(기획서의 30 이하)보다 훨씬 멀어요.
    assert all(30 < distance <= 256 for distance in distances[1:])


def test_a_mirrored_photo_has_its_pdq_distance_in_the_result(save_photo):
    front = _pattern(1)
    mirrored = front[:, ::-1]
    paths = [
        save_photo("front", front),
        save_photo("mirrored", mirrored),
        save_photo("other", _pattern(2)),
    ]

    result = run_pipeline(paths, load_models())

    # 좌우반전 해시는 따로 맞춰 보지 않아서, 반전본은 같은 사진 후보 기준(30 이하) 밖이에요.
    assert 30 < result["pairs"][0]["pdq_distance"] <= 256


def test_a_photo_with_a_korean_file_name_is_hashed(save_photo):
    path = save_photo("정면", _pattern(1))

    result = run_pipeline([path, path, path], load_models())

    assert [row["pdq_distance"] for row in result["pairs"]] == [0, 0, 0]
