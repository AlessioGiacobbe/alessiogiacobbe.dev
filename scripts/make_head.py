"""Turn a portrait photo into the low-poly head rendered by components/PolyHead.js.

    python3.13 -m venv .venv && .venv/bin/pip install mediapipe pillow numpy scipy
    curl -O https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task
    curl -O https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite
    .venv/bin/python scripts/make_head.py public/avatar.jpg <models dir> public

Writes head.json (front mesh textured from the photo, back shell flat-coloured) and head.png.
"""
import json
import sys
from collections import Counter

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks.python import BaseOptions, vision
from PIL import Image, ImageOps
from scipy.ndimage import distance_transform_edt
from scipy.spatial import Delaunay

TEX = 128  # texture size: low on purpose, nearest-filtered it reads as handheld-era 3D
HAIR, FACE = 1, 3  # selfie_multiclass categories

# hand-picked subset of the 478 MediaPipe landmarks: enough to keep the likeness, few enough to stay low-poly
OVAL = [10, 297, 284, 389, 454, 361, 397, 379, 400, 152, 176, 150, 172, 132, 234, 162, 54, 67]
FACE_PTS = OVAL + [
    151, 9, 108, 337, 69, 299,  # forehead
    70, 63, 105, 66, 107, 336, 296, 334, 293, 300,  # brows
    33, 160, 158, 133, 153, 144, 468, 362, 385, 387, 263, 373, 380, 473,  # eyes + irises
    117, 346, 119, 348,  # under eyes
    168, 6, 197, 4, 1, 2, 98, 327, 64, 294, 49, 279,  # nose
    50, 280, 205, 425, 187, 411, 123, 352, 147, 376, 213, 433,  # cheeks
    61, 40, 37, 0, 267, 270, 291, 321, 314, 17, 84, 91, 78, 13, 308, 14,  # lips
    199, 175, 18, 200, 58, 288, 214, 434, 210, 430, 32, 262,  # chin + jaw
]


