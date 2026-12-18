// Page content works without this file. Protected contact requests need JavaScript; email is always available.
// The mobile menu is a <details> element and needs no script; this file only adds closing on Escape, on a click
// outside it and on choosing one of its links.

const loadedAt = Date.now();

document.documentElement.classList.add("js");

// Analytics: Umami (cookieless) when its script is present; nothing otherwise.
function track(name, data) {
  if (window.umami && typeof window.umami.track === "function") {
    window.umami.track(name, data);
  }
}

for (const el of document.querySelectorAll("[data-cta]")) {
  el.addEventListener("click", () => track("cta_click", { cta: el.dataset.cta }));
}

// Mobile menu: close an open <details class="nav-menu"> on Escape (returning focus to its summary) and on click outside.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  for (const menu of document.querySelectorAll("details.nav-menu[open]")) {
    menu.open = false;
    const summary = menu.querySelector("summary");
    if (summary) summary.focus();
  }
});
document.addEventListener("click", (event) => {
  for (const menu of document.querySelectorAll("details.nav-menu[open]")) {
    if (!menu.contains(event.target)) menu.open = false;
  }
});
// An in-page link (Request an invite) would otherwise leave the menu open over the section it scrolled to.
for (const link of document.querySelectorAll("details.nav-menu nav a")) {
  link.addEventListener("click", () => {
    const menu = link.closest("details");
    if (menu) menu.open = false;
  });
}

// Reveal sections as they enter the viewport. Respects reduced-motion through CSS.
const reveals = document.querySelectorAll(".reveal");
if (reveals.length && "IntersectionObserver" in window) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        }
      }
    },
    { rootMargin: "0px 0px -10% 0px", threshold: 0.08 }
  );
  for (const el of reveals) io.observe(el);
} else {
  for (const el of reveals) el.classList.add("in");
}

// Contact protection loads once, only on pages with an invite form. The public config contains no secret.
// Both network operations are bounded so a blocked script or unavailable endpoint has an email fallback.
async function contactJson(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      fetch(url, { ...options, signal: controller.signal }).then(async (response) => ({
        response,
        body: await response.json().catch(() => ({})),
      })),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("Contact request timed out"));
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

let turnstileLoad;
let turnstileLoadAttempt = 0;
function loadTurnstile() {
  if (turnstileLoad) return turnstileLoad;
  turnstileLoad = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    let settled = false;
    const callbackName = `soldenTurnstileLoaded${++turnstileLoadAttempt}`;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
      delete window[callbackName];
      if (error) {
        script.remove();
        reject(error);
      } else {
        resolve(window.turnstile);
      }
    };
    const timer = setTimeout(() => finish(new Error("Verification script timed out")), 10000);
    // Cloudflare rejects ready() for an async/defer script. Its named onload
    // callback signals API readiness, independently of the script element's load event.
    // Use a different name per retry so a late old callback cannot settle a new load.
    window[callbackName] = () => {
      if (settled) return;
      if (!window.turnstile || typeof window.turnstile.render !== "function") {
        finish(new Error("Verification script unavailable"));
        return;
      }
      finish();
    };
    script.src = `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=${callbackName}`;
    script.async = true;
    script.onerror = () => finish(new Error("Verification script blocked"));
    document.head.appendChild(script);
  }).catch((error) => {
    turnstileLoad = null; // A deliberate retry can recover from a blocked or interrupted load.
    throw error;
  });
  return turnstileLoad;
}

