// HTML views. Plain semantic markup, one stylesheet, one small script.
// Design: ink on paper, Geist on a four-step scale, electric blue (#1F5BFF) only where money moves.
// Feedback lives on the thing you touched: buttons change their own label, fields mark
// themselves, new rows light up in place. No toasts, no banners. Motion respects
// prefers-reduced-motion and everything works without JS.
import { finYear, html, ID_TYPES, MODES, raw, today, TYPES } from "./lib.js";
import { payReady } from "./razorpay.js";
import { issueOf } from "./form113.js";
import { CONTACT, SELLER, SITE, SOURCE_URL } from "./config.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='14' fill='%231F5BFF'/%3E%3C/svg%3E";

// The stylesheet (with the font) and the script are static files in public/static.
function doc(title, body, { theme = "#F5F7FC", css = [], js = [], share = null } = {}) {
	return html`<!doctype html>
<html lang="en" class="no-js">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="${theme}">
<title>${title}</title>
${share ? html`<meta property="og:title" content="${title}"><meta property="og:description" content="${share.text}">${share.image ? html`<meta property="og:image" content="${share.image}">` : ""}` : ""}
<link rel="stylesheet" href="/static/app.css">
${css.map((n) => raw(`<link rel="stylesheet" href="/static/${n}.css">`))}
<link rel="icon" href="${ICON}">
<script src="/static/app.js" defer></script>
${js.map((n) => raw(`<script src="/static/${n}.js" defer></script>`))}
</head>
<body>
${body}
</body>
</html>`;
}

// ---- Small pieces ----

// ₹ without paise when it's a whole rupee amount.
export const inr = (paise) => "₹" + (Number(paise) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });

const mark = (href = "/") => html`<a class="mark" href="${href}" aria-label="Deedo">deed<i></i></a>`;
const initials = (name) => String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const sel = (on) => (on ? raw("selected") : "");
const checked = (on) => (on ? raw("checked") : "");

function shortDate(s, today) {
	const d = String(s || "").slice(0, 10);
	if (d === today) return "Today";
	const [y, m, day] = d.split("-");
	return m ? `${Number(day)} ${MONTHS[Number(m) - 1]}${y !== today.slice(0, 4) ? ` ${y}` : ""}` : "";
}
const longDate = (s) => {
	const [y, m, d] = String(s || "").slice(0, 10).split("-");
	return m ? `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}` : "";
};
const maskId = (s) => (s ? "•".repeat(Math.max(0, s.length - 4)) + s.slice(-4) : "");

// A labelled input. The hint doubles as the place a field explains itself.
function field(name, label, v = "", { type = "text", required = false, hint = "", attrs = "", bad = "" } = {}) {
	return html`<div class="f${bad ? " bad" : ""}">
	<label for="${name}">${label}</label>
	<div class="box"><input id="${name}" name="${name}" type="${type}" value="${v ?? ""}" ${required ? raw("required") : ""} ${raw(attrs)}></div>
	<small class="hint" aria-live="polite">${bad || hint}</small>
</div>`;
}
function select(name, label, options, v = "") {
	return html`<div class="f"><label for="${name}">${label}</label>
	<select id="${name}" name="${name}">${Object.entries(options).map(([k, t]) => html`<option value="${k}" ${sel(k === v)}>${t}</option>`)}</select></div>`;
}
const errLine = (err) => (err ? html`<p class="err-line" role="alert">${err}</p>` : "");

// A submit button that can show busy and done states.
function submit(text, { done = "" } = {}) {
	return html`<button class="btn ink" type="submit" data-idle="${text}" ${done ? raw('data-state="done"') : ""}>
	<span class="lbl">${done ? html`${raw('<svg class="tick" viewBox="0 0 16 16"><path d="M3 8.5l3.2 3.2L13 4.8"/></svg>')}${done}` : text}</span></button>`;
}

// ---- Public pages ----

// What the product does, in the order an organisation meets it.
const FEATURES = [
	["Donation page", "UPI, cards and net banking, paid into your own Razorpay account. Deedo never holds the money."],
	["Pages for one cause", "Set a goal and a closing date, or list what a gift pays for. Each gift has its own link for a button on your website."],
	["80G receipts", "Numbered by financial year and emailed as a PDF when the payment goes through. On Pro, receipts can carry seven Indian languages."],
	["Cash and cheques", "Record them by hand. They get the same receipts and count towards the same totals."],
	["Form 113 and 114", "See which donations have details missing, download the yearly statement, and email each donor their certificate."],
	["Refunds", "Refund from Deedo. The receipt is cancelled and every change is kept in the donation's history."],
];

export function home() {
	return doc("Deedo: donations and 80G receipts for NGOs", html`
<div class="land">
	<nav>${mark()}<span class="sp"></span>
		<a class="t wide" href="#features">Features</a>
		<a class="t wide" href="${SOURCE_URL}">Source code</a>
		<a class="t" href="/login">Log in</a>
		<a class="btn ink sm" href="/signup"><span class="lbl">Create your page</span></a>
	</nav>
	<section class="hero">
		<div>
			<h1>Donations and 80G receipts for Indian NGOs</h1>
			<p class="lede">Take donations on your own page. Donors get their receipt by email, and your records are ready when Form 113 is due.</p>
			<div class="cta">
				<a class="btn blue" href="/signup"><span class="lbl">Create your page</span></a>
				<a class="btn line" href="/d/demo"><span class="lbl">See an example</span></a>
			</div>
			<p class="terms">Free for 100 receipts a month. Open source.</p>
		</div>
		<div class="phone" aria-hidden="true"><div class="scr">
			<div class="org pad"><div class="ava">AL</div><div><b>Anbu Learning Trust</b><small>80G registered</small></div></div>
			<div class="amount"><div class="v">₹2,500</div></div>
			<div class="keys"><span>500</span><span>1,000</span><span class="on">2,500</span><span>Other</span></div>
			<div class="fake"><label>Full name</label><div>Priya Raman</div><label>Email</label><div>priya@example.com</div></div>
			<div class="dock"><span class="btn blue wide">Pay ₹2,500</span></div>
		</div></div>
	</section>
	<section class="feats" id="features">
		<h2>What Deedo does</h2>
		<dl>${FEATURES.map(([t, d]) => html`<div><dt>${t}</dt><dd>${d}</dd></div>`)}</dl>
	</section>
	<section class="feats">
		<h2>Open source</h2>
		<div class="os"><p>Deedo is free software under the AGPL-3.0 licence. Read the code, change it, or run it on your own Cloudflare account.</p>
			<a class="btn line sm" href="${SOURCE_URL}"><span class="lbl">View on GitHub</span></a></div>
	</section>
	<footer><span>${SELLER.name}</span><span class="sp"></span><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="${SOURCE_URL}">Source code</a><a href="mailto:${CONTACT}">Contact</a></footer>
</div>`);
}

