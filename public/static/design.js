// The designer for Growth: a donation form or a receipt, built from blocks.
// Drag blocks in from the left, drag them around on the page, edit them on the
// right, switch to HTML, or ask AI. Publishing saves blocks and the HTML template.
const S = JSON.parse(document.getElementById("state").textContent);
const kind = S.kind, ed = document.querySelector(".ed");
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const color = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : "");

// ---- Block types ----
// Each type: palette name, a tiny picture, default props, which props it has, and how it compiles.
const T = kind === "receipt" ? {
  header: { name: "Header", req: true, pv: '<i class="sq"></i><span class="ln"><i></i><i class="s"></i></span>', out: () => "{{ header }}" },
  hero: { name: "Amount", req: true, pv: '<span class="dk"><i></i></span>', props: ["bg", "color"], d: {}, out: (p) => wrap(p, "{{ hero }}", p.bg || p.color ? `--hero-bg:${color(p.bg) || "#171717"};--hero-fg:${color(p.color) || "#fff"}` : "") },
  facts: { name: "Facts", req: true, pv: '<span class="cols"><i></i><i></i><i></i></span>', out: () => "{{ facts }}" },
  parties: { name: "Donor and trust", pv: '<span class="cols two"><i></i><i></i></span>', out: () => "{{ parties }}" },
  tax_details: { name: "Tax details", req: true, pv: '<span class="bs"><i></i></span>', out: () => "{{ tax_details }}" },
  text: { name: "Text", pv: '<span class="ln"><i></i><i></i><i class="s"></i></span>', props: ["text", "size", "weight", "align", "color", "bg"], d: { text: "Write something here", size: 15, weight: 400, align: "left" }, out: (p) => wrap(p, esc(p.text).replace(/\n/g, "<br>"), textStyle(p)) },
  note: { name: "Thank-you note", pv: '<span class="it">Thank you</span>', props: ["text", "size", "align", "color"], d: { text: "Thank you, {{ donor.first_name }}. Your gift keeps our work going.", size: 15 }, out: (p) => wrap(p, esc(p.text).replace(/{{\s*donor\.first_name\s*}}/g, "{{ donor.first_name }}").replace(/\n/g, "<br>"), textStyle(p), "note") },
  image: { name: "Image", pv: '<span class="img"></span>', props: ["src", "height", "align"], d: { src: "{{ org.logo }}", height: 60 }, out: (p) => wrap(p, `<img src="${esc(p.src)}" alt="" style="height:${Number(p.height) || 60}px">`, `text-align:${p.align || "left"}`) },
  signature: { name: "Signature", pv: '<span class="dash"></span>', out: () => '<img class="sig" src="{{ org.signature }}" alt="Signature" style="max-height:56px">' },
  seal: { name: "Seal", pv: '<span class="dc"></span>', out: () => '<img class="seal" src="{{ org.seal }}" alt="Seal" style="max-height:88px">' },
  divider: { name: "Divider", pv: '<span class="hr"></span>', props: ["color"], d: { color: "#E3E8F2" }, out: (p) => `<hr style="border:0;border-top:1.5px solid ${color(p.color) || "#E3E8F2"};margin:22px 0">` },
  spacer: { name: "Space", pv: '<span class="gap"></span>', props: ["height"], d: { height: 24 }, out: (p) => `<div style="height:${Number(p.height) || 24}px"></div>` },
  issued_by: { name: "Issued by", pv: '<span class="ln"><i class="s"></i></span>', out: () => "{{ issued_by }}" },
  check_code: { name: "Check code", pv: '<span class="qr"></span>', out: () => '<div class="grow"></div>{{ check_code }}' },
} : {
  heading: { name: "Heading", pv: '<span class="h">Aa</span>', props: ["text", "size", "align", "color"], d: { text: S.org.name ? `Support ${S.org.name}` : "Support us", size: 28, align: "left" }, out: (p) => wrap(p, esc(p.text), `font-size:${Number(p.size) || 28}px;font-weight:800;letter-spacing:-.03em;line-height:1.15;${common(p)}`, "", "h2") },
  text: { name: "Text", pv: '<span class="ln"><i></i><i></i><i class="s"></i></span>', props: ["text", "size", "align", "color"], d: { text: "Tell donors what their money does.", size: 15 }, out: (p) => wrap(p, esc(p.text).replace(/\n/g, "<br>"), textStyle(p), "", "p") },
  photo: { name: "Photo", pv: '<span class="img"></span>', props: ["src", "height"], d: { src: "", height: 160 }, out: (p) => p.src ? `<img src="${esc(p.src)}" alt="" style="width:100%;height:${Number(p.height) || 160}px;object-fit:cover;border-radius:14px">` : `<div class="ph" style="height:${Number(p.height) || 160}px">Add a photo</div>` },
  goal: { name: "Goal bar", pv: '<span class="bar"><i></i></span>', props: ["target"], d: { target: 500000 }, out: (p) => `{{ goal_bar:${Math.max(0, Math.round(Number(p.target) || 0))} }}` },
  monthly: { name: "Monthly toggle", pv: '<span class="tg"></span>', out: () => "{{ monthly_toggle }}" },
  amounts: { name: "Amounts", req: true, pv: '<span class="amts"><i></i><i class="on"></i><i></i></span>', out: () => "{{ amounts }}" },
  impact: { name: "Impact line", pv: '<span class="it">₹500 = 1 tree</span>', props: ["text", "color"], d: { text: "₹500 plants and looks after one tree for three years." }, out: (p) => wrap(p, esc(p.text), `font-style:italic;color:${color(p.color) || "var(--blue)"}`, "", "p") },
  quote: { name: "Donor quote", pv: '<span class="qt">“</span>', props: ["text", "by"], d: { text: "Add a donor's words here.", by: "Their name" }, out: (p) => `<blockquote style="margin:0;padding:12px 14px;border-left:3px solid var(--blue);background:var(--base);border-radius:8px">${esc(p.text)}<footer style="margin-top:6px;font-size:13px;color:var(--muted)">${esc(p.by)}</footer></blockquote>` },
  divider: { name: "Divider", pv: '<span class="hr"></span>', props: ["color"], d: { color: "#E3E8F2" }, out: (p) => `<hr style="border:0;border-top:1.5px solid ${color(p.color) || "#E3E8F2"};margin:6px 0">` },
  spacer: { name: "Space", pv: '<span class="gap"></span>', props: ["height"], d: { height: 16 }, out: (p) => `<div style="height:${Number(p.height) || 16}px"></div>` },
  donor_fields: { name: "Donor details", req: true, pv: '<span class="ln"><i></i><i class="s"></i></span>', out: () => '<div class="stack">{{ donor_fields }}</div>' },
  give_button: { name: "Give button", req: true, pv: '<span class="btn2"></span>', props: ["bg"], d: {}, out: (p) => wrap(p, "{{ give_button }}", color(p.bg) ? `--blue:${color(p.bg)};--blue-dark:${color(p.bg)}` : "") },
};
const common = (p) => `text-align:${p.align || "left"};${color(p.color) ? `color:${p.color};` : ""}${color(p.bg) ? `background:${p.bg};padding:12px 14px;border-radius:10px;` : ""}`;
const textStyle = (p) => `font-size:${Number(p.size) || 15}px;font-weight:${Number(p.weight) || 400};line-height:1.5;${common(p)}`;
const wrap = (p, inner, style, cls = "", tag = "div") => `<${tag}${cls ? ` class="${cls}"` : ""}${style ? ` style="${style}"` : ""}>${inner}</${tag}>`;

