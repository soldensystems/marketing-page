// Who signed up, kept in one file on the server's own disk (<dataDir>/signups.json). A sign-up
// is saved the moment the email arrives; the two answers are added to it afterwards. Writes are
// queued and go through a temporary file, so a crash never leaves half a list.

import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const EMAIL = /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]{1,190}\.[^\s@<>"',;.]{2,24}$/;
const ANSWERS = { agents: ["0", "1", "2-10", "11-99", "100+"], price: ["yes", "maybe", "no"] };
export const tidyEmail = (v) => {
  const email = typeof v === "string" ? v.trim().toLowerCase() : "";
  return email.length <= 254 && EMAIL.test(email) ? email : "";
};

export async function openSignups(dataDir) {
  await mkdir(dataDir, { recursive: true });
  const file = path.join(dataDir, "signups.json");
  const raw = await readFile(file, "utf8").catch((e) => {
    if (e.code === "ENOENT") return "";
    throw e;
  });
  // A list that can't be read must stop the server, not be replaced by an empty one.
  const data = raw ? JSON.parse(raw) : { people: [], visits: {} };
  data.messages ||= [];
  let queue = Promise.resolve(), visitsDirty = false;

  function save() {
    const done = queue.then(async () => {
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(data, null, 1), { mode: 0o600 });
      await rename(temp, file);
    });
    queue = done.catch(() => {});
    return done;
  }

  return {
    async add(email, place) {
      let person = data.people.find((p) => p.email === email);
      if (!person) {
        person = { id: randomBytes(18).toString("base64url"), email, at: new Date().toISOString(), place: place === "bottom" ? "bottom" : "top" };
        data.people.push(person);
        try {
          await save();
        } catch (e) {
          data.people = data.people.filter((p) => p !== person);
          throw e;
        }
      }
      return person.id;
    },
    async answer(id, answers) {
      const person = data.people.find((p) => p.id === id);
      if (!person) return false;
      let changed = false;
      for (const [key, allowed] of Object.entries(ANSWERS)) {
        if (allowed.includes(answers[key]) && person[key] === undefined) {
          person[key] = answers[key];
          changed = true;
        }
      }
      if (changed) await save();
      return true;
    },
    async write(email, text) {
      const message = { id: randomBytes(18).toString("base64url"), email, at: new Date().toISOString(), text };
      data.messages.push(message);
      try {
        await save();
      } catch (e) {
        data.messages = data.messages.filter((m) => m !== message);
        throw e;
      }
    },
    // Who we haven't been emailed about yet, once they've had time to answer the two questions.
    untold(before) {
      const waiting = (x) => !x.told && Date.parse(x.at) <= before;
      return { people: data.people.filter(waiting), messages: data.messages.filter(waiting) };
    },
    // Gives back anyone who left while the email was on its way.
    async told(them) {
      for (const x of them) x.told = true;
      await save();
      return them.filter((x) => !data.people.includes(x) && !data.messages.includes(x));
    },
    // Taking an address off takes everything that came with it, messages too. Says whether we'd been
    // emailed about any of it.
    async remove(test) {
      const count = () => data.people.length + data.messages.length, before = count();
      const keep = (x) => !((test.email && x.email === test.email) || (test.id && x.id === test.id));
      const told = [...data.people, ...data.messages].some((x) => x.told && !keep(x));
      data.people = data.people.filter(keep);
      data.messages = data.messages.filter(keep);
      if (count() !== before) await save();
      return told;
    },
    visit() {
      const day = new Date().toISOString().slice(0, 10);
      data.visits[day] = (data.visits[day] || 0) + 1;
      visitsDirty = true;
    },
    async flush() {
      if (!visitsDirty) return;
      visitsDirty = false;
      await save();
    },
    people: () => [...data.people].reverse(),
    messages: () => [...data.messages].reverse(),
    visits: () => Object.values(data.visits).reduce((a, b) => a + b, 0),
  };
}
