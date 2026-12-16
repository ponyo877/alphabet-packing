// Draws a layout as a 1200 x 630 PNG, the picture that link previews show.
import { LETTERS, bounds } from "../site/packing.js";
import { CLASH, MAT, PAPER, SEAM, colorize, owners } from "../site/picture.js";
import glyphs from "./glyphs.json";

const W = 1200, H = 630;
const COLORS = [MAT, "#2a7a65", "#4f9482", SEAM, CLASH, "#b9d6cd", ...PAPER]; // up to 16
const GRID = 1, GRID_50 = 2, CUT = 3, BAD = 4, SOFT = 5, WHITE = 6;

export async function card(layout, result, masks) {
  const img = new Uint8Array(W * H);
  const box = (x, y, w, h, c) => {
    const x0 = Math.max(0, x), x1 = Math.min(W, x + w);
    for (let j = Math.max(0, y); j < Math.min(H, y + h); j++) if (x1 > x0) img.fill(c, j * W + x0, j * W + x1);
  };

  const b = bounds(layout, masks), L = Math.max(b.w, b.h), s = Math.max(1, Math.floor(570 / L)), side = L * s;
  const X = Math.max(30, (H - side) >> 1), Y = (H - side) >> 1;
  for (let k = -200; k < 600; k += 10) {
    const c = k % 50 ? GRID : GRID_50;
    if (k % 50) { box(X + k * s, 0, 1, H, c); box(0, Y + k * s, W, 1, c); }
  }
  for (let k = -200; k < 600; k += 50) { box(X + k * s, 0, 1, H, GRID_50); box(0, Y + k * s, W, 1, GRID_50); }

  const grid = owners(layout, masks, b.x0, b.y0, L, L), paper = colorize(layout, masks);
  const colorOf = id => (id === -2 ? BAD : WHITE + paper[LETTERS[id]]);
  for (let y = 0; y < L; y++) {
    for (let x = 0; x < L; x++) {
      const id = grid[y * L + x];
      if (id === -1) continue;
      box(X + x * s, Y + y * s, s, s, colorOf(id));
      if (s > 1 && id >= 0) {
        const r = x + 1 < L ? grid[y * L + x + 1] : -1, d = y + 1 < L ? grid[(y + 1) * L + x] : -1;
        if (r >= 0 && r !== id) box(X + x * s + s - 1, Y + y * s, 1, s, CUT);
        if (d >= 0 && d !== id) box(X + x * s, Y + y * s + s - 1, s, 1, CUT);
      }
    }
  }
  box(X - 3, Y - 3, side + 6, 3, WHITE); box(X - 3, Y + side, side + 6, 3, WHITE);
  box(X - 3, Y, 3, side, WHITE); box(X + side, Y, 3, side, WHITE);

  const write = (text, size, x, y, c) => {
    for (const ch of text) {
      const [advance, ox, oy, w, h, bits] = glyphs[size][ch], raw = atob(bits);
      for (let k = 0; k < w * h; k++) {
        if ((raw.charCodeAt(k >> 3) >> (7 - (k & 7))) & 1) box(x + ox + (k % w), y + oy + Math.floor(k / w), 1, 1, c);
      }
      x += advance;
    }
    return x;
  };
  const tx = X + side + 56;
  if (tx < 760) {
    box(tx - 24, 0, W, H, 0);
    write("Alphabet Packing", 44, tx, 74, WHITE);
    const end = write(String(result.score), 176, tx - 8, 360, WHITE);
    write("px", 88, end + 14, 360, WHITE);
    write(result.valid ? `${result.fill.toFixed(2)}% full` : "Not valid yet", 44, tx, 436, WHITE);
    write("Can you go smaller?", 44, tx, 586, SOFT);
  }
  return png(img);
}

async function png(img) {
  const stride = W / 2 + 1, raw = new Uint8Array(stride * H); // 4 bits per pixel
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x += 2) raw[y * stride + 1 + x / 2] = (img[y * W + x] << 4) | img[y * W + x + 1];
  }
  const packed = new Uint8Array(await new Response(
    new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const head = new Uint8Array(13), v = new DataView(head.buffer);
  v.setUint32(0, W); v.setUint32(4, H); head.set([4, 3, 0, 0, 0], 8);
  const palette = new Uint8Array(COLORS.flatMap(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))));
  return new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    chunk("IHDR", head), chunk("PLTE", palette), chunk("IDAT", packed), chunk("IEND", new Uint8Array())]);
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
