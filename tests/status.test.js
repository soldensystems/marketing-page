import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { openStatus } from "../status.js";

// A pretend app: what answers is switched on and off here.
const pretend = () => {
  const on = { app: true, mcp: true, payments: true, messages: true, notes: [], misses: 0 };
  const get = async (address) => {
    const at = new URL(address).pathname, say = (status, body = "") => new Response(body, { status });
    if (on.misses-- > 0) throw new Error("slow");
    if (!on.app) throw new Error("nobody");
    if (at === "/healthz") return say(200, "ok");
    if (at === "/status.json") return say(200, JSON.stringify({ parts: { payments: on.payments, messages: on.messages }, notes: on.notes }));
    return say(on.mcp ? 401 : 502);
  };
  return { on, get };
};
const page = '<main class="x__OFF__">__SAY__|__LINE__|__AT__|__PARTS__|__WENT__</main>', MIN = 6e4;

test("it sees the app go and come back, tells us once each time, and keeps it", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "solden-status-")), { on, get } = pretend(), mails = [];
  const open = () => openStatus({ dataDir: dir, app: "https://app.test", tell: async (m) => mails.push(m.subject), pause: 0, get });
  let s = await open(), now = Date.parse("2027-01-04T10:00:00Z");
  await s.tick(now);
  assert.match(s.fill(page, now), /^<main class="x">Everything is working\|\|/);
  on.misses = 2; // two slow answers are nothing
  await s.tick((now += MIN));
  assert.deepEqual(mails, []);
  on.app = false;
  await s.tick((now += MIN));
  await s.tick((now += MIN));
  assert.deepEqual(mails, ["Solden isn’t answering"]);
  assert.match(s.fill(page, now), /class="x off night">The app isn’t answering\|<p class="lead">We know/);
  s = await open(); // the website started again in the middle of it
  on.app = true;
  await s.tick((now += MIN));
  assert.deepEqual(mails, ["Solden isn’t answering", "Solden is back"]);
  const html = s.fill(page, now);
  assert.match(html, /Everything is working/);
  assert.match(html, /The app wasn’t answering<\/h3><span class="over">Fixed<\/span><div><p>For 2 minutes/);
  assert.equal(html.match(/<span class="over">/g).length, 1, "what went with the app isn't listed apart");
  assert.match(html, /60% of the time since 4 January 2027/);
  on.payments = false;
  await s.tick((now += MIN));
  on.payments = true; on.mcp = false;
  await s.tick((now += MIN));
  assert.deepEqual(mails.slice(2), ["Payments aren’t working", "Agents can’t connect"]);
  assert.match(s.fill(page, now), /Agents can’t connect/);
  await rm(dir, { recursive: true, force: true });
});

test("what we told customers is shown, and can't be anything but words", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "solden-status-")), { on, get } = pretend();
  const s = await openStatus({ dataDir: dir, app: "https://app.test", pause: 0, get }), now = Date.parse("2027-01-04T10:00:00Z");
  on.notes = [{ id: "1", title: "Payments are <b>slow</b>", at: "2027-01-04T09:50:00Z", ended_at: null, words: [{ says: "We're on it. __WENT__", at: "2027-01-04T09:50:00Z" }] }];
  await s.tick(now);
  const html = s.fill(page, now);
  assert.match(html, /class="x off night">Payments are &#60;b&#62;slow/);
  assert.match(html, /Happening now/);
  assert.doesNotMatch(html, /<b>/);
  on.app = false; // it's remembered when the app can't say it
  await s.tick(now + MIN);
  assert.match(s.fill(page, now + MIN), /Payments are &#60;b/);
  assert.equal(JSON.parse(await readFile(path.join(dir, "status.json"), "utf8")).notes.length, 1);
  for (let d = 1; d < 100; d++) await s.tick(now + d * 864e5);
  assert.ok(Object.keys(s.data.days).length <= 91);
  assert.match(s.fill(page, now + 99 * 864e5), /in the last 90 days/);
  await rm(dir, { recursive: true, force: true });
});