const DEFAULT = kind === "receipt"
  ? ["header", "hero", "facts", "parties", "tax_details", "note", "issued_by", "check_code"].map((t) => ({ t, p: { ...(T[t].d || {}) } }))
  : ["heading", "text", "amounts", "donor_fields", "give_button"].map((t) => ({ t, p: { ...(T[t].d || {}) } }));

const compile = (blocks) => (kind === "receipt" ? "{{ status }}\n" : "") + blocks.map((b) => T[b.t] ? T[b.t].out(b.p || {}) : "").join("\n");

// ---- State, with undo ----
let blocks = Array.isArray(S.blocks) && S.blocks.length ? S.blocks.filter((b) => T[b.t]) : DEFAULT.map((b) => ({ ...b, p: { ...b.p } }));
let html = S.html || compile(blocks), htmlEdited = !!S.html && S.html.trim() !== compile(blocks).trim();
let sel = -1, mode = S.mode, dirty = false, fresh = new Set();
const past = [], future = [];
const snap = () => JSON.stringify({ blocks, html, htmlEdited });
function change(fn) {
  past.push(snap()); future.length = 0; if (past.length > 80) past.shift();
  fn(); dirty = true; status("Unpublished changes"); render();
}
function restore(s) { const o = JSON.parse(s); blocks = o.blocks; html = o.html; htmlEdited = o.htmlEdited; sel = -1; render(); }

