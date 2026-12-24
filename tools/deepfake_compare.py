"""
딥페이크 구별 실험 — 원본 사진과 의심 사진을 비교하는 시험용 프로그램 (개발용. 시연 사이트에는 이 기능이 없음)

  1. 같은 사진인가      : PDQ 거리 · SSCD 유사도(원본은 조각 15개) — 시연과 같은 계산
  2. 겹치기            : 의심 사진이 원본의 어느 자리인지 찾음 (잘림 · 크기 · 가로세로 비율 바뀜)
  3. 얼굴이 같은가      : 같은 자리의 얼굴끼리 AuraFace · SFace 점수 — 시연과 같은 계산
  4. 어디가 다른가      : 화질과 밝기를 맞춘 뒤 작은 칸으로 나눠 칸마다 차이를 잼
  5. 판정              : 조작 의심 / 사람 확인 / 바뀐 곳을 찾지 못함 / 판단할 수 없음 ('진짜'라고는 하지 않음)

기준(LIMIT)은 2단계(2026-12-24)에서 시험 사진 67장으로 정하고 3 · 4단계까지 그대로 씀.
4단계 뒤에 고친 규칙
  - 얼굴 바깥이 조금 달라도(far_max · body_max 까지) 얼굴이 확실히 다르면 조작 의심 — 머리카락 · 옷깃까지 바뀐 사진
  - 온전한 얼굴이 있어도 잘린 얼굴이 다르면 사람 확인
  - 첫째 규칙은 사본 지문(PDQ · SSCD)도 같은 사진이라고 할 때만 씀. 이 조건이 없을 때 새 사진 시험에서
    같은 촬영장의 다른 사람 8건을 조작으로 잘못 의심했음

마지막 확인 시험 (2026-12-24, 규칙을 고정하고 처음 보는 사진으로)
  - AI 로 얼굴을 새로 그린 사진 100장 중 78장을 조작 의심으로 찾음 (목표 80장)
  - 평범하게 고친 사진 300장, 같은 촬영장의 다른 사람 11,160번 비교에서 조작 의심 0건
  - 원본이 없는 딥페이크는 구별하지 못함. 한 종류의 합성 사진으로만 시험함
  - 자세한 결과: 위키 '원본 비교를 이용한 딥페이크 구별 실험'

필요한 것: tools/prepare.bat 으로 받은 models/ 의 네 모델과 opencv-python 4.11 · onnxruntime · Pillow · pdqhash
사진은 내 컴퓨터에서만 읽고 어디에도 저장하거나 보내지 않음
실행: .venv\\Scripts\\python.exe tools\\deepfake_compare.py 원본.jpg 의심.jpg
"""
import os
import sys

import cv2
import numpy as np
import onnxruntime as ort
import pdqhash
from PIL import Image

APP = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)
TILES = [(1, 0, 0), (.7, 0, 0), (.7, .3, 0), (.7, .15, .15), (.7, 0, .3), (.7, .3, .3)] + \
        [(.5, x, y) for y in (0, .25, .5) for x in (0, .25, .5)]   # js/sscd.js 의 SSCD_TILES 와 같음
DET = 640
WORK = 512      # 겹쳐 볼 때의 긴 변
CELL = 16       # 칸 크기(px, WORK 기준)
MIN_INLIER = 12  # 겹치는 점이 이보다 적으면 겹치지 못한 것으로 봄
LIMIT = {
    "auraface": 0.60, "sface": 0.70,   # 얼굴 점수가 이보다 낮으면 '다름' (평범하게 고친 1,206장의 최저 0.67 / 0.75)
    "face_diff": 8.0,                  # 얼굴 자리의 평균 차이가 이보다 크면 '다름' (기준을 정한 737장의 최고 5.7)
    "cell": 8.0,                       # 칸 하나가 '달라졌다'고 볼 차이
    "far": 0.03, "body": 0.05,         # 얼굴 바깥 · 얼굴 아래 몸에서 달라진 칸의 비율. 이 안이면 '그대로'
    "far_max": 0.10, "body_max": 0.15,  # 여기까지는 '조금 다름'. 넘으면 '얼굴만 바뀐 사진'이 아님 (사본 지문도 같은 사진일 때만)
    "seen": 0.95, "face_px": 40,       # 얼굴이 이만큼은 보이고 이보다 커야 얼굴을 비교함
}


