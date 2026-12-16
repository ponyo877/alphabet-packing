#!/usr/bin/env python3
"""Alphabet Packing v1.0 - official glyph mask generator.

Builds the authoritative binary masks (52 letters x 360 angles) from the pinned
Roboto variable font. A pixel is black when its centre, nudged by (2^-12, 2^-13) px
so that it never sits exactly on an edge, is inside the rotated outline (non-zero winding).

usage: python3 generate_masks.py Roboto[wdth,wght].ttf masks_v1.json.gz
requires: fontTools, numpy
"""
import base64, gzip, hashlib, io, json, math, sys

import numpy as np
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

FONT_SHA256 = "d7598e12c5dbef095ff8272cfc55da0250bd07fbdecbac8a530b9b277872a134"
LOCATION = {"wght": 700, "wdth": 100}
SIZE_PX = 64                      # em size in pixels
UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
LOWER = "abcdefghijklmnopqrstuvwxyz"
EPS_X = 2.0 ** -12                # sample point = pixel centre + (EPS_X, EPS_Y)
EPS_Y = 2.0 ** -13


def load_static_font(path):
    data = open(path, "rb").read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != FONT_SHA256:
        sys.exit(f"font SHA-256 mismatch: {digest}")
    vf = TTFont(io.BytesIO(data))
    st = instancer.instantiateVariableFont(vf, LOCATION)
    buf = io.BytesIO()
    st.save(buf)                  # saving rounds glyf coordinates to integer font units
    buf.seek(0)
    return TTFont(buf)


def outline(font, ch):
    """Return list of contours; each contour = list of segments ((x0,y0),(x1,y1),(x2,y2))
    as quadratic Beziers in font units (lines have the control point at the midpoint)."""
    gs = font.getGlyphSet()
    name = font.getBestCmap()[ord(ch)]
    pen = DecomposingRecordingPen(gs)
    gs[name].draw(pen)
    contours, segs, start, cur = [], [], None, None
    for op, args in pen.value:
        if op == "moveTo":
            start = cur = args[0]
            segs = []
        elif op == "lineTo":
            p = args[0]
            segs.append((cur, ((cur[0] + p[0]) / 2, (cur[1] + p[1]) / 2), p))
            cur = p
        elif op == "qCurveTo":
            pts = list(args)
            if pts[-1] is None:   # closed contour made only of off-curve points
                raise ValueError("unsupported contour")
            offs, end = pts[:-1], pts[-1]
            for k, c in enumerate(offs):
                nxt = end if k == len(offs) - 1 else ((c[0] + offs[k + 1][0]) / 2, (c[1] + offs[k + 1][1]) / 2)
                segs.append((cur, c, nxt))
                cur = nxt
        elif op in ("closePath", "endPath"):
            if cur != start:
                segs.append((cur, ((cur[0] + start[0]) / 2, (cur[1] + start[1]) / 2), start))
            contours.append(segs)
            cur = start
        else:
            raise ValueError(op)
    return [s for c in contours for s in c]


def split_monotone(P):
    """Split quadratic segments (N,3,2) at their y-extremum so each piece is monotone in y."""
    out = []
    for p0, p1, p2 in P:
        den = p0[1] - 2 * p1[1] + p2[1]
        t = (p0[1] - p1[1]) / den if den != 0 else -1.0
        if 0.0 < t < 1.0:
            a = p0 + t * (p1 - p0)
            b = p1 + t * (p2 - p1)
            m = a + t * (b - a)
            out += [(p0, a, m), (m, b, p2)]
        else:
            out.append((p0, p1, p2))
    return np.array(out, dtype=np.float64)


