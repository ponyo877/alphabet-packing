import * as P from "./packing.js";
import { CLASH, MAT, PAPER, SEAM, colorize, owners } from "./picture.js";

const MARGIN = 14; // mat around the square, in layout pixels

const $ = id => document.getElementById(id);
const canvas = $("board");
const ctx = canvas.getContext("2d");
const still = matchMedia("(prefers-reduced-motion: reduce)");

let masks;
let api = false, ranking = [], past = [];   // filled by the server; without one, the page still checks layouts
let layout = [], colors = {}, result = null, code = null;
let view = { x: 0, y: 0, size: 200 };
let picked = null, drag = null, undo = [], playing = 0;

// ---- drawing ----

function frame(list, margin = MARGIN) {
  const b = P.bounds(list, masks), L = Math.max(b.w, b.h);
  return { x: b.x0 - margin, y: b.y0 - margin, size: L + 2 * margin };
}

function draw(g, px, list, v, { square = true, picked: on = null, clash = true } = {}) {
  const s = px / v.size, at = k => Math.round(k * s);
  const thin = Math.max(1, Math.round(px / 900));
  g.fillStyle = MAT;
  g.fillRect(0, 0, px, px);
  const b = P.bounds(list, masks), L = Math.max(b.w, b.h), ox = b.x0 - v.x, oy = b.y0 - v.y;

  if (square) {
    for (let k = -100; k <= v.size + 100; k += 10) {
      g.fillStyle = k % 50 ? "rgba(255,255,255,.10)" : "rgba(255,255,255,.26)";
      g.fillRect(at(ox + k), 0, thin, px);
      g.fillRect(0, at(oy + k), px, thin);
    }
  }

  const n = Math.ceil(v.size), grid = owners(list, masks, v.x, v.y, n, n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n;) {
      const id = grid[y * n + x], from = x;
      while (x < n && grid[y * n + x] === id) x++;
      if (id === -1) continue;
      g.fillStyle = id === -2 && clash ? CLASH : PAPER[colors[P.LETTERS[id]] ?? 0];
      g.fillRect(at(from), at(y), at(x) - at(from), at(y + 1) - at(y));
    }
  }
  // a thin cut wherever two letters touch
  g.fillStyle = SEAM;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const id = grid[y * n + x];
      if (id < 0) continue;
      const r = x + 1 < n ? grid[y * n + x + 1] : -1, d = y + 1 < n ? grid[(y + 1) * n + x] : -1;
      if (r >= 0 && r !== id) g.fillRect(at(x + 1) - (thin >> 1), at(y), thin, at(y + 1) - at(y));
      if (d >= 0 && d !== id) g.fillRect(at(x), at(y + 1) - (thin >> 1), at(x + 1) - at(x), thin);
    }
  }

  if (square) {
    const w = thin * 2;
    g.strokeStyle = "#fff";
    g.lineWidth = w;
    g.strokeRect(at(ox) - w / 2, at(oy) - w / 2, at(ox + L) - at(ox) + w, at(oy + L) - at(oy) + w);
    g.fillStyle = "#fff";
    g.font = `700 ${Math.round(MARGIN * .5 * s)}px Roboto, Arial, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(`${L} px`, at(ox + L / 2), at(oy + L + MARGIN / 2));
  }
  const p = list.find(q => q.ch === on);
  if (p) outline(g, p, v, at, thin * 3);
  return grid;
}

function outline(g, p, v, at, w) {
  const m = masks(p.ch, p.deg), X = p.x + m.ox - v.x, Y = p.y + m.oy - v.y;
  const ink = (i, j) => i >= 0 && j >= 0 && i < m.w && j < m.h && m.px[j * m.w + i];
  g.fillStyle = "#0e2a22";
  for (let j = 0; j < m.h; j++) {
    for (let i = 0; i < m.w; i++) {
      if (!ink(i, j)) continue;
      const x0 = at(X + i), x1 = at(X + i + 1), y0 = at(Y + j), y1 = at(Y + j + 1);
      if (!ink(i, j - 1)) g.fillRect(x0, y0, x1 - x0, w);
      if (!ink(i, j + 1)) g.fillRect(x0, y1 - w, x1 - x0, w);
      if (!ink(i - 1, j)) g.fillRect(x0, y0, w, y1 - y0);
      if (!ink(i + 1, j)) g.fillRect(x1 - w, y0, w, y1 - y0);
    }
  }
}

let grid = null;
function paint() {
  const px = Math.round(canvas.clientWidth * devicePixelRatio);
  if (!px || !layout.length) return;
  if (canvas.width !== px) canvas.width = canvas.height = px;
  grid = draw(ctx, px, layout, view, { picked });
}

// ---- state ----

function set(next, { keepView = false, remember = true, fresh = false, animate = false } = {}) {
  if (remember && layout.length) undo.push(layout);
  layout = next;
  result = P.check(layout, masks);
  code = result.missing.length || result.repeated.length ? null : P.encode(layout, masks);
  if (fresh) { colors = colorize(layout, masks); picked = null; }
  if (!keepView) view = frame(layout);
  if (code) {
    $("code").value = code;
    history.replaceState(null, "", url());
  }
  $("problem").textContent = "";
  report();
  if (animate && !still.matches) assemble(); else paint();
}

function report() {
  const { score, missing, repeated, overlaps, valid, fill } = result;
  $("score").textContent = `${score} px`;
  $("score").parentElement.classList.toggle("off", !valid);
  const best = ranking[0], mine = ranking.find(r => r.code === code);
  const gap = best ? score - best.score : 0;
  $("standing").textContent = !valid ? "Not valid yet" : `${fill.toFixed(2)}% full. ` + (
    mine ? (mine === best ? `The record, by ${mine.name}.` : `Number ${ranking.indexOf(mine) + 1}, by ${mine.name}.`)
      : !api ? "" : !best || gap < 0 ? "New record!" : gap ? `${gap} px from the record.` : "Same size as the record.");

  const rule = (id, ok, why) => {
    $(id).className = ok ? "ok" : "no";
    $(id).querySelector("span").textContent = ok ? "" : why;
  };
  rule("r-set", !missing.length && !repeated.length,
    [missing.length && `Missing: ${missing.join(" ")}`, repeated.length && `Repeated: ${repeated.join(" ")}`].filter(Boolean).join(". "));
  rule("r-move", true);
  rule("r-overlap", !overlaps.length,
    overlaps.slice(0, 4).map(o => `${o.a} and ${o.b} share ${o.px} px`).join(", ") + (overlaps.length > 4 ? `, and ${overlaps.length - 4} more pairs` : ""));

  const ready = valid && code;
  for (const id of ["post", "link", "image"]) $(id).disabled = !ready;
  $("csv").disabled = !layout.length;
  $("said").textContent = valid && !code ? "Bring the letters within 512 px to share this." : "";
  $("undo").disabled = !undo.length;
  $("enter").hidden = !api;
  $("enter").disabled = !ready || !!mine;
  const p = layout.find(q => q.ch === picked);
  $("picked").hidden = !p;
  $("hint").hidden = !!p;
  if (p) $("pickedName").textContent = `${p.ch}  ${p.deg}°`;
}

// The letters start in rows and fly into place.
function assemble() {
  const start = rowsLayout(), from = new Map(start.map(p => [p.ch, p]));
  const a = P.bounds(start, masks), b = P.bounds(layout, masks), size = view.size;
  const mid = (p, deg) => { const m = masks(p.ch, deg); return [m.ox + m.w / 2, m.oy + m.h / 2]; };
  const id = ++playing, t0 = performance.now(), k = (b.w + 2 * MARGIN) / a.w;
  const step = now => {
    if (id !== playing) return;
    const t = Math.min(1, (now - t0) / 1100);
    if (t === 1) return paint();
    const list = layout.map((p, i) => {
      const u = Math.min(1, Math.max(0, t * 1.5 - i * .5 / 26)), e = 1 - (1 - u) ** 3;
      const q = from.get(p.ch), turn = ((p.deg + 180) % 360) - 180, deg = (Math.round(turn * e) + 360) % 360;
      const [qx, qy] = mid(q, 0), [px, py] = mid(p, p.deg), [mx, my] = mid(p, deg);
      const sx = view.x + (q.x + qx - a.x0) * k, sy = view.y + size * .12 + (q.y + qy - a.y0) * k;
      return { ch: p.ch, deg, x: Math.round(sx + (p.x + px - sx) * e - mx), y: Math.round(sy + (p.y + py - sy) * e - my) };
    });
    const px = canvas.width = canvas.height = Math.round(canvas.clientWidth * devicePixelRatio);
    draw(ctx, px, list, view, { square: false, clash: false });
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function rowsLayout() {
  let x = 0, y = 46;
  return [...P.LETTERS].map(ch => {
    const m = masks(ch, 0);
    if (x + m.w > 226) { x = 0; y += 49; }
    const p = { ch, deg: 0, x: x - m.ox, y };
    x += m.w + 2;
    return p;
  });
}

function load(text) {
  try {
    const next = P.parse(text, masks), b = P.bounds(next, masks);
    if (Math.max(b.w, b.h) > 2000) throw new P.LayoutError("The letters are too far apart to draw. Bring them within 2000 px.");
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

function turn(ch, by) {
  set(place(ch, p => {
    // turn about the middle of the letter, not about its origin
    const deg = (p.deg + by + 360) % 360, a = masks(ch, p.deg), b = masks(ch, deg);
    const c = turn.center?.ch === ch && turn.center.x === p.x && turn.center.y === p.y ? turn.center
      : { cx: p.x + a.ox + a.w / 2, cy: p.y + a.oy + a.h / 2 };
    const x = Math.round(c.cx - b.ox - b.w / 2), y = Math.round(c.cy - b.oy - b.h / 2);
    turn.center = { ch, x, y, cx: c.cx, cy: c.cy };
    return { deg, x, y };
  }), { keepView: true });
}

// If a dropped letter lands on others, slide it to the nearest free spot within a few pixels.
const SPOTS = [];
for (let y = -7; y <= 7; y++) for (let x = -7; x <= 7; x++) if (x * x + y * y <= 50) SPOTS.push([x, y]);
SPOTS.sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2);
function settle(ch) {
  const p = layout.find(q => q.ch === ch), rest = layout.filter(q => q.ch !== ch);
  const free = ([x, y]) => rest.every(q => !P.overlapOf({ ...p, x: p.x + x, y: p.y + y }, q, masks));
  const [x, y] = SPOTS.find(free) ?? [0, 0];
  set(place(ch, q => ({ x: q.x + x, y: q.y + y })), { remember: false });
}

function cellAt(e) {
  const r = canvas.getBoundingClientRect(), s = view.size / r.width;
  return [(e.clientX - r.left) * s, (e.clientY - r.top) * s];
}

function letterAt(e) {
  if (!grid) return null;
  const n = Math.ceil(view.size), [cx, cy] = cellAt(e).map(Math.floor);
  let best = null, far = e.pointerType === "touch" ? 26 : 5;
  for (let y = cy - 5; y <= cy + 5; y++) {
    for (let x = cx - 5; x <= cx + 5; x++) {
      const d = (x - cx) ** 2 + (y - cy) ** 2;
      if (d < far && x >= 0 && y >= 0 && x < n && y < n && grid[y * n + x] !== -1) {
        const id = grid[y * n + x];
        best = id >= 0 ? P.LETTERS[id] : picked ?? best;
        far = d;
      }
    }
  }
  return best;
}

canvas.addEventListener("pointerdown", e => {
  if (e.button) return;
  playing++;
  const ch = letterAt(e), armed = e.pointerType !== "touch" || ch === picked;
  picked = ch;
  if (ch && armed) {
    const p = layout.find(q => q.ch === ch);
    drag = { ch, at: cellAt(e), x: p.x, y: p.y, before: layout, moved: false };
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
  const [x, y] = cellAt(e), nx = drag.x + Math.round(x - drag.at[0]), ny = drag.y + Math.round(y - drag.at[1]);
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
  turn(ch, -Math.sign(steps) * Math.min(5, Math.abs(steps)));
}, { passive: false });
canvas.addEventListener("keydown", e => {
  const far = e.shiftKey ? 10 : 1, k = e.key.toLowerCase();
  if (k === "escape") { picked = null; report(); paint(); return; }
  if (/^[a-z]$/.test(k) && e.altKey) return;
  if (!picked) return;
  const move = { arrowleft: [-far, 0], arrowright: [far, 0], arrowup: [0, -far], arrowdown: [0, far] }[k];
  if (move) set(place(picked, p => ({ x: p.x + move[0], y: p.y + move[1] })), { keepView: true });
  else if (k === "q") turn(picked, far);
  else if (k === "e") turn(picked, -far);
  else return;
  e.preventDefault();
});
addEventListener("keydown", e => {
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && e.target !== $("code")) {
    e.preventDefault();
    back();
  }
});
function back() {
  if (undo.length) set(undo.pop(), { remember: false });
}
$("ccw").onclick = () => turn(picked, 1);
$("cw").onclick = () => turn(picked, -1);
$("undo").onclick = back;
$("rows").onclick = () => set(rowsLayout(), { fresh: true });

// ---- sharing ----

// With the server, every layout has its own page, so links show its picture. Without one, the code goes after a #.
const url = () => new URL(api ? "/" + code : "#" + code, api ? location.origin : location.href).href;
const say = text => { $("said").textContent = text; };

function picture(size = 1200) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  draw(g, size, layout, frame(layout));
  const s = size / frame(layout).size, y = size - MARGIN / 2 * s;
  g.fillStyle = "#fff";
  g.font = `700 ${Math.round(MARGIN * .5 * s)}px Roboto, Arial, sans-serif`;
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.fillText("#AlphabetPacking", MARGIN * s, y);
  g.textAlign = "right";
  g.fillText(`${result.fill.toFixed(2)}% full`, size - MARGIN * s, y);
  return new Promise(done => c.toBlob(done, "image/png"));
}

function words() {
  const best = ranking[0], record = api && (!best || result.score < best.score || best.code === code);
  return `${record ? "New record: " : ""}A to Z in a ${result.score} px square (${result.fill.toFixed(2)}% full). Can you go smaller?\n#AlphabetPacking`;
}

