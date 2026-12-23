// Starts the Worker with an empty ranking and talks to it over HTTP.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import * as P from "../site/packing.js";

const here = new URL("..", import.meta.url).pathname;
const shapes = P.makeShapes(JSON.parse(readFileSync(here + "site/kit/shapes.json")));
const rows = P.parse(readFileSync(here + "site/kit/sample.csv", "utf8"), shapes);
const shift = (ch, x) => P.encode(rows.map(p => (p.ch === ch ? { ...p, x: p.x + x * 100 } : p)), shapes);

const base = "http://localhost:8798", state = mkdtempSync(join(tmpdir(), "packing-"));
let server;
const enter = (code, name, more) => fetch(base + "/api/entries", { method: "POST", body: JSON.stringify({ code, name, ...more }) })
  .then(async r => ({ status: r.status, ...(await r.json()) }));

before(async () => {
  server = spawn("npx", ["cf", "dev", "--port", "8798", "--strictPort"], {
    cwd: here, env: { ...process.env, CI: "1", STATE: state }, stdio: "ignore", detached: true,
  });
  for (let i = 0; i < 60; i++) {
    if (await fetch(base + "/api/ranking").then(r => r.ok, () => false)) return;
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error("The Worker did not start");
});
after(() => process.kill(-server.pid));

test("layouts", async () => {
  const code = P.encode(rows, shapes);
  const verdict = await fetch(`${base}/api/layouts/${code}`).then(r => r.json());
  assert.deepEqual(verdict, { code, ...P.check(rows, shapes) });
  const picture = await fetch(`${base}/api/layouts/${code}.png`);
  assert.equal(picture.headers.get("content-type"), "image/png");
  const png = Buffer.from(await picture.arrayBuffer());
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  const html = await fetch(`${base}/${code}`).then(r => r.text());
  assert.match(html, new RegExp(`og:image" content="${base}/api/layouts/${code}.png"`));
  for (const bad of ["AP1" + "_".repeat(208), code.slice(0, -5)]) {
    assert.match(await fetch(`${base}/${bad}`).then(r => r.text()), /og:title" content="Alphabet Packing"/);
    assert.equal((await fetch(`${base}/api/layouts/${bad}`)).ok, false);
  }
});

test("ranking", async () => {
  const a = shift("Z", 30), b = shift("Z", 20), c = shift("Z", 10);
  assert.equal((await enter(shift("B", -9), "Ann")).status, 400);            // overlap
  assert.equal((await enter(a, "   ")).status, 400);                         // no name
  assert.equal((await enter(a, "Ann", { post: "https://evil.example" })).status, 400);
  assert.deepEqual([(await enter(a, "Ann")).rank, (await enter(b, "Bob", { post: "https://twitter.com/bob/status/5?s=20" })).rank], [1, 2]);
  assert.equal((await enter(a, "Eve")).status, 409);                         // same layout
  const last = await enter(c, " ann ");                                      // same score as her first
  assert.deepEqual([last.status, last.rank], [201, null]);
  const { ranking, recent, history } = await fetch(base + "/api/ranking").then(r => r.json());
  assert.deepEqual(ranking.map(r => [r.name, r.code, r.post, r.entries]), [["Ann", a, null, 2], ["Bob", b, "https://x.com/bob/status/5", 1]]);
  assert.deepEqual(recent.map(r => [r.name, r.code, r.score]), [["ann", c, ranking[0].score], ["Bob", b, ranking[1].score], ["Ann", a, ranking[0].score]]); // every entry, newest first
  assert.ok(recent.every((r, i) => i === 0 || recent[i - 1].created_at >= r.created_at));
  assert.deepEqual(history.map(r => [r.code, r.until]), [[a, null]]);       // ties set no record; the record still stands

  // the front page shows the record, and changes with it
  const shown = () => fetch(base).then(r => r.text()).then(t => t.match(/og:image" content="([^"]+)"/)[1]);
  const picture = url => fetch(url).then(r => r.arrayBuffer()).then(b => Buffer.from(b).toString("base64"));
  const card = code => `${base}/api/layouts/${code}.png`;
  assert.equal(await shown(), card(a) + "?crown");
  const best = // where "Start over" begins, 242.16 px
    "AP1AAAAAABCAAARbgBCAAAfbwAAAAAuugBCAAA9HABCAABJ0QBCAAAAABMkAAAPTBNmAAAeixNmAAAi-RNmAAAvqxNmAAA-7hNmAAAAACaK" +
    "AAATeSaKAAAiuCZMAAAyoyaKAABBASZMAAAAADmuAAAOozlwAAAdFDmuAAAsXTmuAAA6xDmuAAAAAEzSAAAV1EzSAAAl90zSAAA2KkzS";
  assert.equal(await picture(card(best) + "?crown"), await picture(card(best))); // no crown before it is entered
  assert.equal((await enter(best, "Cat")).rank, 1);
  assert.equal(await shown(), card(best) + "?crown");
  for (const code of [a, best]) assert.notEqual(await picture(card(code) + "?crown"), await picture(card(code)));
  assert.equal(await picture(card(b) + "?crown"), await picture(card(b)));       // never a record

  let status;
  for (let i = 0; i < 12; i++) status = (await enter("x", "Ann")).status;
  assert.equal(status, 429);
});
