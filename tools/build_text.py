#!/usr/bin/env python3
"""Builds worker/text.json, the digits and the logo on the picture cards, and site/logo.svg. Their output is committed.

usage: python3 tools/build_text.py Roboto[wdth,wght].ttf      (requires fontTools, shapely)

{character: [advance, outline]} for Roboto Bold at 64 px, in 1/256 px with y pointing down
logo: {width, height, letters: [outline]}
"""
import io, json, sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root / "site/kit"))
sys.dont_write_bytecode = True  # site/ is published as it is
import generate_shapes as gs
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from shapely import affinity
from shapely.geometry import Polygon
from shapely.ops import unary_union

font = gs.load_font(sys.argv[1])
names, widths = font.getBestCmap(), font["hmtx"]
out = {ch: [widths[names[ord(ch)]][0] * gs.UNIT, [[(x, -y) for x, y in r] for r in gs.shape(font, ch)]] for ch in sorted("0123456789.px")}

# The logo: two rows of slightly turned letters, pushed together until GAP is left between them.
GAP, ROWS = 240, (("ALPHABET", (6, -5, 4, -3, 5, -4, 3, -6)), ("PACKING", (-4, 6, -5, 4, -6, 5, -4)))
buf = io.BytesIO()
instancer.instantiateVariableFont(TTFont(sys.argv[1]), {"wght": 900, "wdth": 100}).save(buf)
black = TTFont(io.BytesIO(buf.getvalue()))
gs.PIECES = 8


def letter(ch, turn):
    outer, *holes = gs.shape(black, ch)
    return affinity.rotate(affinity.scale(Polygon(outer, holes), 1, -1, origin=(0, 0)), turn, origin="centroid")


def near(shape, others, dx, dy, low, high):
    """Move the shape along (dx, dy) to the first place that leaves the gap."""
    while high - low > 1:
        k = (low + high) / 2
        free = affinity.translate(shape, dx * k, dy * k).distance(others) >= GAP
        low, high = (low, k) if free else (k, high)
    return dx * high, dy * high


rows = []
for word, turns in ROWS:
    row = []
    for ch, turn in zip(word, turns):
        g = letter(ch, turn)
        if row:
            g = affinity.translate(g, row[-1].bounds[0] - g.bounds[0])
            g = affinity.translate(g, *near(g, unary_union(row[-2:]), 1, 0, 2000, 15000))
        row.append(g)
    left, _, right, _ = unary_union(row).bounds
    k = 60000 / (right - left)  # both rows are equally wide
    rows.append([affinity.translate(affinity.scale(g, k, k, origin=(0, 0)), -left * k) for g in row])
top, bottom = rows
drop = near(unary_union(bottom), unary_union(top), 0, 1, 0, 40000)
logo = top + [affinity.translate(g, *drop) for g in bottom]
x0, y0, x1, y1 = unary_union(logo).bounds
outlines = [[[(round(x - x0), round(y - y0)) for x, y in r.coords[:-1]] for r in (g.exterior, *g.interiors)] for g in logo]
width, height = round(x1 - x0), round(y1 - y0)

out["logo"] = {"width": width, "height": height, "letters": outlines}
(root / "worker/text.json").write_text(json.dumps(out, separators=(",", ":")) + "\n")
path = "".join("M" + "L".join(f"{x / 100:g} {y / 100:g}" for x, y in r) + "z" for g in outlines for r in g)
(root / "site/logo.svg").write_text(
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width / 100:g} {height / 100:g}"><path fill="#0e2a22" fill-rule="evenodd" d="{path}"/></svg>\n')
print(width, height)
