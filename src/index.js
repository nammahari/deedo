// Deedo: donations, 80G receipts, Form 113 and AI impact reports for Indian non-profits.
// A single Cloudflare Worker backed by D1. Receipt PDFs are rendered on demand.
import {
	approvalEnd, atLeast, codeHash, decrypt, finYear, ID_TYPES, istNow, json, logEvent, MODES, newCode, page, planOf, randomToken,
	redirect, safeEqual, today, toPaise, toSlug, TYPES, validEmail, validSlug,
} from "./lib.js";
import { sendMail } from "./mail.js";
import { createOrder, createSubscription, credsOf, fetchPayment, payReady, refundPayment, verifyCheckout, verifyWebhook } from "./razorpay.js";
import { disconnect, finishConnect, markRevoked, renewTokens, startConnect } from "./connect.js";
import { isEligible, issueReceipt, markPaidAndIssue, receiptPdfBytes } from "./receipt.js";
import { receiptHtml, receiptParts } from "./rx.js";
import * as manage from "./manage.js";
import { billingDaily, invoiceCaptured, invoicePdf, startPayment, verifyPayment } from "./billing.js";
import { removeImage, saveTab, servePublic, settingsPage, TABS, uploadImage } from "./settings.js";
import { aiDesign, getDesign, saveDesign } from "./design.js";
import { designer, planCheckout } from "./views2.js";
import { buildForm113, cell, checkForm113 } from "./form113.js";
import { qrSvg } from "./qr.js";
import { generateReport, markdown } from "./report.js";
import { ANY, openPages, pageBySlug, pagesRoute, priceOf, showPage } from "./pages.js";
import { hasMonthly, isSubEvent, monthlyPage, paidMonth, sendNewLink, stopMonthly, subEvent } from "./monthly.js";
import * as v from "./views.js";

const SESSION_DAYS = 30;
const MAX_AMOUNT = 5000000 * 100; // Rs 50 lakh per online donation
const MAX_UPLOAD = 1024 * 1024;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const URN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]{2}[0-9]{5}$/;
const CODE_MINUTES = 10;
const CODE_TRIES = 5;
const RESEND_SECONDS = 30;

export default {
	// Daily: reminds organisations whose 80G approval ends within six months.
	async scheduled(ev, env) {
		await renewTokens(env).catch((e) => console.error("razorpay renew:", e.message));
		await billingDaily(env).catch((e) => console.error("billing:", e.message));
		const soon = istNow(Date.now() + 183 * 86400000).slice(0, 10);
		const { results } = await env.DB.prepare(
			"SELECT * FROM orgs WHERE urn_80g_to != '' AND urn_80g_to <= ? AND urn_alert_sent != urn_80g_to AND email != ''"
		).bind(soon).all();
		for (const org of results) {
			await sendMail(env, {
				to: org.email,
				subject: `${org.name}: your 80G approval ends on ${org.urn_80g_to}`,
				text: `Your 80G approval (${org.urn_80g}) ends on ${org.urn_80g_to}. Apply for renewal on the income tax portal before then, so receipts after that date stay eligible for a tax deduction.\n\nWhen it's renewed, add the new dates in Deedo: ${env.BASE_URL}/dash/settings/compliance`,
			}).catch((e) => console.error("80g alert:", e.message));
			await env.DB.prepare("UPDATE orgs SET urn_alert_sent = ? WHERE id = ?").bind(org.urn_80g_to, org.id).run();
		}
	},

	async fetch(req, env, ctx) {
		try {
			return await route(req, env, ctx);
		} catch (e) {
			console.error(e.stack || e);
			return page(v.message("Something went wrong", "Please try again in a moment."), 500);
		}
	},
};