// ---- Preview parts: how placeholders look while editing ----
const P = kind === "receipt" ? (S.parts || {}) : formParts();
function formParts() {
  const amts = [500, 1000, 2500];
  return {
    "org.name": esc(S.org.name), amounts: `<div class="amount"><label class="v"><span>₹</span><input value="1,000" readonly></label></div><div class="keys" style="grid-template-columns:repeat(4,1fr)">${amts.map((a, i) => `<label><span${i === 1 ? ' class="on"' : ""}>${a.toLocaleString("en-IN")}</span></label>`).join("")}<label><span>Other</span></label></div>`,
    monthly_toggle: '<div class="often"><label><span class="on">Once</span></label><label><span>Monthly</span></label></div>',
    donor_fields: '<div class="f"><label>Your name</label><input placeholder="As on your PAN" readonly></div><div class="f"><label>Email</label><input placeholder="Your receipt comes here" readonly></div><div class="f"><label>PAN</label><input placeholder="ABCDE1234F" readonly></div>',
    give_button: '<button class="btn blue wide" type="button"><span class="lbl">Pay ₹1,000</span></button><small class="via">UPI, cards and net banking via Razorpay</small>',
  };
}
const fill = (tpl) => tpl.replace(/{{\s*goal_bar(?::(\d+))?\s*}}/g, (_, t) => `<div class="goal"><span>₹62,000 raised this year${t ? ` of ₹${Number(t).toLocaleString("en-IN")}` : ""}</span><div class="track"><i style="width:${t ? Math.min(100, Math.round(62000 / Number(t) * 100)) : 40}%"></i></div></div>`)
  .replace(/{{\s*([\w.]+)\s*}}/g, (_, k) => P[k] ?? (k === "org.logo" ? (S.org.logo || "") : ""));

