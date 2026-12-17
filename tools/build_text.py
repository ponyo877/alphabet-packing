#!/usr/bin/env python3
"""Builds worker/text.json, the characters on the picture cards. Its output is committed.

usage: python3 tools/build_text.py Roboto[wdth,wght].ttf      (requires fontTools, shapely)

{character: [advance, outline]} for a 64 px font, in 1/256 px with y pointing down
"""
import json, sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root / "site/kit"))
sys.dont_write_bytecode = True  # site/ is published as it is
import generate_shapes as gs

words = "Alphabet Packing", "% full", "Not valid yet", "Can you go smaller?", "0123456789. px"
font = gs.load_font(sys.argv[1])
names, widths = font.getBestCmap(), font["hmtx"]
out = {ch: [widths[names[ord(ch)]][0] * gs.UNIT, [] if ch == " " else [[(x, -y) for x, y in r] for r in gs.shape(font, ch)]]
       for ch in sorted(set("".join(words)))}
(root / "worker/text.json").write_text(json.dumps(out, separators=(",", ":")) + "\n")
