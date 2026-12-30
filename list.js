// The private list at /list: who signed up and what they said. One password (LIST_KEY), one
// signed cookie, and nothing on it is ever cached or indexed.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { esc, plain } from "./src/shell.mjs";

const DAYS = 30;
export const SAY = { agents: { 0: "None yet", 1: "1", "2-10": "2 to 10", "11-99": "11 to 99", "100+": "100 or more" }, price: { yes: "Yes", maybe: "Maybe", no: "No" } };
const same = (a, b) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

export function createList({ key, signups, limited }) {
  const sign = (until) => createHmac("sha256", `list:${key}`).update(String(until)).digest("base64url");
  const allowed = (req) => {
    const m = (req.headers.cookie || "").match(/(?:^|;\s*)list=(\d{13})\.([\w-]{43})(?:;|$)/);
    return Boolean(m && Number(m[1]) > Date.now() && same(m[2], sign(m[1])));
  };
  const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  // A cell that starts like a formula would run in a spreadsheet, so it gets a quote in front.
  const cell = (v) => `"${String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;

  const door = (wrong) => plain({ title: "Solden’s list", body: `<h1>The list</h1><p>${wrong ? "That isn’t the password. Try again." : "Enter the password to see who signed up."}</p><form class="form" method="post" action="/list"><label class="sr" for="key">Password</label><input id="key" name="key" type="password" required autocomplete="current-password" placeholder="Password"><button type="submit">Open</button></form>` });

  function table() {
    const people = signups.people(), seen = signups.visits(), yes = people.filter((p) => p.price === "yes").length, asked = people.filter((p) => p.price).length;
    const sums = [[people.length, people.length === 1 ? "person signed up" : "people signed up"], [seen, seen === 1 ? "visit to the page" : "visits to the page"], [asked ? `${yes} of ${asked}` : "0", "would pay $8 an agent"], [people.filter((p) => p.agents === "100+").length, "have 100 agents or more"]];
    const bin = (x) => `<form method="post" action="/list/remove"><input type="hidden" name="id" value="${esc(x.id)}"><button type="submit" aria-label="Remove ${esc(x.email)}">Remove</button></form>`;
    const notes = signups.messages().map((m) => `<article class="note"><p><a href="mailto:${esc(m.email)}">${esc(m.email)}</a> ${day(m.at)}</p><p class="said">${esc(m.text)}</p>${bin(m)}</article>`).join("");
    const rows = people.map((p) => `<tr><td>${day(p.at)}</td><td><a href="mailto:${esc(p.email)}">${esc(p.email)}</a></td><td>${esc(SAY.agents[p.agents] ?? "")}</td><td>${esc(SAY.price[p.price] ?? "")}</td><td>${bin(p)}</td></tr>`).join("");
    return plain({ title: "Solden’s list", body: `<div class="bar"><h1>The list</h1><a class="button" href="/list.csv">Download it</a></div><div class="sums">${sums.map(([n, what]) => `<div><b>${n}</b>${what}</div>`).join("")}</div>${people.length ? `<div class="wide"><table><thead><tr><th scope="col">Joined</th><th scope="col">Email</th><th scope="col">Agents</th><th scope="col">Pay $8?</th><th scope="col"><span class="sr">Remove</span></th></tr></thead><tbody>${rows}</tbody></table></div>` : "<p>Nobody yet. Send someone the page.</p>"}${notes ? `<h2>Messages</h2>${notes}` : ""}` });
  }

  return {
    allowed,
    async handle({ req, url, body, secure, ip }) {
      const page = (status, html, more = {}) => ({ status, type: "text/html; charset=utf-8", body: html, headers: { "Cache-Control": "no-store", ...more } });
      const go = (to, more = {}) => ({ status: 303, body: "", headers: { Location: to, "Cache-Control": "no-store", ...more } });
      if (url.pathname === "/list" && req.method === "POST") {
        if (limited(`list:${ip}`, 10)) return page(429, door(true));
        if (!same(String(body.key || ""), key)) return page(401, door(true));
        const until = Date.now() + DAYS * 864e5;
        return go("/list", { "Set-Cookie": `list=${until}.${sign(until)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${DAYS * 86400}${secure ? "; Secure" : ""}` });
      }
      if (!allowed(req)) return url.pathname === "/list" ? page(200, door(false)) : go("/list");
      if (url.pathname === "/list.csv") {
        const lines = signups.people().map((p) => [p.at, p.email, SAY.agents[p.agents], SAY.price[p.price], p.place].map(cell).join(","));
        return { status: 200, type: "text/csv; charset=utf-8", body: "﻿" + ["Joined,Email,Agents,Would pay $8,Form", ...lines].join("\r\n") + "\r\n", headers: { "Cache-Control": "no-store", "Content-Disposition": 'attachment; filename="solden-list.csv"' } };
      }
      if (url.pathname === "/list/remove" && req.method === "POST") {
        await signups.remove({ id: String(body.id || "") || null });
        return go("/list");
      }
      return url.pathname === "/list" ? page(200, table()) : go("/list");
    },
  };
}
