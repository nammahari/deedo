// Deedo on any website:
//   <script src="https://deedo.mahathaan.com/static/embed.js" async></script>
// 1. Links to your Deedo pages open in a window on top of your site, so donors never leave.
//    On phones they open the page itself, because UPI apps need it.
// 2. <div data-deedo="your-page"></div> shows the form in place.
// Without this script, or on the Free plan, the links simply open the page.
(() => {
  const base = new URL(document.currentScript ? document.currentScript.src : "https://deedo.mahathaan.com/static/embed.js").origin;
  const LINK = /^\/d\/([a-z0-9-]+)(?:\/[a-z0-9-]+){0,2}\/?$/;

  const frame = (src, title) => {
    const f = document.createElement("iframe");
    f.src = src; f.title = title; f.allow = "payment";
    return f;
  };
  const onHeight = (f, set) => {
    const hear = (e) => { if (e.origin === base && e.source === f.contentWindow && e.data && e.data.deedo === "height") set(Math.ceil(e.data.h)); };
    addEventListener("message", hear);
    return () => removeEventListener("message", hear);
  };

  for (const el of document.querySelectorAll("[data-deedo]:not([data-deedo-ready])")) {
    const slug = el.getAttribute("data-deedo");
    if (!LINK.test("/d/" + slug)) continue;
    el.setAttribute("data-deedo-ready", "");
    const f = frame(base + "/d/" + slug + "?embed=1", "Donate");
    f.loading = "lazy";
    f.style.cssText = "width:100%;max-width:480px;height:720px;border:0;display:block;color-scheme:light";
    el.append(f);
    onHeight(f, (h) => { f.style.height = h + "px"; });
  }

  function open(url, title) {
    const d = document.createElement("dialog"), x = document.createElement("button");
    const f = frame(url.origin + url.pathname + "?embed=1&pop=1", title || "Donate");
    d.setAttribute("aria-label", title || "Donate");
    d.className = "deedo-pop";
    x.type = "button"; x.setAttribute("aria-label", "Close"); x.className = "deedo-x";
    x.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 2l12 12M14 2L2 14"/></svg>';
    if (!document.getElementById("deedo-pop-css")) {
      const s = document.createElement("style");
      s.id = "deedo-pop-css";
      s.textContent = "dialog.deedo-pop{position:fixed;inset:0;margin:auto;width:420px;max-width:calc(100vw - 32px);max-height:calc(100vh - 48px);height:fit-content;padding:0;border:0;border-radius:20px;overflow:hidden;background:#F5F7FC}dialog.deedo-pop::backdrop{background:rgba(23,23,23,.5)}.deedo-pop iframe{display:block;width:100%;height:640px;max-height:calc(100vh - 48px);border:0;color-scheme:light}.deedo-x{all:unset;position:absolute;top:14px;right:14px;width:40px;height:40px;display:grid;place-items:center;border-radius:12px;cursor:pointer;color:#171717;box-sizing:border-box}.deedo-x:hover{background:#E3E8F2}.deedo-x:focus-visible{outline:2px solid #1F5BFF}@media (prefers-reduced-motion:no-preference){dialog.deedo-pop[open]{animation:deedo-in .22s cubic-bezier(.2,.8,.2,1)}@keyframes deedo-in{from{opacity:0;transform:translateY(12px) scale(.98)}}}";
      document.head.append(s);
    }
    d.append(f, x);
    document.body.append(d);
    // Razorpay's window opens inside this one and needs the room, so it never shrinks below 640.
    const off = onHeight(f, (h) => { f.style.height = Math.max(640, h) + "px"; });
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    d.addEventListener("close", () => { off(); document.documentElement.style.overflow = overflow; d.remove(); });
    x.addEventListener("click", () => d.close());
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.showModal();
  }

  // Ask Deedo once per organisation whether its plan includes the window.
  const plans = {};
  const allowed = (org) => plans[org] || (plans[org] = fetch(base + "/d/" + org + "/embed").then((r) => r.json()).then((r) => (plans[org].yes = r.popup)).catch(() => false));
  const linkOf = (a) => { const u = new URL(a.href, location.href), m = u.origin === base && u.pathname.match(LINK); return m ? { url: u, org: m[1] } : null; };
  const links = () => { for (const a of document.querySelectorAll('a[href*="/d/"]')) { const l = linkOf(a); if (l) allowed(l.org); } };
  links();
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", links);

  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (matchMedia("(max-width:640px), (pointer:coarse)").matches || !window.HTMLDialogElement) return;
    const l = linkOf(a);
    if (!l || !(plans[l.org] && plans[l.org].yes)) return;
    e.preventDefault();
    open(l.url, a.textContent.trim());
  });
})();
