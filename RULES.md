# Rules, v1

Fit the letters A to Z into the smallest square.

1. Use each letter once.
2. Turn letters by whole degrees (0 to 359) and move them by whole pixels. No scaling, flipping or cutting.
3. Letters may touch, but two letters may not share a pixel.
4. The score is the side of the smallest upright square that holds every black pixel: the larger of the layout's width and height. Smaller is better. On a tie, the earlier entry is ahead.

That is all. The page and `check.py` apply these rules for you.

## The letters

The letters are Roboto Bold at 64 px. Each letter has one fixed set of black pixels per degree, 26 x 360 shapes in total, and [`masks_v1.json.gz`](site/kit/masks_v1.json.gz) lists them all. That file is the rule: do not draw the font yourself, because every renderer gives slightly different pixels.

| | |
| --- | --- |
| SHA-256 of `masks_v1.json.gz` | `8405043e151944f5644ca91bbb1dab6641dde6cce5dd25c08722f3e2a346809d` |
| SHA-256 of the JSON inside | `deee95844a69c6c14756dbfa3c8923486902e1f7370b418338a8ebd41d5eb76c` |
| Shape of letter `c` at `d` degrees | `glyphs[c][d]` = `{ox, oy, w, h, n, bits}` |
| Pixels | `bits` is base64 of `w * h` bits, row by row. Bit `(i, j)` is pixel `(ox + i, oy + j)`, with y pointing down. `n` counts the black ones |
| Turning | Counterclockwise about the letter's origin, the left end of its baseline |

Fill rate is for show only: 23,186 (the black pixels of A to Z at 0 degrees) divided by the area of the square. No layout can go below 151 px.

## Layout code

A layout is 120 characters: `AP1`, then 26 x 27 bits in base64url. For each letter from A to Z, the 27 bits are its angle, left and top, 9 bits each, most significant bit first. Left and top say where the letter's `w` x `h` box starts, counted from the top left corner of the layout. A layout has exactly one code, wherever it sits on the canvas.

CSV works too: a `char,deg,x,y` header, then one row per letter, where `x` and `y` move the letter's origin.
