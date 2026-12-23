import * as P from "./packing.js";
import { CLASH, MAT, PAPER, colorize } from "./picture.js";

// Positions and angles are hundredths, as in packing.js.
const MARGIN = 1400; // mat around the square

const $ = id => document.getElementById(id);
const canvas = $("board");
const ctx = canvas.getContext("2d");
const still = matchMedia("(prefers-reduced-motion: reduce)");

let shapes;
let api = false, ranking = [], past = [], recent = [];   // filled by the server; without one, the page still checks layouts
let layout = [], colors = {}, result = null, code = null;
let view = { x: 0, y: 0, size: 20000 };
let picked = null, drag = null, undo = [], playing = 0;

// ---- drawing ----

const size = score => `${score.toFixed(2)} px`;

function frame(list, margin = MARGIN) {
  const b = P.bounds(list, shapes), L = Math.max(b.w, b.h);
  return { x: b.x0 - margin, y: b.y0 - margin, size: L + 2 * margin };
}

// The outline of a placed letter in canvas pixels.
function path(p, v, s) {
  const out = new Path2D(), dx = p.x - v.x, dy = p.y - v.y;
  for (const ring of shapes(p.ch, p.a).rings) {
    ring.forEach(([x, y], i) => out[i ? "lineTo" : "moveTo"]((x + dx) * s, (y + dy) * s));
    out.closePath();
  }
  return out;
}