def read(path):
    img = cv2.imdecode(np.fromfile(path, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError(f"사진을 읽지 못했습니다: {path}")
    return img


class Models:
    def __init__(self, folder=os.path.join(APP, "models")):
        raw = lambda n: np.fromfile(os.path.join(folder, n), np.uint8)   # 한글 경로 때문에 직접 읽음
        opt = ort.SessionOptions()
        opt.intra_op_num_threads = int(os.environ.get("DF_THREADS", "0"))   # 여러 개를 함께 돌릴 때만 줄임
        sess = lambda n: ort.InferenceSession(os.path.join(folder, n), opt, providers=["CPUExecutionProvider"])
        none = np.array([], np.uint8)
        self.det = cv2.FaceDetectorYN.create("onnx", raw("face_detection_yunet_2023mar.onnx"), none, (DET, DET), 0.6, 0.3, 5000)
        self.sf = cv2.FaceRecognizerSF.create("onnx", raw("face_recognition_sface_2021dec.onnx"), none)
        self.aura, self.sscd = sess("auraface_glintr100.onnx"), sess("sscd_disc_mixup_fp32.onnx")
        self.saved = (None, None)     # 같은 원본을 이어서 비교할 때 조각 지문을 다시 만들지 않음

    def faces(self, img):
        """[(x, y, w, h, 점 5개…, 점수)] 큰 얼굴부터"""
        h, w = img.shape[:2]
        nh, nw = (DET, int(DET / (h / w))) if h > w else (int(DET * (h / w)), DET)
        canvas = np.zeros((DET, DET, 3), np.uint8)
        canvas[:nh, :nw] = cv2.resize(img, (nw, nh))
        rows = self.det.detect(canvas)[1]
        out = []
        for r in (rows if rows is not None else []):
            r = r.copy()
            r[0:14:2] *= w / nw
            r[1:14:2] *= h / nh
            out.append(r)
        return sorted(out, key=lambda r: -r[2] * r[3])

    def embed(self, img, row):
        al = self.sf.alignCrop(img, row)
        s = self.sf.feature(al).reshape(-1)
        x = ((al[:, :, ::-1].astype(np.float32) - 127.5) / 127.5).transpose(2, 0, 1)[None]
        a = self.aura.run(None, {self.aura.get_inputs()[0].name: x})[0].reshape(-1)
        return a / np.linalg.norm(a), s / np.linalg.norm(s)

    def fingerprint(self, img):
        rgb = Image.fromarray(img[:, :, ::-1])
        x = (np.asarray(rgb.resize((320, 320), Image.BILINEAR), np.float32) / 255 - MEAN) / STD
        v = self.sscd.run(None, {self.sscd.get_inputs()[0].name: x.transpose(2, 0, 1)[None].astype(np.float32)})[0].reshape(-1)
        return v / np.linalg.norm(v)

    def tiles(self, img):
        if self.saved[0] is img:
            return self.saved[1]
        h, w = img.shape[:2]
        v = np.stack([self.fingerprint(img[round(y * h):round(y * h) + round(s * h), round(x * w):round(x * w) + round(s * w)])
                      for s, x, y in TILES])
        self.saved = (img, v)
        return v


def trim_border(img, tol=14, frac=0.985):
    """둘레의 단색 테두리를 뗀 사진. 없으면 None (js/imgops.js 의 trimBorder 와 같은 방법)"""
    def run(lines, limit):
        ref, n = np.median(lines[0], 0), 0
        while n < limit and (np.abs(lines[n].astype(int) - ref) <= tol).all(1).mean() >= frac:
            n += 1
        return n
    h, w = img.shape[:2]
    top, bottom = run(img, int(h * .45)), run(img[::-1], int(h * .45))
    mid = img[top:h - bottom].transpose(1, 0, 2)
    left, right = run(mid, int(w * .45)), run(mid[::-1], int(w * .45))
    if top + bottom + left + right == 0 or w - left - right < 32 or h - top - bottom < 32:
        return None
    return np.ascontiguousarray(img[top:h - bottom, left:w - right])


def same_photo(m, orig, sus):
    """시연과 같은 사본 지문: PDQ 거리(회전·반전 8가지) · SSCD 유사도(원본 조각 15개 ↔ 의심 사진과 테두리를 뗀 것)"""
    rgb = lambda x: np.ascontiguousarray(x[:, :, ::-1])
    ho, tiles = pdqhash.compute(rgb(orig))[0], m.tiles(orig)
    looks = [sus] + [x for x in [trim_border(sus)] if x is not None]
    return {"pdq": int(min((ho != h).sum() for x in looks for h in pdqhash.compute_dihedral(rgb(x))[0])),
            "sscd": float(max((tiles @ m.fingerprint(x)).max() for x in looks))}


def _fit_axes(p, q):
    """q = (sx·x + tx, sy·y + ty). 돌리지 않고 자르기·크기·비율 변화만 (최소제곱)"""
    M = np.zeros((2, 3))
    for k in (0, 1):
        A = np.stack([p[:, k], np.ones(len(p))], 1)
        s, t = np.linalg.lstsq(A, q[:, k], rcond=None)[0]
        M[k, k], M[k, 2] = s, t
    return M


def features(img):
    kp, d = cv2.SIFT_create(3000, contrastThreshold=0.02).detectAndCompute(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), None)
    return np.array([k.pt for k in kp]).reshape(-1, 2), d


def align(fo, fs, tol=3.0, tries=2000, seed=0):
    """의심 사진 → 원본 좌표 변환. 특징점을 짝지은 뒤 여러 번 뽑아 가장 많이 맞는 자리(RANSAC)를 고름.
    fo · fs 는 features() 의 결과. 반환 (M, 맞은 점 수, 짝지은 점 수). 못 겹치면 M 은 None"""
    (po, do), (ps, ds) = fo, fs
    if len(ps) < 4 or len(po) < 4:
        return None, 0, 0
    good = [x[0] for x in cv2.BFMatcher().knnMatch(ds, do, k=2) if len(x) == 2 and x[0].distance < 0.75 * x[1].distance]
    if len(good) < MIN_INLIER:
        return None, 0, len(good)
    p, q = ps[[x.queryIdx for x in good]], po[[x.trainIdx for x in good]]
    i, j = np.random.default_rng(seed).integers(0, len(p), (2, tries))
    d = p[i] - p[j]
    k = np.abs(d).min(1) >= 8
    i, s = i[k], (q[i] - q[j])[k] / d[k]
    k = (s.min(1) > 0.05) & (s.max(1) < 20)
    i, s = i[k], s[k]
    k = np.abs(np.log(s[:, 0] / s[:, 1])) < np.log(2.5)
    i, s = i[k], s[k]
    if not len(i):
        return None, 0, len(good)
    err = np.abs(p[None] * s[:, None] + (q[i] - p[i] * s)[:, None] - q[None]).max(2)
    best = err[(err < tol).sum(1).argmax()] < tol
    if best.sum() < MIN_INLIER:
        return None, int(best.sum()), len(good)
    M = None
    for _ in range(3):
        M = _fit_axes(p[best], q[best])
        ok = np.abs(p * [M[0, 0], M[1, 1]] + M[:, 2] - q).max(1) < tol
        if ok.sum() < MIN_INLIER:
            break
        best = ok
    sx, sy = M[0, 0], M[1, 1]                  # 말이 안 되는 크기로 맞춰졌으면 겹치지 못한 것으로 봄
    if min(sx, sy) <= 0.05 or max(sx, sy) >= 20 or not 0.4 < sx / sy < 2.5:
        return None, int(best.sum()), len(good)
    return M, int(best.sum()), len(good)


def shrink(img, size):
    s = size / max(img.shape[:2])
    return (cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), s) if s < 1 else (img, 1.0)


