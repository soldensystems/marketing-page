// Solden's website. Serves dist/, saves sign-ups, and shows the private list at /list.
//
//   DATA_DIR / RAILWAY_VOLUME_MOUNT_PATH   where sign-ups are kept (required)
//   LIST_KEY                               the password for /list (no key, no list)
//   SITE_URL / RAILWAY_PUBLIC_DOMAIN       the site's own address, for link previews
//   SITE_PUBLIC=1                          let search engines list the site
//   RESEND_API_KEY, MAIL_FROM, MAIL_TO     email us about each sign-up, and when the app stops answering (all three, or no emails)
//   APP_URL                                the app that /status looks at; the live one unless it says so

import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createList } from "./list.js";
import { createMail, resend } from "./mail.js";
import { openSignups, tidyEmail } from "./signups.js";
import { openStatus } from "./status.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "dist");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8" };
const SECURITY = {
  // Moving parts set their own styles, so style attributes are allowed. Nothing else inline is.
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; font-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|slack|discord|curl|wget|python|headless|monitor/i;
const HOUR = 36e5;

// The pages this address had before. People still arrive at them from searches and old links.
const BEFORE = new Set(["/how-it-works", "/request-demo", "/security", "/careers", "/product"]);
// What people type when they're guessing.
const MEANT = { "/docs": "/developers", "/support": "/help", "/faq": "/help", "/pricing": "/#price" };

export async function createSite({ dataDir, listKey = "", siteUrl = "", open = false, proxied = false, sendMail = null, app = "" }) {
  const signups = await openSignups(dataDir);
  const mail = sendMail && createMail({ signups, send: sendMail, siteUrl });
  const www = siteUrl.startsWith("https://") ? "www." + new URL(siteUrl).host : "";
  const standing = app && (await openStatus({ dataDir, app, tell: sendMail }));
  const filled = async (f) => (await readFile(path.join(root, f), "utf8")).replaceAll("__SITE__", siteUrl);
  const [index, status, sitemap, llms, security] = await Promise.all(["index.html", "status.html", "sitemap.xml", "llms.txt", "security.txt"].map(filled));
  const pages = Object.fromEntries(await Promise.all(["about", "developers", "help", "contact"].map(async (p) => [p, await filled(`${p}.html`)])));

  const hits = new Map();
  function limited(name, most) {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, h] of hits) if (h.until < now) hits.delete(k);
    const h = hits.get(name);
    if (!h || h.until < now) return hits.set(name, { n: 1, until: now + HOUR }), false;
    return ++h.n > most;
  }
  const list = listKey ? createList({ key: listKey, signups, limited }) : null;

  async function read(req) {
    let raw = "";
    for await (const chunk of req) if ((raw += chunk).length > 16384) return null;
    try {
      const body = /json/.test(req.headers["content-type"] || "") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
      return body && typeof body === "object" ? body : null;
    } catch {
      return null;
    }
  }

  async function handle(req, res) {
    const url = new URL(req.url, "http://site");
    const secure = proxied;
    const ip = (proxied && String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "").split(",")[0].trim()) || req.socket.remoteAddress || "?";
    const send = (status, body, type, headers = {}) => {
      res.writeHead(status, { ...SECURITY, ...(secure && { "Strict-Transport-Security": "max-age=31536000" }), ...(open ? {} : { "X-Robots-Tag": "noindex, nofollow" }), ...(type && { "Content-Type": type }), "Content-Length": Buffer.byteLength(body), ...headers });
      res.end(req.method === "HEAD" ? undefined : body);
    };
    const go = (to) => send(303, "", null, { Location: to, "Cache-Control": "no-store" });
    if (www && req.headers.host === www) return send(302, "", null, { Location: siteUrl + (req.url.startsWith("/") ? req.url : "/"), "Cache-Control": "no-store" });
    const json = (status, body) => send(status, JSON.stringify(body), "application/json", { "Cache-Control": "no-store" });
    async function file(name, status = 200) {
      const full = path.join(root, path.normalize("/" + name)), type = TYPES[path.extname(full)];
      if (!full.startsWith(root + path.sep) || !type || name.split("/").some((p) => p.startsWith("."))) return file("404.html", 404);
      const accept = String(req.headers["accept-encoding"] || "");
      const cache = /^site\.|^(fonts|i)\//.test(name) ? "public, max-age=31536000, immutable" : "no-cache";
      for (const [coding, ext] of [["br", ".br"], ["gzip", ".gz"], ["", ""]]) {
        if (coding && !accept.includes(coding)) continue;
        if (!(await stat(full + ext).catch(() => null))?.isFile()) continue;
        return send(status, await readFile(full + ext), type, { "Cache-Control": status === 200 ? cache : "no-store", Vary: "Accept-Encoding", ...(coding && { "Content-Encoding": coding }) });
      }
      return name === "404.html" ? send(404, "Not found", TYPES[".txt"]) : file("404.html", 404);
    }

    if (url.pathname === "/healthz") return send(200, "ok", TYPES[".txt"], { "Cache-Control": "no-store" });

    let body = {};
    if (req.method === "POST") {
      // Forms only work from our own pages.
      const from = req.headers.origin;
      if (from && (!URL.canParse(from) || new URL(from).host !== req.headers.host)) return json(403, { ok: false });
      body = await read(req);
      if (!body) return json(400, { ok: false });
    } else if (req.method !== "GET" && req.method !== "HEAD") return send(405, "", null, { Allow: "GET, HEAD, POST" });

    if (url.pathname === "/list" || url.pathname.startsWith("/list/") || url.pathname === "/list.csv") {
      if (!list) return file("404.html", 404);
      const r = await list.handle({ req, url, body, secure, ip });
      return send(r.status, r.body, r.type, r.headers);
    }

    if (req.method === "POST") {
      const wantsJson = /json/.test(req.headers.accept || "");
      if (url.pathname === "/join") {
        if (body.website) return wantsJson ? json(200, { ok: true, token: "" }) : go("/thanks"); // a bot filled the hidden box
        const email = tidyEmail(body.email);
        if (!email) return wantsJson ? json(422, { ok: false }) : go("/problem");
        if (limited(`join:${ip}`, 8) || limited("join", 600)) return wantsJson ? json(429, { ok: false }) : go("/problem");
        const token = await signups.add(email, body.place);
        return wantsJson ? json(200, { ok: true, token }) : go("/thanks");
      }
      if (url.pathname === "/join/answer") {
        if (limited(`answer:${ip}`, 40)) return json(429, { ok: false });
        return json(200, { ok: await signups.answer(String(body.token || ""), body) });
      }
      if (url.pathname === "/write") {
        if (body.website) return go("/sent");
        const email = tidyEmail(body.email), text = String(body.message || "").trim().slice(0, 2000);
        if (!email || !text || limited(`write:${ip}`, 5) || limited("write", 200)) return go("/problem");
        await signups.write(email, text);
        return go("/sent");
      }
      if (url.pathname === "/remove") {
        const email = tidyEmail(body.email);
        if (!email || limited(`remove:${ip}`, 8)) return go("/problem");
        if (await signups.remove({ email })) mail?.left(email);
        return go("/removed");
      }
      return file("404.html", 404);
    }

    if (BEFORE.has(url.pathname.replace(/(?:\.html)?\/?$/, ""))) return send(302, "", null, { Location: "/", "Cache-Control": "no-store" });
    if (url.pathname === "/") {
      if (req.method === "GET" && !BOT.test(req.headers["user-agent"] || "bot") && !list?.allowed(req)) signups.visit();
      return send(200, index, TYPES[".html"], { "Cache-Control": "no-cache" });
    }
    const [, page, extra] = url.pathname.match(/^\/(about|developers|help|contact|status)(\.html|\/)?$/) || [];
    if (extra) return send(302, "", null, { Location: `/${page}`, "Cache-Control": "no-store" });
    if (page === "status") return standing ? send(200, standing.fill(status), TYPES[".html"], { "Cache-Control": "no-cache" }) : file("404.html", 404);
    if (page) return send(200, pages[page], TYPES[".html"], { "Cache-Control": "no-cache" });
    const meant = MEANT[url.pathname.replace(/\/$/, "")];
    if (meant) return send(302, "", null, { Location: meant, "Cache-Control": "no-store" });
    const told = { "/sitemap.xml": [sitemap, TYPES[".xml"]], "/llms.txt": [llms, TYPES[".txt"]], "/security.txt": [security, TYPES[".txt"]], "/.well-known/security.txt": [security, TYPES[".txt"]] }[url.pathname];
    if (told) return send(200, ...told, { "Cache-Control": "no-cache" });
    let name;
    try {
      name = decodeURIComponent(url.pathname).slice(1);
    } catch {
      return file("404.html", 404);
    }
    if (name === "robots.txt") return send(200, open ? `User-agent: *\nDisallow: /list\n\nSitemap: ${siteUrl}/sitemap.xml\n` : "User-agent: *\nAllow: /\n", TYPES[".txt"]);
    if (name === "index.html" || name.endsWith(".br") || name.endsWith(".gz")) return file("404.html", 404);
    return file(path.extname(name) ? name : `${name}.html`);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      console.error(`${req.method} ${req.url.split("?")[0]} failed:`, err.message);
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end('{"ok":false}');
    });
  });
  const beat = setInterval(() => {
    signups.flush().catch((e) => console.error("couldn't save the visit count:", e.message));
    mail?.tick().catch((e) => console.error("couldn't email about the list, will try again:", e.message));
  }, 20000);
  beat.unref();
  const watch = standing && setInterval(() => standing.tick().catch((e) => console.error("couldn't keep how the app is:", e.message)), 60000);
  watch && watch.unref();
  server.on("close", () => { clearInterval(beat); clearInterval(watch); });
  return { server, signups, mail, standing };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env, dataDir = env.RAILWAY_VOLUME_MOUNT_PATH || env.DATA_DIR;
  if (!dataDir) {
    console.error("There's nowhere to keep sign-ups. Set DATA_DIR, or attach a volume.");
    process.exit(1);
  }
  const port = Number(env.PORT || 4390);
  const siteUrl = env.SITE_URL || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : `http://localhost:${port}`);
  const { RESEND_API_KEY: key, MAIL_FROM: from, MAIL_TO: to } = env, sendMail = key && from && to ? resend({ key, from, to }) : null;
  if (!sendMail) console.log("Nobody is emailed about sign-ups: RESEND_API_KEY, MAIL_FROM and MAIL_TO aren't all set.");
  const app = env.APP_URL || (siteUrl.startsWith("https://") ? "https://app.soldenai.com" : "");
  const { server, signups, standing } = await createSite({ dataDir, listKey: env.LIST_KEY, siteUrl, open: env.SITE_PUBLIC === "1", proxied: Boolean(env.RAILWAY_ENVIRONMENT), sendMail, app });
  server.listen(port, () => console.log(`Solden on ${siteUrl}`));
  if (standing) standing.tick().catch((e) => console.error("couldn't keep how the app is:", e.message));
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => signups.flush().finally(() => process.exit(0)));
}
