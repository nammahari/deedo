// Styles <a class="deedo-button"> links as Deedo's donate button. The link works without it.
(() => {
  if (document.getElementById("deedo-button-css")) return;
  const s = document.createElement("style");
  s.id = "deedo-button-css";
  s.textContent = ".deedo-button{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 20px;border-radius:12px;background:#1F5BFF;color:#fff!important;font:650 15px/1 system-ui,sans-serif;text-decoration:none!important;box-shadow:inset 0 -3px 0 rgba(0,0,0,.18);transition:transform .12s,background .2s}.deedo-button::before{content:'';width:.62em;height:.62em;border-radius:50%;background:#fff}.deedo-button:hover{background:#1747D6}.deedo-button:active{transform:scale(.97)}";
  document.head.append(s);
})();
