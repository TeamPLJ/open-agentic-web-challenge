"""지문에 쓰는 사진을 읽어요."""

import cv2
import numpy as np


def load_rgb(image_path):
    """EXIF 회전을 적용한 RGB 배열을 돌려줘요."""
    # cv2.imread는 Windows에서 한글 경로를 읽지 못해서 바이트를 읽어 디코드해요.
    data = np.fromfile(image_path, dtype=np.uint8)
    return cv2.cvtColor(cv2.imdecode(data, cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB)
