#!/usr/bin/env python3
"""Alphabet Packing v1 checker. Runs offline on plain Python 3.8+, no packages needed.

usage: python3 check.py LAYOUT [--png out.png] [--csv out.csv]

LAYOUT is a layout code (AP1...), a link that contains one, or a CSV file.
  code  "AP1" + base64url of 26 x 27 bits, A to Z: angle, left, top (9 bits each).
        left and top are where the letter's bounding box starts.
  csv   header "char,deg,x,y", then one row per letter. x, y move the letter's origin.
Keep masks_v1.json.gz next to this file.
"""
import argparse, base64, csv, gzip, hashlib, json, os, re, struct, sys, zlib

LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
MASKS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "masks_v1.json.gz")
MASKS_SHA256 = "8405043e151944f5644ca91bbb1dab6641dde6cce5dd25c08722f3e2a346809d"
LIMIT = 100000


def fail(msg):
    print("INVALID: " + msg)
    sys.exit(1)


def load_masks():
    with open(MASKS, "rb") as f:
        data = f.read()
    if hashlib.sha256(data).hexdigest() != MASKS_SHA256:
        fail("masks_v1.json.gz is not the official file")
    return json.loads(gzip.decompress(data))["glyphs"]


def rows_of(glyph):
    """The mask as one integer per pixel row; the highest of its w bits is the leftmost pixel."""
    w, h = glyph["w"], glyph["h"]
    raw = base64.b64decode(glyph["bits"])
    bits = int.from_bytes(raw, "big") >> (len(raw) * 8 - w * h)
    return [bits >> w * (h - 1 - j) & (1 << w) - 1 for j in range(h)]


def read_csv(path):
    with open(path, newline="", encoding="utf-8-sig") as f:
        table = list(csv.reader(ln for ln in f if ln.strip() and not ln.lstrip().startswith("#")))
    if not table or [c.strip().lower() for c in table[0]] != ["char", "deg", "x", "y"]:
        fail('the first line must be "char,deg,x,y"')
    out = []
    for r in table[1:]:
        line = ",".join(r)
        if len(r) != 4:
            fail(f'"{line}" needs 4 values')
        ch = r[0].strip()
        if len(ch) != 1 or ch not in LETTERS:
            fail(f'"{ch}" is not a letter from A to Z')
        if not all(re.fullmatch(r"[+-]?[0-9]+", v.strip()) for v in r[1:]):
            fail(f'"{line}" must use whole numbers')
        deg, x, y = (int(v) for v in r[1:])
        if not 0 <= deg <= 359:
            fail(f"{ch}: the angle must be 0 to 359")
        if max(abs(x), abs(y)) > LIMIT:
            fail(f"{ch}: |x| and |y| must be {LIMIT} or less")
        out.append((ch, deg, x, y))
    return out


def read_code(text, glyphs):
    m = re.search(r"(?<![A-Za-z0-9_-])AP1([A-Za-z0-9_-]{117})(?![A-Za-z0-9_-])", text)
    if not m:
        fail("not a layout code, a link with a code, or a CSV file")
    value = int.from_bytes(base64.urlsafe_b64decode(m[1] + "AAA"), "big") >> 18  # 117 x 6 = 26 x 27 bits
    out = []
    for k, ch in enumerate(LETTERS):
        v = value >> 27 * (25 - k)
        deg, left, top = v >> 18 & 511, v >> 9 & 511, v & 511
        if deg > 359:
            fail(f"{ch}: the angle must be 0 to 359")
        out.append((ch, deg, left - glyphs[ch][deg]["ox"], top - glyphs[ch][deg]["oy"]))
    return out


def write_code(boxes):
    value = 0
    for _, deg, left, top, *_ in sorted(boxes):
        if max(left, top) > 511:
            return None
        value = value << 27 | deg << 18 | left << 9 | top
    return "AP1" + base64.urlsafe_b64encode((value << 18).to_bytes(90, "big")).decode()[:117]


def write_png(path, owner, side):
    """owner: {(x, y): letter index}. One palette color per letter."""
    palette = [(18, 106, 84), (255, 255, 255), (255, 210, 63), (255, 147, 168), (143, 211, 255),
               (255, 157, 77), (200, 182, 255), (205, 235, 107)]
    scale, pad = 4, 8
    n = side + 2 * pad
    raw = b""
    for y in range(n):
        line = bytes(c for x in range(n) for c in [owner.get((x - pad, y - pad), -1) % 7 + 1 if (x - pad, y - pad) in owner else 0] * scale)
        raw += (b"\0" + line) * scale
    chunk = lambda kind, body: struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", n * scale, n * scale, 8, 3, 0, 0, 0))
                + chunk(b"PLTE", bytes(v for c in palette for v in c)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def main():
    ap = argparse.ArgumentParser(description="Check an Alphabet Packing layout.")
    ap.add_argument("layout", help="a layout code, a link that contains one, or a CSV file")
    ap.add_argument("--png", help="also draw the layout")
    ap.add_argument("--csv", help="also write the layout as CSV")
    a = ap.parse_args()

    glyphs = load_masks()
    layout = read_csv(a.layout) if os.path.isfile(a.layout) else read_code(a.layout, glyphs)
    used = "".join(sorted(p[0] for p in layout))
    if used != LETTERS:
        fail(f"use each letter from A to Z once (this has {used or 'none'})")

    x0 = min(x + glyphs[ch][d]["ox"] for ch, d, x, y in layout)
    y0 = min(y + glyphs[ch][d]["oy"] for ch, d, x, y in layout)
    boxes = []
    for ch, d, x, y in layout:
        g = glyphs[ch][d]
        boxes.append((ch, d, x + g["ox"] - x0, y + g["oy"] - y0, g["w"], g["h"], rows_of(g)))
    width = max(b[2] + b[4] for b in boxes)
    height = max(b[3] + b[5] for b in boxes)

    shared = []
    for i, a1 in enumerate(boxes):
        for b1 in boxes[i + 1:]:
            n = 0
            for y in range(max(a1[3], b1[3]), min(a1[3] + a1[5], b1[3] + b1[5])):
                ra = a1[6][y - a1[3]] << (width - a1[2] - a1[4])
                rb = b1[6][y - b1[3]] << (width - b1[2] - b1[4])
                n += bin(ra & rb).count("1")
            if n:
                shared.append(f"{a1[0]} and {b1[0]} share {n} px")
    if shared:
        fail(", ".join(shared))

    side = max(width, height)
    area = sum(glyphs[ch][0]["n"] for ch in LETTERS)
    print("VALID")
    print(f"score: {side} px  ({width} x {height})")
    print(f"fill : {area / side ** 2 * 100:.2f}%")
    print(f"code : {write_code(boxes) or 'too spread out for a code (512 px at most)'}")
    if a.csv:
        with open(a.csv, "w", encoding="utf-8") as f:
            f.write("char,deg,x,y\n" + "".join(f"{ch},{d},{x - x0},{y - y0}\n" for ch, d, x, y in sorted(layout)))
    if a.png:
        owner = {(b[2] + i, b[3] + j): LETTERS.index(b[0]) for b in boxes for j, r in enumerate(b[6])
                 for i in range(b[4]) if r >> (b[4] - 1 - i) & 1}
        write_png(a.png, owner, side)


if __name__ == "__main__":
    main()