function draw(g, px, list, v, { square = true, picked: on = null, clash = [], valid = true } = {}) {
  const s = px / v.size, at = k => Math.round(k * s), thin = Math.max(1, Math.round(px / 900));
  g.fillStyle = MAT;
  g.fillRect(0, 0, px, px);
  const b = P.bounds(list, shapes), L = Math.max(b.w, b.h), ox = b.x0 - v.x, oy = b.y0 - v.y;

  if (square) {
    // a line every 10 px, stronger every 50
    for (let k = -Math.ceil(Math.max(ox, oy) / 1000); k * 1000 < v.size; k++) {
      g.fillStyle = k % 5 ? "rgba(255,255,255,.10)" : "rgba(255,255,255,.26)";
      g.fillRect(at(ox + k * 1000), 0, thin, px);
      g.fillRect(0, at(oy + k * 1000), px, thin);
    }
  }

  const paths = new Map(list.map(p => [p.ch, path(p, v, s)]));
  for (const [ch, line] of paths) {
    g.fillStyle = PAPER[colors[ch] ?? 0];
    g.fill(line, "evenodd");
  }
  g.fillStyle = CLASH;
  for (const [p, q] of clash) {
    g.save();
    g.clip(paths.get(p), "evenodd");
    g.fill(paths.get(q), "evenodd");
    g.restore();
  }

  if (square) {
    const w = thin * 2;
    g.strokeStyle = "#fff";
    g.lineWidth = w;
    g.strokeRect(at(ox) - w / 2, at(oy) - w / 2, at(ox + L) - at(ox) + w, at(oy + L) - at(oy) + w);
    const em = Math.round(MARGIN * .5 * s), words = size(L / 100), mid = at(ox + L / 2), low = at(oy + L + MARGIN / 2);
    g.fillStyle = valid ? "#fff" : "#b9d6cd";
    g.font = `700 ${em}px Roboto, Arial, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(words, mid, low);
    if (!valid) { // no screenshot of a layout that breaks the rules should look like a result
      const wide = g.measureText(words).width + em * .4;
      g.fillStyle = CLASH;
      g.fillRect(mid - wide / 2, low - em * .11, wide, em * .16);
    }
  }
  if (paths.has(on)) {
    g.strokeStyle = "#0e2a22";
    g.lineWidth = thin * 3;
    g.lineJoin = "round";
    g.stroke(paths.get(on));
  }
  return paths;
}

let paths = new Map(); // what is on the board, for finding the letter under the pointer
function paint() {
  const px = Math.round(canvas.clientWidth * devicePixelRatio);
  if (!px || !layout.length) return;
  if (canvas.width !== px) canvas.width = canvas.height = px;
  paths = draw(ctx, px, layout, view, { picked, clash: result.overlaps, valid: result.valid });
}

// ---- state ----

function set(next, { keepView = false, remember = true, fresh = false, animate = false } = {}) {
  if (remember && layout.length) undo.push(layout);
  layout = next;
  result = P.check(layout, shapes);
  code = result.missing.length || result.repeated.length ? null : P.encode(layout, shapes);
  if (fresh) { colors = colorize(layout, shapes); picked = null; }
  if (!keepView) view = frame(layout);
  if (code) {
    $("code").value = code;
    clearTimeout(set.address); // browsers limit how often the address may change
    set.address = setTimeout(() => { if (code) history.replaceState(null, "", url()); }, 250);
  }
  $("problem").textContent = "";
  report();
  if (animate && !still.matches) assemble(); else paint();
}

function report() {
  const { score, missing, repeated, overlaps, valid, fill } = result;
  $("score").textContent = size(score);
  $("score").parentElement.classList.toggle("off", !valid);
  const best = ranking[0], mine = ranking.find(r => r.code === code);
  const gap = best ? score - best.score : 0;
  $("standing").textContent = !valid ? "Not valid yet" : `${fill.toFixed(2)}% full. ` + (
    mine ? (mine === best ? `The record, by ${mine.name}.` : `Number ${ranking.indexOf(mine) + 1}, by ${mine.name}.`)
      : !api ? "" : !best || gap < 0 ? "New record!" : gap ? `${size(gap)} from the record.` : "Same size as the record.");

  const rule = (id, ok, why) => {
    $(id).className = ok ? "ok" : "no";
    $(id).querySelector("span").textContent = ok ? "" : why;
  };
  rule("r-set", !missing.length && !repeated.length,
    [missing.length && `Missing: ${missing.join(" ")}`, repeated.length && `Repeated: ${repeated.join(" ")}`].filter(Boolean).join(". "));
  rule("r-move", true);
  rule("r-overlap", !overlaps.length,
    overlaps.slice(0, 6).map(([p, q]) => `${p} and ${q}`).join(", ") + (overlaps.length > 6 ? `, and ${overlaps.length - 6} more` : ""));

  const ready = valid && code;
  for (const id of ["post", "link", "image"]) $(id).disabled = !ready;
  $("csv").disabled = !layout.length;
  $("said").textContent = valid && !code ? "Bring the letters within 655 px to share this." : "";
  $("undo").disabled = !undo.length;
  $("enter").hidden = !api;
  $("enter").disabled = !ready || !!mine;
  const p = layout.find(q => q.ch === picked);
  $("picked").hidden = !p;
  $("hint").hidden = !!p;
  if (p) $("pickedName").textContent = `${p.ch}  ${p.a / 100}°`;
}

// The letters start in rows and fly into place.
function assemble() {
  const start = rowsLayout(), from = new Map(start.map(p => [p.ch, p]));
  const a = P.bounds(start, shapes), b = P.bounds(layout, shapes);
  const mid = (p, a) => { const m = shapes(p.ch, a); return [m.l + m.w / 2, m.t + m.h / 2]; };
  const id = ++playing, t0 = performance.now(), k = (b.w + 2 * MARGIN) / a.w;
  const step = now => {
    if (id !== playing) return;
    const t = Math.min(1, (now - t0) / 1100);
    if (t === 1) return paint();
    const list = layout.map((p, i) => {
      const u = Math.min(1, Math.max(0, t * 1.5 - i * .5 / 26)), e = 1 - (1 - u) ** 3;
      const q = from.get(p.ch), by = ((p.a + 18000) % 36000) - 18000, turned = (Math.round(by * e) + 36000) % 36000;
      const [qx, qy] = mid(q, 0), [px, py] = mid(p, p.a), [mx, my] = mid(p, turned);
      const sx = view.x + (q.x + qx - a.x0) * k, sy = view.y + view.size * .12 + (q.y + qy - a.y0) * k;
      return { ch: p.ch, a: turned, x: sx + (p.x + px - sx) * e - mx, y: sy + (p.y + py - sy) * e - my };
    });
    const px = canvas.width = canvas.height = Math.round(canvas.clientWidth * devicePixelRatio);
    draw(ctx, px, list, view, { square: false });
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function rowsLayout() {
  let x = 0, y = 0;
  return [...P.LETTERS].map(ch => {
    const m = shapes(ch, 0);
    if (x + m.w > 22600) { x = 0; y += 4900; }
    const p = { ch, a: 0, x: x - m.l, y };
    x += m.w + 200;
    return p;
  });
}

function load(text) {
  try {
    const next = P.parse(text, shapes), b = P.bounds(next, shapes);
    if (Math.max(b.w, b.h) > 200000) throw new P.LayoutError("The letters are too far apart to draw. Bring them within 2000 px.");
    set(next, { fresh: true, animate: true });
    return true;
  } catch (e) {
    if (!(e instanceof P.LayoutError)) throw e;
    $("problem").textContent = e.message;
    if (layout.length) {
      $("standing").textContent = "That layout cannot be read. The board shows the last one.";
      $("score").parentElement.classList.add("off");
      for (const id of ["post", "enter", "link", "image", "csv"]) $(id).disabled = true;
    }
    return false;
  }
}

// ---- moving letters by hand ----

const place = (ch, change) => layout.map(p => (p.ch === ch ? { ...p, ...change(p) } : p));

function turn(ch, by, remember = true) {
  set(place(ch, p => {
    // turn about the middle of the letter, not about its origin
    const a = (p.a + by + 36000) % 36000, from = shapes(ch, p.a), to = shapes(ch, a);
    const c = turn.center?.ch === ch && turn.center.x === p.x && turn.center.y === p.y ? turn.center
      : { cx: p.x + from.l + from.w / 2, cy: p.y + from.t + from.h / 2 };
    const x = Math.round(c.cx - to.l - to.w / 2), y = Math.round(c.cy - to.t - to.h / 2);
    turn.center = { ch, x, y, cx: c.cx, cy: c.cy };
    return { a, x, y };
  }), { keepView: true, remember });
}

// Holding a turn button, or Q or E, turns the letter one step and then slowly keeps turning it.
let spin = null;
function startTurn(ch, way, fine) {
  stopTurn();
  if (!ch) return;
  const me = spin = {}, speed = fine ? 200 : 2000; // hundredths of a degree per second
  turn(ch, way * (fine ? 10 : 100));
  me.wait = setTimeout(() => {
    let last = performance.now(), owed = 0;
    requestAnimationFrame(function step(now) {
      if (spin !== me || picked !== ch) return;
      owed += Math.min(100, Math.max(0, now - last)) * speed / 1000;
      last = now;
      const by = Math.floor(owed / 10) * 10;
      owed -= by;
      if (by) turn(ch, way * by, false); // the whole hold is one step for Undo
      requestAnimationFrame(step);
    });
  }, 300);
}
function stopTurn() {
  clearTimeout(spin?.wait);
  spin = null;
}

// Is the letter clear of all others after moving by (x, y)?
function clear(ch, x, y) {
  const p = layout.find(q => q.ch === ch), moved = { ...p, x: p.x + Math.round(x), y: p.y + Math.round(y) };
  return layout.every(q => q.ch === ch || !P.overlap(moved, q, shapes));
}

// The last free step between two distances, when the near end is free and the far end is not (or the other way round).
function touch(free, good, bad) {
  while (Math.abs(good - bad) > 1) {
    const k = Math.round((good + bad) / 2);
    if (free(k)) good = k; else bad = k;
  }
  return good;
}

// A letter dropped on others slides out, the shortest way, until it just touches them.
const WAYS = Array.from({ length: 32 }, (_, k) => [Math.cos(k * Math.PI / 16), Math.sin(k * Math.PI / 16)]);
function settle(ch) {
  let way = clear(ch, 0, 0) ? [0, 0] : null, far = 0;
  while (!way && far < 900) {
    far += 50;
    way = WAYS.find(([x, y]) => clear(ch, x * far, y * far));
  }
  const [x, y] = way ?? [0, 0], k = way && far ? touch(d => clear(ch, x * d, y * d), far, far - 50) : 0;
  set(place(ch, p => ({ x: p.x + Math.round(x * k), y: p.y + Math.round(y * k) })), { remember: false });
}

// The arrow keys push a letter until it touches another one.
function push(ch, x, y, far) {
  const free = d => clear(ch, x * d, y * d);
  let k = far;
  if (free(0)) for (let d = 0; d < far; d += 50) if (!free(Math.min(far, d + 50))) { k = touch(free, d, Math.min(far, d + 50)); break; }
  if (k) set(place(ch, p => ({ x: p.x + x * k, y: p.y + y * k })), { keepView: true });
}

function spotAt(e) {
  const r = canvas.getBoundingClientRect(), s = view.size / r.width;
  return [(e.clientX - r.left) * s, (e.clientY - r.top) * s];
}

function letterAt(e) {
  const r = canvas.getBoundingClientRect(), s = canvas.width / r.width, x = (e.clientX - r.left) * s, y = (e.clientY - r.top) * s;
  const all = [...paths].reverse(); // the last one drawn is on top
  const on = all.find(([, line]) => ctx.isPointInPath(line, x, y, "evenodd"));
  if (on) return on[0];
  ctx.lineWidth = (e.pointerType === "touch" ? 28 : 10) * s; // close counts
  return all.find(([, line]) => ctx.isPointInStroke(line, x, y))?.[0] ?? null;
}

canvas.addEventListener("pointerdown", e => {
  if (e.button) return;
  playing++;
  const ch = letterAt(e), armed = e.pointerType !== "touch" || ch === picked;
  picked = ch;
  if (ch && armed) {
    const p = layout.find(q => q.ch === ch);
    drag = { ch, at: spotAt(e), x: p.x, y: p.y, before: layout, moved: false };
    canvas.setPointerCapture(e.pointerId);
  }
  report();
  paint();
});
canvas.addEventListener("pointermove", e => {
  if (!drag) {
    canvas.style.cursor = letterAt(e) ? "grab" : "default";
    return;
  }
  canvas.style.cursor = "grabbing";
  const [x, y] = spotAt(e), nx = drag.x + Math.round(x - drag.at[0]), ny = drag.y + Math.round(y - drag.at[1]);
  const p = layout.find(q => q.ch === drag.ch);
  if (p.x === nx && p.y === ny) return;
  drag.moved = true;
  set(place(drag.ch, () => ({ x: nx, y: ny })), { keepView: true, remember: false });
});
function drop() {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.moved) { undo.push(d.before); settle(d.ch); }
}
canvas.addEventListener("pointerup", drop);
canvas.addEventListener("pointercancel", drop);
// On touch, the first tap picks a letter. Only a picked letter can be dragged, so the page still scrolls.
canvas.addEventListener("touchmove", e => { if (drag) e.preventDefault(); }, { passive: false });
canvas.addEventListener("touchstart", e => { if (drag) e.preventDefault(); }, { passive: false });
let rolled = 0;
canvas.addEventListener("wheel", e => {
  const ch = letterAt(e);
  if (!ch || ch !== picked || e.ctrlKey) return;
  e.preventDefault();
  rolled += e.deltaMode ? e.deltaY * 30 : e.deltaY; // trackpads send many small steps
  const steps = Math.trunc(rolled / 30);
  if (!steps) return;
  rolled -= steps * 30;
  turn(ch, -Math.sign(steps) * Math.min(5, Math.abs(steps)) * (e.shiftKey ? 10 : 100));
}, { passive: false });
canvas.addEventListener("keydown", e => {
  const k = e.key.toLowerCase();
  if (k === "escape") { picked = null; report(); paint(); return; }
  if (/^[a-z]$/.test(k) && (e.altKey || e.ctrlKey || e.metaKey)) return;
  if (!picked) return;
  const way = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
  if (way) push(picked, ...way, e.shiftKey ? 10 : 100);
  else if (k === "q" || k === "e") { if (!e.repeat) startTurn(picked, k === "q" ? 1 : -1, e.shiftKey); }
  else return;
  e.preventDefault();
});
canvas.addEventListener("keyup", e => { if (/^[qe]$/i.test(e.key)) stopTurn(); });
canvas.addEventListener("blur", stopTurn);
addEventListener("keydown", e => {
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && e.target !== $("code")) {
    e.preventDefault();
    back();
  }
});
function back() {
  if (undo.length) set(undo.pop(), { remember: false });
}
for (const [id, way] of [["ccw", 1], ["cw", -1]]) {
  $(id).onpointerdown = e => { if (!e.button) startTurn(picked, way, e.shiftKey); };
  $(id).onclick = e => { if (!e.detail) turn(picked, way * 100); }; // from the keyboard
  $(id).oncontextmenu = e => e.preventDefault();                    // a long press on a phone
}
for (const end of ["pointerup", "pointercancel", "blur"]) addEventListener(end, stopTurn);
$("undo").onclick = back;
$("rows").onclick = () => set(rowsLayout(), { fresh: true });

// ---- sharing ----

// With the server, every layout has its own page, so links show its picture. Without one, the code goes after a #.
const url = () => new URL(api ? "/" + code : "#" + code, api ? location.origin : location.href).href;
const say = text => { $("said").textContent = text; };

function picture(px = 1200) {
  const c = document.createElement("canvas");
  c.width = c.height = px;
  const g = c.getContext("2d");
  draw(g, px, layout, frame(layout));
  const s = px / frame(layout).size, y = px - MARGIN / 2 * s;
  g.fillStyle = "#fff";
  g.font = `700 ${Math.round(MARGIN * .5 * s)}px Roboto, Arial, sans-serif`;
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.fillText("#AlphabetPacking", MARGIN * s, y);
  g.textAlign = "right";
  g.fillText(`${result.fill.toFixed(2)}% full`, px - MARGIN * s, y);
  return new Promise(done => c.toBlob(done, "image/png"));
}

function words() {
  const best = ranking[0], record = api && (!best || result.score < best.score || best.code === code);
  return `${record ? "New record: " : ""}A to Z in a ${size(result.score)} square (${result.fill.toFixed(2)}% full). Can you go smaller?\n#AlphabetPacking`;
}

$("post").onclick = () => {
  window.open("https://x.com/intent/post?" + new URLSearchParams({ text: words(), url: url() }), "_blank", "noopener");
};
$("link").onclick = async () => {
  await navigator.clipboard.writeText(url());
  say("Link copied.");
};
$("csv").onclick = async () => {
  await navigator.clipboard.writeText(P.toCSV(layout, shapes));
  say("CSV copied.");
};
$("image").onclick = async () => {
  const blob = await picture(), name = `alphabet-packing-${result.score.toFixed(2)}.png`;
  const file = new File([blob], name, { type: "image/png" });
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], text: `${words()}\n${url()}` }).catch(() => {});
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