def overlay(orig, sus):
    """같은 크기의 두 사진과 겹친 자리(mask). 반환 (o, s, mask, 의심→작업 좌표, 원본→작업 배율, 맞은 점, 짝)"""
    o, so = shrink(orig, WORK)
    s, ss = shrink(sus, WORK)
    M, n, total = align(features(o), features(s))
    if M is None:
        return None, n, total
    h, w = o.shape[:2]
    if M[0, 0] < 0.8:                         # 많이 줄여야 하면 먼저 흐려 계단 현상을 막음
        s = cv2.GaussianBlur(s, (0, 0), 0.5 / M[0, 0])
    warp = cv2.warpAffine(s, M, (w, h), flags=cv2.INTER_LINEAR)
    mask = cv2.warpAffine(np.full(s.shape[:2], 255, np.uint8), M, (w, h), flags=cv2.INTER_NEAREST) > 0
    mask = cv2.erode(mask.astype(np.uint8), np.ones((5, 5))) > 0
    full = M.copy()
    full[:, :2] *= ss                         # 의심 사진의 처음 크기 → 작업 좌표
    return (o, warp, mask, full, so), n, total


def tone_curve(o, s, mask):
    """밝기·대비·색을 맞추는 표(채널마다 256칸): 의심 사진의 밝기 값이 원본의 어떤 값에 해당하는지.
    같은 밝기인 점들의 가운데값을 쓰고, 밝을수록 밝아지게만 이어 붙임. 일부만 바뀐 사진이면 바뀌지 않은 쪽을 따라감"""
    out = np.zeros((3, 256), np.float32)
    for c in range(3):
        x, y = s[:, :, c][mask].astype(int), o[:, :, c][mask].astype(float)
        order = np.argsort(x, kind="stable")
        x, y = x[order], y[order]
        cut = np.searchsorted(x, np.arange(0, 257, 8))
        px, py, wt = [], [], []
        for i, j in zip(cut[:-1], cut[1:]):
            if j - i >= max(30, 0.002 * len(x)):
                px.append(x[i:j].mean()); py.append(np.median(y[i:j])); wt.append(j - i)
        if len(px) < 2:
            out[c] = np.arange(256)
            continue
        blocks = [[v, w, 1] for v, w in zip(py, wt)]          # 거꾸로 내려가는 곳은 묶어서 평균 (PAVA)
        k = 0
        while k < len(blocks) - 1:
            if blocks[k][0] > blocks[k + 1][0]:
                (v1, w1, n1), (v2, w2, n2) = blocks[k], blocks.pop(k + 1)
                blocks[k] = [(v1 * w1 + v2 * w2) / (w1 + w2), w1 + w2, n1 + n2]
                k = max(k - 1, 0)
            else:
                k += 1
        mono = [v for v, _, n in blocks for _ in range(n)]
        g = np.arange(256)
        out[c] = np.interp(g, px, mono)
        lo, hi = g < px[0], g > px[-1]                        # 표본이 없는 양 끝은 같은 폭으로 이어 감
        out[c][lo], out[c][hi] = mono[0] + (g[lo] - px[0]), mono[-1] + (g[hi] - px[-1])
    return np.clip(out, 0, 255)


