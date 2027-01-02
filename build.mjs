// npm run build: site/ → dist/. The finished pages, one stylesheet, one script, and the small pages.
// Everything is served from our own address: no outside fonts, pictures or scripts.

import { build as bundle, transform } from "esbuild";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { brotliCompress, gzip } from "node:zlib";
import { plain } from "./src/shell.mjs";

const PAGES = ["index.html", "about.html", "developers.html", "status.html", "help.html", "contact.html"];

const root = path.dirname(fileURLToPath(import.meta.url));
const at = (...p) => path.join(root, ...p), text = (...p) => readFile(at(...p), "utf8");
const out = at("dist"), hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 10);

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, "i"), { recursive: true });
await cp(at("public"), out, { recursive: true });

// Pictures get their contents in their name, so a browser can keep them for good.
const pictures = new Map();
for (const from of [...(await readdir(at("site/w"))).map((f) => `w/${f}`), "solden-logo-olive.svg", "solden-logo-white.svg"]) {
  const bytes = await readFile(at("site", from)), { name, ext } = path.parse(from), to = `i/${name}.${hash(bytes)}${ext}`;
  await writeFile(path.join(out, to), bytes);
  pictures.set(from, "/" + to);
}
const used = new Set();
const point = (s) => s.replace(/(["'(])(w\/[\w-]+\.webp|solden-logo-\w+\.svg)(?=["')])/g, (_, q, f) => {
  if (!pictures.has(f)) throw new Error(`there's no picture called ${f}`);
  used.add(f);
  return q + pictures.get(f);
});
const small = async (css) => (await transform(css.replaceAll("url(fonts/", "url(/fonts/"), { loader: "css", minify: true })).code;

const siteCss = await text("site/site.css");
const css = await small(point(siteCss)), plainCss = await small(point(siteCss + (await text("src/plain.css"))));
const script = (await bundle({ entryPoints: [at("site/site.js")], bundle: true, minify: true, format: "iife", target: ["es2021", "safari15"], write: false })).outputFiles[0].text;
const cssName = `site.${hash(css)}.css`, jsName = `site.${hash(script)}.js`;
const files = { [cssName]: css, [jsName]: script, "plain.css": plainCss };
// The pages that aren't the way in share one menu and one foot: the status page's.
const shared = await text("site/status.html"), part = (tag) => shared.match(new RegExp(`<${tag} id=[^]*</${tag}>`))[0];
for (const page of PAGES) files[page] = point((await text("site", page)).replace("<!--header-->", part("header")).replace("<!--footer-->", part("footer"))).replace('href="site.css"', `href="/${cssName}"`).replace('src="site.js"', `src="/${jsName}"`);


// What search engines, AIs and security researchers look for. The server fills in the address.
files["sitemap.xml"] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${["/", "/about", "/developers", "/help", "/contact", "/status", "/privacy", "/terms"].map((p) => `<url><loc>__SITE__${p}</loc></url>\n`).join("")}</urlset>\n`;
files["llms.txt"] = await text("pages/llms.txt");
files["security.txt"] = `Contact: mailto:hello@soldenai.com\nContact: __SITE__/contact\nExpires: ${new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10)}T00:00:00Z\nPreferred-Languages: en\nCanonical: __SITE__/.well-known/security.txt\n`;

const back = `<p><a class="btn" href="/">Back to the page</a></p>`, scene = true;
files["privacy.html"] = plain({ title: "Privacy at Solden", body: await text("pages/privacy.html") });
files["terms.html"] = plain({ title: "Terms of Solden", body: await text("pages/terms.html") });
files["thanks.html"] = plain({ scene, title: "Thank you", body: `<h1>Thank you</h1><p>We’ll send your invitation by email.</p>${back}` });
files["removed.html"] = plain({ scene, title: "You’re off the list", body: `<h1>You’re off the list</h1><p>If that address was on it, we’ve deleted it and everything that came with it.</p>${back}` });
files["sent.html"] = plain({ scene, title: "We’ve got your message", body: `<h1>We’ve got your message</h1><p>We’ll write back to the email address you gave us.</p>${back}` });
files["problem.html"] = plain({ scene, title: "That didn’t work", body: `<h1>That didn’t work</h1><p>Check that you filled everything in, then try again. If you’ve tried many times, wait an hour first.</p>${back}` });
files["404.html"] = plain({ scene, title: "Not found", body: `<h1>There’s nothing here</h1><p>The page may have moved.</p><p><a class="btn" href="/">Go to Solden</a></p>` });

for (const f of pictures.keys()) if (!used.has(f)) throw new Error(`${f} isn't used on any page`);
for (const [name, body] of Object.entries(files)) {
  await writeFile(path.join(out, name), body);
  if (body.includes("__SITE__")) continue; // the server fills in its own address first
  await writeFile(path.join(out, name + ".br"), await promisify(brotliCompress)(body));
  await writeFile(path.join(out, name + ".gz"), await promisify(gzip)(body));
}
console.log(`built: styles ${(css.length / 1024).toFixed(0)} KB, script ${(script.length / 1024).toFixed(0)} KB, ${pictures.size} pictures`);
