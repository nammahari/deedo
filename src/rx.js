// Receipts as HTML: the page donors open from the QR code or email, and the source
// for the PDF when Cloudflare Browser Rendering is configured. Growth organisations
// can replace the layout with their own template; the required parts stay in.
import { esc, finYear, ID_TYPES, MODES, TYPES } from "./lib.js";
import { qrSvg } from "./qr.js";
import { inWords } from "./receipt.js";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (s) => {
	const [y, m, d] = String(s || "").slice(0, 10).split("-");
	return m ? `${Number(d)} ${MON[Number(m) - 1]} ${y}` : "";
};
const inr = (p) => "₹" + (p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });

export const LANGS = {
	en: "English", ta: "தமிழ் Tamil", hi: "हिन्दी Hindi", kn: "ಕನ್ನಡ Kannada", te: "తెలుగు Telugu",
	ml: "മലയാളം Malayalam", mr: "मराठी Marathi", bn: "বাংলা Bengali",
};

// Labels in each language. Translations should be checked by a native speaker before launch.
const L = {
	receipt: { en: "Donation receipt", ta: "நன்கொடை ரசீது", hi: "दान रसीद", kn: "ದೇಣಿಗೆ ರಸೀದಿ", te: "విరాళం రసీదు", ml: "സംഭാവന രസീത്", mr: "देणगी पावती", bn: "দান রসিদ" },
	date: { en: "Date", ta: "தேதி", hi: "दिनांक", kn: "ದಿನಾಂಕ", te: "తేదీ", ml: "തീയതി", mr: "दिनांक", bn: "তারিখ" },
	paid: { en: "Paid by", ta: "செலுத்திய முறை", hi: "भुगतान माध्यम", kn: "ಪಾವತಿ ವಿಧಾನ", te: "చెల్లింపు విధానం", ml: "പണമടച്ച രീതി", mr: "भरणा पद्धत", bn: "অর্থপ্রদানের মাধ্যম" },
	ref: { en: "Reference", ta: "குறிப்பு எண்", hi: "संदर्भ", kn: "ಉಲ್ಲೇಖ", te: "సూచన", ml: "റഫറൻസ്", mr: "संदर्भ", bn: "রেফারেন্স" },
	type: { en: "Donation type", ta: "நன்கொடை வகை", hi: "दान का प्रकार", kn: "ದೇಣಿಗೆ ಪ್ರಕಾರ", te: "విరాళం రకం", ml: "സംഭാവന തരം", mr: "देणगी प्रकार", bn: "দানের ধরন" },
	from: { en: "Received with thanks from", ta: "நன்கொடையாளர்", hi: "दाता", kn: "ದಾನಿ", te: "దాత", ml: "ദാതാവ്", mr: "देणगीदार", bn: "দাতা" },
	tax: { en: "Tax deduction", ta: "வரி விலக்கு", hi: "कर कटौती" },
	for: { en: "For", ta: "நோக்கம்", hi: "प्रयोजन", kn: "ಉದ್ದೇಶ", te: "ఉద్దేశం", ml: "ഉദ്ദേശ്യം", mr: "प्रयोजन", bn: "উদ্দেশ্য" },
	donor: { en: "Donor", ta: "நன்கொடையாளர்", hi: "दाता", kn: "ದಾನಿ", te: "దాత", ml: "ദാതാവ്", mr: "देणगीदार", bn: "দাতা" },
	by: { en: "Received by", ta: "பெற்றவர்", hi: "प्राप्तकर्ता", kn: "ಸ್ವೀಕರಿಸಿದವರು", te: "స్వీకరించినవారు", ml: "സ്വീകരിച്ചത്", mr: "स्वीकारणारे", bn: "গ্রহীতা" },
	urn: { en: "Approval number", ta: "ஒப்புதல் எண்", hi: "अनुमोदन संख्या", kn: "ಅನುಮೋದನೆ ಸಂಖ್ಯೆ", te: "ఆమోద సంఖ్య", ml: "അംഗീകാര നമ്പർ", mr: "मान्यता क्रमांक", bn: "অনুমোদন নম্বর" },
	valid: { en: "Valid", ta: "செல்லுபடி", hi: "वैधता", kn: "ಮಾನ್ಯತೆ", te: "చెల్లుబాటు", ml: "സാധുത", mr: "वैधता", bn: "বৈধতা" },
	issued: { en: "Issued by", ta: "வழங்கியவர்", hi: "जारीकर्ता", kn: "ನೀಡಿದವರು", te: "జారీ చేసినవారు", ml: "നൽകിയത്", mr: "जारीकर्ते", bn: "প্রদানকারী" },
};

// "Date" or "Date · தேதி": the first chosen language leads, the rest follow quietly.
function label(key, langs) {
	const [first, ...rest] = langs.map((l) => L[key][l] || L[key].en);
	return rest.length ? `${esc(first)}<span class="alt"> ${rest.map(esc).join(" / ")}</span>` : esc(first);
}