$("code").addEventListener("input", () => {
  const text = $("code").value;
  if (text.trim()) return load(text);
  $("problem").textContent = "";
  report();
});
$("code").addEventListener("focus", () => $("code").select());
addEventListener("hashchange", () => { if (location.hash.length > 1) load(location.hash); });
new ResizeObserver(paint).observe(canvas);

// ---- start ----

async function loadShapes() {
  const res = await fetch("kit/shapes.json");
  if (!res.ok) throw new Error("The letters did not load. Reload the page.");
  const data = await res.arrayBuffer();
  const sum = [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))].map(b => b.toString(16).padStart(2, "0")).join("");
  if (sum !== P.SHAPES_SHA256) throw new Error("The letters are not the official ones, so nothing can be checked.");
  return P.makeShapes(JSON.parse(new TextDecoder().decode(data)));
}

// How long a record stayed first.
function lasting(ms) {
  const hours = ms / 36e5, n = (k, unit) => `${k} ${unit}${k === 1 ? "" : "s"}`;
  return hours < 1 ? n(Math.max(1, Math.floor(hours * 60)), "minute") : hours < 48 ? n(Math.floor(hours), "hour") : n(Math.floor(hours / 24), "day");
}

// Times are shown in UTC, the same for everyone.
const day = ms => new Date(ms).toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
const moment = ms => new Date(ms).toISOString().slice(0, 19).replace("T", " ");

