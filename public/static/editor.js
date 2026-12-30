// The page editor: gift rows, photos, the link that follows the title, and a live preview.
const form = document.querySelector("form[data-editor]"), frame = form.querySelector("iframe[data-live]"), rows = form.querySelector("[data-rows]");
const urls = new Map();   // photos picked but not saved yet, by file input

const photos = () => {
  const main = form.elements.photo;
  const img = frame.contentDocument?.querySelector("[data-photo]");
  if (img && urls.has(main)) { img.src = urls.get(main); img.hidden = false; }
};
let timer = 0, run = 0;
async function draw() {
  const mine = ++run, body = new FormData(form);
  for (const k of ["photo", "gift_photo"]) body.delete(k);
  try {
    const res = await fetch("/dash/pages/preview", { method: "POST", body });
    if (!res.ok || mine !== run) return;
    const text = await res.text(), y = frame.contentWindow?.scrollY || 0;
    frame.onload = () => { photos(); frame.contentWindow.scrollTo(0, y); };
    frame.srcdoc = text;
  } catch {
    // Offline: the last preview stays.
  }
}
const later = () => { clearTimeout(timer); timer = setTimeout(draw, 350); };

// The link follows the title until it is typed by hand or saved.
const title = form.elements.title, slug = form.elements.slug;
const toSlug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
let own = slug.hasAttribute("data-set");
title.addEventListener("input", () => { if (!own) slug.value = toSlug(title.value); });
slug.addEventListener("input", () => { own = !!slug.value; slug.value = slug.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-"); });

// A page that stops at its goal can't take monthly gifts, so the choice steps aside.
function stops() {
  const on = form.elements.show_goal.checked && form.elements.at_goal.value === "stop";
  for (const e of form.querySelectorAll("[data-no-stop]")) e.hidden = on;
  for (const s of form.querySelectorAll("select[name=gift_often]")) s.classList.toggle("off", on);
  form.querySelector("[data-stop-note]").hidden = !on;
}

// Photos are shrunk in the browser: a phone photo is often over 4 MB.
async function shrink(input) {
  const file = input.files[0];
  if (!file) return;
  let out = file;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, Number(input.dataset.photoIn) / Math.max(bmp.width, bmp.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.84));
    if (blob && (blob.size < file.size || k < 1)) {
      out = new File([blob], "photo.jpg", { type: "image/jpeg" });
      const dt = new DataTransfer(); dt.items.add(out); input.files = dt.files;
    }
  } catch {
    // A format the browser can't draw: send it as it is, and the server says if it can't be used.
  }
  if (urls.has(input)) URL.revokeObjectURL(urls.get(input));
  urls.set(input, URL.createObjectURL(out));
  const box = input.closest("label"), img = box.querySelector("img");
  img.src = urls.get(input); img.hidden = false; box.classList.add("has");
  const l = box.querySelector(".lbl"); if (l) l.textContent = "Change photo";
  photos();
}

form.addEventListener("input", (e) => { if (e.target.type !== "file") later(); });
form.addEventListener("change", (e) => { if (e.target.type === "file") shrink(e.target); else { stops(); later(); } });

form.querySelector("[data-addrow]").addEventListener("click", () => {
  if (rows.children.length >= 20) return;
  rows.append(form.querySelector("template[data-new]").content.cloneNode(true));
  stops();
  rows.lastElementChild.querySelector("input[name=gift_name]").focus();
});
rows.addEventListener("click", (e) => { const x = e.target.closest("[data-remove]"); if (x) { x.closest("[data-row]").remove(); later(); } });

// Drag a gift by its handle, or move it with the arrow keys.
rows.addEventListener("pointerdown", (e) => {
  const grip = e.target.closest("[data-grip]");
  if (!grip) return;
  const row = grip.closest("[data-row]");
  let y0 = e.clientY;
  grip.setPointerCapture(e.pointerId); row.classList.add("lift");
  const move = (m) => {
    const dy = m.clientY - y0, up = row.previousElementSibling, down = row.nextElementSibling;
    row.style.transform = `translateY(${dy}px)`;
    if (up && dy < -up.offsetHeight / 2) { y0 -= up.offsetHeight; up.before(row); }
    else if (down && dy > down.offsetHeight / 2) { y0 += down.offsetHeight; down.after(row); }
    else return;
    row.style.transform = `translateY(${m.clientY - y0}px)`;
  };
  const end = () => { grip.removeEventListener("pointermove", move); row.classList.remove("lift"); row.style.transform = ""; later(); };
  grip.addEventListener("pointermove", move);
  grip.addEventListener("lostpointercapture", end, { once: true });
});
rows.addEventListener("keydown", (e) => {
  const grip = e.target.closest("[data-grip]"), row = grip?.closest("[data-row]");
  if (!grip || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
  e.preventDefault();
  if (e.key === "ArrowUp") row.previousElementSibling?.before(row); else row.nextElementSibling?.after(row);
  grip.focus(); later();
});

// Both buttons answer themselves. The first problem gets the focus.
form.addEventListener("submit", (e) => {
  const b = e.submitter;
  if (!title.value.trim()) { e.preventDefault(); check(title, true); title.focus(); return; }
  if (b && b.name === "do") label(b, b.value === "publish" ? "Publishing" : "Saving", { state: "busy" });
  form.dataset.sent = "1";
});
const first = new FormData(form), key = (f) => JSON.stringify([...f].map(([k, v]) => [k, typeof v === "string" ? v : v.size]));
const was = key(first);
addEventListener("beforeunload", (e) => { if (!form.dataset.sent && key(new FormData(form)) !== was) e.preventDefault(); });
// "Saved" goes back to "Save" as soon as something changes.
form.addEventListener("input", () => { for (const b of form.querySelectorAll("button[data-idle]")) if (b.textContent.trim() !== b.dataset.idle) label(b, b.dataset.idle); }, { once: true });

stops();
draw();
