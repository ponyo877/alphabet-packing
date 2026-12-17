// Draws a layout as a 1200 x 630 PNG, the picture that link previews show: the square and its side. A record wears a crown.
// Drawing takes 20 to 200 ms of CPU. The free plan gives a Worker 10 ms and a Durable Object 30 s, so it happens in one.
import { DurableObject } from "cloudflare:workers";
import { bounds, check, decode, makeShapes } from "../site/packing.js";
import { CLASH, MAT, PAPER, colorize, spans } from "../site/picture.js";
import outlines from "../site/kit/shapes.json";
import text from "./text.json";

const shapes = makeShapes(outlines);

const W = 1200, H = 630, SIDE = 570, EDGE = 30, LEFT = W - EDGE - SIDE; // the square, and the space around it
const INKS = [...PAPER, CLASH, "#b9d6cd"], WHITE = 1, GOLD = 2, BAD = 8, SOFT = 9; // ink 0 is the bare mat
const GRID = 4, GRID_50 = 5;

// Palette: 0 is the mat, 4 and 5 are grid lines, then 4 strengths of every ink over the mat.
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const PALETTE = new Uint8Array(256 * 3);
for (let i = 0; i < 8; i++) PALETTE.set(rgb({ [GRID]: "#2a7a65", [GRID_50]: "#4f9482" }[i] ?? MAT), i * 3);
INKS.forEach((ink, i) => {
  for (let n = 1; n <= 4; n++) PALETTE.set(rgb(ink).map((v, k) => Math.round(v * n / 4 + rgb(MAT)[k] * (1 - n / 4))), (8 + i * 4 + n - 1) * 3);
});

// Five points and a band, tilted, with the middle of its foot at 0, 0.
const CROWN = [
  [[-62, -26], [62, -26], [74, -98], [35, -66], [0, -122], [-35, -66], [-74, -98]], [[-62, -18], [62, -18], [62, 0], [-62, 0]],
  ...[[-74, -100], [0, -126], [74, -100]].map(([x, y]) => Array.from({ length: 24 }, (_, k) => [x + 10 * Math.cos(k * Math.PI / 12), y + 10 * Math.sin(k * Math.PI / 12)])),
].map(ring => ring.map(([x, y]) => [x * Math.cos(.16) + y * Math.sin(.16), y * Math.cos(.16) - x * Math.sin(.16)]));

export class Card extends DurableObject {
  draw(code, crown) {
    const layout = decode(code, shapes);
    return card(layout, check(layout, shapes), crown);
  }
}

