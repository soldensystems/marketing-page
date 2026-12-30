// Makes public/og.png, the picture shown when somebody shares the link, from the page itself.
import { createRequire } from "node:module"; import { readdirSync } from "node:fs";
const { chromium } = createRequire(process.env.HOME + "/.claude/skills/gstack/package.json")("playwright-core"), dir = process.env.HOME + "/Library/Caches/ms-playwright";
const find = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; if (e.isDirectory()) { const f = find(p); if (f) return f; } else if (/^(chrome-)?headless[-_]shell$/.test(e.name)) return p; } };
const b = await chromium.launch({ executablePath: find(dir) }), p = await b.newPage({ viewport: { width: 1200, height: 630 }, userAgent: "share-bot" });
await p.goto(process.argv[2]); await p.evaluate(() => { document.querySelectorAll("header .t, header .btn, .say .lead, .signup").forEach((e) => (e.style.display = "none")); document.querySelector("header").style.cssText = "height:120px"; document.querySelector("header .logo").style.cssText = "scale:1.35;transform-origin:0 50%"; document.querySelector("h1").style.fontSize = "66px"; });
await p.waitForTimeout(400); await p.screenshot({ path: "public/og.png" }); await b.close();
