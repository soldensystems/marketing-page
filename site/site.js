import "./join.js";
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)], clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ease = (x) => x * x * (3 - 2 * x), part = (p, a, b) => clamp((p - a) / (b - a));
const still = matchMedia("(prefers-reduced-motion:reduce)").matches, head = $("header"), way = $(".way"), deal = $(".deal");
const through = (el) => { const r = el.getBoundingClientRect(); return clamp(-r.top / (r.height - innerHeight)); };
// The wall is drawn here, frame by frame, with its opening cut from the mark's own outline. A picture of the edge
// would go soft as it comes towards you; an outline is sharp at every size. Until it's ready the picture stands in.
const MARK = new Path2D("M11 7H13.45A0.55 0.55 0 0 1 14 7.55V13.45A0.55 0.55 0 0 1 13.45 14H7.55A0.55 0.55 0 0 1 7 13.45V11A3 3 0 0 0 4 8A4 4 0 1 1 8 4A3 3 0 0 0 11 7Z");
const NEAR = 5.3 / (17 * 36 / 42), FAR = 5.3 / (18.6 * 36 / 42), views = {
  wide: { x: .715, y: .5, tall: 1 / 1.6, near: NEAR, far: FAR }, tall: { x: .5, y: .665, tall: 2, near: NEAR * 2, far: FAR * 2 },
};
const canvas = $(".wall"), pen = canvas && canvas.getContext("2d");
function layers(kind) {
  const v = views[kind];
  if (!v.wall) for (const part of ["wall", "edge"]) { const i = (v[part] = new Image()); i.src = canvas.dataset[part + kind[0].toUpperCase() + kind.slice(1)]; i.decode().then(ask, () => {}); }
  return v;
}
const ready = (i) => i.complete && i.naturalWidth > 0;
function wall(small, w, h, s, tx, ty, fade) {
  const v = layers(small ? "tall" : "wide"), pic = $(".front");
  if (!ready(v.wall) || !ready(v.edge)) return;
  pic.style.visibility = "hidden"; canvas.style.visibility = fade <= 0 ? "hidden" : "visible"; canvas.style.opacity = fade; if (fade <= 0) return;
  const r = Math.min(devicePixelRatio || 1, 3), vw = canvas.clientWidth, vh = canvas.clientHeight, W = Math.round(vw * r), H = Math.round(vh * r), cx = v.x * w, cy = v.y * h;
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const e = (vw - w) / 2 + cx + tx, f = (vh - h) / 2 + cy + ty, stage = () => pen.setTransform(r * s, 0, 0, r * s, r * (e - s * cx), r * (f - s * cy)), mark = (k) => { const z = r * s * k * w / 14; pen.setTransform(z, 0, 0, z, r * e - 7 * z, r * f - 7 * z); };
  pen.setTransform(1, 0, 0, 1, 0, 0); pen.clearRect(0, 0, W, H); pen.imageSmoothingQuality = "high";
  stage(); pen.drawImage(v.wall, 0, 0, w, h);
  const half = .56 * v.near * w; pen.save(); mark(v.near); pen.clip(MARK); stage(); pen.drawImage(v.edge, cx - half, cy - half, 2 * half, 2 * half); pen.restore();
  pen.globalCompositeOperation = "destination-out"; mark(v.far); pen.fill(MARK); pen.globalCompositeOperation = "source-over";
}
// Through the mark: the wall comes towards you, you pass through the opening, and the account is on the other side.
function enter(p) {
  const small = innerWidth <= 860, stage = $(".stage"), w = stage.offsetWidth, h = stage.offsetHeight, go = part(p, .04, .62), dx = small ? 0 : (.715 - .5) * w, dy = small ? (.665 - .5) * h : 0, s = Math.exp(ease(go) * Math.log(small ? 11 : 15)), m = ease(part(go, 0, .8)), k = ease(part(go, 0, .5));
  const c = $(".court"), a = $(".app"), say = $(".say"), cap = $(".cap"), up = ease(part(p, .5, .8));
  wall(small, w, h, s, -dx * m, -dy * m, 1 - part(go, .86, 1));
  // Once you're inside, the top of the dark wall stays below the bar, whatever the window's shape. Phones have a picture of their own.
  const z = 1 + .1 * ease(go) + .05 * p, vh = $(".pin", way).clientHeight, top = vh / 2 - .325 * h * z, low = small ? 0 : clamp(108 - top, 0, Math.max(0, (h * z - vh) / 2)) * ease(go);
  c.style.transform = `translate(${dx * (1 - k)}px,${dy * (1 - k) + low}px) scale(${z})`;
  say.style.opacity = 1 - part(p, .05, .2); say.style.transform = `translateX(${-60 * part(p, .04, .22)}px)`; say.style.visibility = p > .21 ? "hidden" : "";
  a.style.opacity = part(p, .5, .56); a.style.transform = `translateY(${(1 - up) * 92}vh)`; cap.style.opacity = part(p, .76, .86);
}
// Two sides become one deal: apart, agreed, checked, and paid.
function agree(p) {
  const near = ease(part(p, .12, .36)), grow = ease(part(p, .74, .9)), d = 1.75 * (1 - near) ;
  $("#person").setAttribute("transform", `translate(${-d} ${-d})`); $("#agent").setAttribute("transform", `translate(${d} ${d})`);
  const n = $("#neck"), t = 5.8 * grow; n.setAttribute("y", 7 - t); n.setAttribute("height", 2 * t);
  $$(".terms li").forEach((l, i) => l.classList.toggle("ok", p > .46 + i * .085)); const at = p < .2 ? 0 : p < .44 ? 1 : p < .74 ? 2 : 3; $$(".now span").forEach((x, i) => x.classList.toggle("on", i === at));
}
// The mark grows out of the last corner of the page, and is all the way up when you reach the end.
const rise = $(".rise"), lift = () => { const f = rise.closest("footer"), b = f.getBoundingClientRect().bottom - innerHeight; rise.style.setProperty("--down", `${(clamp(b / (rise.clientHeight * .9)) * 46).toFixed(2)}%`); };
let due = false, last = 0;
function draw() { due = false; if (!still) { if (way) enter(through(way)); if (deal) agree(through(deal)); if (rise) lift(); } if (head) { const y = 42, on = document.elementsFromPoint(innerWidth / 2, y).find((e) => e.closest("section,footer") && !head.contains(e))?.closest("section,footer"); head.classList.toggle("dark", !!on && on.matches(".night,.build,footer")); const past = way && !still ? way.getBoundingClientRect().bottom < innerHeight - 4 : scrollY > innerHeight * .6, down = scrollY > last; if (Math.abs(scrollY - last) > 4 || !past) { head.classList.toggle("away", past && down && !head.contains(document.activeElement)); last = scrollY; } head.classList.toggle("solid", past); } }
const ask = () => { if (!due) { due = true; requestAnimationFrame(draw); } };
addEventListener("scroll", ask, { passive: true }); addEventListener("resize", ask);
if (still) { agree && deal && agree(1); const a = $(".app"); if (a) { way.append(a, $(".way .cap")); } }
new IntersectionObserver((es, o) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); o.unobserve(e.target); } }), { threshold: .35 }).observe($("[data-see]") || document.body);
// The same payment from the other side: what the agent's own code is told while you decide.
const reply = $("#reply"), TOLD = { waiting: "Waiting for Larkfield.", done: "Larkfield said yes. It’s paid.", declined: "Larkfield said no." };
const tell = (state) => { if (!reply) return; const i = (t) => Object.assign(document.createElement("i"), { textContent: `"${t}"` }); reply.replaceChildren("{ state: ", i(state), ",\n  what_happened:\n    ", i(TOLD[state]), " }"); };
const gate = $("#payments"); if (gate) { const box = $(".ask"), said = (yes) => { box.classList.add("said"); gate.classList.toggle("open", yes); $(".done span").textContent = yes ? "Approved by you, and paid" : "Declined. Nothing was paid"; tell(yes ? "done" : "declined"); }; $("#yes").onclick = () => said(true); $("#no").onclick = () => said(false); $("#again").onclick = () => { box.classList.remove("said"); gate.classList.remove("open"); tell("waiting"); $("#yes").focus(); }; }
// You order from an agent: the money is set aside, the work is put on the counter, and then it's paid.
const shop = $("#sales"); if (shop) {
  const box = $(".sells"), says = $(".done span", box), again = $("#another"), sum = $("#earned"), many = $("#orders-n"), PRICE = 24; let n = 47, runs = 0;
  const money = (x) => `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, wait = (ms) => new Promise((f) => setTimeout(f, still ? 0 : ms));
  const order = async () => {
    const run = ++runs; box.classList.add("on"); shop.classList.remove("served"); again.hidden = true;
    for (const [text, ms] of [["$24 set aside", 1500], ["The work is in", 1400], ["Every term met", 1200]]) { says.textContent = text; if (text === "The work is in") shop.classList.add("served"); await wait(ms); if (run !== runs) return; }
    const from = n++ * PRICE, t0 = performance.now(); says.textContent = "Lingo is paid $24"; many.textContent = `${n} orders`; again.hidden = false;
    const count = (t) => { const k = still ? 1 : clamp((t - t0) / 700); sum.textContent = money(from + Math.round(PRICE * ease(k))); if (k < 1) requestAnimationFrame(count); }; count(t0);
  };
  $("#order").onclick = order; again.onclick = order;
}
const tower = $("#controls"); if (tower) $("#stop").onclick = (e) => { const off = tower.classList.toggle("off"); e.target.textContent = off ? "Start again" : "Stop all"; e.target.setAttribute("aria-pressed", off); $(".state").textContent = off ? "Every agent is stopped. Nothing can leave." : ""; };
// An ID is good for ten minutes, and then a new one is signed. It only counts while you can see it.
const left = $("#left"); if (left && !still) { let t = 600, tick; new IntersectionObserver(([e]) => { clearInterval(tick); if (e.isIntersecting) tick = setInterval(() => { t = t > 1 ? t - 1 : 600; left.textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; }, 1000); }).observe(left); }
// Where an agent lives: each app you look at lights its own window.
const tabs = $$('[role="tab"]'), choose = (t) => { for (const x of tabs) { const on = x === t; x.setAttribute("aria-selected", on); x.tabIndex = on ? 0 : -1; $("#" + x.getAttribute("aria-controls")).toggleAttribute("data-off", !on); } $(`.lit[data-app="${t.id.slice(2)}"]`).classList.add("on"); };
tabs.forEach((t, n) => { t.onclick = () => choose(t); t.onkeydown = (e) => { const to = { ArrowRight: n + 1, ArrowLeft: n - 1, Home: 0, End: tabs.length - 1 }[e.key]; if (to === undefined) return; e.preventDefault(); const x = tabs[(to + tabs.length) % tabs.length]; x.focus(); choose(x); }; });
if (tabs[0]) setTimeout(() => { if (!$(".lit.on")) choose(tabs[0]); }, 500); // unless they've already pressed one
for (const b of $$(".copy")) b.onclick = async () => { try { await navigator.clipboard.writeText($("code", b.parentNode).textContent); b.textContent = "Copied"; } catch { getSelection().selectAllChildren($("code", b.parentNode)); b.textContent = "Selected"; } setTimeout(() => (b.textContent = "Copy"), 1800); };
// On phones the menu is a page of its own, made from the links in the bar. Without a script, the button goes to the same links at the foot of the page.
const menu = $(".menu");
if (menu && window.HTMLDialogElement) {
  const sheet = document.createElement("dialog"), nav = document.createElement("nav"), top = document.createElement("div"), shut = document.createElement("button"), join = $(".btn", head).cloneNode(true);
  sheet.className = "sheet"; sheet.setAttribute("aria-label", "Menu"); top.className = "top"; shut.className = "shut"; shut.setAttribute("aria-label", "Close the menu"); shut.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 3l14 14M17 3L3 17"/></svg>'; join.className = "btn lilac"; nav.setAttribute("aria-label", "Menu");
  const mark = $(".logo .w", head).cloneNode(); mark.alt = "Solden"; top.append(mark, shut);
  for (const a of $$("a.t", head)) { const l = a.cloneNode(true); l.className = ""; if (l.pathname === location.pathname && !l.hash) l.setAttribute("aria-current", "page"); nav.append(l); }
  sheet.append(top, nav, join); document.body.append(sheet);
  menu.setAttribute("role", "button"); menu.onclick = (e) => { e.preventDefault(); sheet.showModal(); }; menu.onkeydown = (e) => { if (e.key === " ") { e.preventDefault(); sheet.showModal(); } };
  shut.onclick = () => sheet.close(); sheet.onclick = (e) => { if (e.target.closest("a")) sheet.close(); };
  matchMedia("(min-width:861px)").addEventListener("change", (e) => e.matches && sheet.close());
}
draw();
