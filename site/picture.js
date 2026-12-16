// What a layout looks like. Shared by the page and the Worker.
import { LETTERS, bounds } from "./packing.js";

export const MAT = "#126a54", SEAM = "#0b3d30", CLASH = "#e0301e";
export const PAPER = ["#ffffff", "#ffd23f", "#ff93a8", "#8fd3ff", "#ff9d4d", "#c8b6ff", "#cdeb6b"];

// Which letter owns each cell. -1 is empty, -2 is shared by two letters.
export function owners(list, masks, x0, y0, w, h) {
  const grid = new Int8Array(w * h).fill(-1);
  for (const p of list) {
    const m = masks(p.ch, p.deg), id = LETTERS.indexOf(p.ch);
    for (let j = 0; j < m.h; j++) {
      const y = p.y + m.oy + j - y0;
      if (y < 0 || y >= h) continue;
      for (let i = 0; i < m.w; i++) {
        const x = p.x + m.ox + i - x0;
        if (x < 0 || x >= w || !m.px[j * m.w + i]) continue;
        grid[y * w + x] = grid[y * w + x] === -1 ? id : -2;
      }
    }
  }
  return grid;
}

// Give neighbors different papers. The same layout always gets the same colors.
export function colorize(list, masks) {
  const b = bounds(list, masks), grid = owners(list, masks, b.x0, b.y0, b.w, b.h), N = LETTERS.length;
  const near = Array.from({ length: N }, () => new Int32Array(N));
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const a = grid[y * b.w + x];
      if (a < 0) continue;
      for (const [dx, dy] of [[1, 0], [0, 1], [2, 0], [0, 2], [2, 2], [-2, 2], [4, 0], [0, 4]]) {
        const c = x + dx >= 0 && x + dx < b.w && y + dy < b.h ? grid[(y + dy) * b.w + x + dx] : -1;
        if (c >= 0 && c !== a) { near[a][c]++; near[c][a]++; }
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