def apply_tone(img, curve):
    return np.stack([curve[c][img[:, :, c]] for c in range(3)], 2)


def cells(o, s, mask, sigma=2.0):
    """칸마다 [평균 차이, 무늬 차이(1 − 상관)]. 겹치지 않은 칸은 NaN"""
    curve = tone_curve(o, s, mask)
    flat = ((s <= 3) | (s >= 252)).any(2)       # 너무 어둡거나 밝아 값이 잘린 점은 비교하지 않음
    s = apply_tone(s, curve)
    b = lambda x: cv2.GaussianBlur(x.astype(np.float32), (0, 0), sigma)
    ob, sb = b(o), b(s)
    diff = np.abs(ob - sb).mean(2)
    diff[cv2.dilate(flat.astype(np.uint8), np.ones((5, 5))) > 0] = np.nan
    go, gs = ob.mean(2), sb.mean(2)
    H, W = o.shape[0] // CELL, o.shape[1] // CELL
    d, t = np.full((H, W), np.nan), np.full((H, W), np.nan)
    for i in range(H):
        for j in range(W):
            sl = np.s_[i * CELL:(i + 1) * CELL, j * CELL:(j + 1) * CELL]
            if mask[sl].mean() < 0.95:
                continue
            if np.isnan(diff[sl]).mean() > 0.5:
                continue
            d[i, j] = np.nanmean(diff[sl])
            x, y = go[sl] - go[sl].mean(), gs[sl] - gs[sl].mean()
            # 분모에 9(= 밝기 흔들림 3의 제곱)를 더해, 무늬가 거의 없는 칸이 잡음만으로 크게 나오지 않게 함
            t[i, j] = 1 - ((x * y).mean() + 9) / (np.sqrt((x * x).mean() * (y * y).mean()) + 9)
    return d, t, np.nan_to_num(diff), curve


