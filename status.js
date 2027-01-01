// Looks at Solden from outside, once a minute, and keeps what it saw in <dataDir>/status.json. The page at /status is made from it, so
// it's still there when the app isn't. When something stops answering, and when it's back, somebody is emailed.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const DAYS = 90, DAY = 864e5;
export const PARTS = [["app", "The app"], ["payments", "Payments"], ["agents", "Agents"], ["messages", "Messages to your code"]];
const GONE = { app: "The app isn’t answering", payments: "Payments aren’t working", agents: "Agents can’t connect", messages: "Messages to your code are late" };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
const longDay = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const moment = (t) => `<time datetime="${new Date(t).toISOString()}">${new Date(t).toLocaleString("en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC</time>`;
const long = (ms) => { const m = Math.max(1, Math.round(ms / 6e4)), say = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`; return m < 60 ? say(m, "minute") : m < 2880 ? say(Math.round(m / 60), "hour") : say(Math.round(m / 1440), "day"); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function openStatus({ dataDir, app, tell = null, pause = 5000, get = fetch }) {
  await mkdir(dataDir, { recursive: true });
  const file = path.join(dataDir, "status.json");
  // What was seen before is worth keeping, and not worth keeping the website shut for.
  const data = await readFile(file, "utf8").then(JSON.parse).catch(() => null) || {};
  data.days ||= {}; data.now ||= {}; data.past ||= []; data.notes ||= [];
  let busy = false;

  const ask = async (address, want, init) => {
    for (let n = 0; ; n++) { // one slow answer is nothing, so it's asked three times before it counts
      try {
        const r = await get(app + address, { ...init, redirect: "manual", signal: AbortSignal.timeout(10000) });
        if (r.status === want) return r;
        await r.body?.cancel();
      } catch { /* asked again */ }
      if (n === 2) return null;
      await wait(pause);
    }
  };

  async function look() {
    const up = await ask("/healthz", 200);
    if (!up) return { app: false, payments: false, agents: false, messages: false };
    await up.body?.cancel();
    const [mcp, calls, said] = await Promise.all([ask("/mcp", 401, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }), ask("/v1/me", 401), ask("/status.json", 200)]);
    await Promise.all([mcp?.body?.cancel(), calls?.body?.cancel()]);
    const own = await said?.json().catch(() => null);
    if (Array.isArray(own?.notes)) data.notes = own.notes.slice(0, 50);
    return { app: true, payments: own?.parts?.payments !== false, agents: Boolean(mcp && calls), messages: own?.parts?.messages !== false };
  }

  async function tick(now = Date.now()) {
    if (busy) return;
    busy = true;
    try {
      const seen = await look(), today = (data.days[dayOf(now)] ||= { looked: 0 }), turned = [];
      data.from ||= new Date(now).toISOString();
      data.at = new Date(now).toISOString();
      today.looked++;
      for (const [part] of PARTS) {
        const ok = seen[part], was = data.now[part];
        if (!ok) today[part] = (today[part] || 0) + 1;
        if (!was || was.ok !== ok) {
          if (was && ok) data.past.unshift({ part, from: was.since, until: data.at });
          if (was || !ok) turned.push([part, ok, was?.since]);
          data.now[part] = { ok, since: data.at };
        }
      }
      for (const d of Object.keys(data.days)) if (now - new Date(d) > DAYS * DAY) delete data.days[d];
      data.past = data.past.filter((p) => now - new Date(p.from) < DAYS * DAY).slice(0, 200);
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(data));
      await rename(temp, file);
      if (turned.length && tell) {
        // When the app goes, everything goes with it: that's one thing to hear about. What broke is said before what's back.
        const whole = turned.find(([p]) => p === "app"), lost = (whole && !whole[1] ? [whole] : turned).filter(([, ok]) => !ok), back = (whole?.[1] ? [whole] : turned).filter(([, ok]) => ok), name = (p) => PARTS.find(([x]) => x === p)[1];
        const again = back.map(([p, , since]) => `${p === "app" ? "Solden is back" : `Working again: ${name(p).toLowerCase()}`}, after ${long(now - new Date(since))}.`);
        await tell({ subject: lost.length ? (lost[0][0] === "app" ? "Solden isn’t answering" : lost.map(([p]) => GONE[p]).join(", ")) : again[0].split(", after")[0], text: [...(lost.length ? ["It was tried three times. We look every minute, and you’ll hear when it’s back."] : []), ...again].join("\n\n") });
      }
    } finally {
      busy = false;
    }
  }

  // fill puts how things are into the page.
  function fill(html, now = Date.now()) {
    const bad = PARTS.filter(([p]) => data.now[p] && !data.now[p].ok), open = data.notes.filter((n) => !n.ended_at), gone = bad.some(([p]) => p === "app");
    const say = gone ? GONE.app : open[0]?.title || (bad[0] ? GONE[bad[0][0]] : "Everything is working");
    const line = open[0] && !gone ? open[0].words[0].says : bad.length ? "We know, and we’re on it." : "";
    const days = Array.from({ length: DAYS }, (_, i) => dayOf(now - (DAYS - 1 - i) * DAY));
    const parts = PARTS.map(([p, name]) => {
      const sum = days.reduce((a, d) => [a[0] + (data.days[d]?.looked || 0), a[1] + (data.days[d]?.[p] || 0)], [0, 0]), share = sum[0] ? Math.floor((1 - sum[1] / sum[0]) * 1e4) / 100 : 100, ok = data.now[p]?.ok !== false;
      const bars = days.map((d) => { const v = data.days[d], off = v?.[p] || 0; return `<i class="${!v ? "none" : off > 30 ? "bad" : off ? "some" : ""}" title="${longDay(d)}: ${!v ? "before we kept this" : off ? `gone for ${long(off * 6e4)}` : "working"}"></i>`; }).join("");
      return `<article${ok ? "" : ' class="off"'}><h3>${name}</h3><p class="is">${ok ? "Working" : "Not working"}</p><div class="bars" aria-hidden="true">${bars}</div><p class="share">${share}% of the time${data.from && now - new Date(data.from) < (DAYS - 1) * DAY ? ` since ${longDay(data.from)}` : " in the last 90 days"}</p></article>`;
    }).join("");
    const went = [...data.notes.map((n) => ({ at: n.at, title: n.title, over: n.ended_at, lines: n.words.map((w) => `<p>${esc(w.says)}</p><small>${moment(w.at)}</small>`).join("") })),
      // The app going takes the rest with it, so only the app is said.
      ...data.past.filter((x) => x.part === "app" || !data.past.some((y) => y.part === "app" && y.from === x.from)).map((x) => ({ at: x.from, title: GONE[x.part].replace("isn’t", "wasn’t").replace("aren’t", "weren’t").replace("can’t", "couldn’t").replace("are late", "were late"), over: x.until, lines: `<p>For ${long(new Date(x.until) - new Date(x.from))}.</p><small>${moment(x.from)}</small>` }))]
      .sort((a, b) => (a.at < b.at ? 1 : -1));
    const list = went.length ? went.map((w) => `<article><h3>${esc(w.title)}</h3>${w.over ? '<span class="over">Fixed</span>' : '<span class="over now">Happening now</span>'}<div>${w.lines}</div></article>`).join("") : `<p class="lead">Nothing has gone wrong${data.from ? ` since ${longDay(data.from)}` : ""}.</p>`;
    const put = { __SAY__: esc(say), __LINE__: line ? `<p class="lead">${esc(line)}</p>` : "", __AT__: data.at ? `<p class="fine">Looked at ${moment(data.at)}</p>` : "", __PARTS__: parts, __WENT__: list, __OFF__: gone || bad.length || open.length ? " off night" : "" };
    return html.replace(/__(SAY|LINE|AT|PARTS|WENT|OFF)__/g, (k) => put[k]);
  }
  return { tick, fill, data };
}
