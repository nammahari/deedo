document.documentElement.classList.remove("no-js");
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TICK = '<svg class="tick" viewBox="0 0 16 16"><path d="M3 8.5l3.2 3.2L13 4.8"/></svg>';
const inr = (n) => "\u20B9" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

// Rolls a button's label to new text. Locks width so the layout doesn't jump.
function label(btn, text, { done = false, state = "" } = {}) {
  const l = btn.querySelector(".lbl");
  if (!l) return;
  if (!btn.style.minWidth) btn.style.minWidth = btn.offsetWidth + "px";
  btn.dataset.state = state;
  const set = () => { l.innerHTML = ""; l.append(text); if (done) l.insertAdjacentHTML("afterbegin", TICK); };
  if (still) return set();
  l.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(-70%)", opacity: 0 }], { duration: 130, easing: "ease-in" }).onfinish = () => {
    set();
    l.animate([{ transform: "translateY(70%)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 240, easing: "cubic-bezier(.2,.8,.2,1)" });
  };
}
function flash(btn, text, back, ms = 1800) {
  label(btn, text, { done: true });
  clearTimeout(btn._t);
  btn._t = setTimeout(() => label(btn, back), ms);
}
function shake(el) {
  if (still) return;
  el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake");
}
function countUp(el, to, dur = 800) {
  if (still || !to) return;
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur), v = k < 1 ? Math.round(to * (1 - Math.pow(1 - k, 3))) : to;
    el.textContent = inr(v);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// Field checks. Rules come from data attributes so the server stays the source of truth.
const RULES = {
  email: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "That email doesn't look right."],
  pan: [/^[A-Z]{5}[0-9]{4}[A-Z]$/, "PAN looks like ABCDE1234F."],
  urn: [/^[A-Z]{5}[0-9]{4}[A-Z]{2}[0-9]{5}$/, "80G URN is 16 characters, like AAATS1234AF20214."],
  aadhaar: [/^[0-9]{12}$/, "Aadhaar is 12 digits."],
  amount: [/^[1-9][0-9,]*(\.[0-9]{1,2})?$/, "Enter an amount like 1500 or 1500.50."],
};
function check(input, final) {
  const f = input.closest(".f");
  if (!f) return true;
  const hint = f.querySelector(".hint"), v = input.value.trim();
  if (hint && hint.dataset.base == null) hint.dataset.base = hint.textContent;
  let msg = "", ok = false;
  if (!v) { if (input.required && final) msg = input.dataset.empty || "This is needed."; }
  else if (input.dataset.rule && RULES[input.dataset.rule]) {
    const [re, m] = RULES[input.dataset.rule];
    if (re.test(v)) ok = true; else if (final || v.length >= (input.maxLength > 0 ? input.maxLength : 99)) msg = m;
  }
  f.classList.toggle("bad", !!msg);
  f.classList.toggle("ok", ok && !msg && input.dataset.rule != null);
  if (hint) hint.textContent = msg || (ok && input.dataset.good) || hint.dataset.base;
  if (msg && final) shake(input);
  return !msg;
}
for (const input of document.querySelectorAll(".f input[data-rule], .f input[required], .f textarea[required]")) {
  if (input.dataset.upper) input.addEventListener("input", () => {
    const p = input.selectionStart; input.value = input.value.toUpperCase().replace(/\s+/g, ""); input.setSelectionRange(p, p);
  });
  input.addEventListener("input", () => check(input, false));
  input.addEventListener("blur", () => input.value && check(input, true));
}

// Every form: check fields, then put the submit button into its busy state.
for (const form of document.querySelectorAll("form[data-busy]")) {
  const btn = form.querySelector("button[type=submit]");
  form.addEventListener("submit", (e) => {
    let first = null;
    for (const input of form.querySelectorAll(".f input, .f textarea")) {
      if (!check(input, true) && !first) first = input;
    }
    if (first) { e.preventDefault(); first.focus(); if (btn) shake(btn); return; }
    if (!btn) return;
    label(btn, form.dataset.busy, { state: "busy" });
    // Long jobs say what they're doing.
    const steps = form.dataset.steps ? form.dataset.steps.split("|") : [];
    steps.forEach((s, i) => setTimeout(() => label(btn, s, { state: "busy" }), 6000 * (i + 1)));
  });
  // A "Saved" button goes back to "Save" as soon as something changes.
  if (btn && btn.dataset.state === "done") {
    form.addEventListener("input", () => { if (btn.dataset.state === "done") label(btn, btn.dataset.idle); }, { once: true });
  }
}
// Server-side errors: shake whatever the error sits next to.
for (const el of document.querySelectorAll("[data-shake]")) shake(el);

// Donate: the amount is the field. Chips set it; a single thumb slides to the chosen chip.
const amt = document.getElementById("gift");
if (amt) {
  const form = amt.form, keys = form.querySelector(".keys"), pay = form.querySelector("button[type=submit]");
  const thumb = document.createElement("i"); thumb.className = "thumb"; keys.prepend(thumb);
  const radios = [...keys.querySelectorAll("input")];
  const num = () => Number(amt.value.replace(/,/g, ""));
  const show = (n) => { amt.value = n ? n.toLocaleString("en-IN") : ""; };
  const size = () => { amt.style.width = Math.max(1.5, amt.value.length + 0.3) + "ch"; };
  const place = () => {
    const r = radios.find((x) => x.checked);
    if (!r) { thumb.style.opacity = 0; return; }
    const s = r.nextElementSibling, k = keys.getBoundingClientRect(), b = s.getBoundingClientRect();
    thumb.style.opacity = 1; thumb.style.width = b.width + "px";
    const pad = parseFloat(getComputedStyle(keys).paddingLeft) || 0;
    thumb.style.left = pad + "px";
    thumb.style.transform = "translateX(" + (b.left - k.left - pad) + "px)";
  };
  const monthly = () => form.querySelector("input[name=often]:checked")?.value === "monthly";
  const payLabel = () => { const n = num(); label(pay, n > 0 ? (monthly() ? "Give " + inr(n) + " monthly" : "Pay " + inr(n)) : "Choose an amount"); };
  for (const r of form.querySelectorAll("input[name=often]")) r.addEventListener("change", payLabel);
  radios.forEach((r) => r.addEventListener("change", () => {
    if (r.value === "other") { amt.focus(); amt.select(); }
    else {
      show(Number(r.value)); size();
      if (!still) { amt.classList.remove("nudge"); void amt.offsetWidth; amt.classList.add("nudge"); }
      payLabel();
    }
    navigator.vibrate && navigator.vibrate(8);
    place();
  }));
  amt.addEventListener("input", () => {
    show(Number(amt.value.replace(/[^0-9]/g, "").slice(0, 7)));
    size();
    const match = radios.find((r) => r.value === String(num())) || radios.find((r) => r.value === "other");
    if (!match.checked) { match.checked = true; place(); }
    payLabel();
  });
  amt.addEventListener("focus", () => { const o = radios.find((r) => r.value === "other"); if (!radios.some((r) => r.checked && r.value === String(num()))) { o.checked = true; place(); } });
  addEventListener("resize", place);
  show(num()); size(); place();
  requestAnimationFrame(() => { thumb.style.transition = "none"; place(); requestAnimationFrame(() => (thumb.style.transition = "")); });
  form.addEventListener("submit", (e) => {
    if (!(num() > 0)) { e.preventDefault(); e.stopImmediatePropagation(); amt.focus(); shake(keys); }
  }, true);
}

// Donor ID, on every donation form.
for (const form of document.querySelectorAll("form")) {
  // The address is only needed for an 80G receipt, so it appears once an ID is entered.
  const needs = form.querySelector("[data-needs-id]");
  if (needs) {
    const idn = form.elements.id_number, addr = form.elements.donor_address;
    const sync = () => { needs.hidden = !idn.value.trim() && !addr.value.trim(); };
    idn.addEventListener("input", sync);
    sync();
  }

  // Aadhaar instead of PAN, in place.
  const swap = form.querySelector("[data-swap-id]");
  if (swap) swap.addEventListener("click", () => {
    const t = form.elements.id_type, n = form.elements.id_number, lab = form.querySelector("label[for=id_number]");
    const toA = t.value === "pan";
    t.value = toA ? "aadhaar" : "pan";
    n.dataset.rule = t.value; n.maxLength = toA ? 12 : 10; n.inputMode = toA ? "numeric" : "text";
    n.placeholder = toA ? "12 digits" : "ABCDE1234F"; n.value = "";
    lab.textContent = toA ? "Aadhaar" : "PAN";
    swap.textContent = toA ? "Use PAN instead" : "Use Aadhaar instead";
    check(n, false); n.focus();
  });
}

// Copy buttons answer themselves.
for (const btn of document.querySelectorAll("[data-copy]")) {
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(btn.dataset.copy);
    } catch {
      // No clipboard access (old browser, insecure context): select the text so a long-press copies it.
      const u = document.getElementById(btn.dataset.flash || "");
      if (u) getSelection().selectAllChildren(u);
      return flash(btn, "Selected. Copy it", btn.dataset.idle, 3000);
    }
    flash(btn, "Copied", btn.dataset.idle);
    const u = document.getElementById(btn.dataset.flash || "");
    if (u && !still) { u.classList.remove("flash"); void u.offsetWidth; u.classList.add("flash"); }
  });
}
// Downloads: fetch the file so the button can report what actually happened.
// Without JS (or if fetch fails to start) the link still works as a plain download.
for (const a of document.querySelectorAll("a[data-download]")) {
  a.addEventListener("click", async (e) => {
    e.preventDefault();
    if (a.dataset.state === "busy") return;
    label(a, "Preparing", { state: "busy" });
    try {
      const res = await fetch(a.href, { credentials: "same-origin" });
      if (!res.ok) throw new Error(res.status);
      const name = (res.headers.get("content-disposition") || "").match(/filename="([^"]+)"/);
      const url = URL.createObjectURL(await res.blob());
      const tmp = Object.assign(document.createElement("a"), { href: url, download: name ? name[1] : "" });
      document.body.append(tmp); tmp.click(); tmp.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      flash(a, a.dataset.download, a.dataset.idle, 2200);
    } catch {
      label(a, "Couldn't download. Try again");
      shake(a);
      setTimeout(() => label(a, a.dataset.idle), 3000);
    }
  });
}
// WhatsApp share needs the full address.
for (const a of document.querySelectorAll("a[data-wa]")) {
  a.href = "https://wa.me/?text=" + encodeURIComponent(a.dataset.wa + " " + location.origin + a.dataset.path);
}

