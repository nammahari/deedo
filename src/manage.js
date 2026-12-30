// Managing donations after the fact: details and history, refunds, resending,
// corrected receipts, and the Form 113 / Form 114 page.
import { finYear, fyRange, ID_TYPES, istNow, logEvent, page, redirect, today } from "./lib.js";
import { credsOf, refundPayment } from "./razorpay.js";
import { sendReceipt } from "./receipt.js";
import { checkForm113 } from "./form113.js";
import { addCertificates, assignCertificate, sendCertificates } from "./form114.js";
import * as v from "./views2.js";

const MAX_CERT_UPLOAD = 90 * 1024 * 1024;

export async function donationDetail(env, org, d, { notice = "", err = "" } = {}) {
	const { results: events } = await env.DB.prepare("SELECT * FROM events WHERE donation_id = ? ORDER BY id DESC").bind(d.id).all();
	return page(v.donationPage(org, d, events, { notice, err, today: today() }));
}

// Full refund through the organisation's Razorpay account. The receipt is cancelled,
// the donor is told, and the donation drops out of Form 113.
export async function refund(req, env, org, d, actor) {
	const f = await req.formData();
	const reason = String(f.get("reason") || "Donor asked for it").slice(0, 100);
	if (d.status !== "paid") return donationDetail(env, org, d, { err: "This donation is already refunded." });

	if (d.rzp_payment_id && env.FAKE_PAYMENTS !== "1") {
		const c = await credsOf(env, org);
		if (!c) return donationDetail(env, org, d, { err: "Connect Razorpay in Settings to refund online donations." });
		try {
			d.refund_id = await refundPayment(c, d.rzp_payment_id, { reason, donation: String(d.id) });
		} catch (e) {
			return donationDetail(env, org, d, { err: `Razorpay didn't refund it: ${e.message}` });
		}
	} else {
		// Cash, cheque or bank transfer: the money goes back outside Deedo; this records it.
		d.refund_id = d.rzp_payment_id ? `rfnd_test_${d.id}` : "";
	}

	d.status = "refunded";
	d.refunded_at = istNow();
	await env.DB.prepare("UPDATE donations SET status = 'refunded', refunded_at = ?, refund_id = ? WHERE id = ? AND org_id = ?")
		.bind(d.refunded_at, d.refund_id, d.id, org.id).run();
	await logEvent(env, org, d.id, "refunded", `${d.refund_id ? `Razorpay refund ${d.refund_id}. ` : "Recorded as returned outside Deedo. "}Reason: ${reason}. Receipt cancelled and taken off Form 113.`, actor);
	const mail = await sendReceipt(env, org, d, { what: "Cancelled receipt", actor });
	return redirect(`/dash/donations/${d.id}?done=refunded&mail=${mail}`);
}

export async function resend(env, org, d, actor) {
	if (!d.donor_email && !d.donor_phone) return donationDetail(env, org, d, { err: "Add the donor's email or phone first." });
	const mail = await sendReceipt(env, org, d, { what: d.revised_at ? "Revised receipt" : "Receipt", actor });
	return redirect(`/dash/donations/${d.id}?done=resent&mail=${mail}`);
}

// Called after donor details change: records exactly what changed and sends a
// revised receipt with the same number. Returns "" when nothing changed, otherwise
// how the revised receipt went ("sent", "failed" or "none").
export async function recordEdit(env, org, before, after, actor) {
	const LABELS = { donor_name: "Name", donor_email: "Email", donor_phone: "Phone", donor_address: "Address", id_type: "ID type", id_number: "ID number" };
	const changes = Object.keys(LABELS).filter((k) => String(before[k] || "") !== String(after[k] || ""))
		.map((k) => {
			const show = (x) => (k === "id_type" ? ID_TYPES[x] : x) || "none";
			return `${LABELS[k]}: ${show(before[k])} → ${show(after[k])}`;
		});
	if (!changes.length) return "";

	const d = { ...before, ...after, revised_at: istNow() };
	await env.DB.prepare("UPDATE donations SET revised_at = ? WHERE id = ?").bind(d.revised_at, d.id).run();
	await logEvent(env, org, d.id, "edited", changes.join("\n"), actor);
	return d.status === "paid" ? sendReceipt(env, org, d, { what: "Revised receipt", actor }) : "none";
}

// ---- Form 113 and Form 114 ----

export async function formsPage(env, org, url, { notice = "", err = "" } = {}) {
	const fy = /^\d{4}-\d{2}$/.test(url.searchParams.get("fy") || "") ? url.searchParams.get("fy") : finYear(today());
	const check = await checkForm113(env, org, fy);
	const { results: certs } = await env.DB.prepare("SELECT * FROM certificates WHERE org_id = ? AND fy = ? ORDER BY pan = '', donor_name").bind(org.id, fy).all();
	const r = fyRange(fy);
	const { results: donors } = await env.DB.prepare(
		`SELECT UPPER(id_number) AS pan, MAX(donor_name) AS name FROM donations
		 WHERE org_id = ? AND status = 'paid' AND eligible_80g = 1 AND id_type = 'pan' AND paid_at BETWEEN ? AND ?
		 GROUP BY UPPER(id_number) ORDER BY name`
	).bind(org.id, r.from, r.to).all();
	return page(v.formsPage(org, { fy, check, certs, donors, notice, err, today: today() }));
}

export async function uploadCertificates(req, env, org, url, actor) {
	const fy = url.searchParams.get("fy");
	if (!fyRange(fy)) return redirect("/dash/forms");
	if (Number(req.headers.get("content-length") || 0) > MAX_CERT_UPLOAD) {
		return formsPage(env, org, url, { err: "That upload is larger than 90 MB. Upload the certificates in parts." });
	}
	const files = (await req.formData()).getAll("files").filter((f) => f && typeof f === "object" && f.size);
	if (!files.length) return formsPage(env, org, url, { err: "Choose the ZIP or PDF files you downloaded from the portal." });
	try {
		const { total, matched } = await addCertificates(env, org, fy, files);
		return formsPage(env, org, url, { notice: `${total} certificate${total === 1 ? "" : "s"} read. ${matched} matched to donors by PAN.` });
	} catch (e) {
		return formsPage(env, org, url, { err: e.message });
	}
}

export async function assign(req, env, org, url) {
	const f = await req.formData();
	await assignCertificate(env, org, url.searchParams.get("fy"), Number(f.get("cert")), String(f.get("pan") || ""));
	return redirect(`/dash/forms?fy=${url.searchParams.get("fy")}#certs`);
}

export async function sendCerts(env, org, url, actor) {
	const fy = url.searchParams.get("fy");
	const n = await sendCertificates(env, org, fy, actor);
	if (n) return formsPage(env, org, url, { notice: `Sent ${n} certificate${n === 1 ? "" : "s"} by email.` });
	if (!env.BREVO_API_KEY) return formsPage(env, org, url, { err: "Certificates not sent: email sending isn't set up." });
	return formsPage(env, org, url, { notice: "Nothing new to send." });
}

export async function certificateFile(env, org, id) {
	const c = await env.DB.prepare("SELECT * FROM certificates WHERE id = ? AND org_id = ?").bind(id, org.id).first();
	const obj = c && await env.FILES.get(c.r2_key);
	if (!obj) return null;
	return new Response(obj.body, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${c.file_name.replace(/"/g, "")}"` } });
}

