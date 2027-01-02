import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { createMail, resend } from "../mail.js";
import { createSite } from "../server.js";
import { openSignups } from "../signups.js";

let dir, site, base;
const start = async (more = {}) => {
  const s = await createSite({ dataDir: dir, listKey: "open sesame", siteUrl: "https://example.test", app: "http://127.0.0.1:9", ...more });
  await new Promise((r) => s.server.listen(0, "127.0.0.1", r));
  return s;
};
const post = (p, body, headers = {}) => fetch(base + p, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/json", Accept: "application/json", ...headers }, body: JSON.stringify(body) });
const form = (p, body, headers = {}) => fetch(base + p, { method: "POST", redirect: "manual", headers: { Accept: "text/html", ...headers }, body: new URLSearchParams(body) });
const saved = async () => JSON.parse(await readFile(path.join(dir, "signups.json"), "utf8"));

before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "solden-"));
  site = await start();
  base = `http://127.0.0.1:${site.server.address().port}`;
});
after(async () => {
  site.server.closeAllConnections();
  site.server.close();
  await rm(dir, { recursive: true, force: true });
});

test("the page arrives finished, fills in its own address, and stays out of search", async () => {
  const r = await fetch(base + "/"), html = await r.text();
  assert.equal(r.status, 200);
  assert.match(html, /<h1[^>]*>Financial services for AI agents</);
  for (const said of [/rules set by its owner/, /It can prove who it is/, /Agree what done means before any money moves/, /Your agent can earn, too/, /not a bank\. Licensed banks and payment companies hold your money/]) assert.match(html, said);
  assert.match(html, /https:\/\/example\.test\/og\.png/);
  assert.doesNotMatch(html, /__SITE__|\{\{|googleapis|undefined|onsubmit|href="#"/);
  assert.equal(r.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.match(r.headers.get("content-security-policy"), /script-src 'self'/);
});
test("what Lingo charges and what it has earned agree, wherever they're said", async () => {
  const html = await (await fetch(base + "/")).text(), js = await readFile(new URL("../site/site.js", import.meta.url), "utf8");
  const price = Number(html.match(/id="order">Order for \$(\d+)</)[1]), orders = Number(html.match(/id="orders-n">(\d+) orders</)[1]), earned = Number(html.match(/id="earned">\$([\d,.]+)</)[1].replace(",", ""));
  assert.equal(earned, price * orders);
  assert.ok(html.includes(`Lingo translates contracts for $${price}.`));
  assert.ok(js.includes(`PRICE = ${price}; let n = ${orders},`));
  assert.match(html, /Larkfield, its agents, Lingo, and their payments are examples/);
});
test("every line that was agreed has a box of its own to check", async () => {
  const html = await (await fetch(base + "/")).text(), list = html.match(/<ul class="terms">.*?<\/ul>/s)[0];
  assert.equal(list.match(/<li>/g).length, 3);
  assert.equal(list.match(/<li><svg[^>]*aria-hidden="true"><rect class="box"/g).length, 3);
});
test("the pages this address had before, and www, lead to the page", async () => {
  for (const p of ["/how-it-works", "/security/", "/careers.html", "/product"]) {
    const r = await fetch(base + p, { redirect: "manual" });
    assert.deepEqual([p, r.status, r.headers.get("location")], [p, 302, "/"]);
  }
  const { port } = site.server.address();
  const seen = await new Promise((done, no) => http.get({ port, host: "127.0.0.1", path: "/privacy?a=1", headers: { Host: "www.example.test" } }, (r) => { r.resume(); done([r.statusCode, r.headers.location]); }).on("error", no));
  assert.deepEqual(seen, [302, "https://example.test/privacy?a=1"]);
  assert.equal((await fetch(base + "/aboutus")).status, 404);
});
test("the about page has its own address, and the old spellings lead to it", async () => {
  const r = await fetch(base + "/about"), html = await r.text();
  assert.equal(r.status, 200);
  assert.match(html, /Every deal has two sides/);
  assert.match(html, /https:\/\/example\.test\/about/);
  assert.doesNotMatch(html, /__SITE__/);
  for (const p of ["/about/", "/about.html"]) assert.equal((await fetch(base + p, { redirect: "manual" })).headers.get("location"), "/about");
});
test("developers have a page, every menu leads to it, and each app's steps are on it", async () => {
  const r = await fetch(base + "/developers"), html = await r.text();
  assert.equal(r.status, 200);
  for (const said of [/Give your agent an account/, /example\.test\/developers/, /claude mcp add --transport http solden-money/, /codex mcp login/, /mcp\.json/, /Say this to Muse/, /"streamable_http"/, /muse mcp login solden-money/, /checkout\.paid/]) assert.match(html, said);
  assert.doesNotMatch(html, /__SITE__|localhost|railway/);
  assert.equal(html.match(/role="tab"/g).length, html.match(/role="tabpanel"/g).length);
  assert.equal(html.match(/role="tab"/g).length, html.match(/class="lit"/g).length); // and a window each
  for (const p of ["/developers/", "/developers.html"]) assert.equal((await fetch(base + p, { redirect: "manual" })).headers.get("location"), "/developers");
  for (const p of ["/", "/about", "/developers"]) {
    const page = await (await fetch(base + p)).text();
    assert.match(page, /<header[^]*href="\/developers"[^]*class="menu"[^]*<\/header>/);
    assert.match(page, /<footer id="foot">[^]*href="\/developers"/);
  }
});
test("help and contact have pages, every foot leads to them, and what people guess at leads somewhere", async () => {
  const help = await (await fetch(base + "/help")).text(), contact = await (await fetch(base + "/contact")).text(), home = await (await fetch(base + "/")).text();
  for (const html of [help, contact]) assert.doesNotMatch(html, /__SITE__|<!--|undefined|localhost/);
  for (const p of ["/", "/about", "/developers", "/status", "/help", "/contact"]) {
    const html = await (await fetch(base + p)).text();
    assert.match(html, /<footer id="foot">[^]*href="\/help"[^]*href="\/contact"/, p);
    assert.equal(html.match(/<header /g).length, 1, p);
  }
  for (const p of ["help", "contact"]) for (const old of [`/${p}/`, `/${p}.html`]) assert.equal((await fetch(base + old, { redirect: "manual" })).headers.get("location"), `/${p}`);
  for (const [from, to] of [["/docs", "/developers"], ["/docs/", "/developers"], ["/support", "/help"], ["/faq", "/help"], ["/pricing", "/#price"]]) assert.equal((await fetch(base + from, { redirect: "manual" })).headers.get("location"), to);
  assert.equal(home.match(/class="big">\$(\d+)</)[1], help.match(/it’s \$(\d+) a month for each agent/)[1]); // the price is the same wherever it's said
  assert.equal(help.match(/<details/g).length, help.match(/<\/p><\/details>/g).length);
});
test("the form on the contact page reaches us", async () => {
  const html = await (await fetch(base + "/contact")).text(), names = [...html.matchAll(/<(?:input|textarea)[^>]* name="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(names, ["email", "message", "website"]);
  assert.match(html, /<form class="form" method="post" action="\/write">/);
  for (const [, id] of html.matchAll(/<label for="(\w+)"/g)) assert.ok(html.includes(`id="${id}"`), id);
  assert.equal((await form("/write", { email: "kwame@example.com", message: "How do I add my team?", website: "" })).headers.get("location"), "/sent");
  assert.ok((await saved()).messages.some((m) => m.email === "kwame@example.com" && m.text === "How do I add my team?"));
  await form("/remove", { email: "kwame@example.com" });
});
test("search engines, AIs and security researchers find what they look for", async () => {
  const map = await fetch(base + "/sitemap.xml"), at = [...(await map.text()).matchAll(/<loc>https:\/\/example\.test([^<]*)<\/loc>/g)].map((m) => m[1]);
  assert.match(map.headers.get("content-type"), /^application\/xml/);
  assert.ok(at.length >= 8);
  const llms = await (await fetch(base + "/llms.txt")).text(), asked = [...llms.matchAll(/\(https:\/\/example\.test([^)]*)\)/g)].map((m) => m[1]);
  assert.match(llms, /^# Solden\n\n> Financial services for AI agents\./);
  assert.doesNotMatch(llms, /__SITE__/);
  for (const u of [...at, ...asked]) assert.equal((await fetch(base + u, { redirect: "manual" })).status, 200, u);
  for (const u of ["/.well-known/security.txt", "/security.txt"]) {
    const r = await fetch(base + u), text = await r.text(), until = Date.parse(text.match(/^Expires: (.+)$/m)[1]);
    assert.match(r.headers.get("content-type"), /^text\/plain/);
    assert.match(text, /^Contact: mailto:hello@soldenai\.com$/m);
    assert.match(text, /^Canonical: https:\/\/example\.test\/\.well-known\/security\.txt$/m);
    assert.ok(until > Date.now() + 30 * 864e5 && until < Date.now() + 366 * 864e5, "it has to say until when, and no more than a year");
  }
  const own = await mkdtemp(path.join(os.tmpdir(), "solden-")), s = await createSite({ dataDir: own, siteUrl: "https://example.test", open: true });
  await new Promise((r) => s.server.listen(0, "127.0.0.1", r));
  assert.match(await (await fetch(`http://127.0.0.1:${s.server.address().port}/robots.txt`)).text(), /^Sitemap: https:\/\/example\.test\/sitemap\.xml$/m);
  s.server.closeAllConnections(); s.server.close(); await rm(own, { recursive: true });
});
test("no two things on a page share a name, so every link lands", async () => {
  for (const p of ["/", "/about", "/developers", "/help", "/contact"]) {
    const html = await (await fetch(base + p)).text(), ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), []);
    for (const [, to] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(to), `${p} has nothing called ${to}`);
  }
});
test("every file the pages ask for exists", async () => {
  const css = (await readdir("dist")).filter((f) => f.endsWith(".css")), sheets = (await Promise.all(css.map(async (f) => (await fetch(base + "/" + f)).text()))).join("");
  const html = (await Promise.all(["/", "/about", "/help", "/contact", "/privacy", "/terms", "/thanks", "/nope"].map(async (p) => (await fetch(base + p)).text()))).join("");
  assert.equal((await fetch(base + "/favicon.ico")).headers.get("content-type"), "image/x-icon");
  const asked = new Set([...html.matchAll(/(?:href|src|srcset)="(\/[^"#]*)/g), ...sheets.matchAll(/url\("?(\/[^")]+)/g)].map((m) => m[1]));
  assert.ok(asked.size > 20);
  for (const u of asked) assert.equal((await fetch(base + u)).status, 200, u);
  for (const id of ["identity", "accounts", "payments", "orders", "controls", "developers", "price", "join"]) assert.ok(html.includes(`id="${id}"`), id);
  assert.equal((await fetch(base + "/og.png")).headers.get("content-type"), "image/png");
  const picture = await fetch(base + [...asked].find((u) => u.endsWith(".webp")));
  assert.equal(picture.headers.get("content-type"), "image/webp");
  assert.match(picture.headers.get("cache-control"), /immutable/);
});
test("a sign-up is saved with its answers, once", async () => {
  const a = await (await post("/join", { email: " Ana@Example.com ", place: "top" })).json();
  assert.equal(a.ok, true);
  assert.equal((await (await post("/join/answer", { token: a.token, agents: "2-10" })).json()).ok, true);
  await post("/join/answer", { token: a.token, price: "yes" });
  await post("/join/answer", { token: a.token, price: "no", agents: "lots" });
  await post("/join", { email: "ana@example.com" });
  const { people } = await saved();
  assert.equal(people.length, 1);
  assert.deepEqual([people[0].email, people[0].agents, people[0].price], ["ana@example.com", "2-10", "yes"]);
});
test("twenty sign-ups at once all survive", async () => {
  await Promise.all(Array.from({ length: 20 }, (_, i) => site.signups.add(`p${i}@example.com`, "bottom")));
  assert.equal((await saved()).people.length, 21);
  assert.deepEqual((await readdir(dir)).filter((f) => f.endsWith(".tmp")), []);
});
test("bad addresses, bots, other sites and huge bodies are turned away", async () => {
  for (const email of ["", "nope", "a@b", "a b@c.com", '"<x>"@c.com', { a: 1 }]) assert.equal((await post("/join", { email })).status, 422);
  assert.equal((await post("/join", { email: "bot@example.com", website: "x" })).status, 200);
  assert.equal((await post("/join", { email: "x@example.com" }, { Origin: "https://evil.test" })).status, 403);
  assert.equal((await post("/join", { email: "x".repeat(20000) })).status, 400);
  assert.equal((await fetch(base + "/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: "null" })).status, 400);
  assert.ok(!(await saved()).people.some((p) => /bot@|x@example/.test(p.email)));
});
test("without scripts the form still works", async () => {
  const r = await form("/join", { email: "plain@example.com", place: "bottom", website: "" });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get("location"), "/thanks");
  assert.ok((await saved()).people.some((p) => p.email === "plain@example.com"));
});
test("the list needs the password, and the cookie can't be made up", async () => {
  assert.doesNotMatch(await (await fetch(base + "/list")).text(), /ana@/);
  assert.equal((await fetch(base + "/list.csv", { redirect: "manual" })).status, 303);
  assert.equal((await form("/list", { key: "wrong" })).status, 401);
  const until = Date.now() + 1e9;
  assert.doesNotMatch(await (await fetch(base + "/list", { headers: { Cookie: `list=${until}.${"a".repeat(43)}` } })).text(), /ana@/);
  const cookie = (await form("/list", { key: "open sesame" })).headers.get("set-cookie");
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  const page = await (await fetch(base + "/list", { headers: { Cookie: cookie.split(";")[0] } })).text();
  assert.match(page, /ana@example\.com/);
  assert.match(page, /2 to 10/);
  const csv = await fetch(base + "/list.csv", { headers: { Cookie: cookie.split(";")[0] } });
  assert.match(await csv.text(), /"ana@example\.com","2 to 10","Yes"/);
  assert.equal(csv.headers.get("cache-control"), "no-store");
});
test("formulas in the download are made harmless", async () => {
  await site.signups.add("=cmd@example.com", "top");
  const cookie = (await form("/list", { key: "open sesame" })).headers.get("set-cookie").split(";")[0];
  assert.match(await (await fetch(base + "/list.csv", { headers: { Cookie: cookie } })).text(), /"'=cmd@example\.com"/);
});
test("people can take themselves off, and only themselves", async () => {
  const count = (await saved()).people.length;
  assert.equal((await form("/remove", { email: "PLAIN@example.com" })).headers.get("location"), "/removed");
  const { people } = await saved();
  assert.equal(people.length, count - 1);
  assert.ok(!people.some((p) => p.email === "plain@example.com"));
});
test("a message reaches the list, shows as plain text, and goes when the address goes", async () => {
  assert.equal((await form("/write", { email: "Esi@example.com", message: "<script>alert(1)</script> Can I see my details?", website: "" })).headers.get("location"), "/sent");
  for (const bad of [{ email: "nope", message: "hi" }, { email: "esi@example.com", message: "  " }]) assert.equal((await form("/write", bad)).headers.get("location"), "/problem");
  const cookie = (await form("/list", { key: "open sesame" })).headers.get("set-cookie").split(";")[0];
  const page = await (await fetch(base + "/list", { headers: { Cookie: cookie } })).text();
  assert.match(page, /esi@example\.com/);
  assert.match(page, /Can I see my details\?/);
  assert.doesNotMatch(page, /<script>/);
  await form("/remove", { email: "esi@example.com" });
  assert.equal((await saved()).messages.length, 0);
});
test("a list saved before messages existed still opens", async () => {
  const old = await mkdtemp(path.join(os.tmpdir(), "solden-"));
  await writeFile(path.join(old, "signups.json"), JSON.stringify({ people: [{ id: "a", email: "old@example.com", at: "2026-12-13T00:00:00.000Z" }], visits: {} }));
  const s = await createSite({ dataDir: old });
  assert.equal(s.signups.people().length, 1);
  assert.deepEqual(s.signups.messages(), []);
  s.server.emit("close");
  await rm(old, { recursive: true });
});
test("visits count people, not bots or the owner", async () => {
  const n = site.signups.visits(), as = (ua, more = {}) => fetch(base + "/", { headers: { "User-Agent": ua, ...more } });
  await as("Mozilla/5.0 (iPhone)");
  await as("WhatsApp/2.2");
  await as("Googlebot/2.1");
  assert.equal(site.signups.visits(), n + 1);
});
test("nothing outside the site is served", async () => {
  for (const p of ["/../package.json", "/%2e%2e/server.js", "/.parts/Landing.js", "/signups.json", "/fonts/../../server.js", "/%", "/index.html", "/nope"]) assert.equal((await fetch(base + p)).status, 404, p);
});
test("a broken list stops the server instead of being wiped", async () => {
  const bad = await mkdtemp(path.join(os.tmpdir(), "solden-"));
  await writeFile(path.join(bad, "signups.json"), "{half");
  await assert.rejects(createSite({ dataDir: bad }));
  assert.equal(await readFile(path.join(bad, "signups.json"), "utf8"), "{half");
  await rm(bad, { recursive: true });
});
test("sign-ups from one place are limited", async () => {
  let last;
  for (let i = 0; i < 12; i++) last = await post("/join", { email: `many${i}@example.com` });
  assert.equal(last.status, 429);
});
test("both footers link to Solden elsewhere, and hand five AIs the whole question", async () => {
  for (const p of ["/", "/about"]) {
    const foot = (await (await fetch(base + p)).text()).split("<footer")[1], out = [...foot.matchAll(/<a href="(https:[^"]+)"([^>]*)>/g)];
    assert.equal(out.length, 7, p);
    for (const [, , rest] of out) assert.match(rest, /target="_blank" rel="noopener noreferrer" title="[^"]+" aria-label="[^"]+"/);
    const asked = out.map(([, to]) => new URL(to.replaceAll("&amp;", "&")).searchParams.get("q")).filter(Boolean);
    assert.equal(asked.length, 5);
    assert.equal(new Set(asked).size, 1);
    assert.match(asked[0], /https:\/\/soldenai\.com.*financial services for AI agents/);
  }
});
test("we're emailed about a sign-up once, with its answers, and can reply to it", async () => {
  const own = await mkdtemp(path.join(os.tmpdir(), "solden-mail-")), signups = await openSignups(own), sent = [], M = 6e4, t = Date.now();
  let broken = false;
  const mail = createMail({ signups, siteUrl: "https://example.test", send: async (m) => { if (broken) throw new Error("no"); sent.push(m); } });
  const id = await signups.add("ama@example.com", "top");
  await signups.answer(id, { agents: "2-10", price: "yes" });
  assert.equal(await mail.tick(t + M), false); // still time to answer
  broken = true;
  await assert.rejects(mail.tick(t + 3 * M));
  broken = false;
  assert.equal(await mail.tick(t + 4 * M), false); // not hammering the mail company
  assert.equal(await mail.tick(t + 19 * M), true); // tried again, nothing lost
  assert.deepEqual([sent[0].subject, sent[0].replyTo], ["ama@example.com signed up", "ama@example.com"]);
  assert.match(sent[0].text, /Agents: 2 to 10\n.*: Yes\n[^]*https:\/\/example\.test\/list$/);
  assert.equal(await mail.tick(t + 60 * M), false);
  assert.deepEqual((await openSignups(own)).untold(t + 60 * M), { people: [], messages: [] }); // a restart doesn't send it twice

  for (let i = 0; i < 60; i++) await signups.add(`p${i}@example.com`, "top");
  await signups.write("esi@example.com", "Can I see my details?");
  assert.equal(await mail.tick(t + 90 * M), true);
  assert.deepEqual([sent.length, sent[1].subject, sent[1].replyTo], [2, "60 people signed up, esi@example.com wrote to you", undefined]);
  assert.match(sent[1].text, /And 10 more on the list\.[^]*Can I see my details\?/);

  assert.equal(await signups.remove({ email: "ama@example.com" }), true);
  mail.left("ama@example.com");
  await signups.add("new@example.com", "top");
  assert.equal(await signups.remove({ email: "new@example.com" }), false); // never emailed about, so nothing to delete
  assert.equal(await mail.tick(t + 120 * M), true);
  assert.match(sent[2].text, /ama@example\.com\n\nPlease delete the emails/);
  assert.equal(await mail.tick(t + 200 * M), false);

  await signups.add("quick@example.com", "top");
  const slow = createMail({ signups, siteUrl: "", send: async (m) => { sent.push(m); await signups.remove({ email: "quick@example.com" }); } });
  assert.equal(await slow.tick(t + 300 * M), true); // left while the email was on its way
  assert.equal(await slow.tick(t + 330 * M), true);
  assert.equal(sent.at(-1).subject, "quick@example.com asked to be taken off");
  await rm(own, { recursive: true, force: true });
});
test("the mail company gets the key, our addresses and nothing it repeats back in an error", async () => {
  const real = globalThis.fetch, calls = [];
  try {
    globalThis.fetch = async (url, o) => (calls.push([url, o]), new Response("ama@example.com", { status: calls.length > 1 ? 422 : 200 }));
    const send = resend({ key: "k", from: "Solden <a@example.test>", to: "b@example.test" }), m = { subject: "s", text: "t", replyTo: "ama@example.com" };
    await send(m);
    assert.equal(calls[0][0], "https://api.resend.com/emails");
    assert.equal(calls[0][1].headers.Authorization, "Bearer k");
    assert.deepEqual(JSON.parse(calls[0][1].body), { from: "Solden <a@example.test>", to: ["b@example.test"], subject: "s", text: "t", reply_to: "ama@example.com" });
    await assert.rejects(send(m), (e) => /422/.test(e.message) && !/ama/.test(e.message));
    assert.equal(calls[0][1].headers["Idempotency-Key"], calls[1][1].headers["Idempotency-Key"]);
  } finally {
    globalThis.fetch = real;
  }
});

test("every page offers an icon in a format search engines take, not only an SVG", async () => { // Google keeps the last one it could read, and others show Google's copy
  for (const p of ["/", "/about", "/developers", "/help", "/contact", "/privacy", "/terms"]) {
    const html = await (await fetch(base + p)).text();
    for (const [href, type, first] of [["/favicon.ico", "image/x-icon", [0, 0, 1, 0]], ["/icon-192.png", "image/png", [0x89, 0x50, 0x4e, 0x47]]]) {
      assert.match(html, new RegExp(`<link rel="icon" href="${href}"`), `${p} ${href}`);
      const r = await fetch(base + href);
      assert.equal(r.status, 200);
      assert.equal(r.headers.get("content-type"), type);
      assert.deepEqual([...new Uint8Array(await r.arrayBuffer())].slice(0, 4), first);
    }
  }
});

test("the icon is still at the addresses search engines saved from the site before", async () => {
  for (const f of ["apple-touch-icon.png", "favicon-32x32.png", "favicon-16x16.png"]) {
    const r = await fetch(base + "/assets/" + f);
    assert.equal(r.status, 200, f);
    assert.equal(r.headers.get("content-type"), "image/png", f);
  }
});