export const langsOf = (org) => {
	const ls = String(org.langs || "en").split(",").filter((l) => LANGS[l]);
	return ls.length ? ls : ["en"];
};

export const receiptLink = (env, d) => `${env.BASE_URL}/r/${d.id}/${d.receipt_token}`;
export const upload = (env, key) => (key ? `${env.BASE_URL}/${key}` : "");

// Every value a template can use. Parts are ready-made HTML; the rest are escaped text.
export function receiptParts(env, org, d, { lang } = {}) {
	const langs = lang ? [lang] : langsOf(org);
	const is80g = d.eligible_80g && org.urn_80g;
	const rupees = Math.floor(d.amount / 100), paise = d.amount % 100;
	const words = `Rupees ${inWords(rupees).toLowerCase()}${paise ? ` and ${inWords(paise).toLowerCase()} paise` : ""} only`;
	const idLine = d.id_number ? `${ID_TYPES[d.id_type] || "ID"} ${d.id_type === "aadhaar" ? `XXXX XXXX ${d.id_number.slice(-4)}` : d.id_number}` : "";
	const ref = d.rzp_payment_id || d.reference || "";
	const valid = org.urn_80g_from && org.urn_80g_to ? `${day(org.urn_80g_from)} to ${day(org.urn_80g_to)}` : org.urn_80g_date ? `From ${day(org.urn_80g_date)}` : "";
	const sec = String(d.paid_at) >= "2026-04-01";
	const law = !org.urn_80g
		? `${org.name} is not registered for tax-deductible donations, so this donation can't be claimed as a deduction.`
		: !d.eligible_80g
		? (d.mode === "kind" ? "Donations in kind are not eligible for a tax deduction." : "Cash donations above ₹2,000 are not eligible for a tax deduction.")
		: sec
			? `Section 133 of the Income-tax Act, 2025, which replaced section 80G. You claim the deduction with Form 114, which ${org.name} sends you after filing Form 113 for ${finYear(d.paid_at)}.`
			: `Section 80G of the Income Tax Act, 1961. You claim the deduction with Form 10BE, which ${org.name} sends you after filing Form 10BD for ${finYear(d.paid_at)}.`;

	const v = {
		"org.name": esc(org.name), "org.address": esc(org.address), "org.pan": esc(org.pan),
		"org.logo": esc(upload(env, org.logo_key)), "org.signature": esc(upload(env, org.signature_key)), "org.seal": esc(upload(env, org.seal_key)),
		"donor.name": esc(d.donor_name), "donor.first_name": esc(String(d.donor_name).split(/\s+/)[0]),
		amount: inr(d.amount), amount_in_words: esc(words), receipt_no: esc(d.receipt_no), date: day(d.paid_at),
		thanks: esc(org.thanks_note || `Thank you, ${String(d.donor_name).split(/\s+/)[0]}. Your gift keeps our work going.`),
	};

	const logo = org.logo_key
		? `<img class="logo" src="${v["org.logo"]}" alt="">`
		: `<span class="logo">${esc(initials(org.name))}</span>`;

	v.header = `<header class="hd">${logo}<div><b>${v["org.name"]}</b><span>${v["org.address"]}</span></div>
<div class="no"><span>${label("receipt", langs)}</span><b>${v.receipt_no}</b></div></header>
<div class="num"><span>${label("receipt", langs)}</span><b>${v.receipt_no}</b></div>`;
	const donorInfo = [idLine, d.donor_address].filter(Boolean).map((l) => esc(l).replace(/\n/g, "<br>")).join("<br>");
	v.hero = `<section class="amt"><div class="from"><span>${label("from", langs)}</span><b>${v["donor.name"]}</b>${donorInfo ? `<p>${donorInfo}</p>` : ""}</div>
<div class="sum"><strong>${v.amount}</strong><span>${v.amount_in_words}</span></div></section>`;
	const forWhat = d.purpose ? `<section class="sec"><h3>${label("for", langs)}</h3><div class="body"><b>${esc(d.purpose)}</b>${d.purpose_detail ? `<p>${esc(d.purpose_detail)}</p>` : ""}</div></section>` : "";
	v.facts = `${forWhat}<dl class="facts"><div><dt>${label("date", langs)}</dt><dd>${v.date}</dd></div>
<div><dt>${label("paid", langs)}</dt><dd>${esc(d.rzp_payment_id ? "UPI or card" : (MODES[d.mode] || d.mode).split(" / ")[0])}</dd></div>
<div><dt>${label("ref", langs)}</dt><dd>${esc(ref) || "None"}</dd></div>
<div><dt>${label("type", langs)}</dt><dd>${esc(TYPES[d.type] || d.type)}</dd></div></dl>`;
	v.parties = `<section class="sec"><h3>${label("by", langs)}</h3><div class="body"><b>${v["org.name"]}</b><p>${org.pan ? `PAN ${v["org.pan"]}<br>` : ""}${esc([org.email, org.phone].filter(Boolean).join(", "))}</p></div></section>`;
	const mark = is80g ? TICK : CROSS;
	v.tax_details = `<section class="sec tax"><h3>${label("tax", langs)}</h3><div class="body"><div class="state">${mark}<b>${is80g ? (sec ? "Eligible under section 133 of the Income-tax Act, 2025" : "Eligible under section 80G of the Income Tax Act, 1961") : "Not eligible for a tax deduction"}</b></div>
${is80g ? `<dl class="rows"><div><dt>${label("urn", langs)}${sec ? " (formerly 80G)" : ""}</dt><dd>${esc(org.urn_80g)}</dd></div><div><dt>${label("valid", langs)}</dt><dd>${esc(valid) || "Not given"}</dd></div></dl>` : ""}
<p>${esc(law)}</p></div></section>`;
	const sign = org.signature_key || org.seal_key
		? `<div class="marks">${org.signature_key ? `<img class="sig" src="${v["org.signature"]}" alt="Signature">` : ""}${org.seal_key ? `<img class="seal" src="${v["org.seal"]}" alt="Seal">` : ""}</div>` : "";
	v.issued_by = `<div class="issued">${sign}<p>${label("issued", langs)} <b>${esc(org.signatory || org.name)}</b>${org.signatory_title ? `, ${esc(org.signatory_title)}` : ""}${d.revised_at ? `. Revised on ${day(d.revised_at)}` : ""}.</p></div>`;
	v.check_code = `<footer class="ft"><span class="q">${qrSvg(receiptLink(env, d), { border: 0 })}</span><span class="chk">Scan to check this receipt is genuine<br><span class="url">${esc(receiptLink(env, d).replace(/^https?:\/\//, ""))}</span></span>${org.plan === "growth" ? "" : `<span class="by">Sent with <span class="mark">deed<i></i></span></span>`}</footer>`;
	v.status = d.status === "refunded" ? `<div class="void">Refunded on ${day(d.refunded_at)}. This receipt is cancelled.</div>` : "";
	return v;
}