$("post").onclick = () => {
  window.open("https://x.com/intent/post?" + new URLSearchParams({ text: words(), url: url() }), "_blank", "noopener");
};
$("link").onclick = async () => {
  await navigator.clipboard.writeText(url());
  say("Link copied.");
};
$("csv").onclick = async () => {
  await navigator.clipboard.writeText(P.toCSV(layout, masks));
  say("CSV copied.");
};
$("image").onclick = async () => {
  const blob = await picture(), name = `alphabet-packing-${result.score}.png`;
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

async function loadMasks() {
  const res = await fetch("kit/masks_v1.json.gz");
  if (!res.ok) throw new Error("The letter shapes did not load. Reload the page.");
  const gz = await res.arrayBuffer();
  const sum = [...new Uint8Array(await crypto.subtle.digest("SHA-256", gz))].map(b => b.toString(16).padStart(2, "0")).join("");
  if (sum !== P.MASKS_SHA256) throw new Error("The letter shapes are not the official ones, so nothing can be checked.");
  return P.makeMasks(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).json());
}

function show(data) {
  ranking = data.ranking;
  past = data.history;
  const row = (r, place) => {
    const tr = document.createElement("tr"), open = document.createElement("button"), c = document.createElement("canvas");
    const cell = (...kids) => { const td = document.createElement("td"); td.append(...kids); tr.append(td); return td; };
    if (place) cell(String(place));
    const list = P.decode(r.code, masks), keep = colors;
    c.width = c.height = 224;
    colors = colorize(list, masks);
    draw(c.getContext("2d"), 224, list, frame(list, 3), { square: false });
    colors = keep;
    open.append(c, `${r.score} px`);
    open.onclick = () => { load(r.code); scrollTo({ top: 0, behavior: still.matches ? "auto" : "smooth" }); };
    cell(open);
    cell(r.name);
    const when = new Date(r.created_at).toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" });
    if (r.post) {
      const a = document.createElement("a");
      Object.assign(a, { href: r.post, textContent: when, target: "_blank", rel: "noopener nofollow ugc" });
      cell(a);
    } else cell(when);
    return tr;
  };
  $("ranking").replaceChildren(...ranking.map((r, i) => row(r, i + 1)));
  $("past").replaceChildren(...past.map(r => row(r)));
  $("nobody").hidden = ranking.length > 0;
  $("pastBox").hidden = past.length < 2;
  $("rankingBox").hidden = false;
}

// ---- entering the ranking ----

$("enter").onclick = () => {
  $("entryScore").textContent = `${result.score} px`;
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
    loadMasks(),
    fetch("/api/ranking").then(r => (r.ok ? r.json() : null)).catch(() => null),
    document.fonts.load("700 16px Roboto"),
  ]);
  masks = m;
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
