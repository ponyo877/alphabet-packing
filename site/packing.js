// Alphabet Packing: rules, layout codes and scoring.
// No DOM and no floating point in here, so every machine gives the same answer.

export const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const MASKS_SHA256 = "8405043e151944f5644ca91bbb1dab6641dde6cce5dd25c08722f3e2a346809d";
export const N0 = 23186;          // black pixels of A-Z at 0 degrees, the fill-rate numerator
export const FLOOR = 151;         // no layout can score below this
export const CODE_PREFIX = "AP1"; // Alphabet Packing, rules v1
export const CODE_SPAN = 512;     // left and top are stored in 9 bits each

const COORD_LIMIT = 100000;
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const CODE_RE = /(?<![A-Za-z0-9_-])AP1([A-Za-z0-9_-]{117})(?![A-Za-z0-9_-])/;

export class LayoutError extends Error {}

// ---- masks ----

export function makeMasks(json) {
  if (json.rules !== "Alphabet Packing v1.0") throw new Error("Wrong mask file");
  const cache = new Map();
  return (ch, deg) => {
    const key = ch + deg;
    let m = cache.get(key);
    if (!m) {
      const { ox, oy, w, h, n, bits } = json.glyphs[ch][deg];
      const bytes = atob(bits);
      const px = new Uint8Array(w * h);
      for (let k = 0; k < px.length; k++) px[k] = (bytes.charCodeAt(k >> 3) >> (7 - (k & 7))) & 1;
      m = { ox, oy, w, h, n, px };
      cache.set(key, m);
    }
    return m;
  };
}

// ---- layouts: arrays of {ch, deg, x, y}; x and y move the letter's origin, y points down ----

export function bounds(layout, masks) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of layout) {
    const m = masks(p.ch, p.deg);
    x0 = Math.min(x0, p.x + m.ox);
    y0 = Math.min(y0, p.y + m.oy);
    x1 = Math.max(x1, p.x + m.ox + m.w);
    y1 = Math.max(y1, p.y + m.oy + m.h);
  }
  return { x0, y0, w: x1 - x0, h: y1 - y0 };
}

// Sorted A-Z and moved so the bounding box starts at (0, 0).
export function normalize(layout, masks) {
  const b = bounds(layout, masks);
  return layout
    .map(p => ({ ch: p.ch, deg: p.deg, x: p.x - b.x0, y: p.y - b.y0 }))
    .sort((a, c) => (a.ch < c.ch ? -1 : 1));
}

// ---- layout code: "AP1" + 26 letters x 27 bits (angle, left, top; 9 bits each) in base64url ----

export function encode(layout, masks) {
  const bits = [];
  for (const p of normalize(layout, masks)) {
    const m = masks(p.ch, p.deg);
    const left = p.x + m.ox, top = p.y + m.oy;
    if (left >= CODE_SPAN || top >= CODE_SPAN) return null;
    for (const v of [p.deg, left, top]) for (let b = 8; b >= 0; b--) bits.push((v >> b) & 1);
  }
  let s = CODE_PREFIX;
  for (let i = 0; i < bits.length; i += 6) s += B64[parseInt(bits.slice(i, i + 6).join(""), 2)];
  return s;
}

export function decode(code, masks) {
  const bits = [...code.slice(CODE_PREFIX.length)].flatMap(c => {
    const v = B64.indexOf(c);
    return [32, 16, 8, 4, 2, 1].map(b => (v & b ? 1 : 0));
  });
  const num = at => parseInt(bits.slice(at, at + 9).join(""), 2);
  return [...LETTERS].map((ch, i) => {
    const deg = num(i * 27);
    if (deg > 359) throw new LayoutError(`${ch} is turned ${deg}°. Use 0 to 359.`);
    const m = masks(ch, deg);
    return { ch, deg, x: num(i * 27 + 9) - m.ox, y: num(i * 27 + 18) - m.oy };
  });
}

// ---- input: a code, a link or post that contains one, or the CSV used by check.py ----

export function parse(text, masks) {
  const code = text.match(CODE_RE);
  if (code) return decode(code[0], masks);
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith("#"));
  if (!lines.length || lines[0].replace(/\s/g, "").toLowerCase() !== "char,deg,x,y") {
    throw new LayoutError(/AP1/.test(text)
      ? "This code is damaged. A code is AP1 followed by 117 characters."
      : "No layout found. Paste a code, a link, or a CSV that starts with char,deg,x,y.");
  }
  return lines.slice(1).map(line => {
    const cells = line.split(",").map(s => s.trim());
    if (cells.length !== 4) throw new LayoutError(`"${line}" needs 4 values: char,deg,x,y.`);
    const [ch, ...rest] = cells;
    if (!rest.every(s => /^[+-]?\d+$/.test(s))) throw new LayoutError(`"${line}" must use whole numbers.`);
    const [deg, x, y] = rest.map(Number);
    if (ch.length !== 1 || !LETTERS.includes(ch)) throw new LayoutError(`"${ch}" is not a letter from A to Z.`);
    if (deg < 0 || deg > 359) throw new LayoutError(`${ch} is turned ${deg}°. Use 0 to 359.`);
    if (Math.abs(x) > COORD_LIMIT || Math.abs(y) > COORD_LIMIT) throw new LayoutError(`${ch} is too far away.`);
    return { ch, deg, x, y };
  });
}

export function toCSV(layout, masks) {
  return "char,deg,x,y\n" + normalize(layout, masks).map(p => `${p.ch},${p.deg},${p.x},${p.y}\n`).join("");
}

// ---- the check ----

export function overlapOf(a, b, masks) {
  const ma = masks(a.ch, a.deg), mb = masks(b.ch, b.deg);
  const ax = a.x + ma.ox, ay = a.y + ma.oy, bx = b.x + mb.ox, by = b.y + mb.oy;
  const x0 = Math.max(ax, bx), x1 = Math.min(ax + ma.w, bx + mb.w);
  const y0 = Math.max(ay, by), y1 = Math.min(ay + ma.h, by + mb.h);
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      n += ma.px[(y - ay) * ma.w + x - ax] & mb.px[(y - by) * mb.w + x - bx];
    }
  }
  return n;
}

export function check(layout, masks) {
  const seen = new Map();
  for (const p of layout) seen.set(p.ch, (seen.get(p.ch) ?? 0) + 1);
  const missing = [...LETTERS].filter(c => !seen.has(c));
  const repeated = [...seen].filter(([, n]) => n > 1).map(([c]) => c);
  const overlaps = [];
  for (let i = 0; i < layout.length; i++) {
    for (let j = i + 1; j < layout.length; j++) {
      const px = overlapOf(layout[i], layout[j], masks);
      if (px) overlaps.push({ a: layout[i].ch, b: layout[j].ch, px });
    }
  }
  overlaps.sort((p, q) => q.px - p.px);
  const { w, h } = layout.length ? bounds(layout, masks) : { w: 0, h: 0 };
  const score = Math.max(w, h);
  return {
    missing, repeated, overlaps, w, h, score,
    valid: !missing.length && !repeated.length && !overlaps.length,
    fill: score ? (N0 / (score * score)) * 100 : 0,
  };
}