// Dashboard: totals count up, the year switch dims the page while it loads.
for (const el of document.querySelectorAll(".total [data-count]")) countUp(el, Number(el.dataset.count));
const fy = document.getElementById("fy");
if (fy) fy.addEventListener("change", () => { document.querySelector(".main").classList.add("dim"); fy.form.submit(); });

// Thanks: count the amount; poll while the receipt is still being made.
const big = document.querySelector(".ticket .big[data-count]");
if (big) setTimeout(() => countUp(big, Number(big.dataset.count), 700), still ? 0 : 450);
const waiting = document.querySelector("[data-poll]");
if (waiting) {
  const n = Number(sessionStorage.getItem("polls") || 0);
  if (n < 10) setTimeout(() => { sessionStorage.setItem("polls", n + 1); location.reload(); }, 3000);
  else waiting.querySelector("span").textContent = "Your receipt will be emailed to you shortly.";
} else sessionStorage.removeItem("polls");

// ---- Dashboard v2 ----

// Dialogs open with data-open="id", close with data-close or Esc. A link to #id opens it too.
for (const b of document.querySelectorAll("[data-open]")) b.addEventListener("click", () => document.getElementById(b.dataset.open)?.showModal());
for (const b of document.querySelectorAll("dialog [data-close]")) b.addEventListener("click", () => b.closest("dialog").close());
for (const d of document.querySelectorAll("dialog")) d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
document.querySelector("dialog[data-autoopen]")?.showModal();
if (location.hash) { const d = document.getElementById(location.hash.slice(1)); if (d && d.showModal) d.showModal(); }

