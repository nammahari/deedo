// Donation pages for one thing: adds up the gift, and says what will be paid before it is.
// The server works out the price again, so nothing here is trusted.
for (const form of document.querySelectorAll("form[data-give]")) {
  const pay = form.querySelector(".g-pay button"), errEl = form.querySelector("[data-err]"), via = form.querySelector("[data-via]");
  const rows = [...form.querySelectorAll("[data-gift]")], left = form.dataset.left ? Number(form.dataset.left) : Infinity;
  const goal = form.querySelector("[data-goal]"), you = form.querySelector("[data-you]");
  const num = (s) => Number(String(s || "").replace(/[^0-9]/g, "")) || 0;
  const VIA = via.textContent;

  const often = () => form.querySelector("input[name=often]:checked")?.value;
  const only = form.querySelector(".only-m");
  const isMonthly = () => (often() ? often() === "monthly" : !!only);
  const countOf = (row) => { const c = row.querySelector("input[type=checkbox]"), i = row.querySelector("input[name^=q_]"); return c ? (c.checked ? 1 : 0) : i ? num(i.value) : 0; };

  function lines(monthly) {
    if (form.dataset.give === "amounts") {
      const r = form.querySelector("input[name=preset]:checked");
      const n = !r || r.value === "other" ? num(form.elements.amount?.value) : Number(r.value);
      return n ? [["", n]] : [];
    }
    const out = [];
    for (const row of rows) {
      const fits = row.dataset.often === "both" || row.dataset.often === (monthly ? "monthly" : "once");
      if (!row.matches("[data-one]") && row.matches(".gift")) row.hidden = !fits;
      if (!fits) continue;
      const any = row.querySelector("input[name=any]"), n = any ? num(any.value) : countOf(row);
      if (n) out.push([any || n === 1 ? row.dataset.name : `${row.dataset.name} × ${n}`, any ? n : n * Number(row.dataset.price)]);
    }
    return out;
  }

  let shown = null;
  function update() {
    const monthly = isMonthly(), ls = lines(monthly), sum = ls.reduce((a, [, n]) => a + n, 0);
    for (const e of form.querySelectorAll("[data-per]")) e.hidden = !monthly;
    for (const s of form.querySelectorAll("[data-stepper]")) { const [a, , b] = s.children, v = num(s.children[1].value); a.disabled = v <= Number(s.dataset.min) && s.dataset.min !== "0"; b.disabled = v >= 99; }
    const total = form.querySelector("[data-total]");
    if (total) total.textContent = inr(sum);
    const none = form.querySelector("[data-none]"), row = form.querySelector("[data-sum]");
    if (none) { none.hidden = sum > 0; row.hidden = !sum; }
    const dl = form.querySelector("[data-lines]");
    if (dl) dl.replaceChildren(...ls.map(([name, n]) => { const d = document.createElement("div"), t = document.createElement("dt"), v = document.createElement("dd"); t.textContent = name; v.textContent = inr(n); d.append(t, v); return d; }));
    if (you) you.style.width = Math.min(100 - (Number(goal.dataset.raised) / Number(goal.dataset.goal)) * 100, (sum / Number(goal.dataset.goal)) * 100).toFixed(1) + "%";
    const over = sum > left;
    if (over || !errEl.dataset.server) { errEl.hidden = !over; if (over) errEl.textContent = `Only ${inr(left)} is left to raise.`; }
    const text = !sum ? (form.dataset.give === "gifts" && rows.length > 1 ? "Pick a gift" : "Choose an amount") : monthly ? `Give ${inr(sum)} monthly` : `Pay ${inr(sum)}`;
    if (text !== shown) {
      if (shown === null) pay.querySelector(".lbl").textContent = text; else label(pay, text);
      shown = text;
    }
    via.textContent = !monthly ? VIA : sum > 15000 ? "UPI allows up to ₹15,000 a month, so this one needs a card. You get a message a day before each payment."
      : `Enter your UPI PIN once. You get a message a day before each payment. Stop any time from your UPI app${via.dataset.mail ? ", or write to us" : ""}.`;
    return { sum, over };
  }
  if (!errEl.hidden) errEl.dataset.server = "1";

  for (const s of form.querySelectorAll("[data-stepper]")) {
    const [less, input, more] = s.children, row = s.closest(".gift"), min = Number(s.dataset.min);
    const set = (n) => { input.value = Math.max(min, Math.min(99, n)); if (row) row.classList.toggle("on", num(input.value) > 0); update(); };
    less.addEventListener("click", () => { set(num(input.value) - 1); if (row && !num(input.value)) row.querySelector("[data-add]").focus(); });
    more.addEventListener("click", () => set(num(input.value) + 1));
    input.addEventListener("input", () => { input.value = input.value.replace(/[^0-9]/g, ""); update(); });
    input.addEventListener("blur", () => set(num(input.value)));
    input.addEventListener("focus", () => input.select());
  }
  for (const b of form.querySelectorAll("[data-add]")) b.addEventListener("click", () => {
    const row = b.closest(".gift"), any = row.querySelector("input[name=any]"), box = row.querySelector("input[type=checkbox]"), n = row.querySelector("input[name^=q_]");
    row.classList.add("on");
    if (any) any.focus(); else if (box) box.checked = true; else { n.value = 1; row.querySelector("[data-stepper] button:last-child").focus({ preventScroll: true }); }
    navigator.vibrate && navigator.vibrate(8);
    update();
  });
  for (const box of form.querySelectorAll(".took input")) box.addEventListener("change", () => { box.closest(".gift").classList.toggle("on", box.checked); update(); });
  for (const i of form.querySelectorAll("input[name=any], input[name=amount]")) {
    const show = () => { const n = num(i.value.slice(0, 12)); i.value = n ? Math.min(n, 9999999).toLocaleString("en-IN") : ""; };
    i.addEventListener("input", () => { show(); update(); });
    i.addEventListener("blur", () => { const row = i.closest(".gift"); if (row && !num(i.value)) row.classList.remove("on"); });
    show();
  }
  const other = form.querySelector("[data-other]");
  const syncOther = (focus) => {
    if (!other) return;
    other.hidden = form.querySelector("input[name=preset]:checked")?.value !== "other";
    if (focus && !other.hidden) other.querySelector("input").focus();
  };
  form.addEventListener("change", (e) => {
    if (e.target.name === "preset") { syncOther(true); navigator.vibrate && navigator.vibrate(8); }
    if (e.target.name === "preset" || e.target.name === "often") { delete errEl.dataset.server; update(); }
  });
  form.addEventListener("submit", (e) => {
    const { sum, over } = update();
    if (sum > 0 && !over) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const at = form.querySelector(".g-other:not([hidden]) input, .g-pick #any") || form.querySelector(".g-gifts, .g-keys") || pay;
    at.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    if (at.matches("input")) at.focus();
    shake(over ? pay : at);
  }, true);
  syncOther(false);
  update();
}