def is_gray(img):
    x = shrink(img, 256)[0].astype(int)
    return bool(np.percentile(x.max(2) - x.min(2), 99) <= 6)


def to_original(orig, sus, M, so, curve):
    """처음 크기에서 (원본, 의심 사진을 원본 자리로 옮긴 것). 의심 사진이 더 작으면 원본도 그만큼 흐리게 함"""
    h, w = orig.shape[:2]
    F = M / so                                  # 의심 사진의 처음 크기 → 원본의 처음 크기
    fx, fy = F[0, 0], F[1, 1]
    moved = sus
    if min(fx, fy) < 0.8:
        moved = cv2.GaussianBlur(sus, (0, 0), sigmaX=max(0.5 / fx, 0.01), sigmaY=max(0.5 / fy, 0.01))
    moved = cv2.warpAffine(moved, F, (w, h), flags=cv2.INTER_LINEAR)
    base = orig
    if max(fx, fy) > 1.1:
        base = cv2.resize(orig, (max(8, round(w / max(fx, 1))), max(8, round(h / max(fy, 1)))), interpolation=cv2.INTER_AREA)
        base = cv2.resize(base, (w, h), interpolation=cv2.INTER_LINEAR)
    return base, np.round(apply_tone(moved, curve)).astype(np.uint8)