async function route(req, env) {
	const url = new URL(req.url);
	const path = url.pathname.replace(/\/+$/, "") || "/";
	const method = req.method;
	let m;

	if (path === "/" && method === "GET") return page(v.home());
	if (path === "/terms" && method === "GET") return page(v.terms());
	if (path === "/privacy" && method === "GET") return page(v.privacy());

	// Public donation flow.
	if ((m = path.match(/^\/d\/([a-z0-9-]+)$/))) {
		const org = await orgBySlug(env, m[1]);
		if (!org) return notFound();
		// Embedding on another site is Pro and up; Free gets the full page, which refuses framing.
		// The dashboard's own preview frames it on every plan, but only from Deedo itself.
		const embed = url.searchParams.get("embed") === "1" && atLeast(org, "pro");
		const preview = url.searchParams.get("preview") === "1";
		if (method === "GET") return donatePage(env, org, { embed: embed || preview, preview });
		if (method === "POST") return startDonation(req, env, org, embed);
	}
	if ((m = path.match(/^\/d\/([a-z0-9-]+)\/verify$/)) && method === "POST") {
		const org = await orgBySlug(env, m[1]);
		return org ? verifyDonation(req, env, org, url.searchParams.get("embed") === "1") : notFound();
	}
	// embed.js asks this from other websites: may donation links open on top of the page?
	if ((m = path.match(/^\/d\/([a-z0-9-]+)\/embed$/)) && method === "GET") {
		const org = await orgBySlug(env, m[1]);
		return Response.json({ popup: !!org && atLeast(org, "pro") }, { headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" } });
	}
	if ((m = path.match(/^\/d\/([a-z0-9-]+)\/thanks\/(\d+)\/([a-f0-9]+)$/)) && method === "GET") {
		const org = await orgBySlug(env, m[1]);
		const d = org && await donationByToken(env, Number(m[2]), m[3]);
		return d && d.org_id === org.id ? thanks(env, org, d, url.searchParams.get("embed") === "1") : notFound();
	}
	// Checkout asks this when the Razorpay window closes: the payment may have gone
	// through on the donor's UPI app even though the window never saw it.
	if ((m = path.match(/^\/d\/([a-z0-9-]+)\/paid\/(\d+)\/([a-f0-9]+)$/)) && method === "GET") {
		const org = await orgBySlug(env, m[1]);
		const d = org && await donationByToken(env, Number(m[2]), m[3]);
		return d && d.org_id === org.id ? json({ paid: d.status === "paid" }) : json({ error: "not found" }, 404);
	}
	// A page for one thing, and each of its gift options on its own.
	if ((m = path.match(/^\/d\/([a-z0-9-]+)\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/))) {
		const org = await orgBySlug(env, m[1]);
		const p = org && await pageBySlug(env, org, m[2]);
		if (!p || p.state === "draft") return notFound();
		const one = m[3] || "";
		if (one && !(p.give === "gifts" && (one === ANY ? p.other : p.gifts.some((g) => g.slug === one)))) return redirect(`/d/${org.slug}/${p.slug}${url.search}`);
		const embed = url.searchParams.get("embed") === "1" && atLeast(org, "pro"), o = { one, embed, pop: embed && url.searchParams.get("pop") === "1" };
		if (method === "GET") return showPage(env, org, p, o);
		if (method === "POST") return p.state === "live" ? givePage(req, env, org, p, o) : showPage(env, org, p, o);
	}
	if (path === "/webhook/razorpay" && method === "POST") return appWebhook(req, env);
	if ((m = path.match(/^\/webhook\/([a-z0-9-]+)$/)) && method === "POST") {
		const org = await orgBySlug(env, m[1]);
		return org ? webhook(req, env, org) : json({ error: "not found" }, 404);
	}
	if ((m = path.match(/^\/r\/(\d+)\/([a-f0-9]+)(\.pdf)?$/)) && method === "GET") {
		const d = await donationByToken(env, Number(m[1]), m[2]);
		if (!d) return notFound();
		return m[3] ? receiptPdf(env, d) : receiptPage(env, d);
	}
	if (path.startsWith("/u/") && method === "GET") return (await servePublic(env, path.slice(1))) || notFound();

	// Super-admin: create an organisation account.
	if (path === "/admin/orgs" && method === "POST") return createOrg(req, env);

	// Sign up and log in are the same flow: an emailed code. Only the words differ.
	if ((path === "/signup" || path === "/login") && method === "GET") {
		const s = await session(req, env);
		if (s) return redirect(s.org ? "/dash" : "/setup");
		return page(v.authEmail(path.slice(1)));
	}
	if (path === "/auth/code" && method === "POST") return sendCode(req, env);
	if (path === "/auth/verify") {
		if (method === "GET") return verifyPage(req, env);
		if (method === "POST") return verifyCode(req, env);
	}
	if (path === "/logout" && method === "POST") return logout(req, env);

	// Onboarding and the dashboard need a session.
	if (path === "/setup" || path.startsWith("/setup/") || path === "/dash" || path.startsWith("/dash/")) {
		const s = await session(req, env);
		if (!s) return redirect("/login");
		if (path.startsWith("/setup")) return setup(req, env, s, path, method, url);
		if (!s.org) return redirect("/setup");
		return dash(req, env, s, path, method, url);
	}

	return notFound();
}

async function dash(req, env, { user, org }, path, method, url) {
	let m;
	if (path === "/dash" && method === "GET") return donationsPage(env, org, url);

	if (path === "/dash/donations/new") {
		if (method === "GET") return page(v.offlineForm(org, { v: { date: today() }, pages: await openPages(env, org) }));
		if (method === "POST") return recordOffline(req, env, org);
	}
	if ((m = path.match(/^\/dash\/donations\/(\d+)(?:\/(donor|refund|resend))?$/))) {
		const d = await env.DB.prepare("SELECT * FROM donations WHERE id = ? AND org_id = ? AND status IN ('paid', 'refunded')").bind(Number(m[1]), org.id).first();
		if (!d) return notFound();
		const actor = user.name || user.email;
		if (!m[2] && method === "GET") {
			const n = doneNote(url.searchParams.get("done"), url.searchParams.get("mail"));
			return manage.donationDetail(env, org, d, n);
		}
		if (m[2] === "donor") {
			if (d.status !== "paid") return redirect(`/dash/donations/${d.id}`);
			if (method === "GET") return page(v.donorForm(org, d, { v: d }));
			if (method === "POST") return saveDonor(req, env, org, d, actor);
		}
		if (m[2] === "refund" && method === "POST") return manage.refund(req, env, org, d, actor);
		if (m[2] === "resend" && method === "POST" && d.status === "paid") return manage.resend(env, org, d, actor);
	}
	if (path === "/dash/pages" || path.startsWith("/dash/pages/")) return (await pagesRoute(req, env, org, path, method, url)) || notFound();
	if (path === "/dash/monthly" && method === "GET") return monthlyPage(env, org, url);
	if ((m = path.match(/^\/dash\/monthly\/(\d+)\/(stop|link)$/)) && method === "POST") {
		return (await (m[2] === "stop" ? stopMonthly : sendNewLink)(env, org, Number(m[1]), user.name || user.email, url)) || notFound();
	}
	if (path === "/dash/razorpay/connect" && method === "GET") return startConnect(env, "settings");
	if (path === "/dash/razorpay/callback" && method === "GET") return finishConnect(env, org, user.email, url, cookie(req, "rzp_state"));
	if (path === "/dash/razorpay/disconnect" && method === "POST") return disconnect(env, org);
	if (path === "/dash/forms" && method === "GET") return manage.formsPage(env, org, url);
	if (path === "/dash/forms/114" && method === "POST") return manage.uploadCertificates(req, env, org, url, user.name || user.email);
	if (path === "/dash/forms/114/assign" && method === "POST") return manage.assign(req, env, org, url);
	if (path === "/dash/forms/114/send" && method === "POST") return manage.sendCerts(env, org, url, user.name || user.email);
	if ((m = path.match(/^\/dash\/forms\/114\/(\d+)$/)) && method === "GET") return (await manage.certificateFile(env, org, Number(m[1]))) || notFound();
	if (path === "/dash/plan/pay" && method === "POST") return payPlan(req, env, org);
	if (path === "/dash/plan/verify" && method === "POST") return verifyPlan(req, env, org);
	if ((m = path.match(/^\/dash\/plan\/invoice\/(\d+)\.pdf$/)) && method === "GET") {
		const inv = await env.DB.prepare("SELECT * FROM invoices WHERE id = ? AND org_id = ? AND status = 'paid'").bind(Number(m[1]), org.id).first();
		if (!inv) return notFound();
		return new Response(invoicePdf(inv), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="invoice-${inv.no.replace(/\//g, "-")}.pdf"` } });
	}
	if ((m = path.match(/^\/dash\/settings\/(upload|remove)\/(logo|signature|seal)$/)) && method === "POST") {
		return m[1] === "upload" ? uploadImage(req, env, org, m[2]) : removeImage(env, org, m[2]);
	}
	if ((m = path.match(/^\/dash\/settings\/([a-z]+)$/)) && TABS.includes(m[1])) {
		if (method === "GET") {
			const rzp = RZP_NOTES[url.searchParams.get("rzp")] || {};
			return settingsPage(env, org, m[1], { notice: rzp.ok || (url.searchParams.get("saved") ? "Saved." : ""), err: rzp.err || "", paid: url.searchParams.get("paid") === "1" });
		}
		if (method === "POST") return saveTab(req, env, org, m[1]);
	}
	if ((m = path.match(/^\/dash\/design\/(form|receipt)(\/ai|\/sample)?$/))) {
		const kind = m[1];
		if (m[2] === "/sample" && method === "GET") return sampleReceipt(env, org);
		if (!atLeast(org, "growth")) return redirect("/dash/settings/plan");
		if (m[2] === "/ai" && method === "POST") return aiDesign(req, env, org, kind);
		if (!m[2] && method === "POST") return saveDesign(req, env, org, kind, user.name || user.email);
		if (!m[2] && method === "GET") return designerPage(env, org, kind, url);
	}
	if (path === "/dash/poster" && method === "GET") {
		const p = url.searchParams.get("page") ? await pageBySlug(env, org, url.searchParams.get("page")) : null;
		const link = `${env.BASE_URL}/d/${org.slug}${p ? `/${p.slug}` : ""}`;
		return page(v.poster(org, link, qrSvg(link), p?.title));
	}
	if ((m = path.match(/^\/dash\/receipts\/(\d+)$/)) && method === "GET") {
		const d = await env.DB.prepare("SELECT * FROM donations WHERE id = ? AND org_id = ? AND status = 'paid'")
			.bind(Number(m[1]), org.id).first();
		return d ? receiptPdf(env, d) : notFound();
	}
	if (path === "/dash/export/form-113" && method === "GET") {
		const fy = url.searchParams.get("fy") || finYear(today());
		const { csv } = await buildForm113(env, org, fy);
		return new Response(csv, {
			headers: {
				"content-type": "text/csv; charset=utf-8",
				"content-disposition": `attachment; filename="form-113-${org.slug}-${fy}.csv"`,
			},
		});
	}
	if (path === "/dash/export/donations" && method === "GET") return exportDonations(env, org, url);
	if (path === "/dash/settings" && method === "GET") return redirect("/dash/settings/organisation");
	if (path === "/dash/reports" && method === "GET") {
		const { results } = await env.DB.prepare(
			"SELECT id, title, period_from, period_to, created_at FROM reports WHERE org_id = ? ORDER BY id DESC"
		).bind(org.id).all();
		return page(v.reportsList(org, results));
	}
	if (path.startsWith("/dash/reports/new") && !atLeast(org, "pro")) return redirect("/dash/settings/plan");
	if (path === "/dash/reports/new") {
		if (method === "GET") return page(v.reportForm(org));
		if (method === "POST") return createReport(req, env, org);
	}
	if ((m = path.match(/^\/dash\/reports\/(\d+)$/)) && method === "GET") {
		const r = await env.DB.prepare("SELECT * FROM reports WHERE id = ? AND org_id = ?").bind(Number(m[1]), org.id).first();
		return r ? page(v.reportView(org, r, markdown(r.body))) : notFound();
	}
	return notFound();
}

// ---- Donations ----

async function startDonation(req, env, org, embed = false) {
	const f = await formOf(req);
	const vals = Object.fromEntries(["preset", "amount", "often", ...DONOR].map((k) => [k, f(k)]));
	const fail = (err) => donatePage(env, org, { embed, err, v: vals, status: 400 });
	return takeDonation(env, org, vals, {
		embed, fail, amount: toPaise(vals.amount) || toPaise(vals.preset),
		monthly: vals.often === "monthly" && org.monthly && atLeast(org, "growth"),
	});
}

const DONOR = ["donor_name", "donor_email", "donor_phone", "donor_address", "id_type", "id_number"];

// A gift on one of the organisation's pages.
async function givePage(req, env, org, p, o) {
	const f = await formOf(req);
	const vals = Object.fromEntries(["preset", "amount", "often", "any", ...DONOR, ...p.gifts.map((g) => `q_${g.id}`)].map((k) => [k, f(k)]));
	const fail = (err) => showPage(env, org, p, { ...o, err, vals, status: 400 });
	const picked = priceOf(p, { ...vals, q: (id) => vals[`q_${id}`] }, o.one);
	if (picked.err) return fail(picked.err);
	return takeDonation(env, org, vals, { ...picked, embed: o.embed, fail, pageId: p.id, purpose: p.title });
}

// Checks the donor's details, records the donation as pending, and opens Checkout.
async function takeDonation(env, org, vals, { amount, monthly, embed, fail, pageId = null, purpose = "", detail = "" }) {
	if (amount < 100) return fail("Please choose or enter an amount.");
	if (amount > MAX_AMOUNT) return fail("For donations above Rs. 50 lakh, please contact us directly.");
	if (!vals.donor_name) return fail("Please enter your name.");
	if (!validEmail(vals.donor_email)) return fail("Please enter a valid email for your receipt.");

	const idErr = checkId(vals);
	if (idErr) return fail(idErr);

	const fake = env.FAKE_PAYMENTS === "1";
	if (!fake && !payReady(org)) {
		return page(v.message("Donations not open yet", `${org.name} hasn't finished setting up online donations.`), 503);
	}

	const token = randomToken();
	const ins = await env.DB.prepare(
		`INSERT INTO donations (org_id, amount, mode, type, donor_name, donor_email, donor_phone, donor_address, id_type, id_number, receipt_token, eligible_80g, monthly, page_id, purpose, purpose_detail)
		 VALUES (?, ?, 'electronic', 'others', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`
	).bind(org.id, amount, vals.donor_name, vals.donor_email, vals.donor_phone, vals.donor_address,
		vals.id_number ? vals.id_type : "", vals.id_number, token, isEligible("electronic", amount) ? 1 : 0, monthly ? 1 : 0, pageId, purpose, detail).first();

	let orderId = "", subId = "", c = null;
	if (fake) {
		orderId = `order_test_${ins.id}_${randomToken(6)}`;
		if (monthly) await env.DB.prepare("UPDATE donations SET rzp_sub_id = ? WHERE id = ?").bind(`sub_test_${ins.id}`, ins.id).run();
	} else {
		const notes = { donation_id: String(ins.id) };
		try {
			c = await credsOf(env, org);
			if (monthly) subId = await createSubscription(c, amount, notes);
			else orderId = await createOrder(c, amount, `deedo-${ins.id}`, notes);
		} catch (e) {
			console.error(`checkout for ${org.slug} failed:`, e.message);
			return fail("Payments aren't working just now. Please try again in a few minutes.");
		}
	}
	if (orderId) await env.DB.prepare("UPDATE donations SET rzp_order_id = ? WHERE id = ?").bind(orderId, ins.id).run();
	if (subId) await env.DB.prepare("UPDATE donations SET rzp_sub_id = ?, rzp_order_id = ? WHERE id = ?").bind(subId, `sub:${subId}`, ins.id).run();
	ins.rzp_order_id = orderId;

	return page(fake ? v.fakeCheckoutPage(org, ins, embed) : v.checkoutPage(org, ins, c.key, orderId, { subId, embed }));
}

async function verifyDonation(req, env, org, embed) {
	const f = await formOf(req);
	const orderId = f("razorpay_order_id"), subId = f("razorpay_subscription_id"), paymentId = f("razorpay_payment_id"), sig = f("razorpay_signature");

	const d = await env.DB.prepare("SELECT * FROM donations WHERE rzp_order_id = ? AND org_id = ?").bind(subId ? `sub:${subId}` : orderId, org.id).first();
	if (!d) return page(v.message("Payment not found", "We couldn't match this payment. If money was deducted, please contact the organisation."), 400);

	let ok;
	if (env.FAKE_PAYMENTS === "1") {
		ok = orderId.startsWith("order_test_") && paymentId !== "";
	} else {
		const c = await credsOf(env, org);
		// Subscriptions sign payment_id|subscription_id; orders sign order_id|payment_id.
		ok = !!c && (subId ? await verifyCheckout(c.sig, paymentId, subId, sig) : await verifyCheckout(c.sig, orderId, paymentId, sig));
	}
	if (!ok) {
		return page(v.message("Payment not confirmed", "We couldn't verify this payment. If money was deducted, it will be confirmed shortly or refunded by Razorpay."), 400);
	}
	if (await blockForeign(env, org, d, paymentId)) {
		return page(v.message("Payment refunded", `${org.name} can't accept payments from foreign cards, so Razorpay is refunding this one in full. Please give with an Indian UPI app or an Indian card.`), 400);
	}

	if (await markPaidAndIssue(env, d.id, paymentId) && d.rzp_sub_id) await paidMonth(env, d);
	return redirect(`/d/${org.slug}/thanks/${d.id}/${d.receipt_token}${embed ? "?embed=1" : ""}`);
}

async function thanks(env, org, d, embed) {
	const sub = d.rzp_sub_id ? await env.DB.prepare("SELECT next_on FROM subs WHERE rzp_sub_id = ?").bind(d.rzp_sub_id).first() : null;
	const p = d.page_id ? await env.DB.prepare("SELECT slug FROM pages WHERE id = ?").bind(d.page_id).first() : null;
	return page(v.thanksPage(org, d, { embed: embed && atLeast(org, "pro"), next: sub?.next_on || "", path: `/d/${org.slug}${p ? `/${p.slug}` : ""}` }));
}

// Organisations without FCRA registration can't keep money from foreign cards.
// Such payments are refunded at once and recorded; the organisation is told.
async function blockForeign(env, org, d, paymentId, payment = null) {
	if (org.fcra || env.FAKE_PAYMENTS === "1" || !paymentId) return false;
	const c = await credsOf(env, org);
	if (!c) return false;
	try {
		payment = payment || await fetchPayment(c, paymentId);
	} catch (e) {
		console.error(`payment lookup ${paymentId} failed:`, e.message);
		return false;
	}
	if (!payment.international) return false;

	const flip = await env.DB.prepare("UPDATE donations SET status = 'refunded', international = 1, rzp_payment_id = ?, paid_at = ?, refunded_at = ? WHERE id = ? AND status = 'pending'")
		.bind(paymentId, istNow(), istNow(), d.id).run();
	if (!flip.meta.changes) return true;
	let rid = "";
	try {
		rid = await refundPayment(c, paymentId, { reason: "foreign card without FCRA", donation: String(d.id) });
	} catch (e) {
		console.error(`foreign refund ${paymentId} failed:`, e.message);
	}
	await env.DB.prepare("UPDATE donations SET refund_id = ? WHERE id = ?").bind(rid, d.id).run();
	await logEvent(env, org, d.id, "blocked", rid ? `Paid with a foreign card. Refunded in full (${rid}) because ${org.name} has no FCRA registration.` : "Paid with a foreign card. The automatic refund failed: refund it in Razorpay.");
	if (org.email) await sendMail(env, { to: org.email, subject: `A foreign card payment was ${rid ? "refunded" : "blocked"}`, text: `${d.donor_name} tried to give Rs. ${d.amount / 100} with a foreign card. Without FCRA registration you can't accept it, so ${rid ? "Deedo refunded it in full" : "please refund it in Razorpay"}.\n\n${env.BASE_URL}/dash/donations/${d.id}` }).catch(() => {});
	return true;
}

// Plan payments: the dialog on Settings > Plan posts here, and Checkout opens.
async function payPlan(req, env, org) {
	const f = await formOf(req);
	let r;
	try {
		r = await startPayment(env, org, { plan: f("plan"), gstin: f("gstin"), state: f("state") });
	} catch (e) {
		console.error(`plan payment for ${org.slug}:`, e.message);
		r = { err: "Payments aren't working just now. Please try again in a few minutes." };
	}
	if (r.err) return settingsPage(env, org, "plan", { err: r.err, v: { plan: f("plan"), gstin: f("gstin"), state: f("state") } });
	return page(planCheckout(org, r.inv, r.key, r.orderId));
}

async function verifyPlan(req, env, org) {
	const f = await formOf(req);
	const inv = await verifyPayment(env, org, { orderId: f("razorpay_order_id"), paymentId: f("razorpay_payment_id"), sig: f("razorpay_signature") });
	if (!inv) return settingsPage(env, org, "plan", { err: "We couldn't confirm this payment. If money left your account, your plan will turn on within a few minutes, or Razorpay will refund it." });
	return redirect("/dash/settings/plan?paid=1");
}

// Backup path for when the donor closes the browser before the checkout callback.
async function webhook(req, env, org) {
	if (!org.rzp_hook_secret) return json({ error: "webhook secret not set in Deedo settings" }, 400);
	const body = await req.text();
	const secret = await decrypt(env.SECRET_KEY, org.rzp_hook_secret);
	if (!(await verifyWebhook(secret, body, req.headers.get("x-razorpay-signature")))) {
		return json({ error: "bad signature" }, 400);
	}

	let ev;
	try {
		ev = JSON.parse(body);
	} catch {
		return json({ error: "bad json" }, 400);
	}
	return onEvent(env, org, ev);
}

// Deedo's own webhook for organisations connected with OAuth. Razorpay sends events
// for every connected account here, tagged with account_id.
async function appWebhook(req, env) {
	if (!env.RZP_WEBHOOK_SECRET) return json({ error: "webhook secret not set" }, 503);
	const body = await req.text();
	if (!(await verifyWebhook(env.RZP_WEBHOOK_SECRET, body, req.headers.get("x-razorpay-signature")))) {
		return json({ error: "bad signature" }, 400);
	}
	let ev;
	try {
		ev = JSON.parse(body);
	} catch {
		return json({ error: "bad json" }, 400);
	}
	const acc = ev.account_id || ev.payload?.account_id || "";
	const org = acc && await env.DB.prepare("SELECT * FROM orgs WHERE rzp_account_id = ?").bind(acc).first();
	if (!org) return json({ ok: true, ignored: "unknown account" });
	if (ev.event === "account.app.authorization_revoked") {
		await markRevoked(env, org, "Access for Deedo was removed from your Razorpay account.");
		return json({ ok: true });
	}
	return onEvent(env, org, ev);
}

async function onEvent(env, org, ev) {
	if (ev.event === "subscription.charged") return subscriptionCharged(env, org, ev);
	if (isSubEvent(ev.event)) return json({ ok: true, changed: await subEvent(env, org, ev) });
	if (ev.event !== "payment.captured") return json({ ok: true, ignored: ev.event });

	const p = ev.payload?.payment?.entity;
	if (!p?.order_id) return json({ error: "no order" }, 400);
	if (await invoiceCaptured(env, org, p)) return json({ ok: true, invoice: true });

	const d = await env.DB.prepare("SELECT id, amount FROM donations WHERE rzp_order_id = ? AND org_id = ?").bind(p.order_id, org.id).first();
	if (!d) return json({ ok: true, ignored: "unknown order" });
	if (p.amount !== d.amount) {
		console.error(`webhook amount mismatch for donation ${d.id}: got ${p.amount}, want ${d.amount}`);
		return json({ error: "amount mismatch" }, 400);
	}

	if (await blockForeign(env, org, d, p.id, p)) return json({ ok: true, refunded: "foreign card" });
	await markPaidAndIssue(env, d.id, p.id);
	return json({ ok: true });
}

// Each month's charge on a monthly gift becomes its own donation and receipt.
// The first charge may already be recorded by the checkout callback.
async function subscriptionCharged(env, org, ev) {
	const p = ev.payload?.payment?.entity, sub = ev.payload?.subscription?.entity;
	if (!p?.id || !sub?.id) return json({ error: "no payment" }, 400);
	const first = await env.DB.prepare("SELECT * FROM donations WHERE rzp_sub_id = ? AND org_id = ? ORDER BY id LIMIT 1").bind(sub.id, org.id).first();
	if (!first) return json({ ok: true, ignored: "unknown subscription" });
	if (await env.DB.prepare("SELECT 1 FROM donations WHERE rzp_payment_id = ? AND org_id = ?").bind(p.id, org.id).first()) {
		if (first.status === "paid") await paidMonth(env, first, sub);
		return json({ ok: true, seen: true });
	}
	if (first.status === "pending") {
		if (await blockForeign(env, org, first, p.id, p)) return json({ ok: true, refunded: "foreign card" });
		await markPaidAndIssue(env, first.id, p.id);
		await paidMonth(env, first, sub);
		return json({ ok: true });
	}
	const d = await env.DB.prepare(
		`INSERT INTO donations (org_id, amount, mode, type, donor_name, donor_email, donor_phone, donor_address, id_type, id_number, receipt_token, eligible_80g, monthly, rzp_sub_id, rzp_order_id, page_id, purpose, purpose_detail)
		 VALUES (?, ?, 'electronic', 'others', ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?) RETURNING *`
	).bind(org.id, p.amount, first.donor_name, first.donor_email, first.donor_phone, first.donor_address, first.id_type, first.id_number, randomToken(), sub.id, `sub:${sub.id}:${p.id}`, first.page_id, first.purpose, first.purpose_detail).first();
	if (await blockForeign(env, org, d, p.id, p)) return json({ ok: true, refunded: "foreign card" });
	await markPaidAndIssue(env, d.id, p.id);
	await paidMonth(env, first, sub);
	return json({ ok: true });
}

async function recordOffline(req, env, org) {
	const f = await formOf(req);
	const vals = Object.fromEntries(["amount", "date", "mode", "type", "page", "reference", "donor_name", "donor_email", "donor_phone", "donor_address", "id_type", "id_number"].map((k) => [k, f(k)]));
	const pages = await openPages(env, org), forPage = pages.find((p) => p.id === Number(vals.page));
	const fail = (err) => page(v.offlineForm(org, { err, v: vals, pages }), 400);

	const amount = toPaise(vals.amount);
	if (amount < 100) return fail("Enter a valid amount.");
	if (!/^\d{4}-\d{2}-\d{2}$/.test(vals.date) || vals.date > today()) return fail("Enter a valid date, not in the future.");
	if (!MODES[vals.mode]) return fail("Choose a mode.");
	if (!TYPES[vals.type]) return fail("Choose a donation type.");
	if (!vals.donor_name) return fail("Enter the donor's name.");
	if (vals.donor_email && !validEmail(vals.donor_email)) return fail("Enter a valid email, or leave it blank.");
	const idErr = checkId(vals);
	if (idErr) return fail(idErr);

	const d = await env.DB.prepare(
		`INSERT INTO donations (org_id, status, amount, mode, type, donor_name, donor_email, donor_phone, donor_address,
		   id_type, id_number, reference, receipt_token, eligible_80g, paid_at, page_id, purpose)
		 VALUES (?, 'paid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
	).bind(org.id, amount, vals.mode, vals.type, vals.donor_name, vals.donor_email, vals.donor_phone, vals.donor_address,
		vals.id_number ? vals.id_type : "", vals.id_number, vals.reference, randomToken(),
		isEligible(vals.mode, amount) ? 1 : 0, `${vals.date} 12:00:00`, forPage?.id ?? null, forPage?.title || "").first();

	await issueReceipt(env, d.id);
	return redirect(`/dash?fy=${finYear(vals.date)}&new=${d.id}`);
}

// Validates and normalises the donor ID fields in place.
function checkId(vals) {
	vals.id_number = vals.id_number.toUpperCase().replace(/\s+/g, "");
	if (!vals.id_number) return "";
	if (!ID_TYPES[vals.id_type]) return "Choose the ID type.";
	if (vals.id_type === "pan" && !PAN_RE.test(vals.id_number)) return "That PAN doesn't look right. It should be like ABCDE1234F.";
	if (vals.id_type === "aadhaar" && !/^\d{12}$/.test(vals.id_number)) return "Aadhaar should be 12 digits.";
	if (vals.id_number.length > 30) return "ID number is too long.";
	return "";
}

async function donationsPage(env, org, url) {
	const nowFy = finYear(today());
	const fy = /^\d{4}-\d{2}$/.test(url.searchParams.get("fy") || "") ? url.searchParams.get("fy") : nowFy;
	const start = Number(fy.slice(0, 4));
	const r = { from: `${start}-04-01`, to: `${start + 1}-03-31 23:59:59` };

	// ?missing=1 lists only the donations Form 113 can't include yet; ?q= searches the year.
	const missing = url.searchParams.get("missing") === "1";
	const q = (url.searchParams.get("q") || "").trim().slice(0, 80);
	const { results: donations } = await ledgerRows(env, org, r, { missing, q }, 500);

	const stats = await env.DB.prepare(
		`SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count,
		        COUNT(DISTINCT LOWER(COALESCE(NULLIF(donor_email, ''), donor_name))) AS donors,
		        COALESCE(SUM(CASE WHEN substr(paid_at, 1, 10) = ? THEN amount END), 0) AS today
		 FROM donations WHERE org_id = ? AND status = 'paid' AND paid_at BETWEEN ? AND ?`
	).bind(today(), org.id, r.from, r.to).first();

	// The three biggest supporters this year, one row per donor.
	const { results: top } = await env.DB.prepare(
		`SELECT MAX(donor_name) AS name, SUM(amount) AS total, COUNT(*) AS gifts, MAX(paid_at) AS last
		 FROM donations WHERE org_id = ? AND status = 'paid' AND paid_at BETWEEN ? AND ?
		 GROUP BY LOWER(COALESCE(NULLIF(donor_email, ''), donor_name)) ORDER BY total DESC LIMIT 3`
	).bind(org.id, r.from, r.to).all();

	// Setup steps stay on the dashboard until all are done.
	const ever = await env.DB.prepare("SELECT 1 FROM donations WHERE org_id = ? AND status = 'paid' LIMIT 1").bind(org.id).first();
	const setup = { tax: !!(org.pan && org.urn_80g && String(org.address).trim()), pay: payReady(org), shared: !!ever };

	// Monthly totals for the sparkline, April to the current month (or March for past years).
	const { results: byMonth } = await env.DB.prepare(
		`SELECT substr(paid_at, 1, 7) AS m, SUM(amount) AS s FROM donations
		 WHERE org_id = ? AND status = 'paid' AND paid_at BETWEEN ? AND ? GROUP BY m`
	).bind(org.id, r.from, r.to).all();
	const sums = Object.fromEntries(byMonth.map((x) => [x.m, x.s]));
	const months = [];
	for (let i = 0; i < 12; i++) {
		const y = start + (i >= 9 ? 1 : 0), mm = String(((i + 3) % 12) + 1).padStart(2, "0");
		if (`${y}-${mm}` > today().slice(0, 7)) break;
		months.push(sums[`${y}-${mm}`] || 0);
	}

	// Financial years from the org's first year to now.
	const fys = [];
	for (let y = Number(nowFy.slice(0, 4)); y >= Number(finYear(org.created_at).slice(0, 4)) - 1; y--) {
		fys.push(`${y}-${String(y + 1).slice(2)}`);
	}
	if (!fys.includes(fy)) fys.push(fy);

	// The donation just recorded is highlighted, with a line saying where its receipt went.
	const month = await env.DB.prepare("SELECT COUNT(*) AS n FROM donations WHERE org_id = ? AND status IN ('paid', 'refunded') AND substr(paid_at, 1, 7) = ?")
		.bind(org.id, today().slice(0, 7)).first();
	const fresh = donations.find((d) => d.id === Number(url.searchParams.get("new")));
	let notice = "";
	if (fresh) {
		notice = `Receipt ${fresh.receipt_no} issued${fresh.donor_email ? ` and emailed to ${fresh.donor_email}` : ""}.`;
	}
	const edited = donations.find((d) => d.id === Number(url.searchParams.get("updated")));
	if (edited) notice = `Saved ${edited.donor_name}'s details. Their receipt now shows them.`;
	const link = `${env.BASE_URL}/d/${org.slug}`;

	return page(v.dashboard(org, {
		donations, stats, fy, fys, months, notice, base: env.BASE_URL, today: today(),
		fresh: (fresh || edited)?.id || 0, top, setup, missing, q, qr: qrSvg(link),
		check: stats.count ? await checkForm113(env, org, fy) : null,
		overCap: planOf(org).receipts < month.n, monthly: await hasMonthly(env, org),
	}));
}

// The year's paid and refunded donations, optionally only those missing a PAN or
// matching a search on name, email, phone, PAN, receipt number or reference.
function ledgerRows(env, org, r, { missing, q }, limit) {
	const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
	return env.DB.prepare(
		`SELECT * FROM donations WHERE org_id = ? AND status IN ('paid', 'refunded') AND paid_at BETWEEN ? AND ?
		 ${missing ? "AND eligible_80g = 1 AND id_number = ''" : ""}
		 ${q ? `AND (donor_name LIKE ?4 ESCAPE '\\' OR donor_email LIKE ?4 ESCAPE '\\' OR donor_phone LIKE ?4 ESCAPE '\\'
		      OR id_number LIKE ?4 ESCAPE '\\' OR receipt_no LIKE ?4 ESCAPE '\\' OR reference LIKE ?4 ESCAPE '\\')` : ""}
		 ORDER BY paid_at DESC, id DESC LIMIT ${limit}`
	).bind(org.id, r.from, r.to, ...(q ? [like] : [])).all();
}

// A spreadsheet of the year's donations, the same rows the dashboard shows.
async function exportDonations(env, org, url) {
	const fy = /^\d{4}-\d{2}$/.test(url.searchParams.get("fy") || "") ? url.searchParams.get("fy") : finYear(today());
	const start = Number(fy.slice(0, 4));
	const r = { from: `${start}-04-01`, to: `${start + 1}-03-31 23:59:59` };
	const q = (url.searchParams.get("q") || "").trim().slice(0, 80);
	const { results } = await ledgerRows(env, org, r, { missing: url.searchParams.get("missing") === "1", q }, 100000);

	// A leading =, +, - or @ would run as a formula in Excel, and names come from the public.
	const safe = (x) => cell(/^[=+\-@\t\r]/.test(String(x ?? "")) ? `'${x}` : x);
	const head = ["Date", "Receipt", "Donor", "Email", "Phone", "Address", "ID type", "ID number", "Amount", "Mode", "Reference", "80G", "Status", "Monthly", "For"];
	const lines = [head.join(",")].concat(results.map((d) => [
		d.paid_at.slice(0, 10), d.receipt_no, d.donor_name, d.donor_email, d.donor_phone, d.donor_address,
		ID_TYPES[d.id_type] || d.id_type, d.id_number, (d.amount / 100).toFixed(2), MODES[d.mode] || d.mode, d.reference,
		d.eligible_80g ? "Yes" : "No", d.status === "refunded" ? "Refunded" : "Paid", d.monthly ? "Yes" : "No", [d.purpose, d.purpose_detail].filter(Boolean).join(": "),
	].map(safe).join(",")));

	return new Response("\ufeff" + lines.join("\r\n") + "\r\n", {
		headers: {
			"content-type": "text/csv; charset=utf-8",
			"content-disposition": `attachment; filename="donations-${org.slug}-${fy}.csv"`,
		},
	});
}

// Donor details can be corrected after the gift, mostly to add a PAN for Form 113.
// Amount, date and mode stay fixed: the receipt number already vouches for them.
async function saveDonor(req, env, org, d, actor) {
	const f = await formOf(req);
	const vals = Object.fromEntries(["donor_name", "donor_email", "donor_phone", "donor_address", "id_type", "id_number"].map((k) => [k, f(k)]));
	const fail = (err) => page(v.donorForm(org, d, { err, v: vals }), 400);

	if (!vals.donor_name) return fail("Enter the donor's name.");
	if (vals.donor_email && !validEmail(vals.donor_email)) return fail("That email doesn't look right.");
	const idErr = checkId(vals);
	if (idErr) return fail(idErr);
	if (!vals.id_number) vals.id_type = "";

	await env.DB.prepare(
		`UPDATE donations SET donor_name = ?, donor_email = ?, donor_phone = ?, donor_address = ?, id_type = ?, id_number = ?
		 WHERE id = ? AND org_id = ?`
	).bind(vals.donor_name, vals.donor_email, vals.donor_phone, vals.donor_address, vals.id_type, vals.id_number, d.id, org.id).run();
	const changed = await manage.recordEdit(env, org, d, vals, actor);
	return redirect(`/dash/donations/${d.id}${changed ? `?done=saved&mail=${changed}` : ""}`);
}

async function receiptPdf(env, d) {
	if (!d.receipt_no) return notFound();
	const org = await env.DB.prepare("SELECT * FROM orgs WHERE id = ?").bind(d.org_id).first();
	return new Response(await receiptPdfBytes(env, org, d), {
		headers: {
			"content-type": "application/pdf",
			"content-disposition": `inline; filename="receipt-${d.receipt_no.replace(/\//g, "-")}.pdf"`,
		},
	});
}

// The receipt as a page: what the QR code opens, so anyone can check it's genuine.
// Custom templates can't run code: the page is sandboxed and allows no scripts.
async function receiptPage(env, d) {
	if (!d.receipt_no) return notFound();
	const org = await env.DB.prepare("SELECT * FROM orgs WHERE id = ?").bind(d.org_id).first();
	const custom = org.plan === "growth" ? await getDesign(env, org, "receipt") : null;
	const doc = receiptHtml(env, org, d, { template: custom?.html || "" })
		.replace("<body>", `<body><div class="bar"><span>Issued by ${org.name.replace(/[<&]/g, "")} through Deedo. ${d.status === "refunded" ? "Cancelled." : "Genuine."}</span><a href="/r/${d.id}/${d.receipt_token}.pdf">Download PDF</a></div>`);
	return page(doc, 200, { "content-security-policy": receiptCsp(env, "allow-popups allow-downloads") });
}

// A sample receipt with made-up donor details, to see a design before any donation.
async function sampleReceipt(env, org) {
	const custom = org.plan === "growth" ? await getDesign(env, org, "receipt") : null;
	return page(receiptHtml(env, org, SAMPLE(org), { template: custom?.html || "" }), 200, { "content-security-policy": receiptCsp(env, "") });
}

// Receipt pages run no scripts. A sandboxed page has no origin of its own, so the
// Deedo address is named for its stylesheet and images.
const receiptCsp = (env, allow) => `sandbox ${allow}; default-src 'none'; style-src ${env.BASE_URL} 'unsafe-inline' https://fonts.googleapis.com; font-src ${env.BASE_URL} data: https://fonts.gstatic.com; img-src ${env.BASE_URL} data:`;

const SAMPLE = (org) => ({
	id: 0, receipt_token: "sample", receipt_no: `${org.receipt_prefix}/${finYear(today())}/0001`, status: "paid", amount: 250000, mode: "electronic", type: "others",
	donor_name: "Priya Raman", donor_email: "priya@example.com", donor_phone: "", donor_address: "14, Second Cross Street, Besant Nagar, Chennai 600090",
	id_type: "pan", id_number: "ABCDE1234F", rzp_payment_id: "pay_Sample12345", reference: "", eligible_80g: 1, paid_at: `${today()} 10:00:00`, revised_at: "",
});

async function designerPage(env, org, kind, url) {
	const design = await getDesign(env, org, kind);
	const parts = kind === "receipt" ? receiptParts(env, org, SAMPLE(org)) : null;
	return page(designer(org, kind, { design, mode: url.searchParams.get("mode") === "html" ? "html" : "visual", ai: url.searchParams.get("ai") === "1", parts }));
}

// The donation page, full or embedded, in the organisation's own design on Growth.
async function donatePage(env, org, { embed = false, preview = false, err = "", v: vals = {}, status = 200 } = {}) {
	const custom = org.plan === "growth" ? await getDesign(env, org, "form") : null;
	let raised = 0;
	if (custom && /{{\s*goal_bar\b/.test(custom.html)) {
		const fy = finYear(today()), st = Number(fy.slice(0, 4));
		raised = (await env.DB.prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM donations WHERE org_id = ? AND status = 'paid' AND paid_at BETWEEN ? AND ?")
			.bind(org.id, `${st}-04-01`, `${st + 1}-03-31 23:59:59`).first()).s;
	}
	const headers = preview ? { "content-security-policy": "frame-ancestors 'self'" }
		: embed ? { "content-security-policy": "frame-ancestors *" } : { "x-frame-options": "DENY" };
	return page(v.donateForm(org, { err, v: vals, embed, preview, custom: custom?.html || "", blocks: custom?.blocks || "", raised, base: env.BASE_URL }), status, headers);
}

// ---- Settings ----

// ---- Reports ----

async function createReport(req, env, org) {
	const form = await req.formData();
	const f = (k) => String(form.get(k) ?? "").trim();
	const vals = { title: f("title"), from: f("from"), to: f("to"), language: f("language"), notes: f("notes") };
	const fail = (err) => page(v.reportForm(org, { err, v: vals }), 400);

	if (!vals.title) return fail("Give the report a title.");
	if (!/^\d{4}-\d{2}-\d{2}$/.test(vals.from) || !/^\d{4}-\d{2}-\d{2}$/.test(vals.to) || vals.from > vals.to) {
		return fail("Choose a valid period.");
	}

	let data = "";
	const file = form.get("data");
	if (file && typeof file === "object" && file.size > 0) {
		if (file.size > MAX_UPLOAD) return fail("The data file is larger than 1 MB.");
		data = await file.text();
	}
	if (!vals.notes && !data) return fail("Add some notes or a data file so there's something to report on.");

	const range = [org.id, vals.from, `${vals.to} 23:59:59`];
	const sum = await env.DB.prepare(
		`SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count,
		        COUNT(DISTINCT LOWER(COALESCE(NULLIF(donor_email, ''), donor_name))) AS donors
		 FROM donations WHERE org_id = ? AND status = 'paid' AND paid_at BETWEEN ? AND ?`
	).bind(...range).first();
	const { results: byType } = await env.DB.prepare(
		`SELECT type, SUM(amount) AS total FROM donations
		 WHERE org_id = ? AND status = 'paid' AND paid_at BETWEEN ? AND ? GROUP BY type`
	).bind(...range).all();

	// AI reports count against the plan's yearly allowance.
	const fy = finYear(today()), allowed = planOf(org).ai, used = org.ai_year === fy ? org.ai_used : 0;
	if (used >= allowed) return fail(allowed ? `You've used all ${allowed} AI reports for ${fy}. Move to Growth for 12 a year.` : "AI impact reports are on Pro and Growth.");

	let body;
	try {
		body = await generateReport(env, org, { ...vals, data },
			{ ...sum, byType: byType.map((t) => ({ type: TYPES[t.type] || t.type, total: t.total })) });
	} catch (e) {
		console.error("report generation failed:", e.message);
		return fail("The report couldn't be written just now. Please try again.");
	}

	await env.DB.prepare("UPDATE orgs SET ai_year = ?, ai_used = ? WHERE id = ?").bind(fy, used + 1, org.id).run();
	const r = await env.DB.prepare(
		"INSERT INTO reports (org_id, title, period_from, period_to, body) VALUES (?, ?, ?, ?, ?) RETURNING id"
	).bind(org.id, vals.title, vals.from, vals.to, body).first();
	return redirect(`/dash/reports/${r.id}`);
}

// ---- Onboarding ----
// Step 1 creates the organisation; steps 2 and 3 fill in what receipts and payments need
// and can be skipped. Everything here can be changed later in Settings.

async function setup(req, env, { user, org }, path, method, url) {
	if (path === "/setup/slug" && method === "GET") return json(await slugStatus(env, url.searchParams.get("s"), org));
	if (path === "/setup") {
		if (org) return redirect("/setup/tax");
		if (method === "GET") return page(v.setupOrg({ v: { me: user.name } }));
		if (method === "POST") return createOwnOrg(req, env, user);
	}
	if (!org) return redirect("/setup");

	const who = user.name || user.email;
	if (path === "/setup/tax") {
		if (method === "GET") return page(v.setupTax(org, who));
		if (method === "POST") return saveTax(req, env, org, who);
	}
	if (path === "/setup/pay" && method === "GET") return page(v.setupPay(org, who, { booking: env.BOOKING_URL, rzp: url.searchParams.get("rzp") }));
	if (path === "/setup/pay/connect" && method === "GET") return startConnect(env, "setup");
	if (path === "/setup/done" && method === "GET") return page(v.setupDone(org, who, env.BASE_URL));
	return notFound();
}

async function createOwnOrg(req, env, user) {
	const f = await formOf(req);
	const vals = { name: f("name"), slug: f("slug").toLowerCase(), me: f("me"), city: f("city") };
	const fail = (err) => page(v.setupOrg({ err, v: vals }), 400);

	if (!vals.name) return fail("Enter your organisation's name.");
	if (!vals.slug) vals.slug = toSlug(vals.name);
	const st = await slugStatus(env, vals.slug, null);
	if (!st.ok) return fail(st.msg);

	const prefix = toSlug(vals.name).replace(/-/g, "").slice(0, 4).toUpperCase() || "R";
	const org = await env.DB.prepare(
		"INSERT INTO orgs (slug, name, email, city, receipt_prefix) VALUES (?, ?, ?, ?, ?) RETURNING id"
	).bind(vals.slug, vals.name, user.email, vals.city, prefix).first();
	await env.DB.prepare("UPDATE users SET org_id = ?, name = ? WHERE id = ?").bind(org.id, vals.me, user.id).run();
	return redirect("/setup/tax");
}

async function saveTax(req, env, org, who) {
	const f = await formOf(req);
	const vals = {
		pan: f("pan").toUpperCase(), receipt_prefix: f("receipt_prefix").toUpperCase(), urn_80g: f("urn_80g").toUpperCase(),
		urn_80g_date: f("urn_80g_date"), address: f("address").slice(0, 300),
	};
	const fail = (err, at) => page(v.setupTax({ ...org, ...vals }, who, { err, at }), 400);

	if (vals.pan && !PAN_RE.test(vals.pan)) return fail("That PAN doesn't look right. It should be like AAATS1234A.", "pan");
	if (!/^[A-Z0-9-]{1,10}$/.test(vals.receipt_prefix)) return fail("Use up to 10 letters, numbers or dashes.", "receipt_prefix");
	if (vals.urn_80g && !URN_RE.test(vals.urn_80g)) return fail("80G URN is 16 characters, like AAATS1234AF20214.", "urn_80g");
	if (vals.urn_80g && vals.pan && !vals.urn_80g.startsWith(vals.pan)) return fail(`An 80G URN starts with the PAN, so this one should start with ${vals.pan}.`, "urn_80g");
	if (vals.urn_80g_date && !/^\d{4}-\d{2}-\d{2}$/.test(vals.urn_80g_date)) return fail("Enter the date on your 80G approval.", "urn_80g_date");

	// The URN date starts the approval. Assume a regular approval (5 financial years) so
	// the expiry reminder works; Settings, Compliance corrects it for provisional ones.
	const from = vals.urn_80g_date || org.urn_80g_from;
	const to = org.urn_80g_to || (from ? approvalEnd(from, "regular") : "");
	await env.DB.prepare("UPDATE orgs SET pan = ?, receipt_prefix = ?, urn_80g = ?, urn_80g_date = ?, urn_80g_from = ?, urn_80g_to = ?, address = ? WHERE id = ?")
		.bind(vals.pan, vals.receipt_prefix, vals.urn_80g, vals.urn_80g_date, from || "", to, vals.address, org.id).run();
	return redirect("/setup/pay");
}

// Is this page link free? Used by the live check while typing and again on submit.
async function slugStatus(env, raw, org) {
	const slug = String(raw || "").toLowerCase();
	if (slug.length < 3) return { ok: false, msg: "Use at least 3 letters or numbers." };
	if (!validSlug(slug)) return { ok: false, msg: "Use lowercase letters, numbers and dashes." };
	if (RESERVED.has(slug)) return { ok: false, msg: "That link is taken. Try another." };
	const hit = await env.DB.prepare("SELECT id FROM orgs WHERE slug = ?").bind(slug).first();
	if (hit && (!org || hit.id !== org.id)) return { ok: false, msg: "That link is taken. Try another." };
	return { ok: true, msg: "Available. Short and lowercase works best." };
}

// What the donation page says after an action, by how the receipt went out.
// Only claims the donor was told when a channel actually worked.
function doneNote(done, mail) {
	const lead = { refunded: "Refunded, and the receipt is cancelled.", saved: "Saved. The revised receipt keeps the same number.", resent: "" }[done];
	if (lead === undefined) return {};
	if (mail === "sent") return { notice: `${lead} ${done === "resent" ? "Receipt sent again." : "The donor has it."}`.trim() };
	if (mail === "failed") return { notice: lead, err: "The receipt couldn't be sent to the donor. The history says why. Tell them yourself, or try Resend later." };
	return { notice: lead || "", err: done === "resent" ? "" : "This donor has no email or phone, so tell them yourself." };
}

// What the payments tab says after a trip to Razorpay (?rzp=...).
const RZP_NOTES = {
	connected: { ok: "Razorpay is connected. Your donation page is taking donations." },
	disconnected: { ok: "Razorpay is disconnected. Your donation page shows “Donations not open yet”." },
	denied: { err: "Razorpay wasn't connected, so nothing changed. Try again when you're ready." },
	expired: { err: "That Razorpay link expired. Click Connect with Razorpay again." },
	failed: { err: "Razorpay didn't finish connecting. Try again in a minute; if it keeps failing, use API keys instead." },
};

const RESERVED = new Set(["admin", "api", "app", "auth", "dash", "deedo", "help", "login", "logout", "privacy", "razorpay", "setup", "signup", "static", "support", "terms", "www"]);

// ---- Auth ----

// Emails a six-digit code. The email being verified rides in a short-lived cookie,
// so it never sits in a URL.
async function sendCode(req, env) {
	const f = await formOf(req);
	const mode = f("mode") === "login" ? "login" : "signup";
	const email = f("email").toLowerCase();
	if (!validEmail(email)) return page(v.authEmail(mode, { err: "Enter a valid email address.", email }), 400);

	const prev = await env.DB.prepare("SELECT sent_at FROM login_codes WHERE email = ?").bind(email).first();
	if (prev && Date.now() - prev.sent_at < RESEND_SECONDS * 1000) {
		return redirect("/auth/verify", { "set-cookie": pendingCookie(email) });
	}

	const code = newCode();
	await env.DB.prepare(
		`INSERT INTO login_codes (email, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, ?, 0, ?)
		 ON CONFLICT (email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = excluded.sent_at`
	).bind(email, await codeHash(env.SECRET_KEY, email, code), Date.now() + CODE_MINUTES * 60000, Date.now()).run();

	const sent = await sendMail(env, {
		to: email,
		subject: `${code} is your Deedo code`,
		text: `Your Deedo code is ${code}\n\nIt expires in ${CODE_MINUTES} minutes. If you didn't ask for it, you can ignore this email.`,
	});
	if (!sent) console.log(`[auth] code for ${email}: ${code}`);

	return redirect("/auth/verify", { "set-cookie": pendingCookie(email) });
}

async function verifyPage(req, env) {
	const email = pendingEmail(req);
	if (!email) return redirect("/signup");
	return page(v.authCode(email, { wait: await resendWait(env, email) }));
}

async function verifyCode(req, env) {
	const email = pendingEmail(req);
	if (!email) return redirect("/signup");
	// Six boxes post d1..d6; a pasted or autofilled code may arrive whole in d1.
	const f = await formOf(req);
	const code = [1, 2, 3, 4, 5, 6].map((i) => f(`d${i}`)).join("").replace(/\D/g, "");
	const fail = async (err) => page(v.authCode(email, { err, wait: await resendWait(env, email) }), 400);

	const row = await env.DB.prepare("SELECT * FROM login_codes WHERE email = ?").bind(email).first();
	if (!row || row.expires_at < Date.now()) return fail("That code has expired. Send a new one.");
	if (row.attempts >= CODE_TRIES) return fail("Too many tries. Send a new code.");
	if (!safeEqual(await codeHash(env.SECRET_KEY, email, code), row.code_hash)) {
		await env.DB.prepare("UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?").bind(email).run();
		return fail("That code isn't right. Check the email and try again.");
	}

	let u = await env.DB.prepare("SELECT id, org_id FROM users WHERE email = ?").bind(email).first();
	if (!u) u = await env.DB.prepare("INSERT INTO users (email) VALUES (?) RETURNING id, org_id").bind(email).first();

	const token = randomToken(32);
	await env.DB.batch([
		env.DB.prepare("DELETE FROM login_codes WHERE email = ?").bind(email),
		env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(Date.now()),
		env.DB.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)").bind(token, u.id, Date.now() + SESSION_DAYS * 86400000),
	]);
	const h = new Headers({ location: u.org_id ? "/dash" : "/setup" });
	h.append("set-cookie", `sid=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`);
	h.append("set-cookie", "pending=; Path=/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
	return new Response(null, { status: 303, headers: h });
}

const pendingCookie = (email) => `pending=${encodeURIComponent(email)}; Path=/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=${CODE_MINUTES * 60}`;

function pendingEmail(req) {
	let e = "";
	try {
		e = decodeURIComponent(cookie(req, "pending"));
	} catch {
		return "";
	}
	return validEmail(e) ? e : "";
}

async function resendWait(env, email) {
	const r = await env.DB.prepare("SELECT sent_at FROM login_codes WHERE email = ?").bind(email).first();
	return r ? Math.max(0, Math.ceil((r.sent_at + RESEND_SECONDS * 1000 - Date.now()) / 1000)) : 0;
}

async function logout(req, env) {
	const token = cookie(req, "sid");
	if (token) await env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(token).run();
	return redirect("/login", { "set-cookie": "sid=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0" });
}

async function session(req, env) {
	const token = cookie(req, "sid");
	if (!token) return null;
	const u = await env.DB.prepare(
		`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?`
	).bind(token, Date.now()).first();
	if (!u) return null;
	const org = u.org_id ? await env.DB.prepare("SELECT * FROM orgs WHERE id = ?").bind(u.org_id).first() : null;
	return { user: u, org };
}

async function createOrg(req, env) {
	const auth = req.headers.get("authorization") || "";
	if (!env.ADMIN_TOKEN || !safeEqual(auth, `Bearer ${env.ADMIN_TOKEN}`)) return json({ error: "unauthorized" }, 401);

	let b;
	try {
		b = await req.json();
	} catch {
		return json({ error: "send JSON" }, 400);
	}
	const slug = String(b.slug || "").toLowerCase(), name = String(b.name || "").trim();
	const email = String(b.email || "").toLowerCase().trim();
	if (!validSlug(slug)) return json({ error: "slug: 3-40 chars, a-z 0-9 and dashes" }, 400);
	if (!name) return json({ error: "name is required" }, 400);
	if (!validEmail(email)) return json({ error: "valid email is required" }, 400);

	const exists = await env.DB.prepare(
		"SELECT (SELECT COUNT(*) FROM orgs WHERE slug = ?) AS s, (SELECT COUNT(*) FROM users WHERE email = ?) AS e"
	).bind(slug, email).first();
	if (exists.s) return json({ error: "slug taken" }, 409);
	if (exists.e) return json({ error: "email already has an account" }, 409);

	const org = await env.DB.prepare("INSERT INTO orgs (slug, name, email) VALUES (?, ?, ?) RETURNING id")
		.bind(slug, name, email).first();
	await env.DB.prepare("INSERT INTO users (org_id, email) VALUES (?, ?)").bind(org.id, email).run();
	return json({ ok: true, org_id: org.id, donate_url: `${env.BASE_URL}/d/${slug}` }, 201);
}

// ---- Helpers ----

async function orgBySlug(env, slug) {
	return env.DB.prepare("SELECT * FROM orgs WHERE slug = ?").bind(slug).first();
}

async function donationByToken(env, id, token) {
	const d = await env.DB.prepare("SELECT * FROM donations WHERE id = ?").bind(id).first();
	return d && safeEqual(d.receipt_token, token) ? d : null;
}

async function formOf(req) {
	const form = await req.formData();
	return (k) => String(form.get(k) ?? "").trim();
}

function cookie(req, name) {
	for (const part of (req.headers.get("cookie") || "").split(";")) {
		const [k, ...rest] = part.trim().split("=");
		if (k === name) return rest.join("=");
	}
	return "";
}

const notFound = () => page(v.message("Not found", "This page doesn't exist."), 404);
