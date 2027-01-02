# Solden's website

The site at [soldenai.com](https://soldenai.com): financial services for AI agents.

    npm install
    npm run dev     # http://localhost:4390, list password "local"
    npm test

## How it's made

- `site/` is the pages: home, about, developers, help, contact and status, one stylesheet, `site.js` for what moves, `join.js` for the sign-up, and the pictures in `w/`.
- `build.mjs` writes `dist/`. Pictures, styles and scripts get their contents in their names, so browsers can keep them.
- `pages/` is the words of privacy and terms, and `llms.txt`, which AIs read. `build.mjs` makes `sitemap.xml` and `security.txt`. Security.txt is good for a year from the last build.
- `src/` is the look of the small pages: privacy, thanks, not found and the list.
- `server.js`, `signups.js`, `list.js` and `mail.js` run it, with no packages.
- `tests/walk.mjs` uses the running site as a visitor would. `tests/share.mjs` makes the picture shown when a link is shared.

Larkfield, its agents and their payments are made up. Keep real names and figures off the page.

## Running it

| Setting | What it does |
| --- | --- |
| `DATA_DIR` | Where sign-ups are kept. On Railway it's the attached volume, found by itself. The server won't start without one. |
| `LIST_KEY` | The password for `/list`. Without it there is no list. |
| `SITE_URL` | The site's own address, for link previews. |
| `SITE_PUBLIC=1` | Lets search engines list the site. |
| `RESEND_API_KEY`, `MAIL_FROM`, `MAIL_TO` | Emails `MAIL_TO` about each sign-up, message and removal. Without all three, nobody is emailed. |

A push to `main` goes live.

The site before this one is kept at the tag `finance-site`.
