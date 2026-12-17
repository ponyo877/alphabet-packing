# Rules, v1

Fit the letters A to Z into the smallest square.

1. Use each letter once.
2. Turn and move the letters freely, in steps of 0.01 degrees and 0.01 px. No scaling, flipping or cutting.
3. Letters may touch, but they may not overlap.
4. The score is the side of the smallest upright square that holds all letters: the larger of the layout's width and height, in px with two decimals. Smaller is better. On a tie, the earlier entry is ahead.

Every layout in the ranking is public, and you may start from any of them.

That is all. The page and `check.py` apply these rules for you. The rest of this file is for people who write their own tools.

## The letters

The letters are the outlines of Roboto Bold at 64 px. [`shapes.json`](site/kit/shapes.json) holds them as polygons, with curves already cut into straight pieces. That file is the rule: do not read the outlines from a font yourself.

- `shapes[letter]` is a list of rings. The first ring is the outside and the others are holes.
- A point `[u, v]` is in 1/256 px, with v pointing up. The origin is the left end of the letter's baseline.
- SHA-256 of the file: `e34c8b7dff726a360dcdfd00ccb5c77a174e1235d0f8cc2cd1126dc3d6aa0e11`

The letters cover 23,121.9 square px, so no layout can go below 152 px. The fill rate is that area divided by the area of the square. It is for show only.

## Why everyone gets the same answer

Everything is a whole number, in hundredths. For a letter turned counterclockwise by `a` hundredths of a degree:

```
c = floor(2^20 * cos(a) + 1/2)        s = floor(2^20 * sin(a) + 1/2)
X = floor((100 * ( c*u - s*v) + 2^27) / 2^28)
Y = floor((100 * (-s*u - c*v) + 2^27) / 2^28)
```

`X` and `Y` are in 0.01 px from the letter's origin, with Y pointing down. Moving a letter adds whole numbers to them. Ordinary double precision gives the right `c` and `s` for all 36,000 angles.

Two letters overlap when some area belongs to the inside of both polygons. With whole-number corners this can be decided exactly, without any tolerance: see `overlap` in [`check.py`](site/kit/check.py). Sharing a point or an edge is touching.

## Layout code

A layout is 211 characters: `AP1`, then 8 characters of base64url for each letter from A to Z. They hold three 16-bit numbers, highest bit first: the angle, then the left and top of the letter's box, all in hundredths. Left and top count from the top left corner of the layout, so a layout has exactly one code, wherever it sits.

CSV works too: a `char,deg,x,y` header, then one row per letter with at most two decimals, where `x` and `y` move the letter's origin.
