// npm test    (needs python3 for the comparison with check.py)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import * as P from "../site/packing.js";
import { binaryMasks } from "../worker/masks.js";

const here = new URL("..", import.meta.url).pathname;
const gz = readFileSync(here + "site/kit/masks_v1.json.gz");
const masks = P.makeMasks(JSON.parse(gunzipSync(gz)));
const sample = readFileSync(here + "site/kit/sample.csv", "utf8");

// small deterministic random numbers
let seed = 7;
const rand = n => (seed = (seed * 48271) % 2147483647) % n;

function python(arg) {
  try {
    const out = execFileSync("python3", [here + "site/kit/check.py", arg], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { valid: true, score: Number(out.match(/score: (\d+)/)[1]), fill: out.match(/fill : ([\d.]+)/)[1], code: out.match(/code : (\S+)/)[1] };
  } catch (e) {
    if (!/^INVALID/.test(e.stdout)) throw e;
    return { valid: false, shared: [...e.stdout.matchAll(/(\w) and (\w) share (\d+) px/g)].map(m => m.slice(1).join(" ")).sort() };
  }
}

test("mask file is the official one", () => {
  assert.equal(createHash("sha256").update(gz).digest("hex"), P.MASKS_SHA256);
  assert.equal([...P.LETTERS].reduce((n, c) => n + masks(c, 0).n, 0), P.N0);
  const least = [...P.LETTERS].reduce((n, c) => n + Math.min(...Array.from({ length: 360 }, (_, d) => masks(c, d).n)), 0);
  assert.equal(Math.ceil(Math.sqrt(least)), P.FLOOR);
});

test("codes survive a round trip and ignore position and order", () => {
  for (let k = 0; k < 200; k++) {
    const a = [...P.LETTERS].map(ch => ({ ch, deg: rand(360), x: rand(400), y: rand(400) }));
    const code = P.encode(a, masks);
    assert.match(code, /^AP1[\w-]{117}$/);
    assert.deepEqual(P.decode(code, masks), P.normalize(a, masks));
    const moved = a.map(p => ({ ...p, x: p.x - 999, y: p.y + 55 })).reverse();
    assert.equal(P.encode(moved, masks), code);
    assert.deepEqual(P.parse(P.toCSV(a, masks), masks), P.normalize(a, masks));
    assert.deepEqual(P.parse(`look https://example.com/#${code} wow`, masks), P.decode(code, masks));
  }
});

test("bad input is refused", () => {
  const code = P.encode(P.parse(sample, masks), masks);
  const row = (ch, rest) => sample.replace(new RegExp(`^${ch},.*$`, "m"), rest);
  for (const bad of ["", "hello", code.slice(0, -1), code + "A", "AP1" + "_".repeat(117),
    row("A", "A,360,0,0"), row("A", "A,1.5,0,0"), row("A", "a,0,0,0"), row("A", "A,0,0"), row("A", "A,0,0,100001")]) {
    assert.throws(() => P.parse(bad, masks), P.LayoutError, bad);
  }
  const r = P.check(P.parse(row("A", "B,0,300,300"), masks), masks);
  assert.deepEqual([r.valid, r.missing, r.repeated], [false, ["A"], ["B"]]);
});

test("same verdict and score as check.py", () => {
  const dir = mkdtempSync(join(tmpdir(), "packing-"));
  const base = P.parse(sample, masks);
  let valid = 0;
  for (let k = 0; k < 60; k++) {
    // turn and nudge a few letters of the sample, sometimes into each other
    const a = base.map(p => ({ ...p }));
    for (let m = rand(6); m > 0; m--) {
      const p = a[rand(26)];
      p.deg = rand(4) ? rand(8) : rand(360);
      p.x += rand(9) - 4;
      p.y += rand(9) - 4;
    }
    const mine = P.check(a, masks);
    const file = join(dir, "a.csv");
    writeFileSync(file, P.toCSV(a, masks));
    for (const input of [file, P.encode(a, masks)]) {
      const theirs = python(input);
      assert.equal(mine.valid, theirs.valid);
      if (mine.valid) assert.deepEqual([mine.score, mine.fill.toFixed(2), P.encode(a, masks)], [theirs.score, theirs.fill, theirs.code]);
      else assert.deepEqual(mine.overlaps.map(o => `${o.a} ${o.b} ${o.px}`).sort(), theirs.shared);
    }
    valid += mine.valid;
  }
  assert.ok(valid > 5 && valid < 55, `${valid} of 60 were valid`);
});

test("the Worker has the same shapes", () => {
  const raw = readFileSync(here + "worker/masks.bin");
  const packed = binaryMasks(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  for (const ch of P.LETTERS) {
    for (let deg = 0; deg < 360; deg++) {
      const { n, ...shape } = masks(ch, deg);
      assert.deepEqual(packed(ch, deg), shape);
    }
  }
});
