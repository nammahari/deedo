// Inside an embedded donation form: tells the page around it how tall to be,
// and in a settings preview, stops the form from being sent.
const tell = () => parent.postMessage({ deedo: "height", h: document.documentElement.scrollHeight }, "*");
if (parent !== window) {
  new ResizeObserver(tell).observe(document.body);
  addEventListener("load", tell);
}
const pv = document.querySelector("form[data-preview]");
if (pv) pv.addEventListener("submit", (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, true);
