// Starts the Worker with an empty local database and talks to it over HTTP.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { gunzipSync } from "node:zlib";
import * as P from "../site/packing.js";

const here = new URL("..", import.meta.url).pathname;
const masks = P.makeMasks(JSON.parse(gunzipSync(readFileSync(here + "site/kit/masks_v1.json.gz"))));
const rows = P.parse(readFileSync(here + "site/kit/sample.csv", "utf8"), masks);
const shift = (ch, x) => P.encode(rows.map(p => (p.ch === ch ? { ...p, x: p.x + x } : p)), masks);

const base = "http://localhost:8798", db = mkdtempSync(join(tmpdir(), "packing-db-"));
const options = { cwd: here, env: { ...process.env, CI: "1" } };
let server;
const enter = (code, name, more) => fetch(base + "/api/entries", { method: "POST", body: JSON.stringify({ code, name, ...more }) })
  .then(async r => ({ status: r.status, ...(await r.json()) }));

before(async () => {
  execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", db], { ...options, stdio: "ignore" });
  server = spawn("npx", ["wrangler", "dev", "--port", "8798", "--persist-to", db], { ...options, stdio: "ignore", detached: true });
  for (let i = 0; i < 60; i++) {
    if (await fetch(base + "/api/ranking").then(r => r.ok, () => false)) return;
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error("The Worker did not start");
});
after(() => process.kill(-server.pid));

test("layouts", async () => {
  const code = P.encode(rows, masks);
  const verdict = await fetch(`${base}/api/layouts/${code}`).then(r => r.json());
  assert.deepEqual(verdict, { code, ...P.check(rows, masks) });
  const picture = await fetch(`${base}/api/layouts/${code}.png`);
  assert.equal(picture.headers.get("content-type"), "image/png");
  const png = Buffer.from(await picture.arrayBuffer());
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  const html = await fetch(`${base}/${code}`).then(r => r.text());
  assert.match(html, new RegExp(`og:image" content="${base}/api/layouts/${code}.png"`));
  for (const bad of ["AP1" + "_".repeat(117), code.slice(0, -5)]) {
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
  const { ranking, history } = await fetch(base + "/api/ranking").then(r => r.json());
  assert.deepEqual(ranking.map(r => [r.name, r.code, r.post]), [["Ann", a, null], ["Bob", b, "https://x.com/bob/status/5"]]);
  assert.deepEqual(history.map(r => r.code), [a]);                           // ties set no record
  let status;
  for (let i = 0; i < 12; i++) status = (await enter("x", "Ann")).status;
  assert.equal(status, 429);
});