def far_enough(p, pts, d):
    return all((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 >= d * d for q in pts)


def main(photo, models, out_dir):
    image = mp.Image.create_from_file(photo)
    W, H = image.width, image.height
    rgb = np.array(Image.open(photo).convert('RGB'))

    landmarker = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=f'{models}/face_landmarker.task')))
    faces = landmarker.detect(image).face_landmarks
    if not faces:
        sys.exit('no face found in ' + photo)
    lm = np.array([(p.x * W, p.y * H, -p.z * W) for p in faces[0]])  # z: + towards the camera, px

    segmenter = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(
        base_options=BaseOptions(model_asset_path=f'{models}/selfie_multiclass_256x256.tflite'),
        output_category_mask=True))
    classes = segmenter.segment(image).category_mask.numpy_view().squeeze()

    # head = hair + face skin, largest blob, smoothed so the silhouette has no single-pixel noise
    mask = np.isin(classes, (HAIR, FACE)).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
    mask = (labels == 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])).astype(np.uint8)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (45, 45)))
    mask = (cv2.GaussianBlur(mask.astype(np.float32), (0, 0), 4) > 0.5).astype(np.uint8)
    # the skull is convex above the eyes: fill that part with the hull, so hair tufts leave no notches
    hull = np.zeros_like(mask)
    cv2.fillPoly(hull, [cv2.convexHull(cv2.findNonZero(mask))], 1)
    brow = int(min(lm[33, 1], lm[263, 1]))
    mask[:brow] |= hull[:brow]
    x0, y0, bw, bh = cv2.boundingRect(mask)

    dist = distance_transform_edt(mask)
    at = lambda q: dist[min(H - 1, int(q[1])), min(W - 1, int(q[0]))]

    # vertices: face landmarks, then silhouette, then hair fill
    pts = [tuple(lm[i, :2]) for i in FACE_PTS]
    oval = lm[OVAL, :2].astype(np.float32)
    contour = max(cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=len)[:, 0].astype(float)
    arc = np.r_[0, np.cumsum(np.linalg.norm(np.diff(contour, axis=0), axis=1))]
    for s in np.arange(0, arc[-1], 30):
        p = tuple(contour[np.searchsorted(arc, s)])
        if far_enough(p, pts, 18):
            pts.append(p)
    n_face = len(FACE_PTS)
    silhouette = set(range(n_face, len(pts)))
    rng = np.random.default_rng(7)
    for y in range(y0, y0 + bh, 42):
        for x in range(x0, x0 + bw, 42):
            p = (x + rng.uniform(-10, 10), y + rng.uniform(-10, 10))
            if at(p) > 14 and cv2.pointPolygonTest(oval, p, True) < -12 and far_enough(p, pts, 30):
                pts.append(p)
    pts = np.array(pts)

    # keep triangles whose centroid and edge midpoints sit on the head
    grown = cv2.dilate(mask, np.ones((5, 5), np.uint8))
    on_head = lambda q: grown[min(H - 1, int(q[1])), min(W - 1, int(q[0]))]
    tris = [t for t in Delaunay(pts).simplices
            if on_head(pts[t].mean(0)) and all(on_head((pts[a] + pts[b]) / 2) for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])))]
    # counter-clockwise once y is flipped up, so the front faces the camera
    cross = lambda a, b: a[0] * b[1] - a[1] * b[0]
    tris = [t if cross(pts[t[1]] - pts[t[0]], pts[t[2]] - pts[t[0]]) < 0 else t[[0, 2, 1]] for t in tris]

    # depth: inflate the silhouette like a sphere, then let the landmarks carry the face relief
    R = 0.5 * bw
    inflate = lambda d: np.sqrt(max(0.0, 2 * R * min(d, R) - min(d, R) ** 2))
    z_base = np.array([0.0 if i in silhouette else inflate(at(p)) for i, p in enumerate(pts)])
    face_z = lm[FACE_PTS, 2]
    z = z_base.copy()
    z[:n_face] = face_z + np.median(z_base[:len(OVAL)] - face_z[:len(OVAL)])
    # back shell bulges the other way, but meets the front on the open rim, or the chin shows a hole
    edges = Counter(tuple(sorted(e)) for t in tris for e in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])))
    rim = {i for e, n in edges.items() if n == 1 for i in e}
    z_back = np.array([z[i] if i in rim else -1.15 * z_base[i] for i in range(len(pts))])

    # jaw weight: 1 below the lower inner lip, 0 above the upper one, fading towards the jaw angles
    up, lo = lm[13, :2], lm[14, :2]
    jaw_half = abs(lm[397, 0] - lm[172, 0]) / 2
    def jaw(p):
        wy = np.clip((p[1] - up[1]) / max(lo[1] - up[1], 4), 0, 1)
        wx = 1 - np.clip((abs(p[0] - (up[0] + lo[0]) / 2) / jaw_half - 0.6) / 0.4, 0, 1)
        return round(float(wy * wx), 3)

    # texture: crop, bleed edge colours outward so no sky shows on silhouette triangles, crunch to 15-bit colour
    _, nearest = distance_transform_edt(1 - mask, return_indices=True)
    bled = rgb[nearest[0], nearest[1]]
    side = max(bw, bh) + 8
    cx0, cy0 = x0 + bw / 2 - side / 2, y0 + bh / 2 - side / 2
    crop = Image.fromarray(bled).crop((int(cx0), int(cy0), int(cx0) + side, int(cy0) + side))
    ImageOps.posterize(crop.resize((TEX, TEX), Image.LANCZOS), 5).save(f'{out_dir}/head.png')

    # back shell colour per vertex: hair where the photo shows hair, skin under the jaw
    cls = classes[nearest[0], nearest[1]]
    hair_rgb = np.median(rgb[(classes == HAIR) & (mask == 1)], axis=0) * 0.8 / 255
    skin_rgb = np.median(rgb[(classes == FACE) & (mask == 1)], axis=0) * 0.85 / 255

    scale = 2 / bh
    cx, cy = x0 + bw / 2, y0 + bh / 2
    xy = lambda p: [round((p[0] - cx) * scale, 4), round((cy - p[1]) * scale, 4)]
    position = [c for p, zz in zip(pts, z) for c in xy(p) + [round(zz * scale, 4)]]
    back_position = [c for p, zz in zip(pts, z_back) for c in xy(p) + [round(zz * scale, 4)]]
    uv = [c for p in pts for c in (round((p[0] - cx0) / side, 4), round(1 - (p[1] - cy0) / side, 4))]
    color = [round(float(c), 3) for p in pts for c in (hair_rgb if cls[int(p[1]), int(p[0])] == HAIR else skin_rgb)]
    jaws = [jaw(p) for p in pts]
    index = [int(i) for t in tris for i in t]
    back_index = [int(i) for t in tris for i in (t[0], t[2], t[1])]  # flipped winding faces outward

    with open(f'{out_dir}/head.json', 'w') as f:
        json.dump({'front': {'position': position, 'uv': uv, 'jaw': jaws, 'index': index},
                   'back': {'position': back_position, 'color': color, 'jaw': jaws, 'index': back_index}}, f, separators=(',', ':'))
    print(f'{len(pts)} vertices, {len(tris)} triangles per side')


if __name__ == '__main__':
    main(*sys.argv[1:4])