function show(data) {
  ranking = data.ranking;
  past = data.history;
  recent = data.recent ?? [];
  const open = r => {
    const button = document.createElement("button"), c = document.createElement("canvas");
    const list = P.decode(r.code, shapes), keep = colors;
    c.width = c.height = 224;
    colors = colorize(list, shapes);
    draw(c.getContext("2d"), 224, list, frame(list, 300), { square: false });
    colors = keep;
    button.append(c, size(r.score));
    button.onclick = () => { load(r.code); scrollTo({ top: 0, behavior: still.matches ? "auto" : "smooth" }); };
    return button;
  };
  const row = (...cells) => {
    const tr = document.createElement("tr");
    for (const [content, name] of cells) {
      const td = document.createElement("td");
      td.append(content);
      if (name) td.className = name;
      tr.append(td);
    }
    return tr;
  };
  const linked = (r, when) =>
    r.post ? Object.assign(document.createElement("a"), { href: r.post, textContent: when, target: "_blank", rel: "noopener nofollow ugc" }) : when;
  $("ranking").replaceChildren(...ranking.map((r, i) => row([String(i + 1)], [open(r)], [r.name], [String(r.entries ?? 1), "wide"], [linked(r, day(r.created_at))])));
  if ($("recent")) { // a page cached from before this table has none
    $("recent").replaceChildren(...recent.map(r => row([open(r)], [r.name], [linked(r, moment(r.created_at))])));
    $("recentBox").hidden = !recent.length;
  }
  $("past").replaceChildren(...past.map(r => row([open(r)], [r.name], [lasting((r.until ?? Date.now()) - r.created_at) + (r.until ? "" : " so far")])));
  $("nobody").hidden = ranking.length > 0;
  if ($("rankingTable")) $("rankingTable").hidden = !ranking.length;
  $("pastBox").hidden = past.length < 2;
  $("rankingBox").hidden = false;
}

