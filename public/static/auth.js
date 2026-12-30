// Sign up, log in and onboarding. Loaded after app.js on those pages.

// Code boxes: type, paste or autofill; backspace walks back; the sixth digit submits.
const code = document.querySelector("[data-code]");
if (code) {
  const boxes = [...code.querySelectorAll("input")];
  const fill = (from, digits) => {
    digits.split("").forEach((d, i) => { if (boxes[from + i]) boxes[from + i].value = d; });
    const next = boxes.find((b) => !b.value);
    if (next) next.focus();
    else { boxes[5].blur(); code.closest("form").requestSubmit(); }
  };
  boxes.forEach((b, i) => {
    b.addEventListener("input", () => {
      const digits = b.value.replace(/\D/g, "");
      b.value = "";
      if (digits) fill(i, digits.slice(0, 6 - i));
    });
    b.addEventListener("keydown", (e) => {
      if (e.key === "Backspace" && !b.value && i > 0) { boxes[i - 1].value = ""; boxes[i - 1].focus(); e.preventDefault(); }
    });
    b.addEventListener("paste", (e) => {
      e.preventDefault();
      fill(i, (e.clipboardData.getData("text") || "").replace(/\D/g, "").slice(0, 6 - i));
    });
  });
}

// "Resend in 0:24" counts down, then becomes a button.
for (const b of document.querySelectorAll("[data-wait]")) {
  let n = Number(b.dataset.wait);
  if (!n) continue;
  const tick = setInterval(() => {
    n--;
    b.textContent = n > 0 ? `Resend in 0:${String(n).padStart(2, "0")}` : "Resend code";
    if (n <= 0) { b.disabled = false; clearInterval(tick); }
  }, 1000);
}

// Onboarding: the panel's preview fills in as they type, and the page link is checked live.
const pv = (k) => document.querySelector(`[data-pv="${k}"]`);
const setPv = (k, v, empty) => { const el = pv(k); if (el) { el.textContent = v || empty; el.classList.toggle("ph", !v); } };
const toSlug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
const nameIn = document.querySelector("[data-pv-src=name]"), slugIn = document.querySelector("[data-pv-src=slug]");
if (nameIn && slugIn) {
  const f = slugIn.closest(".f"), hint = f.querySelector(".hint");
  let own = slugIn.value !== "" && slugIn.value !== toSlug(nameIn.value), timer, seq = 0;
  const checkSlug = () => {
    clearTimeout(timer);
    const s = slugIn.value;
    f.classList.remove("ok", "bad"); hint.textContent = "";
    if (!s) return;
    timer = setTimeout(async () => {
      const mine = ++seq;
      try {
        const r = await (await fetch(`/setup/slug?s=${encodeURIComponent(s)}`, { credentials: "same-origin" })).json();
        if (mine !== seq) return;
        f.classList.add(r.ok ? "ok" : "bad"); hint.textContent = r.msg;
      } catch { /* offline: the server checks again on submit */ }
    }, 300);
  };
  const render = () => {
    const n = nameIn.value.trim();
    if (!own) slugIn.value = toSlug(n);
    setPv("name", n, "Your organisation");
    setPv("slug", slugIn.value, "your-link");
    pv("ini").textContent = n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  };
  nameIn.addEventListener("input", () => { render(); if (!own) checkSlug(); });
  slugIn.addEventListener("input", () => {
    // Keep a trailing dash while typing; it's trimmed only when the link comes from the name.
    slugIn.value = slugIn.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+/, "").slice(0, 40);
    own = slugIn.value !== "";
    render(); checkSlug();
  });
  if (nameIn.value) { render(); checkSlug(); }
}
const prefixIn = document.querySelector("[data-pv-src=prefix]");
if (prefixIn) {
  prefixIn.addEventListener("input", () => {
    prefixIn.value = prefixIn.value.toUpperCase().replace(/[^A-Z0-9-]/g, "");
    const no = pv("receipt");
    no.textContent = (prefixIn.value || "R") + no.textContent.slice(no.textContent.indexOf("/"));
  });
}