// Row menus: one open at a time; a click outside closes them.
document.addEventListener("click", (e) => {
  for (const m of document.querySelectorAll("details.menu[open]")) if (!m.contains(e.target)) m.open = false;
});
for (const m of document.querySelectorAll("details.menu")) m.addEventListener("toggle", () => {
  if (m.open) for (const o of document.querySelectorAll("details.menu[open]")) if (o !== m) o.open = false;
});

// Settings tabs: the underline slides from the last tab to this one.
const tabs = document.querySelector(".tabs");
if (tabs) {
  const cur = tabs.querySelector("[aria-current]"), ul = document.createElement("i");
  ul.className = "ul"; tabs.append(ul);
  const at = (a) => { ul.style.width = a.offsetWidth + "px"; ul.style.transform = "translateX(" + a.offsetLeft + "px)"; };
  const prev = sessionStorage.getItem("tab");
  const from = prev && [...tabs.querySelectorAll("a")].find((a) => a.getAttribute("href") === prev);
  if (cur) {
    ul.style.transition = "none"; at(still || !from ? cur : from);
    requestAnimationFrame(() => { ul.style.transition = ""; at(cur); });
    sessionStorage.setItem("tab", cur.getAttribute("href"));
    cur.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  for (const a of tabs.querySelectorAll("a")) a.addEventListener("mouseenter", () => at(a));
  tabs.addEventListener("mouseleave", () => cur && at(cur));
}

// Show a part only when a radio has a value: data-show-if="fcra=1".
for (const el of document.querySelectorAll("[data-show-if]")) {
  const [name, val] = el.dataset.showIf.split("="), form = el.closest("form");
  const sync = () => { el.hidden = (form.querySelector(`input[name=${name}]:checked`)?.value) !== val; };
  form.addEventListener("change", sync); sync();
}

// Drop zones: drag files over to light up; uploads start as soon as files are chosen.
for (const z of document.querySelectorAll("[data-drop], [data-autosubmit]")) {
  const input = z.querySelector("input[type=file]");
  ["dragenter", "dragover"].forEach((t) => z.addEventListener(t, () => z.classList.add("over")));
  ["dragleave", "drop"].forEach((t) => z.addEventListener(t, () => z.classList.remove("over")));
  input.addEventListener("change", () => {
    if (!input.files.length) return;
    const b = z.querySelector("b");
    if (b) b.textContent = input.files.length === 1 ? input.files[0].name : input.files.length + " files";
    if (z.matches("[data-autosubmit]")) { z.classList.add("over"); z.requestSubmit(); }
    else if (z.querySelector("button[type=submit]")) label(z.querySelector("button[type=submit]"), "Add " + (input.files.length === 1 ? "file" : input.files.length + " files"));
  });
}

// Code snippets flash when copied.
for (const btn of document.querySelectorAll("[data-copy][data-flash]")) btn.addEventListener("click", () => {
  const s = document.getElementById(btn.dataset.flash);
  if (s && s.classList.contains("snip") && !still) { s.classList.remove("flash"); void s.offsetWidth; s.classList.add("flash"); }
});
