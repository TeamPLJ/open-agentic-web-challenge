"""사진 파일을 읽어요. 얼굴 검출과 지문이 같이 써요."""

import cv2
import numpy as np


def load_bgr(image_path):
    """BGR 배열로 읽어요. EXIF 회전이 적용돼요."""
    # cv2.imread는 Windows에서 한글 경로를 읽지 못해서 바이트를 읽어 디코드해요.
    data = np.fromfile(image_path, dtype=np.uint8)
    return cv2.imdecode(data, cv2.IMREAD_COLOR)


def load_rgb(image_path):
    """load_bgr과 같은 사진을 RGB 배열로 돌려줘요."""
    return cv2.cvtColor(load_bgr(image_path), cv2.COLOR_BGR2RGB)