async function card(layout, result, crown) {
  // inks at twice the size, so that edges come out smooth
  const big = new Uint8Array(4 * W * H), row = 2 * W;
  const paint = (rings, dx, dy, scale, ink, left = 0) => spans(rings, dx, dy, scale * 2, 2 * H, (j, from, to) => {
    from = Math.max(0, from + left * 2); to = Math.min(row, to + left * 2);
    if (from < to) big.fill(ink, j * row + from, j * row + to);
  });

  const b = bounds(layout, shapes), scale = SIDE / Math.max(b.w, b.h), paper = colorize(layout, shapes);
  const at = p => [shapes(p.ch, p.a).rings, p.x - b.x0 + LEFT / scale, p.y - b.y0 + EDGE / scale, scale];
  for (const p of layout) paint(...at(p), 1 + paper[p.ch]);
  for (const pair of result.overlaps) {
    const [p, q] = [...pair].map(ch => layout.find(l => l.ch === ch)), mine = new Set();
    spans(...at(p).with(3, scale * 2), 2 * H, (j, from, to) => { for (let i = from; i < to; i++) mine.add(j * row + i); });
    spans(...at(q).with(3, scale * 2), 2 * H, (j, from, to) => { for (let i = from; i < to; i++) if (mine.has(j * row + i)) big[j * row + i] = BAD; });
  }
  const write = (words, size, x, y, ink) => {
    const k = size / 64 / 256;
    for (const ch of words) {
      const [advance, rings] = text[ch];
      paint(rings, 0, y / k, k, ink, x);
      x += Math.round(advance * k);
    }
    return x;
  };
  // the logo and the number, in the middle of the space on the left; link previews often cover the lowest 80 px
  const left = 44, width = 440, k = width / text.logo.width, tall = text.logo.height * k;
  const words = result.score.toFixed(2), wide = [...words].reduce((sum, ch) => sum + text[ch][0], 0) / 64 / 256;
  const size = Math.min(155, (width + 12) / wide), cap = size * .711, ink = result.valid ? WHITE : SOFT;
  const gap = crown ? 182 : 90, top = Math.round((H - 14 - tall - gap - cap - 62) / 2), y = Math.round(top + tall + gap + cap);
  for (const rings of text.logo.letters) paint(rings, 0, top / k, k, WHITE, left);
  const x = Math.round(left - 6 + (width + 12 - size * wide) / 2), end = write(words, size, x, y, ink);
  write("px", 56, end - 62, y + 50, ink);
  if (!result.valid) paint([[[x - 4, y - size * .42], [end + 4, y - size * .42], [end + 4, y - size * .28], [x - 4, y - size * .28]]], 0, 0, 1, BAD);
  if (crown) for (const ring of CROWN) paint([ring], x + 100, y - cap - 7, 1, GOLD);

  // the mat, with a line every 10 px, stronger every 50
  const img = new Uint8Array(W * H), blank = new Uint8Array(W), step = 1000 * scale;
  const lines = (from, length) => {
    const out = [];
    for (let k = Math.ceil(-from / step); from + k * step < length; k++) out.push([Math.round(from + k * step), k % 5 ? GRID : GRID_50]);
    return out;
  };
  for (const [x, tone] of lines(LEFT, W)) blank[x] = tone;
  for (let y = 0; y < H; y++) img.set(blank, y * W);
  for (const [y, tone] of lines(EDGE, H)) img.fill(tone, y * W, y * W + W);

  const pairs = new Uint16Array(big.buffer); // two inks side by side
  for (let y = 0, o = 0, up = 0; y < H; y++, up += W) {
    for (let x = 0; x < W; x++, o++, up++) {
      const top = pairs[up], low = pairs[up + W], a = top & 255, c = top >> 8;
      if (top === low && a === c) { if (a) img[o] = 7 + a * 4; continue; }
      const d = low & 255, e = low >> 8;
      // the ink that covers most of this pixel; a pixel shared by two letters gets darker, which draws the line between them
      let ink = 0, most = 0;
      for (const v of [a, c, d, e]) {
        const n = v ? (v === a) + (v === c) + (v === d) + (v === e) : 0;
        if (n > most) { ink = v; most = n; }
      }
      img[o] = 3 + ink * 4 + most;
    }
  }

  const box = (x, y, w, h) => { for (let j = y; j < y + h; j++) img.fill(7 + WHITE * 4, j * W + x, j * W + x + w); };
  const low = EDGE + SIDE, rim = 4;
  box(LEFT - rim, EDGE - rim, SIDE + 2 * rim, rim); box(LEFT - rim, low, SIDE + 2 * rim, rim);
  box(LEFT - rim, EDGE, rim, SIDE); box(LEFT + SIDE, EDGE, rim, SIDE);
  // the measure along its side
  const mx = LEFT - 46;
  box(mx - 18, EDGE - rim, 40, rim); box(mx - 18, low, 40, rim); box(mx, EDGE, rim, SIDE);
  for (let k = 0; k < 20; k++) { const half = Math.ceil(k * .55); box(mx + 2 - half, EDGE + k, 2 * half, 1); box(mx + 2 - half, low - 1 - k, 2 * half, 1); }
  return png(img);
}

async function png(img) {
  // Every row starts with a filter byte. 2 stores the difference from the row above, which is mostly zeros.
  const raw = new Uint8Array((W + 1) * H);
  raw.set(img.subarray(0, W), 1);
  for (let y = 1, i = W, o = W + 1; y < H; y++) {
    raw[o++] = 2;
    for (let x = 0; x < W; x++, i++) raw[o++] = img[i] - img[i - W];
  }
  const packed = new Uint8Array(await new Response(
    new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const head = new Uint8Array(13), v = new DataView(head.buffer);
  v.setUint32(0, W); v.setUint32(4, H); head.set([8, 3, 0, 0, 0], 8);
  return new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    chunk("IHDR", head), chunk("PLTE", PALETTE), chunk("IDAT", packed), chunk("IEND", new Uint8Array())]).arrayBuffer();
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

function chunk(kind, body) {
  const out = new Uint8Array(body.length + 12), v = new DataView(out.buffer);
  v.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = kind.charCodeAt(i);
  out.set(body, 8);
  let c = 0xffffffff;
  for (let i = 4; i < body.length + 8; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
  v.setUint32(body.length + 8, (c ^ 0xffffffff) >>> 0);
  return out;
}