// ---- entering the ranking ----

$("enter").onclick = () => {
  $("entryScore").textContent = size(result.score);
  $("entryProblem").textContent = "";
  try { $("name").value ||= localStorage.getItem("name") ?? ""; } catch { /* storage may be off */ }
  $("entry").showModal();
};
$("cancel").onclick = () => $("entry").close();
$("entryForm").onsubmit = async e => {
  e.preventDefault();
  $("send").disabled = true;
  $("entryProblem").textContent = "";
  try {
    const name = $("name").value;
    const res = await fetch("/api/entries", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, name, post: $("postLink").value || undefined }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error);
    try { localStorage.setItem("name", name); } catch { /* storage may be off */ }
    $("entry").close();
    show(body);
    report();
    say(body.rank ? `Entered. You are number ${body.rank}.` : "Entered. Your best layout stays in the ranking.");
  } catch (err) {
    $("entryProblem").textContent = err instanceof TypeError ? "The server did not answer. Try again." : err.message;
  } finally {
    $("send").disabled = false;
  }
};

try {
  const [m, board] = await Promise.all([
    loadShapes(),
    fetch("/api/ranking").then(r => (r.ok ? r.json() : null)).catch(() => null),
    document.fonts.load("700 16px Roboto"),
  ]);
  shapes = m;
  if (board) { api = true; show(board); }
  const asked = location.pathname.slice(1).startsWith("AP1") ? location.pathname : location.hash.length > 1 ? location.hash : "";
  if (!asked || !load(asked)) {
    const problem = $("problem").textContent;
    if (ranking.length) load(ranking[0].code); else set(rowsLayout(), { fresh: true });
    if (problem) $("problem").textContent = `${problem} The board shows ${ranking.length ? "the record" : "a starting layout"} instead.`;
  }
} catch (e) {
  $("standing").textContent = e.message;
  throw e;
}
