// npm test    (needs python3 for the comparison with check.py)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as P from "../site/packing.js";

const here = new URL("..", import.meta.url).pathname;
const file = readFileSync(here + "site/kit/shapes.json"), outlines = JSON.parse(file);
const shapes = P.makeShapes(outlines);
const sample = readFileSync(here + "site/kit/sample.csv", "utf8");

// small deterministic random numbers
let seed = 7;
const rand = n => (seed = (seed * 48271) % 2147483647) % n;

function python(arg) {
  try {
    const out = execFileSync("python3", [here + "site/kit/check.py", arg], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { valid: true, score: Number(out.match(/score: ([\d.]+)/)[1]), fill: out.match(/fill : ([\d.]+)/)[1], code: out.match(/code : (\S+)/)[1] };
  } catch (e) {
    if (!/^INVALID/.test(e.stdout)) throw e;
    return { valid: false, overlaps: [...e.stdout.matchAll(/(\w) and (\w) overlap/g)].map(m => m[1] + m[2]) };
  }
}

test("the letters are the official ones", () => {
  assert.equal(createHash("sha256").update(file).digest("hex"), P.SHAPES_SHA256);
  let area = 0;
  for (const ring of Object.values(outlines).flat()) ring.forEach(([x, y], i) => { const [u, v] = ring.at(i - 1); area += u * y - v * x; });
  assert.equal((Math.abs(area) / 2 / 256 ** 2).toFixed(1), String(P.AREA));
});

test("codes survive a round trip and ignore position and order", () => {
  for (let k = 0; k < 200; k++) {
    const a = [...P.LETTERS].map(ch => ({ ch, a: rand(36000), x: rand(50000), y: rand(50000) }));
    const code = P.encode(a, shapes);
    assert.match(code, /^AP1[\w-]{208}$/);
    assert.deepEqual(P.decode(code, shapes), P.normalize(a, shapes));
    const moved = a.map(p => ({ ...p, x: p.x - 99999, y: p.y + 5501 })).reverse();
    assert.equal(P.encode(moved, shapes), code);
    assert.deepEqual(P.parse(P.toCSV(a, shapes), shapes), P.normalize(a, shapes));
    assert.deepEqual(P.parse(`look https://example.com/#${code} wow`, shapes), P.decode(code, shapes));
  }
});

test("bad input is refused", () => {
  const code = P.encode(P.parse(sample, shapes), shapes);
  const row = (ch, rest) => sample.replace(new RegExp(`^${ch},.*$`, "m"), rest);
  for (const bad of ["", "hello", code.slice(0, -1), code + "A", "AP1" + "_".repeat(208),
    row("A", "A,360,0,0"), row("A", "A,1.555,0,0"), row("A", "A,1e1,0,0"), row("A", "a,0,0,0"), row("A", "A,0,0"), row("A", "A,0,0,100000.01")]) {
    assert.throws(() => P.parse(bad, shapes), P.LayoutError, bad);
  }
  const r = P.check(P.parse(row("A", "B,0,300,300"), shapes), shapes);
  assert.deepEqual([r.valid, r.missing, r.repeated], [false, ["A"], ["B"]]);
});

test("overlaps", () => {
  const at = (ch, deg, x, y) => ({ ch, a: deg * 100, x: Math.round(x * 100), y: Math.round(y * 100) });
  const box = p => { const m = shapes(p.ch, p.a); return { left: p.x + m.l, right: p.x + m.l + m.w, top: p.y + m.t, bottom: p.y + m.t + m.h }; };
  const i = at("I", 0, 0, 0), side = { ...at("L", 0, 0, 0) };
  side.x += box(i).right - box(side).left;
  assert.equal(P.overlap(i, side, shapes), false, "a shared edge is touching");
  assert.equal(P.overlap(i, { ...side, x: side.x - 1 }, shapes), true, "0.01 px over it is an overlap");
  const lying = at("I", 90, 0, 0), b = box(lying);
  lying.x += 0 - Math.round((b.left + b.right) / 2) + 600; lying.y += -2300 - Math.round((b.top + b.bottom) / 2);
  assert.equal(P.overlap(i, lying, shapes), true, "bars that cross, with no corner inside the other");
  const o = box(at("O", 0, 0, 0)), dot = { ch: "I", a: 0, x: 0, y: 0 };
  const inO = { ...dot, x: Math.round((o.left + o.right) / 2) - shapes("I", 0).l - shapes("I", 0).w / 2 | 0, y: 0 };
  assert.equal(P.overlap(at("O", 0, 0, 0), inO, shapes), true, "the I is taller than the hole of the O");
  assert.equal(P.overlap({ ch: "T", a: 0, x: 5, y: 7 }, { ch: "L", a: 0, x: 5, y: 7 }, shapes), true, "on top of each other");
});

test("same verdict and score as check.py", () => {
  const dir = mkdtempSync(join(tmpdir(), "packing-")), path = join(dir, "a.csv");
  const base = P.parse(sample, shapes);
  let valid = 0;
  for (let k = 0; k < 120; k++) {
    // turn a few letters of the sample, then push them up to a neighbor: just touching, or 0.01 px too far
    let a = base.map(p => ({ ...p }));
    for (let m = rand(5); m >= 0; m--) {
      const p = a[rand(26)], rest = a.filter(q => q !== p), x = rand(3) - 1, y = x ? 0 : rand(2) * 2 - 1;
      const free = () => rest.every(q => !P.overlap(p, q, shapes));
      const was = p.a;
      p.a = rand(4) ? rand(800) : rand(36000);
      if (!free()) { p.a = was; continue; }
      let step = 4096;
      while (step >= 1) {
        p.x += x * step; p.y += y * step;
        if (!free()) { p.x -= x * step; p.y -= y * step; step >>= 1; } else if (Math.abs(p.x) + Math.abs(p.y) > 60000) break;
      }
      if (!rand(4)) { p.x += x; p.y += y; }
    }
    a = P.normalize(a, shapes);
    const mine = P.check(a, shapes);
    writeFileSync(path, P.toCSV(a, shapes));
    const code = P.encode(a, shapes);
    for (const input of code && k % 4 === 0 ? [path, code] : [path]) {
      const theirs = python(input);
      assert.equal(mine.valid, theirs.valid);
      if (mine.valid && code) assert.deepEqual([mine.score, mine.fill.toFixed(2), code], [theirs.score, theirs.fill, theirs.code]);
      if (!mine.valid) assert.deepEqual(mine.overlaps, theirs.overlaps);
    }
    valid += mine.valid;
  }
  assert.ok(valid > 20 && valid < 110, `${valid} of 120 were valid`);
});
