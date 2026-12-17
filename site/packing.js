// Alphabet Packing: rules, layout codes and scoring.
// Lengths are whole hundredths of a pixel and angles whole hundredths of a degree, so every sum below
// is an exact integer and every machine gives the same answer. No DOM in here.

export const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const SHAPES_SHA256 = "e34c8b7dff726a360dcdfd00ccb5c77a174e1235d0f8cc2cd1126dc3d6aa0e11";
export const AREA = 23121.9;      // square pixels that the 26 letters cover
export const CODE_PREFIX = "AP1"; // Alphabet Packing, rules v1

const TURN = 36000, SPAN = 65536, LIMIT = 10000000;
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const CODE_RE = /(?<![A-Za-z0-9_-])AP1([A-Za-z0-9_-]{208})(?![A-Za-z0-9_-])/;

export class LayoutError extends Error {}

// ---- letters ----

// shapes(ch, a) is letter ch turned by a, as {l, t, w, h, rings}: its box and its outline around the letter's origin.
export function makeShapes(json) {
  const cache = new Map();
  return (ch, a) => {
    const key = ch + a;
    let m = cache.get(key);
    if (!m) {
      const r = a / 100 * Math.PI / 180;
      const c = Math.floor(Math.cos(r) * 2 ** 20 + .5), s = Math.floor(Math.sin(r) * 2 ** 20 + .5);
      const rings = json[ch].map(ring => ring.map(([u, v]) => [
        Math.floor(100 * (c * u - s * v) / 2 ** 28 + .5),
        Math.floor(100 * (-s * u - c * v) / 2 ** 28 + .5),
      ]));
      let l = Infinity, t = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of rings.flat()) {
        l = Math.min(l, x); x1 = Math.max(x1, x);
        t = Math.min(t, y); y1 = Math.max(y1, y);
      }
      m = { l, t, w: x1 - l, h: y1 - t, rings };
      if (cache.size > 3000) cache.clear();
      cache.set(key, m);
    }
    return m;
  };
}

// ---- layouts: arrays of {ch, a, x, y}; x and y move the letter's origin, y points down ----

export function bounds(layout, shapes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of layout) {
    const m = shapes(p.ch, p.a);
    x0 = Math.min(x0, p.x + m.l);
    y0 = Math.min(y0, p.y + m.t);
    x1 = Math.max(x1, p.x + m.l + m.w);
    y1 = Math.max(y1, p.y + m.t + m.h);
  }
  return { x0, y0, w: x1 - x0, h: y1 - y0 };
}

// Sorted A-Z and moved so the bounding box starts at (0, 0).
export function normalize(layout, shapes) {
  const b = bounds(layout, shapes);
  return layout
    .map(p => ({ ch: p.ch, a: p.a, x: p.x - b.x0, y: p.y - b.y0 }))
    .sort((p, q) => (p.ch < q.ch ? -1 : 1));
}

// ---- layout code: "AP1", then 8 base64url characters per letter: angle, left and top, 16 bits each ----

export function encode(layout, shapes) {
  let s = CODE_PREFIX;
  for (const p of normalize(layout, shapes)) {
    const m = shapes(p.ch, p.a), left = p.x + m.l, top = p.y + m.t;
    if (left >= SPAN || top >= SPAN) return null;
    const high = p.a * 256 + (left >> 8), low = (left & 255) * 65536 + top;
    for (const v of [high, low]) for (const k of [18, 12, 6, 0]) s += B64[(v >> k) & 63];
  }
  return s;
}

export function decode(code, shapes) {
  return [...LETTERS].map((ch, i) => {
    const at = CODE_PREFIX.length + i * 8;
    const num = from => [...code.slice(from, from + 4)].reduce((n, c) => n * 64 + B64.indexOf(c), 0);
    const high = num(at), low = num(at + 4), a = high >> 8;
    if (a >= TURN) throw new LayoutError(`${ch} is turned ${a / 100}°. Use 0 to 359.99.`);
    const m = shapes(ch, a);
    return { ch, a, x: (high & 255) * 256 + (low >> 16) - m.l, y: (low & 65535) - m.t };
  });
}

// ---- input: a code, a link or post that contains one, or the CSV used by check.py ----

export function parse(text, shapes) {
  const code = text.match(CODE_RE);
  if (code) return decode(code[0], shapes);
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith("#"));
  if (!lines.length || lines[0].replace(/\s/g, "").toLowerCase() !== "char,deg,x,y") {
    throw new LayoutError(/AP1/.test(text)
      ? "This code is damaged. A code is AP1 followed by 208 characters."
      : "No layout found. Paste a code, a link, or a CSV that starts with char,deg,x,y.");
  }
  return lines.slice(1).map(line => {
    const cells = line.split(",").map(s => s.trim());
    if (cells.length !== 4) throw new LayoutError(`"${line}" needs 4 values: char,deg,x,y.`);
    const [ch, ...rest] = cells;
    if (!rest.every(s => /^[+-]?\d+(\.\d{1,2})?$/.test(s))) throw new LayoutError(`"${line}" must use numbers with at most 2 decimals.`);
    const [a, x, y] = rest.map(s => Math.round(Number(s) * 100) + 0);
    if (ch.length !== 1 || !LETTERS.includes(ch)) throw new LayoutError(`"${ch}" is not a letter from A to Z.`);
    if (a < 0 || a >= TURN) throw new LayoutError(`${ch} is turned ${a / 100}°. Use 0 to 359.99.`);
    if (Math.abs(x) > LIMIT || Math.abs(y) > LIMIT) throw new LayoutError(`${ch} is too far away.`);
    return { ch, a, x, y };
  });
}

