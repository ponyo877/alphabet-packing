#!/usr/bin/env python3
"""Rebuilds shapes.json, the outlines of A to Z, from the pinned Roboto font.

usage: python3 generate_shapes.py Roboto[wdth,wght].ttf shapes.json      (requires fontTools, shapely)

Roboto Bold at 64 px. Every curve becomes 4 straight pieces, overlapping strokes are merged into
one outline, and points are rounded to 1/256 px. shapes.json is the rule; this only shows its origin.
"""
import hashlib, io, json, sys

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from shapely.geometry import LineString, Polygon
from shapely.ops import polygonize, unary_union

FONT_SHA256 = "d7598e12c5dbef095ff8272cfc55da0250bd07fbdecbac8a530b9b277872a134"
PIECES = 4
UNIT = 8  # one font unit is 1/32 px, so 8 steps of 1/256 px


def load_font(path):
    data = open(path, "rb").read()
    if hashlib.sha256(data).hexdigest() != FONT_SHA256:
        sys.exit("This is not the pinned font file")
    buf = io.BytesIO()
    instancer.instantiateVariableFont(TTFont(io.BytesIO(data)), {"wght": 700, "wdth": 100}).save(buf)
    return TTFont(io.BytesIO(buf.getvalue()))  # saving rounds the points to whole font units


def rings(font, ch):
    """The outlines as drawn in the font: lists of points, curves already cut into straight pieces."""
    pen = DecomposingRecordingPen(font.getGlyphSet())
    font.getGlyphSet()[font.getBestCmap()[ord(ch)]].draw(pen)
    out = []
    for op, pts in pen.value:
        if op == "moveTo":
            out.append([pts[0]])
        elif op == "lineTo":
            out[-1].append(pts[0])
        elif op == "qCurveTo":
            *offs, end = pts
            for k, c in enumerate(offs):
                a = out[-1][-1]
                b = end if k == len(offs) - 1 else ((c[0] + offs[k + 1][0]) / 2, (c[1] + offs[k + 1][1]) / 2)
                straight = (c[0] - a[0]) * (b[1] - a[1]) == (c[1] - a[1]) * (b[0] - a[0])
                for i in range(PIECES if straight else 1, PIECES + 1):
                    t = i / PIECES
                    out[-1].append(tuple((1 - t) ** 2 * a[j] + 2 * t * (1 - t) * c[j] + t * t * b[j] for j in (0, 1)))
    return [[(x * UNIT, y * UNIT) for x, y in r] for r in out]


def winding(p, outlines):
    n = 0
    for r in outlines:
        for a, b in zip(r, r[1:] + r[:1]):
            side = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
            n += (a[1] <= p[1] < b[1] and side > 0) - (b[1] <= p[1] < a[1] and side < 0)
    return n


def tidy(points):
    """Round, then drop repeated points and points in the middle of a straight line."""
    r = [(round(x), round(y)) for x, y in points]
    while True:
        r = [p for i, p in enumerate(r) if p != r[i - 1]]
        keep = [p for i, p in enumerate(r) for a, b in [(r[i - 1], r[(i + 1) % len(r)])]
                if (p[0] - a[0]) * (b[1] - p[1]) != (p[1] - a[1]) * (b[0] - p[0])]
        if len(keep) == len(r):
            return r
        r = keep


def shape(font, ch):
    """[outer ring, hole, ...], or several outer rings for characters with separate parts."""
    drawn = rings(font, ch)
    faces = polygonize(unary_union([LineString(r + r[:1]) for r in drawn]))
    solid = unary_union([f for f in faces if winding(f.representative_point().coords[0], drawn)])
    parts = solid.geoms if solid.geom_type == "MultiPolygon" else [solid]
    out = [tidy(r.coords[:-1]) for p in parts for r in (p.exterior, *p.interiors)]
    assert all(Polygon(r).is_valid for r in out)
    return out


if __name__ == "__main__":
    font = load_font(sys.argv[1])
    text = ",\n".join(f'"{ch}":' + json.dumps(shape(font, ch), separators=(",", ":")) for ch in "ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    open(sys.argv[2], "w").write("{\n" + text + "\n}\n")
    print("SHA-256", hashlib.sha256(open(sys.argv[2], "rb").read()).hexdigest())
