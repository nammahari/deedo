// Settings, one tab at a time. Each tab saves only its own fields.
import { approvalEnd, atLeast, encrypt, page, PLANS, randomToken, redirect, today, validEmail } from "./lib.js";
import { guessState, invoicesOf, lastPaid, quote, STATES } from "./billing.js";
import { LANGS } from "./rx.js";
import * as v from "./views2.js";

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const IMG = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
export const TABS = ["organisation", "payments", "compliance", "website", "receipts", "plan"];
export const FONTS = ["Geist", "Georgia", "Inter", "Merriweather", "Poppins", "Noto Sans", "Noto Serif"];

export async function settingsPage(env, org, tab, { notice = "", err = "", v: vals = {}, paid = false } = {}) {
	const usage = await env.DB.prepare(
		"SELECT COUNT(*) AS n FROM donations WHERE org_id = ? AND status IN ('paid', 'refunded') AND substr(paid_at, 1, 7) = ?"
	).bind(org.id, today().slice(0, 7)).first();
	const design = await env.DB.prepare("SELECT kind, updated_at, updated_by FROM designs WHERE org_id = ?").bind(org.id).all();
	let bill = null;
	if (tab === "plan") {
		const last = await lastPaid(env, org), state = vals.state || guessState(org);
		bill = { state, states: Object.values(STATES), invoices: await invoicesOf(env, org), paid,
			quotes: { pro: quote(org, "pro", state, last), growth: quote(org, "growth", state, last) } };
	}
	return page(v.settingsTab(org, tab, {
		notice, err, v: vals, base: env.BASE_URL, hookUrl: `${env.BASE_URL}/webhook/${org.slug}`,
		receipts: usage.n, designs: Object.fromEntries(design.results.map((d) => [d.kind, d])), today: today(), bill,
	}));
}