const TICK = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.4l2.9 2.9L12.6 5" fill="none" stroke="#1F5BFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CROSS = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="#666D80" stroke-width="2" stroke-linecap="round"/></svg>`;
const initials = (n) => String(n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

export const DEFAULT_TEMPLATE = `{{ status }}
{{ header }}
<div class="rule"></div>
{{ hero }}
{{ facts }}
{{ parties }}
{{ tax_details }}
<p class="note">{{ thanks }}</p>
{{ issued_by }}
<div class="grow"></div>
{{ check_code }}`;

// The parts a custom template must keep: the money, the facts and the tax block.
export const REQUIRED = ["hero", "facts", "tax_details"];
export const missingParts = (tpl) => REQUIRED.filter((k) => !new RegExp(`{{\\s*${k}\\s*}}`).test(tpl));

// Custom templates can't run code: scripts, event handlers and frames are removed,
// and the page is served under a sandboxing CSP as well.
export function cleanTemplate(s) {
	return String(s || "")
		.replace(/<\s*(script|iframe|object|embed|template|form)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
		.replace(/<\s*\/?\s*(script|iframe|object|embed|link|meta|base|form|template)\b[^>]*>/gi, "")
		.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
		.replace(/javascript:/gi, "")
		.slice(0, 60000);
}

export function fill(tpl, v) {
	return tpl.replace(/{{\s*([\w.]+)\s*}}/g, (_, k) => (k in v ? v[k] : ""));
}

// A whole HTML document for one receipt.
export function receiptHtml(env, org, d, { template = "", lang } = {}) {
	const v = receiptParts(env, org, d, { lang });
	const body = fill(template ? cleanTemplate(template) : DEFAULT_TEMPLATE, v);
	const brand = org.plan === "growth" && /^#[0-9a-f]{6}$/i.test(org.brand_color) ? org.brand_color : "#1F5BFF";
	return `<!doctype html><html lang="${langsOf(org)[0]}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Receipt ${esc(d.receipt_no)} from ${esc(org.name)}</title>
<link rel="stylesheet" href="${env.BASE_URL}/static/receipt.css">
<style>:root{--brand:${brand}}</style>
</head><body><article class="rx">${body}</article></body></html>`;
}

// PDF through Cloudflare Browser Rendering, when the account token is set.
// Returns null otherwise, and the caller falls back to the built-in PDF writer.
export async function htmlToPdf(env, html) {
	if (!env.CF_BROWSER_TOKEN || !env.CF_ACCOUNT_ID) return null;
	const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/browser-rendering/pdf`, {
		method: "POST",
		headers: { authorization: `Bearer ${env.CF_BROWSER_TOKEN}`, "content-type": "application/json" },
		body: JSON.stringify({ html, pdfOptions: { format: "a4", printBackground: true, margin: { top: "0", right: "0", bottom: "0", left: "0" } }, gotoOptions: { waitUntil: "networkidle0" } }),
	});
	if (!res.ok) {
		console.error(`browser rendering failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
		return null;
	}
	return new Uint8Array(await res.arrayBuffer());
}