def rasterize(segs_font, deg):
    """Binary mask of one glyph rotated by `deg` (counter-clockwise on screen) about its origin.
    Returns (ox, oy, mask) where mask[j, i] is pixel (ox + i, oy + j)."""
    th = deg * math.pi / 180.0
    c, s = math.cos(th), math.sin(th)
    P = np.array(segs_font, dtype=np.float64) / (2048 / SIZE_PX)      # font units -> px
    P[..., 1] *= -1.0                                                  # y down
    X = P[..., 0] * c + P[..., 1] * s
    Y = -P[..., 0] * s + P[..., 1] * c
    Q = split_monotone(np.stack([X, Y], axis=-1))
    i0 = math.floor(Q[..., 0].min()) - 1; i1 = math.ceil(Q[..., 0].max()) + 1
    j0 = math.floor(Q[..., 1].min()) - 1; j1 = math.ceil(Q[..., 1].max()) + 1
    W, H = i1 - i0, j1 - j0
    ys = np.arange(j0, j1) + 0.5 + EPS_Y                                # (H,)
    y0, y1, y2 = Q[:, 0, 1:2], Q[:, 1, 1:2], Q[:, 2, 1:2]              # (S,1)
    lo, hi = np.minimum(y0, y2), np.maximum(y0, y2)
    hit = (ys[None, :] >= lo) & (ys[None, :] < hi)                     # half-open in y
    a = y0 - 2 * y1 + y2
    b = 2 * (y1 - y0)
    cc = y0 - ys[None, :]
    with np.errstate(divide="ignore", invalid="ignore"):
        disc = np.sqrt(np.maximum(b * b - 4 * a * cc, 0.0))
        q = -0.5 * (b + np.where(b >= 0, disc, -disc))
        r1 = q / a
        r2 = cc / q
        lin = -cc / b
    quad = np.abs(a) > 1e-12
    r1 = np.where(quad, r1, lin)
    r2 = np.where(quad, r2, lin)
    d1 = np.where((r1 >= -1e-9) & (r1 <= 1 + 1e-9), 0, np.minimum(np.abs(r1), np.abs(r1 - 1)))
    d2 = np.where((r2 >= -1e-9) & (r2 <= 1 + 1e-9), 0, np.minimum(np.abs(r2), np.abs(r2 - 1)))
    t = np.clip(np.where(np.nan_to_num(d1, nan=9) <= np.nan_to_num(d2, nan=9), r1, r2), 0, 1)
    x0, x1, x2 = Q[:, 0, 0:1], Q[:, 1, 0:1], Q[:, 2, 0:1]
    xt = (1 - t) ** 2 * x0 + 2 * t * (1 - t) * x1 + t * t * x2       # (S,H)
    dirn = np.where(y2 > y0, 1, -1) * np.ones_like(xt, dtype=np.int64)
    sx = i0 + 0.5 + EPS_X                                              # centre x of column 0
    # pixel column k counts the crossing iff sx + k < xt  <=>  k < xt - sx
    kk = np.ceil(xt - sx).astype(np.int64)
    kk = np.clip(kk, 0, W)
    diff = np.zeros((H, W + 1), dtype=np.int64)
    rows = np.broadcast_to(np.arange(H)[None, :], xt.shape)
    np.add.at(diff, (rows[hit], np.zeros(hit.sum(), dtype=np.int64)), dirn[hit])
    np.add.at(diff, (rows[hit], kk[hit]), -dirn[hit])
    wind = np.cumsum(diff[:, :W], axis=1)
    m = wind != 0
    js, is_ = np.nonzero(m)
    m = m[js.min():js.max() + 1, is_.min():is_.max() + 1]
    return i0 + int(is_.min()), j0 + int(js.min()), m


def main():
    src, dst = sys.argv[1], sys.argv[2]
    font = load_static_font(src)
    out = {"rules": "Alphabet Packing v1.0", "font_sha256": FONT_SHA256,
           "location": LOCATION, "size_px": SIZE_PX, "glyphs": {}}
    for ch in UPPER + LOWER:
        segs = outline(font, ch)
        lst = []
        for deg in range(360):
            ox, oy, m = rasterize(segs, deg)
            h, w = m.shape
            bits = np.packbits(m.reshape(-1)).tobytes()
            lst.append({"deg": deg, "ox": ox, "oy": oy, "w": w, "h": h, "n": int(m.sum()),
                        "bits": base64.b64encode(bits).decode()})
        out["glyphs"][ch] = lst
        print(ch, "n(0°) =", lst[0]["n"], file=sys.stderr)
    raw = json.dumps(out, separators=(",", ":")).encode("utf-8")
    with open(dst, "wb") as fh, gzip.GzipFile(fileobj=fh, mode="wb", mtime=0, filename="") as f:
        f.write(raw)                  # mtime=0 so the file hash is reproducible


if __name__ == "__main__":
    main()
