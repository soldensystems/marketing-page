// Emails us who signed up, who wrote, and who asked to be taken off. A sign-up waits two minutes so
// the two answers can come with it, and emails are at least a quarter of an hour apart: a busy day
// makes them longer, not more. Anything that couldn't be sent stays marked as unsent and is tried again.

import { createHash } from "node:crypto";
import { SAY } from "./list.js";

const MINUTE = 6e4, MOST = 50;

export const resend = ({ key, from, to }) => async ({ subject, text, replyTo }) => {
  const body = JSON.stringify({ from, to: [to], subject, text, ...(replyTo && { reply_to: replyTo }) });
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": createHash("sha256").update(body).digest("hex") },
    body,
    signal: AbortSignal.timeout(10000),
  });
  // Only the number: what a mail company writes back can repeat somebody's address.
  if (!r.ok) throw new Error(`the mail company answered ${r.status}`);
};

const when = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
const many = (n, one, more) => (n === 1 ? one : `${n} ${more}`);

export function compose({ people, messages, gone }, siteUrl) {
  const first = [...people, ...messages, ...gone][0].email, alone = people.length + messages.length + gone.length === 1;
  const subject = [
    people.length && many(people.length, `${people[0]?.email} signed up`, "people signed up"),
    messages.length && many(messages.length, `${messages[0]?.email} wrote to you`, "people wrote to you"),
    gone.length && many(gone.length, `${gone[0]?.email} asked to be taken off`, "people asked to be taken off"),
  ].filter(Boolean).join(", ");
  const parts = [
    ...people.slice(0, MOST).map((p) => [p.email, `Agents: ${SAY.agents[p.agents] ?? "didn’t say"}`, `Would pay $8 a month for each one after the first: ${SAY.price[p.price] ?? "didn’t say"}`, `Signed up ${when(p.at)}`].join("\n")),
    ...(people.length > MOST ? [`And ${people.length - MOST} more on the list.`] : []),
    ...messages.slice(0, MOST).map((m) => `${m.email} wrote, ${when(m.at)}:\n\n${m.text}`),
    ...(messages.length > MOST ? [`And ${messages.length - MOST} more messages on the list.`] : []),
    ...(gone.length ? [`Taken off the list because they asked:\n${gone.map((g) => g.email).join("\n")}\n\nPlease delete the emails you have about them. That’s what our privacy page promises.`] : []),
    `The list: ${siteUrl}/list`,
  ];
  return { subject, text: parts.join("\n\n"), ...(alone && { replyTo: first }) };
}

export function createMail({ signups, send, siteUrl, wait = 2 * MINUTE, gap = 15 * MINUTE }) {
  let next = 0, busy = false;
  const gone = [];
  return {
    // Somebody we were emailed about has left. Kept only until we've been told.
    left: (email) => gone.push({ email }),
    async tick(now = Date.now()) {
      if (busy || now < next) return false;
      const { people, messages } = signups.untold(now - wait), leaving = [...gone];
      if (!people.length && !messages.length && !leaving.length) return false;
      busy = true;
      next = now + gap;
      try {
        await send(compose({ people, messages, gone: leaving }, siteUrl));
        gone.splice(0, leaving.length);
        for (const x of await signups.told([...people, ...messages])) gone.push({ email: x.email });
        return true;
      } finally {
        busy = false;
      }
    },
  };
}
