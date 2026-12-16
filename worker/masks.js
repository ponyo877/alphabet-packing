// The letter shapes, read straight from masks.bin (see tools/build_worker_data.py).
import { LETTERS } from "../site/packing.js";

export function binaryMasks(buffer) {
  const view = new DataView(buffer), bytes = new Uint8Array(buffer), body = 26 * 360 * 8, cache = new Map();
  return (ch, deg) => {
    const k = LETTERS.indexOf(ch) * 360 + deg;
    let m = cache.get(k);
    if (!m) {
      const at = k * 8, w = view.getUint8(at + 2), h = view.getUint8(at + 3), from = body + view.getUint32(at + 4, true);
      const px = new Uint8Array(w * h);
      for (let i = 0; i < px.length; i++) px[i] = (bytes[from + (i >> 3)] >> (7 - (i & 7))) & 1;
      m = { ox: view.getInt8(at), oy: view.getInt8(at + 1), w, h, px };
      if (cache.size > 2000) cache.clear();
      cache.set(k, m);
    }
    return m;
  };
}