let contactProtection;
function loadContactProtection() {
  if (contactProtection) return contactProtection;
  contactProtection = (async () => {
    const { response, body } = await contactJson("/api/contact-config", {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok || typeof body.siteKey !== "string" || !body.siteKey.trim() || body.action !== "contact") {
      throw new Error("Contact protection unavailable");
    }
    const api = await loadTurnstile();
    return { api, siteKey: body.siteKey, action: body.action };
  })().catch((error) => {
    contactProtection = null;
    throw error;
  });
  return contactProtection;
}

// Each form owns its token and widget. The server must independently verify every token.
for (const [index, form] of [...document.querySelectorAll("[data-contact-form]")].entries()) {
  const status = form.querySelector("[data-form-status]");
  const submit = form.querySelector('button[type="submit"]');
  const widget = form.querySelector("[data-turnstile]");
  const verificationStatus = form.querySelector("[data-verification-status]");
  const retry = form.querySelector("[data-verification-retry]");
  const done = form.parentElement && form.parentElement.querySelector("[data-form-done]");
  let sending = false;
  let completed = false;
  let initialising = false;
  let protection;
  let widgetId = null;
  let token = "";
  let tokenExpiresAt = 0;

  const FALLBACK_FAILURE = "Not sent. Please try again in a few minutes, or email hello@soldenai.com.";
  const VERIFICATION_FAILURE = "Verification is unavailable. Please retry verification, or email hello@soldenai.com.";

  // Live regions exist in the original markup, before their first announcement.
  if (status && !status.id) status.id = `form-status-${index}`;
  if (verificationStatus) {
    verificationStatus.id = `verification-status-${index}`;
    if (submit) submit.setAttribute("aria-describedby", verificationStatus.id);
  }
  const fields = [
    ["name", "Name"],
    ["company", "Company"],
    ["email", "Work email"],
    ["message", "How your close runs today"],
  ];
  function markInvalid(message) {
    for (const [name, label] of fields) {
      const input = form.elements.namedItem(name);
      if (!input) continue;
      const named = message.includes(label) || (name === "email" && /work email/i.test(message) && !/^Please fill in/.test(message));
      if (named) {
        input.setAttribute("aria-invalid", "true");
        if (status) input.setAttribute("aria-describedby", status.id);
      } else {
        input.removeAttribute("aria-invalid");
        input.removeAttribute("aria-describedby");
      }
    }
  }

  function show(message, failed) {
    if (!status) return;
    status.setAttribute("role", failed ? "alert" : "status");
    status.textContent = message;
    if (failed) markInvalid(message);
  }

  function settle(message, failed) {
    show(message, failed);
    if (!status) return;
    status.setAttribute("tabindex", "-1");
    status.focus();
  }

  function updateSubmit() {
    if (submit) submit.disabled = sending || completed || !token;
    if (retry) retry.disabled = sending || initialising || completed;
  }

  function verification(message, canRetry = false) {
    if (verificationStatus) verificationStatus.textContent = message;
    if (retry) retry.hidden = !canRetry;
    updateSubmit();
  }

  function clearToken() {
    token = "";
    tokenExpiresAt = 0;
    updateSubmit();
  }

  function resetVerification() {
    clearToken();
    if (completed) return;
    verification("Please complete the verification below.");
    try {
      if (!protection || widgetId === null) throw new Error("Verification unavailable");
      protection.api.reset(widgetId);
    } catch {
      // A removed or broken widget needs a fresh render, rather than endless failed resets.
      try { protection?.api.remove(widgetId); } catch { /* The widget may already be gone. */ }
      widgetId = null;
      verification(VERIFICATION_FAILURE, true);
    }
  }

  async function initialiseVerification() {
    if (initialising || completed) return;
    initialising = true;
    clearToken();
    verification("Loading verification.");
    try {
      if (!widget) throw new Error("Verification container missing");
      protection = await loadContactProtection();
      verification("Please complete the verification below.");
      widgetId = protection.api.render(widget, {
        sitekey: protection.siteKey,
        action: protection.action,
        theme: "dark",
        // Flexible widgets have a 300px minimum; compact also fits small phone layouts.
        size: widget.clientWidth >= 300 ? "flexible" : "compact",
        tabindex: 0,
        "response-field": false, // Keep the token in memory and add it explicitly to JSON.
        retry: "auto",
        "refresh-expired": "auto",
        "refresh-timeout": "auto",
        callback: (value) => {
          if (sending || completed) return;
          if (typeof value !== "string" || !value) {
            clearToken();
            verification(VERIFICATION_FAILURE, true);
            return;
          }
          token = value;
          // Also check age on submit, in case a sleeping tab delayed the expiry callback.
          tokenExpiresAt = Date.now() + 290000;
          verification("Verification complete. You can request an invite.");
        },
        "expired-callback": () => {
          if (completed) return;
          clearToken();
          verification("Verification expired. Please verify again.", true);
        },
        "error-callback": () => {
          if (completed) return;
          clearToken();
          verification(VERIFICATION_FAILURE, true);
        },
        "timeout-callback": () => {
          if (completed) return;
          clearToken();
          verification("Verification timed out. Please verify again.", true);
        },
        "unsupported-callback": () => {
          if (completed) return;
          clearToken();
          verification("This browser cannot complete verification. Please email hello@soldenai.com.");
        },
      });
      if (widgetId === null || widgetId === undefined) throw new Error("Verification did not start");
    } catch {
      widgetId = null;
      verification(VERIFICATION_FAILURE, true);
    } finally {
      initialising = false;
      updateSubmit();
    }
  }

  if (retry) retry.addEventListener("click", () => {
    if (sending || initialising || completed) return;
    if (widgetId !== null) resetVerification();
    else initialiseVerification();
  });

  // A plain post from an old cached page still gets a clear failure, never a verification bypass.
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("sent") === "0") {
      const reasons = {
        invalid: "Not sent. Please check your name, work email and message, then try again.",
        limit: "Not sent. Too many messages from this connection. Please email hello@soldenai.com.",
        origin: "Not sent. Please use the form on this page, or email hello@soldenai.com.",
        config: "Not sent. The contact form is unavailable right now. Please email hello@soldenai.com.",
        verification: "Not sent. Please complete verification and try again, or email hello@soldenai.com.",
        delivery: "Not sent. Your message could not be delivered. Please try again in a few minutes, or email hello@soldenai.com.",
      };
      settle(reasons[params.get("why")] || FALLBACK_FAILURE, true);
    }
  } catch {
    // URLSearchParams unavailable: nothing to explain.
  }

  form.addEventListener("reset", () => {
    if (!sending && !completed) resetVerification();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (sending || completed) return;
    if (!token || Date.now() >= tokenExpiresAt) {
      if (token) resetVerification();
      settle("Not sent. Please complete verification below, or email hello@soldenai.com.", true);
      return;
    }
    const data = Object.fromEntries(new FormData(form).entries());
    data.source = form.dataset.source || "site";
    data.t = Date.now() - loadedAt; // elapsed milliseconds since page load, never a timestamp
    data["cf-turnstile-response"] = token;
    sending = true;
    clearToken(); // Never reuse a submitted token, even if the response is lost.
    if (submit) submit.setAttribute("aria-busy", "true");
    markInvalid("");
    show("Sending.", false);
    try {
      const { response, body } = await contactJson(form.action, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(data),
      }, 35000);
      if (response.ok) {
        completed = true;
        form.reset();
        if (done) {
          if (status) status.textContent = "";
          form.hidden = true;
          done.hidden = false;
          done.focus();
        } else {
          settle(body.message || "Invite requested. We reply within two business days.", false);
        }
        // Analytics must never turn successful delivery into a retry.
        try { track("contact_submitted", { source: data.source }); } catch { /* Optional analytics. */ }
      } else {
        settle(body.message || FALLBACK_FAILURE, true);
      }
    } catch {
      settle("We could not confirm delivery. Please try again in a few minutes, or email hello@soldenai.com.", true);
    } finally {
      sending = false;
      if (submit) submit.removeAttribute("aria-busy");
      // Validation, delivery, network and timeout failures all require a fresh challenge.
      if (!completed) resetVerification();
      updateSubmit();
    }
  });

  // Register handlers first, keeping the form fail-closed throughout asynchronous startup.
  initialiseVerification();
}

// Pieces of the product arrive row by row as they come into view, once. Without this script, and under
// reduced motion, each piece is simply shown complete.
(function () {
  const blocks = document.querySelectorAll("[data-anim]");
  if (!blocks.length || !("IntersectionObserver" in window)) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  document.documentElement.classList.add("anim");
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("in");
      io.unobserve(entry.target);
    }
  }, { threshold: 0.35 });
  for (const el of blocks) io.observe(el);
})();
