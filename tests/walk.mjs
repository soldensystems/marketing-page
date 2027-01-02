// Uses the running site as a visitor would: node tests/walk.mjs http://localhost:4391 OUT_FOLDER
import { createRequire } from "node:module"; import { readdirSync } from "node:fs";
const { chromium } = createRequire(process.env.HOME + "/.claude/skills/gstack/package.json")("playwright-core"), dir = process.env.HOME + "/Library/Caches/ms-playwright";
const find = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; if (e.isDirectory()) { const f = find(p); if (f) return f; } else if (/^(chrome-)?headless[-_]shell$/.test(e.name)) return p; } };
const [base, out] = process.argv.slice(2), b = await chromium.launch({ executablePath: find(dir) }), bad = [], said = [];
const is = (what, ok) => (ok ? said : bad).push(what);
for (const [tag, width, height] of [["l", 1440, 900], ["m", 390, 844]]) {
  const p = await b.newPage({ viewport: { width, height }, userAgent: "walk-bot" }); let n = 0;
  const shot = () => p.screenshot({ path: `${out}/${tag}-${String(n++).padStart(2, "0")}.png` });
  p.on("pageerror", (e) => bad.push(tag + " " + e)); p.on("console", (m) => m.type() === "error" && !/40[24]|422/.test(m.text()) && bad.push(tag + " " + m.text()));
  p.on("response", (r) => r.status() >= 400 && !/nope|\/join$/.test(r.url()) && bad.push(`${r.status()} ${r.url()}`));
  const top = p.locator('.signup[data-place="top"]'), low = p.locator('.signup[data-place="bottom"]');
  await p.goto(base); await top.locator("button").click(); is(tag + " empty address is refused", /doesn’t look like/.test(await top.locator(".note").innerText())); await shot();
  await top.getByLabel("Your email").fill(`walk-${tag}@example.com`); is(tag + " the note goes when typing", (await top.locator(".note").textContent()) === "");
  await p.keyboard.press("Enter"); await top.getByText("How many AI agents").waitFor(); await shot();
  is(tag + " both sign-ups move together", await low.getByText("How many AI agents").count() === 1);
  is(tag + " the question has the focus", await p.evaluate(() => document.activeElement.id === "q-top"));
  await top.getByRole("button", { name: "2 to 10" }).click(); await top.getByText("Would you pay $8").waitFor(); await shot();
  await top.getByRole("button", { name: "Yes" }).click(); await top.getByText("We’ll send your invitation to").waitFor(); await shot();
  await p.goto(base + "/about"); await low.getByLabel("Your email").fill(`big-${tag}@example.com`); await low.locator("button").click(); await low.getByRole("button", { name: "100 or more" }).click(); await low.getByText("a price for your company").waitFor(); await low.scrollIntoViewIfNeeded(); await p.waitForTimeout(500); await shot();
  await p.goto(base + "/about"); await p.evaluate(() => (document.documentElement.style.scrollBehavior = "auto")); await p.locator("footer").getByRole("link", { name: "Accounts" }).click(); await p.waitForURL(/#accounts/); await p.waitForFunction(() => { const y = scrollY, same = y === window.lastY; window.lastY = y; return same && y > 0; }, null, { polling: 250, timeout: 6000 }).catch(() => {}); is(tag + " a footer link from About lands on the section", await p.evaluate(() => Math.abs(document.querySelector("#accounts").getBoundingClientRect().top) < 120));
  for (const u of ["/help", "/contact", "/privacy", "/terms", "/thanks", "/nope"]) { await p.goto(base + u); await p.waitForTimeout(250); is(tag + u + " fits", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot(); }
  await p.goto(base + "/help"); await p.getByRole("link", { name: "Staying safe" }).click(); await p.waitForTimeout(900); is(tag + " a topic leads to its answers", await p.evaluate(() => Math.abs(document.querySelector("#safe").getBoundingClientRect().top) < 120)); await p.getByText("I lost my phone").click(); is(tag + " an answer opens", await p.getByText("Sign in with a passkey on another device").isVisible()); await shot();
  await p.getByRole("link", { name: "Write to us" }).click(); await p.waitForURL(/contact/); await p.getByLabel("Your email").fill(`walk-${tag}@example.com`); await p.getByLabel("Your message").fill("How do I add my team?"); await p.getByRole("button", { name: "Send" }).click(); await p.waitForURL(/sent/); is(tag + " a message is sent", await p.getByText("We’ve got your message").first().isVisible()); await shot();
  await p.goto(base + "/privacy"); await p.locator("#off").fill(`big-${tag}@example.com`); await p.getByRole("button", { name: "Take me off the list" }).click(); await p.waitForURL(/removed/); await shot(); await p.close();
}
console.log(said.length, "right", bad.length ? "WRONG: " + JSON.stringify(bad, null, 1) : "and nothing wrong"); await b.close();
