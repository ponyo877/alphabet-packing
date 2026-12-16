#!/usr/bin/env python3
"""Builds the two data files of the Worker. Their output is committed; run this only after a change here.

usage: python3 tools/build_worker_data.py Roboto[wdth,wght].ttf      (requires fontTools, numpy)

worker/masks.bin   the A-Z part of masks_v1.json.gz, ready to read without parsing:
                   26 x 360 records of 8 bytes (ox i8, oy i8, w u8, h u8, offset u32 LE), then the bits
worker/glyphs.json one-bit characters for the text on the picture cards
"""
import base64, gzip, json, struct, sys
from pathlib import Path

import numpy as np

root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root / "site/kit"))
import generate_masks as gm

glyphs = json.loads(gzip.decompress((root / "site/kit/masks_v1.json.gz").read_bytes()))["glyphs"]
head, body = b"", b""
for ch in gm.UPPER:
    for g in glyphs[ch]:
        head += struct.pack("<bbBBI", g["ox"], g["oy"], g["w"], g["h"], len(body))
        body += base64.b64decode(g["bits"])
(root / "worker/masks.bin").write_bytes(head + body)

font = gm.load_static_font(sys.argv[1])
cmap, hmtx = font.getBestCmap(), font["hmtx"]
out = {}
for size, chars in {176: "0123456789", 88: "px", 44: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789%.?"}.items():
    gm.SIZE_PX = size
    out[size] = {" ": [round(hmtx[cmap[32]][0] * size / 2048), 0, 0, 0, 0, ""]}
    for ch in chars:
        ox, oy, m = gm.rasterize(gm.outline(font, ch), 0)
        h, w = m.shape
        bits = base64.b64encode(np.packbits(m.reshape(-1)).tobytes()).decode()
        out[size][ch] = [round(hmtx[cmap[ord(ch)]][0] * size / 2048), ox, oy, w, h, bits]
(root / "worker/glyphs.json").write_text(json.dumps(out, separators=(",", ":")) + "\n")