export async function saveTab(req, env, org, tab) {
	const form = await req.formData();
	const f = (k) => String(form.get(k) ?? "").trim();
	const fail = (err, vals) => settingsPage(env, { ...org, ...vals }, tab, { err });
	let upd = {};

	if (tab === "organisation") {
		upd = { name: f("name"), address: f("address"), about: f("about"), email: f("email"), phone: f("phone"), receipt_prefix: f("receipt_prefix").toUpperCase(), pan: f("pan").toUpperCase() };
		if (!upd.name) return fail("Name is required.", upd);
		if (upd.email && !validEmail(upd.email)) return fail("Enter a valid email.", upd);
		if (upd.pan && !PAN_RE.test(upd.pan)) return fail("Organisation PAN doesn't look right.", upd);
		if (!/^[A-Z0-9-]{1,10}$/.test(upd.receipt_prefix)) return fail("Receipt prefix: up to 10 letters, numbers or dashes.", upd);
	} else if (tab === "payments") {
		upd = { monthly: f("monthly") === "1" && atLeast(org, "growth") ? 1 : 0 };
		// The key fields are only on the page when Razorpay isn't connected with OAuth.
		if (form.has("rzp_key_id")) upd.rzp_key_id = f("rzp_key_id");
		if (upd.rzp_key_id && !/^rzp_(live|test)_[A-Za-z0-9]+$/.test(upd.rzp_key_id)) return fail("Razorpay Key ID should start with rzp_live_ or rzp_test_.", upd);
		// Secrets are only replaced when a new value is typed.
		if (f("rzp_secret")) upd.rzp_secret = await encrypt(env.SECRET_KEY, f("rzp_secret"));
		if (f("rzp_hook_secret")) upd.rzp_hook_secret = await encrypt(env.SECRET_KEY, f("rzp_hook_secret"));
	} else if (tab === "compliance") {
		upd = {
			urn_80g: f("urn_80g").toUpperCase(), urn_80g_type: f("urn_80g_type") === "provisional" ? "provisional" : "regular",
			urn_80g_from: f("urn_80g_from"), urn_80g_to: f("urn_80g_to"), fcra: f("fcra") === "1" ? 1 : 0, fcra_no: f("fcra_no"),
		};
		upd.urn_80g_date = upd.urn_80g_from;
		for (const k of ["urn_80g_from", "urn_80g_to"]) if (upd[k] && !DATE_RE.test(upd[k])) return fail("Enter the approval dates as dates.", upd);
		if (upd.urn_80g_from && upd.urn_80g_to && upd.urn_80g_to <= upd.urn_80g_from) return fail("The approval should end after it starts.", upd);
		if (upd.urn_80g && !/^[A-Z]{5}[0-9]{4}[A-Z]{2}[0-9]{5}$/.test(upd.urn_80g)) return fail("That 80G URN doesn't look right. It's 16 characters, like AAATS1234AF20214.", upd);
		if (upd.urn_80g_from && !upd.urn_80g_to) upd.urn_80g_to = approvalEnd(upd.urn_80g_from, upd.urn_80g_type);
		if (upd.fcra && !upd.fcra_no) return fail("Add your FCRA registration number.", upd);
	} else if (tab === "website") {
		upd = { form_heading: f("form_heading").slice(0, 80), form_other: f("form_other") === "1" ? 1 : 0 };
		const amounts = f("form_amounts").split(/[\s,]+/).map((x) => Number(x.replace(/[^\d]/g, ""))).filter((x) => x >= 1).slice(0, 4);
		if (!amounts.length) return fail("Add at least one amount.", upd);
		upd.form_amounts = amounts.join(",");
		if (atLeast(org, "growth")) {
			upd.brand_color = /^#[0-9a-f]{6}$/i.test(f("brand_color")) ? f("brand_color") : "";
			upd.brand_font = FONTS.includes(f("brand_font")) ? f("brand_font") : "";
		}
	} else if (tab === "receipts") {
		upd = { signatory: f("signatory").slice(0, 80), signatory_title: f("signatory_title").slice(0, 80), thanks_note: f("thanks_note").slice(0, 300) };
		if (atLeast(org, "pro")) {
			upd.wa_receipts = f("wa_receipts") === "1" ? 1 : 0;
			const langs = form.getAll("langs").map(String).filter((l) => LANGS[l]);
			upd.langs = (langs.length ? langs : ["en"]).join(",");
		}
	} else {
		return redirect("/dash/settings");
	}

	const keys = Object.keys(upd);
	await env.DB.prepare(`UPDATE orgs SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).bind(...keys.map((k) => upd[k]), org.id).run();
	return redirect(`/dash/settings/${tab}?saved=1`);
}

// Logo, signature and seal: PNG, JPEG or WebP up to 1 MB, kept in R2.
export async function uploadImage(req, env, org, what) {
	if (!["logo", "signature", "seal"].includes(what)) return redirect("/dash/settings");
	const back = what === "logo" ? "website" : "receipts";
	const file = (await req.formData()).get("file");
	if (!file || typeof file !== "object" || !file.size) return settingsPage(env, org, back, { err: "Choose an image to upload." });
	if (!IMG[file.type]) return settingsPage(env, org, back, { err: "Upload a PNG, JPEG or WebP image." });
	if (file.size > 1024 * 1024) return settingsPage(env, org, back, { err: "Keep the image under 1 MB." });

	const key = `u/${org.id}/${what}-${randomToken(10)}.${IMG[file.type]}`;
	await env.FILES.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type, cacheControl: "public, max-age=31536000, immutable" } });
	const old = org[`${what}_key`];
	await env.DB.prepare(`UPDATE orgs SET ${what}_key = ? WHERE id = ?`).bind(key, org.id).run();
	if (old) await env.FILES.delete(old);
	return redirect(`/dash/settings/${back}?saved=1`);
}

export async function removeImage(env, org, what) {
	if (!["logo", "signature", "seal"].includes(what)) return redirect("/dash/settings");
	const old = org[`${what}_key`];
	await env.DB.prepare(`UPDATE orgs SET ${what}_key = '' WHERE id = ?`).bind(org.id).run();
	if (old) await env.FILES.delete(old);
	return redirect(`/dash/settings/${what === "logo" ? "website" : "receipts"}?saved=1`);
}

// Public files: uploads under u/ only. Certificates are never served from here.
export async function servePublic(env, key) {
	if (!/^u\/\d+\/[a-z]+-[a-f0-9]+\.(png|jpg|webp)$/.test(key)) return null;
	const obj = await env.FILES.get(key);
	if (!obj) return null;
	const h = new Headers();
	obj.writeHttpMetadata(h);
	h.set("cache-control", "public, max-age=31536000, immutable");
	return new Response(obj.body, { headers: h });
}

export { PLANS };
