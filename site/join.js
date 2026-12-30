// The sign-up. It saves the email first, then asks two quick questions. The page has two of these
// and they move together. Without this script the form still works: it posts to /join and lands on /thanks.
const SIZES = [["0", "None yet"], ["1", "1"], ["2-10", "2 to 10"], ["11-99", "11 to 99"], ["100+", "100 or more"]];
const PRICES = [["yes", "Yes"], ["maybe", "Maybe"], ["no", "No"]];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/, WRONG = "That doesn’t look like an email address. Check it and try again.";
const places = [...document.querySelectorAll(".signup")];
let token = "", agents = "", email = "";

async function post(path, body) {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
}
const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

// Every sign-up on the page shows the same step; only the one being used takes the focus.
function show(from, title, key, options = []) {
  for (const place of places) {
    const q = make("p", { className: "q", tabIndex: -1, id: `q-${place.dataset.place}` }, title);
    const picks = make("div", { className: "picks" }, ...options.map(([value, label]) => make("button", { type: "button", onclick: () => answer(place, key, value) }, label)));
    picks.setAttribute("role", "group"); picks.setAttribute("aria-labelledby", q.id);
    place.replaceChildren(make("div", { className: "card" }, make("p", { className: "yes" }, options.length ? (key === "agents" ? "Thank you. Two quick questions." : "And the last one.") : "Thank you."), q, ...(options.length ? [picks] : [])));
    if (place === from) q.focus({ preventScroll: true });
  }
}
// An answer that doesn't save never blocks the visitor: the email is already on the list.
function answer(from, key, value) {
  post("/join/answer", { token, [key]: value }).catch(() => {});
  if (key === "agents") agents = value;
  if (key === "agents" && value !== "100+") return show(from, "Your first agent is free. Would you pay $8 a month for each one after it?", "price", PRICES);
  show(from, agents === "100+" ? "We’ll write to you about a price for your company." : `We’ll send your invitation to ${email}.`);
}

for (const place of places) {
  const form = place.querySelector("form"), input = form.elements.email, button = form.querySelector("button"), note = place.querySelector(".note"), says = button.textContent;
  let busy = false;
  form.noValidate = true;
  input.addEventListener("input", () => (note.textContent = ""));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    email = input.value.trim();
    if (!EMAIL.test(email)) { note.textContent = WRONG; return input.focus(); }
    busy = true; note.textContent = ""; button.textContent = "Saving…";
    const r = await post("/join", { email, place: place.dataset.place, website: form.elements.website.value }).catch(() => ({ status: 0 }));
    busy = false; button.textContent = says;
    if (r.ok) { token = r.token; return show(place, "How many AI agents do you have?", "agents", SIZES); }
    note.textContent = r.status === 422 ? WRONG : r.status === 429 ? "That’s a lot of sign-ups from one place. Try again in an hour." : "That didn’t save. Check your connection and try again.";
  });
}
