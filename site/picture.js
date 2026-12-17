// What a layout looks like. Shared by the page and the Worker.
import { LETTERS, bounds } from "./packing.js";

export const MAT = "#126a54", CLASH = "#e0301e";
export const PAPER = ["#ffffff", "#ffd23f", "#ff93a8", "#8fd3ff", "#ff9d4d", "#c8b6ff", "#cdeb6b"];

// Calls each(row, from, to) for every run of cells whose middle lies inside the outline.
// A point (x, y) of the outline is at cell ((x + dx) * scale, (y + dy) * scale).
export function spans(rings, dx, dy, scale, height, each) {
  const rows = [];
  for (const ring of rings) {
    let [px, py] = ring.at(-1);
    for (const [qx, qy] of ring) {
      const x1 = (px + dx) * scale, y1 = (py + dy) * scale - .5, x2 = (qx + dx) * scale, y2 = (qy + dy) * scale - .5;
      [px, py] = [qx, qy];
      const slope = (x2 - x1) / (y2 - y1), end = Math.min(height, Math.ceil(Math.max(y1, y2)));
      for (let j = Math.max(0, Math.ceil(Math.min(y1, y2))); j < end; j++) (rows[j] ??= []).push(x1 + (j - y1) * slope);
    }
  }
  rows.forEach((xs, j) => {
    xs.sort((a, b) => a - b);
    for (let k = 0; k < xs.length; k += 2) each(j, Math.ceil(xs[k] - .5), Math.ceil(xs[k + 1] - .5));
  });
}

// Give neighbors different papers. The same layout always gets the same colors.
export function colorize(list, shapes) {
  const b = bounds(list, shapes), N = LETTERS.length, w = Math.ceil(b.w / 100), h = Math.ceil(b.h / 100);
  const grid = new Int8Array(w * h).fill(-1); // which letter owns each pixel
  for (const p of list) {
    const id = LETTERS.indexOf(p.ch);
    spans(shapes(p.ch, p.a).rings, p.x - b.x0, p.y - b.y0, .01, h, (j, from, to) => grid.fill(id, j * w + from, j * w + to));
  }
  const near = Array.from({ length: N }, () => new Int32Array(N));
  for (const [dx, dy] of [[1, 0], [0, 1], [2, 0], [0, 2], [2, 2], [-2, 2], [4, 0], [0, 4]]) {
    for (let y = 0; y + dy < h; y++) {
      for (let x = Math.max(0, -dx), end = w - Math.max(0, dx), k = y * w + x, step = dy * w + dx; x < end; x++, k++) {
        const a = grid[k], c = grid[k + step];
        if (a >= 0 && c >= 0 && a !== c) { near[a][c]++; near[c][a]++; }
      }
    }
  }
  const out = new Array(N).fill(-1), used = new Array(PAPER.length).fill(0);
  for (let k = 0; k < N; k++) {
    let best = -1, rank = -1;
    for (let i = 0; i < N; i++) {
      if (out[i] >= 0) continue;
      const taken = new Set(out.filter((c, j) => c >= 0 && near[i][j])).size;
      const r = taken * 1e6 + near[i].reduce((a, c) => a + c, 0);
      if (r > rank) { rank = r; best = i; }
    }
    const cost = PAPER.map((_, c) => out.reduce((a, o, j) => a + (o === c ? near[best][j] : 0), 0) * 100 + used[c]);
    out[best] = cost.indexOf(Math.min(...cost));
    used[out[best]]++;
  }
  return Object.fromEntries(out.map((c, i) => [LETTERS[i], c]));
}
