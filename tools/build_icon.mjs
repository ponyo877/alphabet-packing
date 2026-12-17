// Builds site/favicon.svg: A and Z, packed by the rules into the smallest square I could find for the two.
// usage: node tools/build_icon.mjs
import { readFileSync, writeFileSync } from "node:fs";
import * as P from "../site/packing.js";
import { MAT, PAPER } from "../site/picture.js";

const root = new URL("..", import.meta.url);
const shapes = P.makeShapes(JSON.parse(readFileSync(new URL("site/kit/shapes.json", root))));
const list = [
  { ch: "A", a: 33959, x: 1373, y: 3667 },
  { ch: "Z", a: 17920, x: 3713, y: 226 },
];
if (P.overlap(...list, shapes)) throw new Error("A and Z overlap");

const b = P.bounds(list, shapes), side = Math.max(b.w, b.h), k = 56 / side; // 4 around it, on 64
const path = p => shapes(p.ch, p.a).rings.map(ring => "M" + ring.map(([x, y]) =>
  [(x + p.x - b.x0 - b.w / 2) * k + 32, (y + p.y - b.y0 - b.h / 2) * k + 32].map(v => +v.toFixed(2)).join(" ")).join("L") + "z").join("");
writeFileSync(new URL("site/favicon.svg", root), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="9" fill="${MAT}"/>${
  list.map((p, i) => `<path fill="${PAPER[i + 1]}" d="${path(p)}"/>`).join("")}</svg>\n`);
console.log(`${(side / 100).toFixed(2)} px`);