export function toCSV(layout, shapes) {
  return "char,deg,x,y\n" + normalize(layout, shapes).map(p => `${p.ch},${[p.a, p.x, p.y].map(v => (v / 100).toFixed(2))}\n`).join("");
}

// ---- the check ----

// Which side of the line from a to b is p on? Positive, negative, or 0 for on the line.
const side = (ax, ay, bx, by, px, py) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);

// The edges of a placed letter as [x1, y1, x2, y2], doubled so that middles of edges stay whole.
function edges(p, m) {
  const out = [];
  for (const ring of m.rings) {
    let [x1, y1] = ring.at(-1);
    for (const [x2, y2] of ring) {
      out.push([2 * (p.x + x1), 2 * (p.y + y1), 2 * (p.x + x2), 2 * (p.y + y2)]);
      [x1, y1] = [x2, y2];
    }
  }
  return out;
}

// Is the point strictly inside the outline? On the outline is not inside.
function inside(x, y, outline) {
  let odd = false;
  for (const [x1, y1, x2, y2] of outline) {
    if (y < y1 && y < y2 || y > y1 && y > y2) continue;
    const s = side(x1, y1, x2, y2, x, y);
    if (s === 0 && x >= Math.min(x1, x2) && x <= Math.max(x1, x2)) return false;
    if (y1 > y !== y2 > y && s > 0 === y2 > y1) odd = !odd;
  }
  return odd;
}

// Do two letters overlap? Touching, along a point or a whole edge, is not an overlap.
export function overlap(p, q, shapes) {
  const m = shapes(p.ch, p.a), n = shapes(q.ch, q.a);
  const x0 = Math.max(p.x + m.l, q.x + n.l), x1 = Math.min(p.x + m.l + m.w, q.x + n.l + n.w);
  const y0 = Math.max(p.y + m.t, q.y + n.t), y1 = Math.min(p.y + m.t + m.h, q.y + n.t + n.h);
  if (x0 >= x1 || y0 >= y1) return false;
  const P = edges(p, m), Q = edges(q, n);
  const near = list => list.filter(([a, b, c, d]) =>
    Math.max(a, c) >= 2 * x0 && Math.min(a, c) <= 2 * x1 && Math.max(b, d) >= 2 * y0 && Math.min(b, d) <= 2 * y1);
  const E = near(P), F = near(Q), cutE = E.map(() => []), cutF = F.map(() => []);

  // 1. Two edges cross: overlap.
  for (let i = 0; i < E.length; i++) {
    const [ax, ay, bx, by] = E[i];
    for (let j = 0; j < F.length; j++) {
      const [cx, cy, dx, dy] = F[j];
      if (Math.max(ax, bx) < Math.min(cx, dx) || Math.max(cx, dx) < Math.min(ax, bx)
        || Math.max(ay, by) < Math.min(cy, dy) || Math.max(cy, dy) < Math.min(ay, by)) continue;
      const c = side(ax, ay, bx, by, cx, cy), d = side(ax, ay, bx, by, dx, dy);
      const a = side(cx, cy, dx, dy, ax, ay), b = side(cx, cy, dx, dy, bx, by);
      if ((c > 0 && d < 0 || c < 0 && d > 0) && (a > 0 && b < 0 || a < 0 && b > 0)) return true;
      if (c === 0) cutE[i].push([cx, cy]);
      if (d === 0) cutE[i].push([dx, dy]);
      if (a === 0) cutF[j].push([ax, ay]);
      if (b === 0) cutF[j].push([bx, by]);
    }
  }
  // 2. No edges cross, so cut them where they touch. Now each piece is fully inside the other letter, or fully not.
  const enters = (list, cuts, other) => list.some(([ax, ay, bx, by], i) => {
    const along = ([x, y]) => (x - ax) * (bx - ax) + (y - ay) * (by - ay), end = along([bx, by]);
    const stops = [[ax, ay], ...cuts[i].filter(c => along(c) > 0 && along(c) < end).sort((c, d) => along(c) - along(d)), [bx, by]];
    return stops.some(([x, y], k) => k > 0 && (x !== stops[k - 1][0] || y !== stops[k - 1][1])
      && inside((x + stops[k - 1][0]) / 2, (y + stops[k - 1][1]) / 2, other));
  });
  return enters(E, cutE, Q) || enters(F, cutF, P);
}

export function check(layout, shapes) {
  const seen = new Map();
  for (const p of layout) seen.set(p.ch, (seen.get(p.ch) ?? 0) + 1);
  const missing = [...LETTERS].filter(c => !seen.has(c));
  const repeated = [...seen].filter(([, n]) => n > 1).map(([c]) => c);
  const overlaps = [];
  layout.forEach((p, i) => layout.slice(i + 1).forEach(q => {
    if (overlap(p, q, shapes)) overlaps.push([p.ch, q.ch].sort().join(""));
  }));
  overlaps.sort();
  const b = layout.length ? bounds(layout, shapes) : { w: 0, h: 0 };
  const w = b.w / 100, h = b.h / 100, score = Math.max(w, h); // from here on in pixels
  return {
    missing, repeated, overlaps, w, h, score,
    valid: !missing.length && !repeated.length && !overlaps.length,
    fill: score ? AREA / (score * score) * 100 : 0,
  };
}
