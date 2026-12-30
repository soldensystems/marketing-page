import { readFileSync } from "node:fs";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const logo = (colour) => readFileSync(new URL(`../site/solden-logo-${colour}.svg`, import.meta.url), "utf8").replace(/^<\?xml.*?\?>\s*/, "");
const olive = logo("olive");

// The small pages: privacy, thanks, not found and the private list. A scene is one line in front of the small house.
export const plain = ({ title, body, css = "/plain.css", scene = false }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192"><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${css}">
</head>
<body${scene ? ' class="scene"' : ""}>
<div class="plain"><a class="word" href="/" aria-label="Solden, home">${olive}</a>
<main>${body}</main></div>
</body>
</html>
`;