// ---- Canvas: a shadow root so the page's own styles apply ----
const pageEl = $("[data-page]"), root = pageEl.attachShadow({ mode: "open" });
const sheet = kind === "receipt" ? "/static/receipt.css" : "/static/app.css";
root.innerHTML = `<link rel="stylesheet" href="${sheet}"><style>
:host{all:initial;display:block}
.doc{font:400 13px/1.5 Geist,system-ui,sans-serif;color:#171717}
.doc{${kind === "receipt" ? "" : `width:440px;margin:0 auto;background:#F5F7FC;border-radius:28px;box-shadow:0 0 0 1.5px #E3E8F2,0 30px 60px -40px rgba(23,23,23,.35);padding:20px 0;font:15px/1.55 ${S.org.font ? `"${S.org.font}",` : ""}Geist,system-ui,sans-serif;--blue:${S.org.color};--blue-dark:${S.org.color}`}}
.b{position:relative;border-radius:10px;outline:1.5px solid transparent;outline-offset:4px;transition:outline-color .15s,transform .25s cubic-bezier(.2,.8,.2,1),opacity .2s;cursor:grab}
.b:hover{outline-color:#C9D1E2}.b.on{outline-color:#1F5BFF}
.b.new{outline:1.5px dashed #1F5BFF}.b.new::after{content:"New";position:absolute;right:-4px;top:-22px;font:700 10px Geist,sans-serif;color:#fff;background:#1F5BFF;border-radius:4px;padding:1px 5px}
.b.req::before{content:"Required";position:absolute;right:0;top:-18px;font:600 10px Geist,sans-serif;color:#666D80;opacity:0;transition:opacity .15s}.b.req:hover::before{opacity:1}
.b.lift{opacity:.35}.drop-line{height:3px;border-radius:2px;background:#1F5BFF;margin:4px 0;animation:in .2s ease}
@keyframes in{from{transform:scaleX(.4);opacity:0}}
.custom-wrap{padding:0 20px;display:grid;gap:14px}
.keys span.on{background:#171717;color:#fff;border-color:#171717}
.often{display:grid;grid-template-columns:1fr 1fr;gap:3px;padding:3px;border-radius:12px;background:#fff;border:1.5px solid #E3E8F2}.often span{display:grid;place-items:center;height:40px;border-radius:9px;font-weight:600}.often span.on{background:#171717;color:#fff}
.goal{font-size:13px}.goal .track{height:8px;border-radius:4px;background:#E3E8F2;overflow:hidden;margin-top:6px}.goal .track i{display:block;height:100%;background:var(--blue)}
.ph{display:grid;place-items:center;border-radius:14px;border:1.5px dashed #C9D1E2;color:#666D80;font-size:13px}
.via{display:block;text-align:center;margin-top:10px;font-size:13px;color:#666D80}
.amount,.keys{padding-left:0!important;padding-right:0!important}
.shim{position:absolute;inset:0;background:rgba(245,247,252,.6);pointer-events:none;border-radius:inherit}
</style><div class="doc"></div>`;
const docEl = root.querySelector(".doc");

function render() {
  ed.dataset.mode = mode;
  for (const b of document.querySelectorAll("[data-mode]")) b.setAttribute("aria-selected", b.dataset.mode === mode);
  const code = $(".codepane");
  code.hidden = mode !== "html";
  if (mode === "html") {
    if (document.activeElement !== code) code.value = htmlEdited ? html : compile(blocks);
    docEl.className = kind === "receipt" ? "doc rx" : "doc";
    docEl.innerHTML = kind === "receipt" ? fill(code.value) : `<div class="custom-wrap">${fill(code.value)}</div>`;
  } else {
    docEl.className = kind === "receipt" ? "doc rx" : "doc";
    const inner = blocks.map((b, i) => `<div class="b${i === sel ? " on" : ""}${T[b.t].req ? " req" : ""}${fresh.has(i) ? " new" : ""}" data-i="${i}">${fill(T[b.t].out(b.p || {}))}</div>`).join("");
    docEl.innerHTML = kind === "receipt" ? inner : `<div class="custom-wrap">${inner}</div>`;
    if (htmlEdited) docEl.insertAdjacentHTML("afterbegin", '<p style="font:13px Geist,sans-serif;color:#6B4E00;background:#FFF4DB;padding:10px 12px;border-radius:10px;margin-bottom:12px">You edited the HTML. Changes here replace those edits.</p>');
  }
  props();
}

// ---- Palette ----
const pal = $(".palette");
pal.innerHTML = `<h3>Drag onto the ${kind === "receipt" ? "receipt" : "form"}</h3><div class="els">${Object.entries(T).filter(([, t]) => !t.req).map(([k, t]) => tile(k, t)).join("")}</div>
<h3>Required, always on the ${kind === "receipt" ? "receipt" : "form"}</h3><div class="els">${Object.entries(T).filter(([, t]) => t.req).map(([k, t]) => tile(k, t)).join("")}</div>
<p class="hint">Click to add at the end, or drag to place. Required parts can move but not be removed.</p>`;
function tile(k, t) { return `<button type="button" class="el${t.req ? " req" : ""}" draggable="${!t.req}" data-add="${k}" ${t.req ? "disabled" : ""}><span class="pv">${t.pv}</span>${t.name}</button>`; }
for (const b of pal.querySelectorAll("[data-add]:not([disabled])")) {
  b.addEventListener("click", () => add(b.dataset.add, blocks.length - (kind === "receipt" ? 1 : 0)));
  b.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/deedo-add", b.dataset.add); e.dataTransfer.effectAllowed = "copy"; });
}
function add(t, at) {
  change(() => { blocks.splice(at, 0, { t, p: { ...(T[t].d || {}) } }); sel = at; fresh = new Set(); });
  if (mode === "html") setMode("visual");
  bump(at);
}
// A new or moved block arrives with a small settle, so you see where it went.
function bump(i) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const el = root.querySelector(`.b[data-i="${i}"]`);
  el?.animate([{ transform: "scale(.97)", opacity: .3 }, { transform: "none", opacity: 1 }], { duration: 320, easing: "cubic-bezier(.2,.8,.2,1)" });
  el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

// ---- Dragging on the page: from the palette, or a block to a new place ----
let line = null, dragFrom = -1;
const slot = (y) => {
  const bs = [...root.querySelectorAll(".b")];
  for (const b of bs) { const r = b.getBoundingClientRect(); if (y < r.top + r.height / 2) return Number(b.dataset.i); }
  return blocks.length;
};
function showLine(i) {
  line?.remove(); line = document.createElement("div"); line.className = "drop-line";
  const at = root.querySelector(`.b[data-i="${i}"]`);
  at ? at.before(line) : (root.querySelector(".custom-wrap") || docEl).append(line);
}
const clear = () => { line?.remove(); line = null; };
pageEl.addEventListener("dragover", (e) => { if (mode !== "visual") return; e.preventDefault(); showLine(slot(e.clientY)); });
pageEl.addEventListener("dragleave", (e) => { if (!pageEl.contains(e.relatedTarget)) clear(); });
pageEl.addEventListener("drop", (e) => {
  e.preventDefault(); const at = slot(e.clientY); clear();
  const t = e.dataTransfer.getData("text/deedo-add");
  if (t && T[t]) add(t, at);
});
// Moving blocks uses pointer events, so it works with a mouse, a pen or a finger.
root.addEventListener("pointerdown", (e) => {
  const b = e.target.closest?.(".b"); if (!b || mode !== "visual") return;
  const i = Number(b.dataset.i); let moved = false; const y0 = e.clientY;
  select(i);
  const move = (ev) => {
    if (!moved && Math.abs(ev.clientY - y0) < 6) return;
    if (!moved) { moved = true; dragFrom = i; b.classList.add("lift"); }
    showLine(slot(ev.clientY));
  };
  const up = (ev) => {
    removeEventListener("pointermove", move); removeEventListener("pointerup", up);
    b.classList.remove("lift"); clear();
    if (!moved) return;
    let to = slot(ev.clientY); if (to > dragFrom) to--;
    if (to !== dragFrom) { change(() => { const [x] = blocks.splice(dragFrom, 1); blocks.splice(to, 0, x); sel = to; }); bump(to); }
    dragFrom = -1;
  };
  addEventListener("pointermove", move); addEventListener("pointerup", up);
});
function select(i) { sel = i; for (const b of root.querySelectorAll(".b")) b.classList.toggle("on", Number(b.dataset.i) === i); props(); }

// ---- Properties of the selected block ----
const LABEL = { text: "Text", size: "Size", weight: "Weight", align: "Align", color: "Colour", bg: "Background", src: "Image address", height: "Height", target: "Goal in rupees", by: "Who said it" };
function props() {
  const pane = $(".props");
  if (mode === "html") {
    pane.innerHTML = `<h3>Fields you can use</h3><div class="vars">${Object.keys(kind === "receipt" ? { "donor.name": 1, "donor.first_name": 1, amount: 1, amount_in_words: 1, receipt_no: 1, date: 1, "org.name": 1, "org.logo": 1, "org.signature": 1, "org.seal": 1, hero: 1, facts: 1, parties: 1, tax_details: 1, issued_by: 1, check_code: 1 } : { "org.name": 1, heading: 1, amounts: 1, monthly_toggle: 1, donor_fields: 1, give_button: 1, "goal_bar:500000": 1 }).map((k) => `<button type="button" class="var" data-ins="{{ ${k} }}">{{ ${k} }}</button>`).join("")}</div>
      <h3>Checks</h3><ul class="checks2" data-checks></ul>`;
    for (const b of pane.querySelectorAll("[data-ins]")) b.onclick = () => { const c = $(".codepane"); c.setRangeText(b.dataset.ins, c.selectionStart, c.selectionEnd, "end"); c.focus(); c.dispatchEvent(new Event("input")); };
    checks();
    return;
  }
  const b = blocks[sel];
  if (!b) {
    pane.innerHTML = `<h3>Selected: nothing</h3><p class="muted">Click any part of the ${kind} to change it. Drag to move it.</p><h3>Layers</h3><div class="layers">${layers()}</div>`;
    wireLayers(pane); return;
  }
  const t = T[b.t], fields = (t.props || []).map((k) => {
    const v = b.p?.[k] ?? "";
    if (k === "text") return `<div class="f"><label>${LABEL[k]}</label><textarea data-k="text" rows="3">${esc(v)}</textarea></div>`;
    if (k === "align") return `<div class="f"><label>Align</label><div class="bar3">${["left", "center", "right"].map((a) => `<button type="button" data-k="align" data-v="${a}" class="${(v || "left") === a ? "on" : ""}">${a === "center" ? "Centre" : a[0].toUpperCase() + a.slice(1)}</button>`).join("")}</div></div>`;
    if (k === "weight") return `<div class="f"><label>Weight</label><select data-k="weight">${[[400, "Regular"], [600, "Semibold"], [800, "Bold"]].map(([w, n]) => `<option value="${w}" ${Number(v) === w ? "selected" : ""}>${n}</option>`).join("")}</select></div>`;
    if (k === "color" || k === "bg") return `<div class="f"><label>${LABEL[k]}</label><div class="clr"><input type="color" data-k="${k}" value="${color(v) || (k === "bg" ? "#ffffff" : "#171717")}"><button type="button" class="linkish" data-k="${k}" data-v="">Default</button></div></div>`;
    return `<div class="f"><label>${LABEL[k]}</label><input data-k="${k}" value="${esc(v)}" ${["size", "height", "target"].includes(k) ? 'inputmode="numeric"' : ""}></div>`;
  }).join("");
  pane.innerHTML = `<h3>Selected: ${t.name}</h3><div class="stack">${fields || `<p class="muted">${t.req ? "Deedo fills this in from each donation." : "Nothing to set here."}</p>`}</div>
    <div class="bacts"><button type="button" class="btn line sm" data-mv="-1" aria-label="Move up">↑</button><button type="button" class="btn line sm" data-mv="1" aria-label="Move down">↓</button>
    ${t.req ? "" : '<button type="button" class="btn line sm" data-dup>Duplicate</button><button type="button" class="btn danger sm" data-del>Remove</button>'}</div>
    <h3>Layers</h3><div class="layers">${layers()}</div>`;
  for (const el of pane.querySelectorAll("[data-k]")) {
    const set = (val) => { past.push(snap()); future.length = 0; b.p = { ...b.p, [el.dataset.k]: val }; dirty = true; status("Unpublished changes"); htmlEdited = false; redrawBlock(); };
    if ("v" in el.dataset) el.addEventListener("click", () => { set(el.dataset.v); props(); });
    else el.addEventListener("input", () => set(el.value));
  }
  pane.querySelector("[data-del]")?.addEventListener("click", () => change(() => { blocks.splice(sel, 1); sel = -1; }));
  pane.querySelector("[data-dup]")?.addEventListener("click", () => { const at = sel + 1; change(() => { blocks.splice(at, 0, JSON.parse(JSON.stringify(b))); sel = at; }); bump(at); });
  for (const m of pane.querySelectorAll("[data-mv]")) m.addEventListener("click", () => {
    const to = sel + Number(m.dataset.mv); if (to < 0 || to >= blocks.length) return;
    change(() => { [blocks[sel], blocks[to]] = [blocks[to], blocks[sel]]; sel = to; }); bump(to);
  });
  wireLayers(pane);
}
function redrawBlock() {
  const el = root.querySelector(`.b[data-i="${sel}"]`);
  if (el) el.innerHTML = fill(T[blocks[sel].t].out(blocks[sel].p || {}));
}
const layers = () => blocks.map((b, i) => `<button type="button" data-sel="${i}" class="${i === sel ? "on" : ""}">${T[b.t].name}${T[b.t].req ? "<small>required</small>" : ""}</button>`).join("");
function wireLayers(pane) { for (const l of pane.querySelectorAll("[data-sel]")) l.onclick = () => { select(Number(l.dataset.sel)); root.querySelector(`.b[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }; }

// ---- HTML mode ----
const code = $(".codepane");
code.addEventListener("input", () => {
  html = code.value; htmlEdited = true; dirty = true; status("Unpublished changes");
  clearTimeout(code._t); code._t = setTimeout(() => { docEl.innerHTML = kind === "receipt" ? fill(html) : `<div class="custom-wrap">${fill(html)}</div>`; checks(); }, 150);
});
code.addEventListener("keydown", (e) => { if (e.key === "Tab") { e.preventDefault(); code.setRangeText("  ", code.selectionStart, code.selectionEnd, "end"); } });
const REQUIRED = kind === "receipt" ? { hero: "Amount", facts: "Facts", tax_details: "Tax details" } : { amounts: "Amounts", donor_fields: "Donor details", give_button: "Give button" };
function checks() {
  const ul = $("[data-checks]"); if (!ul) return;
  const src = mode === "html" ? code.value : compile(blocks);
  ul.innerHTML = Object.entries(REQUIRED).map(([k, n]) => `<li class="${new RegExp(`{{\\s*${k}\\s*}}`).test(src) ? "" : "bad"}">${n} ${new RegExp(`{{\\s*${k}\\s*}}`).test(src) ? "is on the " + kind : "is missing. Put back {{ " + k + " }}"}</li>`).join("")
    + `<li class="${/<script|\son\w+=/i.test(src) ? "bad" : ""}">${/<script|\son\w+=/i.test(src) ? "Scripts are removed when you publish" : "No scripts"}</li>`;
}
function setMode(m) {
  if (m === mode) return;
  if (m === "html") { code.value = htmlEdited ? html : compile(blocks); }
  else if (htmlEdited) status("Visual editing starts from your blocks. Your HTML stays until you change something.");
  mode = m; sel = -1; render();
}
for (const b of document.querySelectorAll("[data-mode]")) b.addEventListener("click", () => setMode(b.dataset.mode));

// ---- Publish ----
const pub = $("[data-publish]");
pub.addEventListener("click", async () => {
  const body = { blocks, html: mode === "html" || htmlEdited ? code.value || html : compile(blocks) };
  label(pub, "Publishing", { state: "busy" });
  try {
    const r = await fetch(location.pathname, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Couldn't publish");
    dirty = false; fresh = new Set(); render();
    flash(pub, "Published", "Publish", 2200); status("Published just now");
  } catch (err) {
    label(pub, "Publish"); shake(pub); status(err.message, true);
  }
});
function status(t, bad = false) { const s = $(".saved"); s.textContent = t; s.classList.toggle("bad", bad); }
addEventListener("beforeunload", (e) => { if (dirty) e.preventDefault(); });

// ---- Ask AI ----
const comp = $(".composer"), aiBtn = $("[data-ai]"), aiForm = $("[data-ai-form]"), working = $(".working"), result = $(".result");
let aiPrev = null, aiAsk = "", ctrl = null;
function openAI(on = comp.hidden) {
  comp.hidden = !on; aiBtn.setAttribute("aria-pressed", on);
  if (on) { aiForm.hidden = false; working.hidden = true; aiForm.prompt.focus(); if (!still) comp.animate([{ opacity: 0, transform: "translate(-50%, 12px) scale(.98)" }, { opacity: 1, transform: "translate(-50%, 0)" }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" }); }
}
aiBtn.addEventListener("click", () => openAI());
addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openAI(); }
  if (e.key === "Escape") { if (ctrl) ctrl.abort(); else if (!comp.hidden) openAI(false); }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && document.activeElement !== code && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
    e.preventDefault();
    if (e.shiftKey) { if (future.length) { past.push(snap()); restore(future.pop()); } }
    else if (past.length) { future.push(snap()); restore(past.pop()); }
  }
});
for (const c of comp.querySelectorAll(".chips button")) c.addEventListener("click", () => { aiForm.prompt.value = c.textContent; aiForm.prompt.focus(); });
aiForm.prompt.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); aiForm.requestSubmit(); } });
aiForm.addEventListener("submit", (e) => { e.preventDefault(); ask(aiForm.prompt.value.trim()); });
$(".working .stop").addEventListener("click", () => ctrl?.abort());

// While AI works: the steps tick over and the page dims, so it's clear something is happening.
const STEPS = ["Reading what you asked", "Looking at your current design", "Choosing the layout", "Writing the words", "Checking the required parts"];
async function ask(prompt) {
  if (!prompt) { shake(aiForm.prompt); return; }
  aiAsk = prompt; aiForm.hidden = true; working.hidden = false;
  const ol = working.querySelector("ol"); ol.innerHTML = STEPS.map((s) => `<li><i></i>${s}</li>`).join("");
  const lis = [...ol.children]; let n = 0;
  const tick = () => { lis.forEach((l, i) => { l.className = i < n ? "ok" : i === n ? "now" : ""; }); };
  tick(); const timer = setInterval(() => { if (n < lis.length - 1) { n++; tick(); } }, 2600);
  const shim = document.createElement("div"); shim.className = "shim"; docEl.style.position = "relative"; docEl.append(shim);
  ctrl = new AbortController();
  try {
    const r = await fetch(location.pathname + "/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt, blocks }), signal: ctrl.signal });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "AI couldn't do that just now.");
    const next = j.blocks.filter((b) => T[b?.t]).map((b) => ({ t: b.t, p: { ...(T[b.t].d || {}), ...(b.p || b.props || {}) } }));
    for (const [k] of Object.entries(T).filter(([, t]) => t.req)) if (!next.some((b) => b.t === k)) next.push({ t: k, p: {} });
    n = lis.length; tick();
    aiPrev = snap();
    const before = blocks.map((b) => JSON.stringify(b));
    fresh = new Set(next.map((b, i) => (before.includes(JSON.stringify(b)) ? -1 : i)).filter((i) => i >= 0));
    change(() => { blocks = next; htmlEdited = false; sel = -1; });
    if (mode === "html") setMode("visual");
    openAI(false);
    result.querySelector("[data-n]").textContent = `${fresh.size || "No"} change${fresh.size === 1 ? "" : "s"}${j.summary ? `: ${j.summary}` : ""}`;
    result.hidden = false;
    if (!still) result.animate([{ opacity: 0, transform: "translate(-50%, -8px)" }, { opacity: 1, transform: "translate(-50%, 0)" }], { duration: 240, easing: "cubic-bezier(.2,.8,.2,1)" });
  } catch (err) {
    working.hidden = true; aiForm.hidden = false;
    const m = aiForm.querySelector(".meta span"); m.textContent = err.name === "AbortError" ? "Stopped. Nothing changed." : err.message; m.classList.add("bad"); shake(aiForm);
  } finally {
    clearInterval(timer); shim.remove(); ctrl = null;
  }
}
result.querySelector("[data-keep]").addEventListener("click", () => { fresh = new Set(); result.hidden = true; render(); });
result.querySelector("[data-undo]").addEventListener("click", () => { if (aiPrev) restore(aiPrev); fresh = new Set(); result.hidden = true; render(); status("AI changes undone"); });
result.querySelector("[data-again]").addEventListener("click", () => { if (aiPrev) restore(aiPrev); result.hidden = true; openAI(true); aiForm.prompt.value = aiAsk; ask(aiAsk); });

render();
if (S.ai) openAI(true);
