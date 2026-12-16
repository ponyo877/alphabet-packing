// Draws a layout as a 1200 x 630 PNG, the picture that link previews show.
import { LETTERS, bounds } from "../site/packing.js";
import { CLASH, MAT, PAPER, SEAM, colorize, owners } from "../site/picture.js";
import glyphs from "./glyphs.json";

const W = 1200, H = 630;
const COLORS = [MAT, "#2a7a65", "#4f9482", SEAM, CLASH, "#b9d6cd", ...PAPER]; // up to 16
const GRID = 1, GRID_50 = 2, CUT = 3, BAD = 4, SOFT = 5, WHITE = 6;

export async function card(layout, result, masks) {
  const img = new Uint8Array(W * H);
  const b = bounds(layout, masks), L = Math.max(b.w, b.h), s = Math.max(1, Math.floor(570 / L)), side = L * s;
  const X = Math.max(30, (H - side) >> 1), Y = (H - side) >> 1;
  const tx = X + side + 56, words = tx < 760, right = words ? tx - 24 : W;

  // grid lines every 10 px, stronger every 50
  const blank = new Uint8Array(W);
  for (let x = ((X % (10 * s)) + 10 * s) % (10 * s); x < right; x += 10 * s) blank[x] = (x - X) % (50 * s) ? GRID : GRID_50;
  for (let y = 0; y < H; y++) {
    const line = (y - Y) % (10 * s) === 0 ? ((y - Y) % (50 * s) ? GRID : GRID_50) : 0;
    if (line) img.fill(line, y * W, y * W + right); else img.set(blank, y * W);
  }

  // letters, one row of cells at a time, with a thin cut where two letters touch
  const grid = owners(layout, masks, b.x0, b.y0, L, L), paper = colorize(layout, masks);
  const ink = Uint8Array.from([...LETTERS, "*"], ch => (ch === "*" ? BAD : WHITE + paper[ch])); // "*" is id -2
  const row = new Uint8Array(W);
  for (let y = 0; y < Math.min(L, Math.ceil((H - Y) / s)); y++) {
    for (let t = 0; t < s; t++) {
      const at = (Y + y * s + t) * W;
      if (at < 0 || at >= W * H) continue;
      if (t === 0 || t === s - 1) {
        row.set(img.subarray(at, at + W));
        for (let x = 0, k = y * L; x < L && X + x * s < W; x++, k++) {
          const id = grid[k];
          if (id === -1) continue;
          const below = t === s - 1 && s > 1 && y + 1 < L ? grid[k + L] : -1, next = x + 1 < L ? grid[k + 1] : -1;
          const c = id >= 0 && below >= 0 && below !== id ? CUT : ink[id === -2 ? 26 : id], p = X + x * s;
          for (let u = 0; u < s; u++) row[p + u] = c;
          if (s > 1 && id >= 0 && next >= 0 && next !== id) row[p + s - 1] = CUT;
        }
        img.set(row, at);
      } else {
        // same cells as the line above; only the grid behind them can differ
        for (let x = X, end = Math.min(W, X + side); x < end; x++) if (row[x] >= CUT) img[at + x] = row[x];
      }
    }
  }

  const box = (x, y, w, h) => { for (let j = Math.max(0, y); j < Math.min(H, y + h); j++) img.fill(WHITE, j * W + x, j * W + Math.min(W, x + w)); };
  box(X - 3, Y - 3, side + 6, 3); box(X - 3, Y + side, side + 6, 3);
  box(X - 3, Y, 3, side); box(X + side, Y, 3, side);

  const write = (text, size, x, y, c) => {
    for (const ch of text) {
      const [advance, ox, oy, w, h, bits] = glyphs[size][ch], raw = atob(bits);
      for (let j = 0, k = 0; j < h; j++) {
        for (let i = 0, at = (y + oy + j) * W + x + ox; i < w; i++, k++) {
          if ((raw.charCodeAt(k >> 3) >> (7 - (k & 7))) & 1) img[at + i] = c;
        }
      }
      x += advance;
    }
    return x;
  };
  if (words) {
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
  for (let y = 0, i = 0, o = 0; y < H; y++) {
    o++; // filter byte
    for (let x = 0; x < W; x += 2, i += 2) raw[o++] = (img[i] << 4) | img[i + 1];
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
