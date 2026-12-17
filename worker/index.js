// GET  /api/layouts/<code>       verdict and score as JSON
// GET  /api/layouts/<code>.png   picture card
// GET  /api/ranking              {ranking, history}
// POST /api/entries              {code, name, post?} enters the ranking
// GET  /<code>                   the page, with a link preview of that layout
// Everything else is a static file from site/.
import * as P from "../site/packing.js";
import { card } from "./card.js";
import outlines from "../site/kit/shapes.json";

const shapes = P.makeShapes(outlines);
const CODE = /^AP1[A-Za-z0-9_-]{208}$/;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), path = url.pathname;
    try {
      if (path.startsWith("/api/")) return await api(request, env, ctx, url);
      if (path === "/" || path.startsWith("/AP1")) return await page(env, url);
      return await env.ASSETS.fetch(request);
    } catch (e) {
      if (e instanceof P.LayoutError) return json({ error: e.message }, 400);
      console.error(e);
      return json({ error: "Something broke on the server. Try again." }, 500);
    }
  },
};

const json = (body, status = 200, headers = {}) =>
  Response.json(body, { status, headers: { "access-control-allow-origin": "*", ...headers } });

async function api(request, env, ctx, url) {
  const layout = url.pathname.match(/^\/api\/layouts\/(AP1[A-Za-z0-9_-]{208})(\.png)?$/);
  if (layout && request.method === "GET") {
    const list = P.decode(layout[1], shapes), result = P.check(list, shapes);
    if (!layout[2]) return json({ code: P.encode(list, shapes), ...result });
    const cache = caches.default, key = new Request(url.origin + url.pathname);
    let res = await cache.match(key);
    if (!res) {
      res = new Response(await card(list, result, shapes), {
        headers: { "content-type": "image/png", "cache-control": "public, max-age=604800" },
      });
      ctx.waitUntil(cache.put(key, res.clone()));
    }
    return res;
  }
  if (url.pathname === "/api/ranking" && request.method === "GET") return json(await ranking(env), 200, { "cache-control": "no-store" });
  if (url.pathname === "/api/entries" && request.method === "POST") return enter(request, env);
  return json({ error: "No such endpoint." }, 404);
}

// Each name is listed once, with its best layout. History has every layout that set a record.
async function ranking(env) {
  const [list, history] = await env.DB.batch([
    env.DB.prepare(`
      SELECT code, score / 100.0 AS score, name, post, created_at FROM (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY name_key ORDER BY score, created_at, id) AS k FROM entries
      ) AS list WHERE k = 1 ORDER BY list.score, created_at, id LIMIT 100`),
    env.DB.prepare(`
      SELECT code, score / 100.0 AS score, name, created_at FROM (
        SELECT *, MIN(score) OVER (ORDER BY created_at, id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS best FROM entries
      ) AS list WHERE best IS NULL OR list.score < best ORDER BY created_at DESC, id DESC LIMIT 50`),
  ]);
  return { ranking: list.results, history: history.results };
}

async function enter(request, env) {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  if (env.LIMIT && !(await env.LIMIT.limit({ key: ip })).success) return json({ error: "Too many tries. Wait a minute." }, 429);
  const text = await request.text();
  let body;
  try {
    body = text.length < 2000 && JSON.parse(text);
  } catch { /* handled below */ }
  if (!body || typeof body.code !== "string" || typeof body.name !== "string") return json({ error: "Send JSON with code and name." }, 400);

  if (!CODE.test(body.code)) return json({ error: "Send the layout as a code." }, 400);
  const list = P.decode(body.code, shapes), result = P.check(list, shapes), code = P.encode(list, shapes);
  if (!result.valid) return json({ error: "This layout breaks the rules.", ...result }, 400);

  const name = body.name.normalize("NFKC").replace(/[\p{C}\p{Z}\s]+/gu, " ").trim();
  if (!name || [...name].length > 24) return json({ error: "Use a name of 1 to 24 characters." }, 400);

  let post = null;
  if (body.post) {
    const m = String(body.post).trim().match(/^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(\w{1,15})\/status\/(\d{1,20})(?:[/?#].*)?$/);
    if (!m) return json({ error: "The post link must look like https://x.com/name/status/123." }, 400);
    post = `https://x.com/${m[1]}/status/${m[2]}`;
  }

  const added = await env.DB.prepare(
    `INSERT INTO entries (code, score, name, name_key, post, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (code) DO NOTHING`)
    .bind(code, Math.round(result.score * 100), name, name.toLowerCase(), post, Date.now()).run();
  if (!added.meta.changes) return json({ error: "This exact layout is already in the ranking." }, 409);
  const now = await ranking(env);
  const rank = now.ranking.findIndex(r => r.code === code) + 1;
  return json({ rank: rank || null, score: result.score, ...now }, 201);
}

// The page itself, with a preview of the layout in the link (or of the current record).
async function page(env, url) {
  const html = await env.ASSETS.fetch(new URL("/", url));
  let code = url.pathname.slice(1), title = "Alphabet Packing", text = "Fit A to Z into the smallest square.", result = null;
  try {
    if (CODE.test(code)) result = P.check(P.decode(code, shapes), shapes);
  } catch { /* a damaged link: the page says so */ }
  if (result) {
    title = result.valid ? `A to Z in a ${result.score.toFixed(2)} px square` : "An unfinished layout";
    if (result.valid) text = `${result.fill.toFixed(2)}% full. Can you go smaller?`;
  } else {
    code = (await env.DB.prepare("SELECT code FROM entries ORDER BY score, created_at, id LIMIT 1").first().catch(() => null))?.code;
  }
  const set = (selector, value) => [selector, { element: e => { e.setAttribute("content", value); } }];
  const rewrite = new HTMLRewriter();
  for (const [selector, handler] of [
    set('meta[property="og:title"]', title),
    set('meta[property="og:description"]', text),
    set('meta[property="og:url"]', url.origin + url.pathname),
    ...(code ? [set('meta[property="og:image"]', `${url.origin}/api/layouts/${code}.png`)] : []),
  ]) rewrite.on(selector, handler);
  return rewrite.transform(new Response(html.body, html));
}