def compare(m, orig, sus, plain=False):
    r = same_photo(m, orig, sus)
    r["gray"] = is_gray(sus) and not is_gray(orig)
    if r["gray"]:                              # 흑백으로 바꾼 사진이면 원본도 흑백으로 바꿔 비교
        orig = np.repeat(cv2.cvtColor(orig, cv2.COLOR_BGR2GRAY)[:, :, None], 3, 2)
    lay, r["inliers"], r["matches"] = overlay(orig, sus)
    # 좌우를 뒤집은 사진인지도 늘 함께 보고, 더 많이 맞는 쪽을 고름 (배경이 좌우로 비슷하면 뒤집힌 채로도 겹치기 때문)
    turned = np.ascontiguousarray(sus[:, ::-1])
    again, n, total = overlay(orig, turned)
    r["flipped"] = again is not None and n > r["inliers"]
    if r["flipped"]:
        sus, lay, r["inliers"], r["matches"] = turned, again, n, total
    r["aligned"] = lay is not None
    fo, fs = m.faces(orig), m.faces(sus)
    r["faces"] = [len(fo), len(fs)]
    r["pairs"] = []
    if lay is None:
        if fo and fs:                          # 겹치지 못하면 가장 큰 얼굴끼리 잼 (참고용)
            (a1, s1), (a2, s2) = m.embed(orig, fo[0]), m.embed(sus, fs[0])
            r["pairs"].append({"auraface": float(a1 @ a2), "sface": float(s1 @ s2), "face_diff": None, "face_texture": None})
        return r, None
    o, w, mask, M, so = lay
    d, t, dmap, curve = cells(o, w, mask)
    ok = ~np.isnan(d)
    r["overlap"] = float(mask.mean())
    r["cells"] = int(ok.sum())
    if not ok.any():
        return r, None
    r["diff_median"], r["diff_max"] = float(np.nanmedian(d)), float(np.nanmax(d))
    r["texture_median"] = float(np.nanmedian(t))
    # 같은 자리의 얼굴끼리 짝지음: 의심 사진의 얼굴 가운데를 원본 자리로 옮겨 봄
    base, moved = to_original(orig, sus, M, so, curve)
    used = set()
    inface = np.zeros(d.shape, bool)
    for a in fo:
        x, y, fw, fh = (a[:4] * so)
        cs = np.s_[max(0, int(y // CELL)):int((y + fh) // CELL) + 1, max(0, int(x // CELL)):int((x + fw) // CELL) + 1]
        inface[cs] = True
        near = None
        for k, b in enumerate(fs):
            c = np.array([b[0] + b[2] / 2, b[1] + b[3] / 2]) * [M[0, 0], M[1, 1]] + M[:, 2]
            dist = np.hypot(*(c - [x + fw / 2, y + fh / 2])) / max(fw, fh)
            if k not in used and dist < 0.4 and (near is None or dist < near[1]):
                near = (k, dist)
        if near is not None:                   # 의심 사진에서 얼굴을 못 찾아도 그 자리를 그대로 비교함
            used.add(near[0])
        # 의심 사진을 원본 자리에 겹친 뒤 원본의 눈·코·입 자리로 똑같이 잘라 비교함
        # (따로 찾은 점을 쓰면 비율이 바뀌거나 점이 조금 어긋난 것만으로 점수가 떨어짐)
        (a1, s1), (a2, s2) = m.embed(base, a), m.embed(moved, a)
        F = M / so                              # 의심 사진 → 원본 (처음 크기)
        sh, sw = sus.shape[:2]
        x1, y1 = max(a[0], F[0, 2]), max(a[1], F[1, 2])
        x2, y2 = min(a[0] + a[2], F[0, 2] + sw * F[0, 0]), min(a[1] + a[3], F[1, 2] + sh * F[1, 1])
        extra = {"seen": float(max(0, x2 - x1) * max(0, y2 - y1) / (a[2] * a[3])),        # 의심 사진에 남아 있는 얼굴의 넓이
                 "found": near is not None,
                 "face_px": float(min(a[2] / max(F[0, 0], 1), a[3] / max(F[1, 1], 1)))}   # 두 사진 중 작은 쪽의 얼굴 크기
        if plain and near is not None:                               # 시연과 같은 방법 (견주어 볼 때만)
            (a0, s0), (a3, s3) = m.embed(orig, a), m.embed(sus, fs[near[0]])
            extra.update(auraface_plain=float(a0 @ a3), sface_plain=float(s0 @ s3))
        seen = ok[cs]
        r["pairs"].append({"auraface": float(a1 @ a2), "sface": float(s1 @ s2),
                           **extra,
                           "face_diff": float(np.nanmean(d[cs])) if seen.any() else None,
                           "face_texture": float(np.nanmean(t[cs])) if seen.any() else None})
    out = ok & ~inface
    r["map"] = {"diff": np.round(d, 2).tolist(), "texture": np.round(t, 3).tolist(), "face": inface.tolist()}
    r["out_diff"] = float(np.median(d[out])) if out.any() else None
    r["out_texture"] = float(np.median(t[out])) if out.any() else None
    return r, {"o": o, "s": w, "mask": mask, "d": d, "t": t, "dmap": dmap}


def outside(r):
    """얼굴 바깥에서 달라진 칸의 비율 (전체, 얼굴 아래 몸). 잴 칸이 6개보다 적으면 None. 머리카락 둘레는 빼고 봄"""
    d, face = np.array(r["map"]["diff"], float), np.array(r["map"]["face"], bool)
    Y, X = np.mgrid[:d.shape[0], :d.shape[1]]
    ok, near, body = ~np.isnan(d), np.zeros(d.shape, bool), np.zeros(d.shape, bool)
    n, lab = cv2.connectedComponents(face.astype(np.uint8))
    for k in range(1, n):
        ys, xs = np.where(lab == k)
        h, w, cy, cx = np.ptp(ys) + 1, np.ptp(xs) + 1, ys.mean(), xs.mean()
        near |= (abs(Y - cy) <= h * .75) & (abs(X - cx) <= w * .75)
        body |= (abs(X - cx) <= w * 1.5) & (Y > cy) & (Y <= cy + h * 2.5)
    part = lambda m: float((d[m] > LIMIT["cell"]).mean()) if m.sum() >= 6 else None
    return part(ok & ~near), part(ok & ~near & body)


def judge(r):
    """compare() 의 숫자 → (판정, 까닭)"""
    L = LIMIT
    if not r["aligned"] or "map" not in r:
        return "판단할 수 없음", "원본과 겹치지 않음"
    if not r["faces"][0]:
        return "판단할 수 없음", "원본에서 얼굴을 찾지 못함"
    far, body = outside(r)
    if far is None:
        return "판단할 수 없음", "얼굴 바깥이 너무 조금 남음"
    clean = far <= L["far"] and (body is None or body <= L["body"])
    same = r["pdq"] <= 30 or r["sscd"] >= 0.75      # 사본 지문이 같은 사진이라고 하는가 (시연과 같은 기준)
    # 배경이 같은 다른 사람 사진일 수 있으므로, 사본 지문이 다르거나 몸을 잴 수 없으면 넓혀 주지 않음
    if not clean and (not same or body is None or far > L["far_max"] or body > L["body_max"]):
        if same:
            return "사람 확인", "같은 사진처럼 보이지만 얼굴 바깥도 여러 곳이 다름"
        return "판단할 수 없음", "배경만 비슷한 다른 사진이거나 거의 전부 새로 그린 사진"
    seen = [p for p in r["pairs"] if p["face_diff"] is not None and p["seen"] > 0]
    faces = [p for p in seen if p["seen"] >= L["seen"] and p["face_px"] >= L["face_px"]]
    votes = max([(p["auraface"] < L["auraface"]) + (p["sface"] < L["sface"]) + (p["face_diff"] > L["face_diff"]) for p in faces], default=0)
    if votes == 3:
        return "조작 의심", "사진은 같은데 얼굴이 다름"
    if votes:
        return "사람 확인", "얼굴 비교 결과가 서로 엇갈림"
    if any(p["face_diff"] > L["face_diff"] for p in seen if p not in faces):
        return "사람 확인", "잘렸거나 작은 얼굴이 다름"
    if not clean:
        return "사람 확인", "얼굴은 같지만 얼굴 바깥이 조금 다름"
    return ("바뀐 곳을 찾지 못함", "") if faces else ("판단할 수 없음", "얼굴이 잘렸거나 너무 작음")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    res, _ = compare(Models(), read(sys.argv[1]), read(sys.argv[2]))
    res["판정"] = " — ".join(x for x in judge(res) if x)
    for k, v in res.items():
        if k != "map":
            print(f"{k}: {v}")