// Public donation page. The big amount is the input; chips fill it.
// The donation form. Built from parts so the same pieces fill an organisation's own
// design on Growth. With embed, it's shown inside their website through embed.js.
// An organisation's own look on Growth: colour, font and logo. Everyone else gets Deedo's.
export function brandOf(org) {
	const growth = org.plan === "growth";
	const color = growth && /^#[0-9a-f]{6}$/i.test(org.brand_color) ? org.brand_color : "";
	const font = growth && org.brand_font ? org.brand_font : "";
	return {
		growth, color,
		logo: growth && org.logo_key ? html`<img class="ava img" src="/${org.logo_key}" alt="">` : html`<div class="ava">${initials(org.name)}</div>`,
		style: color || font ? raw(`<style>:root{${color ? `--blue:${color};--blue-dark:${color};` : ""}}${font ? `body,.btn,input{font-family:"${font}",Geist,system-ui,sans-serif}` : ""}</style>${font && font !== "Geist" && font !== "Georgia" ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}:wght@400;600;800&display=swap">` : ""}`) : "",
	};
}

export function donateForm(org, { err = "", v = {}, embed = false, preview = false, custom = "", raised = 0 } = {}) {
	const presets = String(org.form_amounts || "500,1000,2500").split(",").map(Number).filter(Boolean);
	const start = String(Number(v.amount) || Number(v.preset) || presets[1] || presets[0] || 1000);
	const { growth, color: brand, logo, style } = brandOf(org);

	const parts = {
		"org.name": html`${org.name}`,
		"org.logo": logo,
		about: org.about ? html`<p class="cause">${org.about}</p>` : "",
		heading: html`${org.form_heading || `Support ${org.name}`}`,
		amounts: amountsPart(presets, start, org.form_other),
		monthly_toggle: org.monthly && growth ? html`<div class="often" role="radiogroup" aria-label="How often">
			<label><input type="radio" name="often" value="once" ${checked(v.often !== "monthly")}><span>Once</span></label>
			<label><input type="radio" name="often" value="monthly" ${checked(v.often === "monthly")}><span>Monthly</span></label>
			<small>Paid by UPI Autopay or card. You can stop any time from your UPI app.</small></div>` : "",
		donor_fields: donorPart(org, v),
		give_button: html`${err ? html`<p class="err-line" role="alert">${err}</p>` : ""}
			<button class="btn blue wide" type="submit" ${err ? raw("data-shake") : ""}><span class="lbl">${v.often === "monthly" ? "Give" : "Pay"} ${inr(Number(start) * 100)}${v.often === "monthly" ? " monthly" : ""}</span></button>
			<small class="via">UPI, card or net banking through Razorpay</small>`,
		raised: inr(raised),
	};
	const fill = (tpl) => raw(tpl.replace(/{{\s*goal_bar(?::(\d+))?\s*}}/g, (_, t) => {
		const target = Number(t) || 0, pct = target ? Math.min(100, Math.round((raised / 100 / target) * 100)) : 0;
		return `<div class="goal"><span>${inr(raised)} raised this year${target ? ` of ${inr(target * 100)}` : ""}</span><div class="track"><i style="width:${pct}%"></i></div></div>`;
	}).replace(/{{\s*([\w.]+)\s*}}/g, (_, k) => (k in parts ? String(parts[k]) : "")));

	const body = custom ? html`<div class="custom">${fill(custom)}</div>` : html`
	${embed ? "" : html`${growth ? "" : html`<div class="d-top">${mark()}</div>`}`}
	<div class="pad" style="padding-top:22px">
		<div class="org">${logo}<div><b>${org.name}</b>${org.urn_80g || org.city ? html`<small>${org.urn_80g ? "80G registered" : org.city}</small>` : ""}</div></div>
		${org.form_heading ? html`<h2 class="fh">${org.form_heading}</h2>` : ""}
		${parts.about}
	</div>
	${parts.monthly_toggle}
	${parts.amounts}
	<div class="dform stack">${parts.donor_fields}</div>
	<div class="dock">${parts.give_button}</div>
	${embed && !growth ? html`<p class="secured">Secured by ${mark(`https://${SITE}`)}</p>` : ""}`;

	return doc(`Donate to ${org.name}`, html`${style}
<form class="solo${embed ? " embed" : ""}${custom ? " is-custom" : ""}" method="post" action="/d/${org.slug}${embed ? "?embed=1" : ""}" data-busy="Opening payment" novalidate ${preview ? raw('data-preview') : ""}>${body}</form>`, { theme: brand || "#F5F7FC", js: embed ? ["frame"] : [] });
}

function amountsPart(presets, start, other) {
	return html`<div class="amount">
		<label class="v" for="gift"><span aria-hidden="true">₹</span><input id="gift" name="amount" inputmode="numeric" autocomplete="off" value="${start}" aria-label="Amount in rupees" ${other ? "" : raw("readonly")}></label>
	</div>
	<div class="keys" role="radiogroup" aria-label="Choose an amount" style="grid-template-columns:repeat(${presets.length + (other ? 1 : 0)},1fr)">
		${presets.map((p) => html`<label><input type="radio" name="preset" value="${p}" ${checked(start === String(p))}><span>${p.toLocaleString("en-IN")}</span></label>`)}
		${other ? html`<label><input type="radio" name="preset" value="other" ${checked(!presets.map(String).includes(start))}><span>Other</span></label>` : ""}
	</div>`;
}

function donorPart(org, v) {
	const idType = v.id_type === "aadhaar" ? "aadhaar" : "pan";
	return html`
		${field("donor_name", "Full name", v.donor_name, { required: true, attrs: 'autocomplete="name" data-empty="Enter your name. It goes on the receipt."' })}
		${field("donor_email", "Email", v.donor_email, { type: "email", required: true, attrs: 'autocomplete="email" inputmode="email" data-rule="email" data-empty="Enter your email. Your receipt is sent there."', hint: "We send your receipt here." })}
		${org.wa_receipts ? field("donor_phone", "WhatsApp number (optional)", v.donor_phone, { type: "tel", attrs: 'autocomplete="tel" inputmode="tel"', hint: "To get the receipt on WhatsApp too." }) : ""}
		${org.urn_80g ? html`
		<input type="hidden" name="id_type" value="${idType}">
		<div class="f">
			<label for="id_number">${idType === "pan" ? "PAN" : "Aadhaar"} (optional)</label>
			<div class="box"><input id="id_number" name="id_number" value="${v.id_number || ""}" data-rule="${idType}" data-upper="1"
				maxlength="${idType === "pan" ? 10 : 12}" placeholder="${idType === "pan" ? "ABCDE1234F" : "12 digits"}" autocomplete="off"
				data-good="This is a valid number."></div>
			<small class="hint">Needed only if you want to claim the 80G tax deduction.</small>
			<button type="button" class="linkish" data-swap-id style="justify-self:start">${idType === "pan" ? "Use Aadhaar instead" : "Use PAN instead"}</button>
		</div>
		<div data-needs-id>${field("donor_address", "Address", v.donor_address, { hint: "Printed on the receipt and needed for the tax deduction.", attrs: 'autocomplete="street-address"' })}</div>` : ""}`;
}

export function checkoutPage(org, d, keyId, orderId, { subId = "", embed = false } = {}) {
	const opts = {
		key: keyId, amount: subId ? undefined : d.amount, currency: "INR", name: org.name, description: (d.purpose || (subId ? "Monthly donation" : "Donation")).slice(0, 200),
		...(subId ? { subscription_id: subId } : { order_id: orderId }),
		prefill: { name: d.donor_name, email: d.donor_email, contact: d.donor_phone },
		theme: { color: org.plan === "growth" && /^#[0-9a-f]{6}$/i.test(org.brand_color) ? org.brand_color : "#1F5BFF" },
	};
	return doc(`Donate to ${org.name}`, html`
<div class="solo${embed ? " embed paying" : ""}">
	${embed ? "" : html`${org.plan === "growth" ? "" : html`<div class="d-top">${mark()}</div>`}`}
	<div class="pad" style="padding-top:22px"><div class="org"><div class="ava">${initials(org.name)}</div><div><b>${org.name}</b><small>${d.donor_name}${subId ? ", every month" : ""}</small></div></div></div>
	<div class="amount"><div class="v">${inr(d.amount)}</div>${d.purpose ? html`<small>${d.purpose_detail || d.purpose}</small>` : ""}</div>
	<form id="done" method="post" action="/d/${org.slug}/verify${embed ? "?embed=1" : ""}">
		<input type="hidden" name="razorpay_order_id"><input type="hidden" name="razorpay_subscription_id"><input type="hidden" name="razorpay_payment_id"><input type="hidden" name="razorpay_signature">
	</form>
	<div class="dock">
		<p class="err-line" id="gone" role="alert" hidden>Payment not finished. If money left your account, your receipt will be emailed in a few minutes.</p>
		<button id="pay" class="btn blue wide" type="button" data-state="busy"><span class="lbl">Waiting for payment</span></button>
		<small>UPI, card or net banking through Razorpay</small>
	</div>
</div>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script>
// Runs after app.js (deferred) so label() is available.
addEventListener("DOMContentLoaded", () => {
	const opts = ${raw(JSON.stringify(opts).replace(/</g, "\\u003c"))};
	const pay = document.getElementById("pay"), gone = document.getElementById("gone");
	if (typeof Razorpay === "undefined") {
		gone.textContent = "Couldn't reach Razorpay. Check your connection and try again.";
		gone.hidden = false;
		label(pay, "Reload");
		pay.onclick = () => location.reload();
		return;
	}
	let sent = false;
	opts.handler = (r) => {
		sent = true;
		const f = document.getElementById("done");
		for (const k of ["razorpay_order_id", "razorpay_subscription_id", "razorpay_payment_id", "razorpay_signature"]) f.elements[k].value = r[k] || "";
		label(pay, "Confirming", { state: "busy" });
		f.submit();
	};
	// A UPI payment can finish on the phone after the window closes, so ask the
	// server (which hears from Razorpay's webhook) before saying anything.
	const thanks = "/d/${org.slug}/thanks/${d.id}/${d.receipt_token}${embed ? "?embed=1" : ""}";
	const check = async (tries) => {
		try {
			const r = await fetch("/d/${org.slug}/paid/${d.id}/${d.receipt_token}", { cache: "no-store" });
			if ((await r.json()).paid) return location.replace(thanks);
		} catch {}
		if (tries > 1) return setTimeout(() => check(tries - 1), 3000);
		gone.hidden = false;
		label(pay, "Pay ${inr(d.amount)}");
	};
	opts.modal = { ondismiss: () => { if (!sent) { label(pay, "Checking", { state: "busy" }); check(3); } } };
	const rzp = new Razorpay(opts);
	pay.onclick = () => { gone.hidden = true; label(pay, "Waiting for payment", { state: "busy" }); rzp.open(); };
	rzp.open();
});
</script>`, { js: embed ? ["frame"] : [] });
}

// Used only when FAKE_PAYMENTS=1 for local testing.
export function fakeCheckoutPage(org, d, embed = false) {
	return doc("Test payment", html`
<form class="solo${embed ? " embed" : ""}" method="post" action="/d/${org.slug}/verify${embed ? "?embed=1" : ""}" data-busy="Confirming">
	<div class="d-top">${mark()}<span>Test mode. No real money moves.</span></div>
	<div class="amount"><div class="v">${inr(d.amount)}</div></div>
	<input type="hidden" name="razorpay_order_id" value="${d.rzp_order_id}">
	<input type="hidden" name="razorpay_payment_id" value="pay_test_${d.id}">
	<input type="hidden" name="razorpay_signature" value="test">
	<div class="dock"><button class="btn blue wide" type="submit"><span class="lbl">Simulate payment</span></button></div>
</form>`, { js: embed ? ["frame"] : [] });
}

export function thanksPage(org, d, { embed = false, next = "", path = `/d/${org.slug}` } = {}) {
	const is80g = d.eligible_80g && org.urn_80g;
	return doc("Thank you", html`
<div class="solo${embed ? " embed" : ""}">
	<div class="t-head">
		${mark()}
		<h1>Thank you, ${d.donor_name.split(" ")[0]}</h1>
		<p>${org.name} has received your ${d.monthly ? "first monthly " : ""}donation.</p>
	</div>
	<div class="ticket">
		<div class="top"><span>Donation</span>${is80g ? html`<span class="b80">80G</span>` : ""}</div>
		<div class="big" data-count="${d.amount / 100}">${inr(d.amount)}</div>
		<small>${d.purpose ? `${d.purpose_detail || d.purpose}${d.monthly ? ", every month" : ""}` : `${longDate(d.paid_at)}, ${d.monthly ? "every month" : "Online"}`}</small>
		<div class="perf"></div>
		${d.receipt_no ? html`<dl>
			<dt>Receipt</dt><dd class="print">${d.receipt_no}</dd>
			${d.monthly && next ? html`<dt>Next payment</dt><dd>${longDate(next)}</dd>` : ""}
			<dt>Sent to</dt><dd>${d.donor_email}</dd>
			${d.id_number ? html`<dt>${ID_TYPES[d.id_type] || "ID"}</dt><dd>${maskId(d.id_number)}</dd>` : ""}
		</dl>` : html`<p class="wait" data-poll><i></i><span>Preparing your receipt</span></p>`}
	</div>
	<div class="t-actions">
		${d.receipt_no ? html`<a class="btn ink wide" href="/r/${d.id}/${d.receipt_token}.pdf" data-download="Downloaded" data-idle="Download receipt"><span class="lbl">Download receipt</span></a>` : ""}
		<a class="btn line wide" href="https://wa.me/" data-wa="I just donated to ${org.name}. You can too:" data-path="${path}" target="_blank" rel="noopener"><span class="lbl">Share on WhatsApp</span></a>
	</div>
	${d.monthly ? html`<p class="t-note">You get a receipt for every payment. To stop, open Autopay in your UPI app${org.email ? `, or write to ${org.email}` : ""}.</p>` : ""}
	${is80g ? html`<p class="t-note">${org.name} will send you Form 114 after the financial year ends. You need it to claim the deduction.</p>` : ""}
</div>`, { theme: "#1F5BFF", js: embed ? ["frame"] : [] });
}

export function message(title, text) {
	return doc(title, html`<div class="solo"><div class="d-top">${mark()}</div><div class="pad" style="padding:48px 20px">
	<h1>${title}</h1><p style="margin-top:12px;color:var(--ink2)">${text}</p></div></div>`);
}

// ---- Sign up, log in, onboarding ----
// Two panes: a blue panel whose card answers its headline, and the form.

const CHECK = "✓";

function authPage(title, { h, p, card }, top, body) {
	return doc(title, html`
<main class="auth">
	<div class="auth-card">
		<aside class="art">
			<div class="in">
				${mark()}
				<h2>${h}</h2>
				${p ? html`<p>${p}</p>` : ""}
				${card ? html`<div class="cmp" aria-hidden="true">${card}</div>` : ""}
			</div>
		</aside>
		<section class="pane">
			${top}
			<div class="pane-body">${body}</div>
		</section>
	</div>
</main>`, { css: ["auth"], js: ["auth"] });
}

function flowStep(n, title, sub, time = "", done = true) {
	return html`<div class="st${done ? " done" : ""}"><span class="dot">${done ? CHECK : n}</span><span><b>${title}</b><small>${sub}</small></span>${time ? html`<span class="tm">${time}</span>` : ""}</div>`;
}

function emailForm(mode, { err = "", email = "" }) {
	const login = mode === "login";
	return html`
<form class="stack" method="post" action="/auth/code" data-busy="Sending code" novalidate ${err ? raw("data-shake") : ""}>
	<input type="hidden" name="mode" value="${mode}">
	${field("email", login ? "Email" : "Work email", email, { type: "email", required: true, bad: err, attrs: 'autocomplete="email" placeholder="you@yourorg.org" data-rule="email" autofocus' })}
	<button class="btn ink wide" type="submit"><span class="lbl">Email me a code</span></button>
</form>`;
}

export function authEmail(mode, { err = "", email = "" } = {}) {
	if (mode === "login") {
		return authPage("Log in to Deedo", {
			h: "Donations, receipts and Form 113 in one place", p: "", card: "",
		}, html`<div class="pane-top"><span></span><span>New to Deedo? <a href="/signup">Create an account</a></span></div>`, html`
		<h1>Log in</h1><p class="lede">We'll email you a 6-digit code.</p>
		${emailForm(mode, { err, email })}`);
	}
	return authPage("Set up your organisation on Deedo", {
		h: "Start taking donations", p: "What happens when a donor gives on your page.",
		card: html`<div class="card2 flowc"><div class="h"><b>Priya gave ₹2,500</b><span>UPI</span></div>
			${flowStep(1, "Payment received", "In your Razorpay account")}
			${flowStep(2, "80G receipt emailed", "priya@example.com")}
			${flowStep(3, "Added to Form 113", "For filing by 31 May")}</div>`,
	}, html`<div class="pane-top"><span></span><span>Already on Deedo? <a href="/login">Log in</a></span></div>`, html`
		<h1>Create your account</h1><p class="lede">Free for 100 receipts a month. We'll email you a 6-digit code.</p>
		${emailForm(mode, { err, email })}
		<p class="fine">By continuing you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy policy</a>.</p>`);
}

export function authCode(email, { err = "", wait = 0 } = {}) {
	const boxes = [1, 2, 3, 4, 5, 6].map((i) => html`<input name="d${i}" inputmode="numeric" maxlength="1" pattern="[0-9]" aria-label="Digit ${i}" ${i === 1 ? raw('autocomplete="one-time-code" autofocus') : raw('autocomplete="off"')}>`);
	return authPage("Check your email", {
		h: "Three steps to set up", p: "You can skip the last two and finish them later.",
		card: html`<div class="card2 flowc"><div class="h"><b>After this</b></div>
			${flowStep(1, "Your organisation", "Name and page link", "", false)}
			${flowStep(2, "80G details", "Printed on every receipt", "", false)}
			${flowStep(3, "Razorpay", "Where donations are paid", "", false)}</div>`,
	}, html`<div class="pane-top"><a class="back" href="/signup">← Use a different email</a><span></span></div>`, html`
		<h1>Check your email</h1>
		<p class="lede">We sent a 6-digit code to <b>${email}</b>. It expires in 10 minutes.</p>
		<form method="post" action="/auth/verify" data-busy="Checking" novalidate ${err ? raw("data-shake") : ""}>
			<div class="codes" data-code>${boxes}</div>
			${errLine(err)}
			<button class="btn ink wide code-go" type="submit"><span class="lbl">Continue</span></button>
		</form>
		<form method="post" action="/auth/code" class="fine">
			<input type="hidden" name="email" value="${email}">
			Didn't get it? <button class="linkish" type="submit" data-wait="${wait}" ${wait ? raw("disabled") : ""}>${wait ? `Resend in 0:${String(wait).padStart(2, "0")}` : "Resend code"}</button>
		</form>`);
}

function setupTop(step, who) {
	return html`<div class="pane-top"><span>${step ? `Step ${step} of 3` : "All set"}</span><span>${who} <form method="post" action="/logout" class="inline"><button class="linkish strong">Log out</button></form></span></div>
	${step ? html`<div class="steps" aria-hidden="true">${[1, 2, 3].map((i) => html`<i class="${i <= step ? "on" : ""}"></i>`)}</div>` : ""}`;
}

function pagePreview(org = {}) {
	const name = org.name || "", slug = org.slug || "";
	return html`<div class="pv" data-preview>
	<div class="o"><div class="ava" data-pv="ini">${name ? initials(name) : "?"}</div>
		<div><b data-pv="name" class="${name ? "" : "ph"}">${name || "Your organisation"}</b>
		<small>${SITE}/<span data-pv="slug" class="${slug ? "" : "ph"}">${slug || "your-link"}</span></small></div></div>
	<div class="amt">₹1,000</div>
	<div class="chips"><span>500</span><span class="on">1,000</span><span>2,500</span><span>Other</span></div>
	<div class="pay">Pay ₹1,000</div>
</div>`;
}

export function setupOrg({ err = "", v = {} } = {}) {
	return authPage("Tell us about your organisation", {
		h: "Your donation page", p: "It updates as you type.", card: pagePreview(v),
	}, setupTop(1, v.me || "You"), html`
		<form method="post" action="/setup" data-busy="Creating your page" novalidate ${err ? raw("data-shake") : ""}>
			<h1>Your organisation</h1><p class="lede">Donors see this at the top of your page.</p>
			<div class="stack">
				${field("name", "Organisation name", v.name, { required: true, attrs: 'placeholder="e.g. Sample Foundation" autocomplete="organization" autofocus data-pv-src="name"' })}
				<div class="f" data-slug>
					<label for="slug">Your page link</label>
					<div class="box pre"><span>${SITE}/</span><input id="slug" name="slug" value="${v.slug || ""}" placeholder="your-link" autocomplete="off" spellcheck="false" data-pv-src="slug"></div>
					<small class="hint" aria-live="polite"></small>
				</div>
				<div class="grid2">
					${field("me", "Your name", v.me, { attrs: 'placeholder="Meera" autocomplete="name"' })}
					${field("city", "City", v.city, { attrs: 'placeholder="Chennai" autocomplete="address-level2"' })}
				</div>
				${errLine(err)}
			</div>
			<div class="acts">${submit("Continue")}</div>
		</form>`);
}

export function setupTax(org, who, { err = "", at = "" } = {}) {
	const bad = (k) => (at === k ? err : "");
	const no = `${org.receipt_prefix || "R"}/${finYear(today())}/0001`;
	return authPage("80G details", {
		h: "The donor's receipt", p: "Emailed when the payment goes through.",
		card: html`<div class="ticket-sm"><div class="t"><span>${org.name}</span><span class="b80">80G</span></div>
			<div class="big">₹1,000</div><small>UPI</small><div class="perf"></div>
			<dl><dt>Receipt</dt><dd data-pv="receipt">${no}</dd><dt>Sent to</dt><dd>your first donor</dd></dl></div>`,
	}, setupTop(2, who), html`
		<form method="post" action="/setup/tax" data-busy="Saving" novalidate ${err ? raw("data-shake") : ""}>
			<h1>80G details</h1><p class="lede">Printed on receipts so donors can claim the deduction. You can add these later in Settings.</p>
			<div class="stack">
				<div class="grid2">
					${field("pan", "Organisation PAN", org.pan, { attrs: 'placeholder="AAATS1234A" data-rule="pan" autocapitalize="characters"', bad: bad("pan") })}
					${field("receipt_prefix", "Receipt prefix", org.receipt_prefix, { attrs: 'maxlength="10" autocapitalize="characters" data-pv-src="prefix"', bad: bad("receipt_prefix") })}
				</div>
				<div class="grid2">
					${field("urn_80g", "80G URN", org.urn_80g, { attrs: 'placeholder="AAATS1234AF20214" autocapitalize="characters" data-rule="urn"', bad: bad("urn_80g") })}
					${field("urn_80g_date", "URN date", org.urn_80g_date, { type: "date", hint: "A regular approval runs 5 years. If yours is provisional, change it later in Settings.", bad: bad("urn_80g_date") })}
				</div>
				${field("address", "Registered address", org.address, { attrs: 'placeholder="12 Gandhi Road, Madurai 625001" autocomplete="street-address"', hint: "As on your trust deed. Every receipt prints it." })}
				${at ? "" : errLine(err)}
			</div>
			<div class="acts">${submit("Continue")}<a class="link" href="/setup/pay">Skip for now</a></div>
		</form>`);
}

export function setupPay(org, who, { booking = "", rzp = "" } = {}) {
	const book = booking || `mailto:${CONTACT}?subject=${encodeURIComponent(`Deedo setup call for ${org.name}`)}`;
	return authPage("Get paid by UPI", {
		h: "Donations go to your own account", p: "Razorpay settles them to your bank.",
		card: html`<div class="card2 bank"><div class="h"><b>Where the money goes</b></div>
			<div class="flow"><span>Donor</span><i>›</i><span>Razorpay</span><i>›</i><span class="me">Your bank</span></div></div>`,
	}, setupTop(3, who), html`
		<h1>Connect Razorpay</h1><p class="lede">Donations are paid into your Razorpay account. Deedo never holds the money.</p>
		${errLine({ denied: "Razorpay wasn't connected, so nothing changed. Try again when you're ready.", expired: "That Razorpay link expired. Try again.", failed: "Razorpay didn't finish connecting. Try again in a minute, or book a setup call." }[rzp])}
		<div class="stack">
			<a class="opt pri" href="/setup/pay/connect"><span class="ic">${raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>')}</span>
				<span><b>Connect your Razorpay account</b><small>Log in to Razorpay and click Allow.</small></span><span class="go">›</span></a>
			<a class="opt" href="${book}" target="_blank" rel="noopener"><span class="ic">${raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>')}</span>
				<span><b>Book a 15-minute setup call</b><small>We'll set it up with you, including a new Razorpay account.</small></span><span class="go">›</span></a>
		</div>
		<div class="acts"><a class="link" href="/setup/done">Do this later</a></div>`);
}

export function setupDone(org, who, base) {
	const url = `${base}/d/${org.slug}`;
	const text = `You can now donate to us online. We email your 80G receipt: ${url}`;
	const ready = payReady(org);
	return authPage(`${org.name} is on Deedo`, {
		h: "Your page is ready", p: "This is how the link looks on WhatsApp.",
		card: html`<div class="wa"><div class="bub"><div class="lnk"><span class="ava">${initials(org.name)}</span><span><b>Give to ${org.name}</b><small>${SITE}/${org.slug}</small></span></div>
			<p>You can now donate to us online. We email your 80G receipt.</p>
			<div class="meta">now ${raw('<svg width="16" height="11" viewBox="0 0 16 11" fill="none" stroke="#1F5BFF" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1 6l3 3 6-7"/><path d="M7 8.5l.8.5 6-7"/></svg>')}</div></div></div>`,
	}, setupTop(0, who), html`
		<h1>${org.name} is on Deedo</h1><p class="lede">Share this link to start taking donations.</p>
		<div class="urlbox"><span>${SITE}/</span><b>${org.slug}</b>
			<button class="btn ink sm" type="button" data-copy="${url}" data-idle="Copy link"><span class="lbl">Copy link</span></button></div>
		${ready ? "" : html`<p class="note"><span>Razorpay isn't connected yet, so the page shows "Donations not open yet". Connect it in <a href="/dash/settings">Settings</a>.</span></p>`}
		<div class="acts"><a class="btn ink" href="/dash"><span class="lbl">Go to dashboard</span></a>
			<a class="btn line" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener"><span class="lbl">Share on WhatsApp</span></a></div>`);
}

// ---- Dashboard ----

function app(org, tab, title, body, { js = [] } = {}) {
	const link = (href, name, key) => html`<a href="${href}" ${tab === key ? raw('aria-current="page"') : ""}>${name}</a>`;
	return doc(title, html`
<div class="app">
	<aside class="side">
		${mark("/dash")}
		<nav aria-label="Main">
			${link("/dash", "Donations", "donations")}
			${link("/dash/pages", "Pages", "pages")}
			${link("/dash/reports", "Reports", "reports")}
			${link("/dash/settings", "Settings", "settings")}
		</nav>
		<span class="grow"></span>
		<div class="me"><div class="ava">${initials(org.name)}</div><div><b>${org.name}</b>
			<form method="post" action="/logout"><button>Log out</button></form></div></div>
	</aside>
	<main class="main">${body}</main>
</div>`, { css: ["dash"], js });
}

// Until the organisation has 80G details, Razorpay and a first donation, a checklist leads the page.
function setupList(org, { tax, pay, shared }, url) {
	const done = [true, tax, pay, shared].filter(Boolean).length;
	if (done === 4) return "";
	const step = (ok, title, sub, href, act, attrs = "") => html`<li class="${ok ? "done" : ""}"><span class="ck">${ok ? "✓" : ""}</span>
		<span><b>${title}</b><small>${sub}</small>${ok ? "" : html`<a href="${href}" ${raw(attrs)}>${act}</a>`}</span></li>`;
	return html`<section class="setup" aria-label="Finish setting up">
	<div class="hd"><b>Finish setting up</b><span>${done} of 4 done</span></div>
	<div class="bar"><i style="width:${done * 25}%"></i></div>
	<ol>
		${step(true, "Create your page", "Done", "", "")}
		${step(tax, "Add 80G details", "Printed on every receipt", "/dash/settings", "Add details")}
		${step(pay, "Connect Razorpay", "So donors can pay by UPI", "/dash/settings", "Connect")}
		${step(shared, "Get your first donation", "Share the link on WhatsApp",
			`https://wa.me/?text=${encodeURIComponent(`Support ${org.name}. Donate here: ${url}`)}`, "Share", 'target="_blank" rel="noopener"')}
	</ol>
</section>`;
}

// Form 113 is due 31 May after the financial year. Bars show which donations can be filed.
// Counts come from the same check the Forms page runs, so the two never disagree.
function form113Card(fy, check, today) {
	const end = Number(fy.slice(0, 4)) + 1, due = `${end}-05-31`;
	const days = Math.round((Date.parse(due) - Date.parse(today)) / 86400000);
	const ready = check.ready, todo = check.problems.length, all = ready + todo;
	return html`<div class="card f113">
	<div class="top"><h2>Form 113 for ${fy}</h2><span class="due">${days >= 0 ? `Due 31 May ${end}, ${days} day${days === 1 ? "" : "s"} left` : `Was due 31 May ${end}`}</span></div>
	<div class="meter2" aria-hidden="true"><i style="width:${all ? (ready / all) * 100 : 0}%"></i></div>
	<div class="line"><span><b>${ready} of ${all}</b> donations ready to file</span>
		${todo ? html`<span class="bad">${todo} need${todo === 1 ? "s" : ""} fixing</span>` : ""}</div>
	<div class="acts">
		<a class="btn ink sm" href="/dash/forms?fy=${fy}${todo ? "#fix" : ""}"><span class="lbl">${todo ? `Fix ${todo} donation${todo === 1 ? "" : "s"}` : "Open Form 113 and 114"}</span></a>
	</div>
</div>`;
}

function supporters(top, today, fy) {
	if (!top.length) return "";
	return html`<div class="card givers"><div class="top"><h2>Top donors</h2><span class="due">${fy}</span></div><ol>
	${top.map((t) => html`<li><span class="av">${initials(t.name)}</span><span class="who">${t.name}<small>${t.gifts} donation${t.gifts > 1 ? `s, last ${shortDate(t.last, today).replace("Today", "today")}` : ""}</small></span><b>${inr(t.total)}</b></li>`)}
	</ol></div>`;
}

export const donationTabs = (cur) => html`<nav class="tabs" aria-label="Donations">
	<a href="/dash" ${cur === "all" ? raw('aria-current="page"') : ""}>All donations</a><a href="/dash/monthly" ${cur === "monthly" ? raw('aria-current="page"') : ""}>Monthly donors</a></nav>`;

export function dashboard(org, { donations, stats, fy, fys, notice, base, months = [], fresh = 0, today = "", top = [], setup, missing = false, q = "", check, qr = "", overCap = false, monthly = false }) {
	const max = Math.max(1, ...months);
	const url = `${base}/d/${org.slug}`;
	return app(org, "donations", `Donations, ${org.name}`, html`
${org.rzp_access && org.rzp_revoked_at ? html`<p class="alertbar"><span><b>Razorpay is disconnected.</b> Your donation page is paused until you reconnect.</span><a href="/dash/razorpay/connect">Reconnect</a></p>` : ""}
<div class="mh">
	<h1>Donations</h1>
	<form method="get" class="noprint"><select id="fy" name="fy" aria-label="Financial year">${fys.map((y) => html`<option ${sel(y === fy)}>${y}</option>`)}</select></form>
	<a class="btn ink sm noprint" href="/dash/donations/new"><span class="lbl">Record donation</span></a>
</div>
${monthly ? donationTabs("all") : ""}
${notice ? html`<p class="status" role="status">${notice}</p>` : ""}
${setupList(org, setup, url)}
${overCap ? html`<p class="planbar"><span><b>You've issued more than 100 receipts this month.</b> Every receipt still goes out. Pro removes the limit.</span><a href="/dash/settings/plan">See plans</a></p>` : ""}
<div class="sum">
	<div class="total">
		<div class="k">Received in ${fy}</div>
		<div class="v" data-count="${stats.total / 100}">${inr(stats.total)}</div>
		<div class="meta"><span><b>${stats.count}</b> donations</span><span><b>${stats.donors}</b> donors</span>${stats.today ? html`<span><b>${inr(stats.today)}</b> today</span>` : ""}</div>
		${months.length ? html`<div class="spark" aria-hidden="true">${months.map((m, i) => html`<i class="${i === months.length - 1 ? "on" : ""}" style="height:${Math.round((m / max) * 64)}px;animation-delay:${i * 35}ms"></i>`)}</div>` : ""}
	</div>
	<div class="card share">
		<div>
			<div class="k">Your donation page</div>
			<div class="u" id="u"><span>${base.replace(/^https?:\/\//, "")}/d/</span>${org.slug}</div>
			<div class="row">
				<button class="btn ink sm" type="button" data-copy="${url}" data-idle="Copy link" data-flash="u"><span class="lbl">Copy link</span></button>
				<a class="btn line sm" href="https://wa.me/?text=${encodeURIComponent(`Support ${org.name}. Donate here: ${url}`)}" target="_blank" rel="noopener"><span class="lbl">Share on WhatsApp</span></a>
			</div>
		</div>
		<a class="qr" href="/dash/poster" target="_blank" title="Print a QR poster">${raw(qr)}<span>Print QR poster</span></a>
	</div>
</div>
${stats.count ? html`<div class="row2">${form113Card(fy, check, today)}${supporters(top, today, fy)}</div>` : ""}
${missing ? html`<p class="filter">Showing donations that need the donor's PAN. <a href="/dash?fy=${fy}">Show all</a></p>` : ""}
${stats.count || q ? html`<form class="find" method="get" action="/dash" role="search">
	<input type="hidden" name="fy" value="${fy}">${missing ? html`<input type="hidden" name="missing" value="1">` : ""}
	<label class="sr" for="q">Search donations</label>
	<input id="q" type="search" name="q" value="${q}" placeholder="Search name, email, phone, PAN or receipt" autocomplete="off">
	<a class="btn line sm" href="/dash/export/donations?fy=${fy}${missing ? "&missing=1" : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}" data-download="Downloaded" data-idle="${q ? "Export results" : "Export CSV"}"><span class="lbl">${q ? "Export results" : "Export CSV"}</span></a>
</form>` : ""}
${q && donations.length ? html`<p class="filter">${donations.length} ${donations.length === 1 ? "donation matches" : "donations match"} “${q}”. <a href="/dash?fy=${fy}${missing ? "&missing=1" : ""}">Clear search</a></p>` : ""}
<div class="ledger">
${donations.length ? html`<table>
	<thead><tr><th>Date</th><th>Donor</th><th class="hide-m">Paid by</th><th class="r">Amount</th><th class="r hide-m">Receipt</th><th><span class="sr">Actions</span></th></tr></thead>
	<tbody>
	${donations.map((d) => html`<tr class="${d.id === fresh ? "landed" : ""}${d.status === "refunded" ? " gone" : ""}">
		<td class="nw">${shortDate(d.paid_at, today)}</td>
		<td><a class="who" href="/dash/donations/${d.id}">${d.donor_name}</a>${d.status === "refunded" ? html`<span class="pill ref">Refunded</span>` : d.revised_at ? html`<span class="pill rev">Revised</span>` : ""}${d.eligible_80g ? "" : html`<span class="pill">Not 80G</span>`}${d.status === "paid" && d.eligible_80g && issueOf(d) ? html`<a class="addpan" href="/dash/donations/${d.id}/donor" title="${issueOf(d)}">${d.id_number ? "Fix for Form 113" : "Add PAN"}</a>` : ""}
			<small>${d.type !== "others" ? `${TYPES[d.type]}${d.reference ? `, ${d.reference}` : ""}` : d.purpose_detail || d.purpose || d.donor_email || d.reference}</small>
			${d.receipt_no ? html`<a class="rno m-only" href="/r/${d.id}/${d.receipt_token}">${d.receipt_no}</a>` : ""}</td>
		<td class="hide-m">${d.monthly ? "Monthly" : MODES[d.mode]?.split(" / ")[0] || d.mode}</td>
		<td class="r amt nw">${d.status === "refunded" ? html`<s>${inr(d.amount)}</s>` : inr(d.amount)}</td>
		<td class="r nw hide-m">${d.receipt_no ? html`<a class="rno" href="/r/${d.id}/${d.receipt_token}" target="_blank">${d.receipt_no}</a>` : "—"}</td>
		<td class="more"><details class="menu"><summary aria-label="Actions for ${d.donor_name}">···</summary><div>
			<a href="/dash/donations/${d.id}">Details and history</a>
			${d.status === "paid" ? html`<a href="/dash/donations/${d.id}/donor">Edit donor details</a>` : ""}
			<a href="/r/${d.id}/${d.receipt_token}.pdf" target="_blank">Download receipt</a>
			<form method="post" action="/dash/donations/${d.id}/resend"><button>Resend receipt</button></form>
			${d.status === "paid" ? html`<hr><a class="danger" href="/dash/donations/${d.id}#refund">Issue refund</a>` : ""}
		</div></details></td>
	</tr>`)}
	</tbody>
</table>` : q ? html`<div class="empty"><b>Nothing matches “${q}”</b>Try part of the name, the phone number, or the receipt number. <a href="/dash?fy=${fy}${missing ? "&missing=1" : ""}">Clear search</a></div>`
	: missing ? html`<div class="empty"><b>Every donation has a PAN or ID</b>Form 113 can include all of them.</div>`
	: html`<div class="empty"><b>No donations in ${fy} yet</b>Share your page, or print the QR poster for your office, events and donation box.</div>`}
</div>`);
}

export function donorForm(org, d, { err = "", v = {} } = {}) {
	return app(org, "donations", "Donor details", html`
<div class="mh"><h1>Donor details</h1></div>
<p class="muted" style="margin-top:6px">${inr(d.amount)} on ${longDate(d.paid_at)}, receipt ${d.receipt_no}. Saving sends the donor a revised receipt with the same number, and the change is kept in its history.</p>
<form method="post" class="page-form" data-busy="Saving" novalidate>
	<div class="card stack">
		${field("donor_name", "Donor name", v.donor_name, { required: true, attrs: 'data-empty="Enter the donor\'s name."' })}
		<div class="grid2">
			${field("donor_email", "Donor email", v.donor_email, { type: "email", attrs: 'data-rule="email"' })}
			${field("donor_phone", "Donor phone", v.donor_phone, { type: "tel" })}
		</div>
		${field("donor_address", "Donor address", v.donor_address)}
		<div class="grid2">${select("id_type", "ID type", { "": "None", ...ID_TYPES }, v.id_type || "pan")}${field("id_number", "ID number", v.id_number, { attrs: 'data-upper="1"', hint: "Needed for Form 113." })}</div>
	</div>
	${errLine(err)}
	<div class="foot">${submit("Save and send revised receipt")}<a class="btn line" href="/dash/donations/${d.id}"><span class="lbl">Cancel</span></a></div>
</form>`);
}

// An A4 sheet to print and stick up: office, events, donation box.
export function poster(org, link, qr, title = "") {
	return doc(`QR poster, ${org.name}`, html`
<article class="poster">
	<p class="who">${org.name}</p>
	<h1>${title || "Scan to donate"}</h1>${title ? html`<p class="ask">Scan to give</p>` : ""}
	<div class="qr-big">${raw(qr)}</div>
	<p class="link">${link.replace(/^https?:\/\//, "")}</p>
	<p class="small">Pay by UPI, card or net banking.${org.urn_80g ? " We email your 80G receipt." : ""}</p>
	<button class="btn ink noprint" type="button" onclick="print()"><span class="lbl">Print</span></button>
</article>`, { css: ["dash"], theme: "#FFFFFF" });
}

export function offlineForm(org, { err = "", v = {}, pages = [] } = {}) {
	return app(org, "donations", "Record donation", html`
<div class="mh"><h1>Record a donation</h1></div>
<p class="muted" style="margin-top:6px">For cash, cheques and bank transfers. The donor gets their receipt by email.</p>
<form method="post" class="page-form" data-busy="Saving and sending" novalidate>
	<div class="card stack">
		<div class="grid2">
			${field("amount", "Amount (₹)", v.amount, { required: true, attrs: 'inputmode="decimal" data-rule="amount" data-empty="Enter the amount received."' })}
			${field("date", "Date received", v.date, { type: "date", required: true })}
		</div>
		<div class="grid2">${select("mode", "Paid by", MODES, v.mode || "electronic")}${select("type", "Donation type", TYPES, v.type || "others")}</div>
		${pages.length ? select("page", "Count towards a page", { "": "None", ...Object.fromEntries(pages.map((p) => [` ${p.id}`, p.title])) }, v.page ? ` ${v.page}` : "") : ""}
		${field("reference", "Reference", v.reference, { hint: "Cheque number, UTR or a note." })}
	</div>
	<div class="card stack">
		${field("donor_name", "Donor name", v.donor_name, { required: true, attrs: 'data-empty="Enter the donor\'s name."' })}
		<div class="grid2">
			${field("donor_email", "Donor email", v.donor_email, { type: "email", hint: "Leave blank if they have none.", attrs: 'data-rule="email"' })}
			${field("donor_phone", "Donor phone", v.donor_phone, { type: "tel" })}
		</div>
		${field("donor_address", "Donor address", v.donor_address)}
		<div class="grid2">${select("id_type", "ID type", { "": "None", ...ID_TYPES }, v.id_type || "pan")}${field("id_number", "ID number", v.id_number, { attrs: 'data-upper="1"', hint: "Needed for Form 113." })}</div>
	</div>
	<p class="muted">Cash above ₹2,000 and donations in kind get a receipt marked "not eligible for 80G".</p>
	${errLine(err)}
	<div class="foot">${submit("Save and send receipt")}<a class="btn line" href="/dash"><span class="lbl">Cancel</span></a></div>
</form>`);
}

export function reportsList(org, reports) {
	return app(org, "reports", "Reports", html`
<div class="mh"><h1>Impact reports</h1><a class="btn ink sm" href="/dash/reports/new"><span class="lbl">Write a report</span></a></div>
<div class="ledger">
${reports.length ? html`<table>
	<thead><tr><th>Title</th><th class="hide-m">Period</th><th class="r">Written</th></tr></thead>
	<tbody>${reports.map((r) => html`<tr>
		<td><a href="/dash/reports/${r.id}" style="font-weight:600;text-decoration:none">${r.title}</a></td>
		<td class="nw hide-m">${longDate(r.period_from)} to ${longDate(r.period_to)}</td>
		<td class="r nw">${longDate(r.created_at)}</td>
	</tr>`)}</tbody>
</table>` : html`<div class="empty"><b>No reports yet</b>Write one from your notes and programme data.</div>`}
</div>`);
}

export function reportForm(org, { err = "", v = {} } = {}) {
	return app(org, "reports", "Write a report", html`
<div class="mh"><h1>Write an impact report</h1></div>
<p class="muted" style="margin-top:6px;max-width:620px">Add what you already have. Deedo adds your donation figures for the period and writes a report for CSR partners and donors. It only uses the facts you give it.</p>
<form method="post" enctype="multipart/form-data" class="page-form" data-busy="Reading your notes" data-steps="Adding donation figures|Writing the report|Almost done" novalidate>
	<div class="card stack">
		${field("title", "Title", v.title || "Quarterly impact report", { required: true })}
		<div class="grid2">${field("from", "From", v.from, { type: "date", required: true })}${field("to", "To", v.to, { type: "date", required: true })}</div>
		${select("language", "Language", { en: "English", ta: "Tamil" }, v.language || "en")}
		<div class="f"><label for="notes">What happened in this period?</label>
			<textarea id="notes" name="notes" placeholder="Programmes run, people reached, stories, challenges, what's next">${v.notes || ""}</textarea></div>
		<div class="f"><label for="data">Programme data</label><input id="data" name="data" type="file" accept=".csv,.txt,text/csv,text/plain" style="padding:10px 14px;height:auto">
			<small class="hint">Optional. A CSV or text file of attendance, beneficiaries or events. Up to 1 MB.</small></div>
	</div>
	${errLine(err)}
	<div class="foot">${submit("Write report")}</div>
</form>`);
}

export function reportView(org, r, body) {
	return app(org, "reports", r.title, html`
<div class="mh noprint"><a class="btn line sm" href="/dash/reports"><span class="lbl">All reports</span></a><span style="flex:1"></span>
	<button class="btn ink sm" type="button" onclick="print()"><span class="lbl">Save as PDF</span></button></div>
<p class="muted" style="margin-top:18px">${org.name}, ${longDate(r.period_from)} to ${longDate(r.period_to)}</p>
<article class="report">${raw(body)}</article>`);
}

// ---- Terms and privacy ----

const UPDATED = "10 December 2026";

function legal(title, intro, sections) {
	return doc(`${title}, Deedo`, html`
<article class="legal">
	<nav>${mark()}<span></span><a href="/signup">Get started</a></nav>
	<h1>${title}</h1>
	<p class="muted">Last updated ${UPDATED}</p>
	<p>${intro}</p>
	${sections.map(([h, ...ps]) => html`<h2>${h}</h2>${ps.map((t) => html`<p>${t}</p>`)}`)}
	<p class="muted">Questions: <a href="mailto:${CONTACT}">${CONTACT}</a></p>
</article>`, { css: ["auth"] });
}

export function terms() {
	return legal("Terms of use", `Deedo is run by ${SELLER.name}, ${SELLER.city}. By creating an account you agree to these terms on behalf of your organisation.`, [
		["What Deedo does", "Deedo gives your organisation a donation page, issues receipts for donations, prepares the yearly statement of donations (Form 113) and can draft impact reports."],
		["Your money", "Donations are paid into your own Razorpay account. Deedo never receives, holds or pays out your funds. Razorpay's own terms and fees apply to every payment."],
		["Your responsibilities", "You confirm that your organisation exists, that you may act for it, and that the PAN, 80G registration number and other details you enter are correct and current. Receipts are only valid if those details are. You are responsible for filing Form 113 and issuing Form 114 certificates on time, and for checking files Deedo prepares before you file them."],
		["Fair use", "Do not use Deedo to collect money for anything unlawful, to mislead donors, or to send email donors did not ask for. We may suspend an account that does."],
		["Impact reports", "Reports are drafted by an AI model from the notes and data you provide. Read and correct them before you share them. You are responsible for what you publish."],
		["Availability and changes", "We work to keep Deedo running and your data safe, but the service is provided as it is, without a guarantee that it will always be available or free of errors. We may change these terms; if a change matters, we will tell you by email before it applies."],
		["Leaving", "You can stop using Deedo at any time. Ask us and we will export your donation records and delete your account."],
		["Law", "These terms are governed by the laws of India, and courts in Chennai have jurisdiction."],
		["Source code", `Deedo is free software under the GNU Affero General Public License, version 3. The code is at ${SOURCE_URL}. These terms cover this hosted service, not the software.`],
	]);
}

export function privacy() {
	return legal("Privacy policy", `This policy explains what Deedo stores, why, and who it is shared with. Deedo is run by ${SELLER.name}, ${SELLER.city}, and follows the Digital Personal Data Protection Act, 2023.`, [
		["What we store", "For organisations: name, page link, contact email, PAN, 80G details and Razorpay keys (encrypted). For people who sign in: email and name. For donors: name, email, phone, address, ID number when given, and the donation."],
		["Why", "To issue receipts, prepare the statement of donations the income tax law requires, show your organisation its donations, and sign you in. Donor ID numbers are used only for Form 113."],
		["Who it is shared with", "Razorpay processes payments. Brevo sends receipt and sign-in emails. Cloudflare hosts the service and database. When you ask for an impact report, your notes and donation totals are sent to Anthropic's Claude API to draft it. Nothing is sold, and nothing is used for advertising."],
		["Cookies", "One cookie keeps you signed in, and a short-lived one remembers which email a sign-in code was sent to. There are no tracking or advertising cookies."],
		["How long", "Donation records are kept while the organisation's account exists, since receipts and tax filings depend on them. Sign-in codes are deleted when used and expire after 10 minutes."],
		["Your rights", `Donors can ask the organisation they gave to, or us, to see, correct or delete their details, unless the law requires the record to be kept. Write to ${CONTACT}.`],
	]);
}

export { app, checked, doc, donorPart, errLine, field, initials, longDate, mark, sel, select, shortDate, submit };
