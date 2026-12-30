// 80G donation receipt: numbering, PDF generation and email.
// Receipts are rendered from the donation record on demand, so nothing is stored.
import { Page } from "./pdf.js";
import { encode } from "./qr.js";
import { atLeast, finYear, ID_TYPES, istNow, logEvent, MODES, rupees, toBase64, TYPES } from "./lib.js";
import { htmlToPdf, receiptHtml, receiptLink } from "./rx.js";
import { sendWhatsApp } from "./whatsapp.js";
import { sendMail } from "./mail.js";

// Cash donations above Rs 2,000 are not deductible under section 80G.
export const CASH_80G_LIMIT = 200000;

export function isEligible(mode, amount) {
	if (mode === "kind") return false;
	if (mode === "cash" && amount > CASH_80G_LIMIT) return false;
	return true;
}

// Marks a donation paid and issues its receipt exactly once. Safe to call from
// both the checkout callback and the webhook: only the call that flips
// pending -> paid goes on to number, render and send the receipt.
export async function markPaidAndIssue(env, donationId, paymentId) {
	const flip = await env.DB.prepare(
		`UPDATE donations SET status = 'paid', rzp_payment_id = COALESCE(?, rzp_payment_id), paid_at = ?
		 WHERE id = ? AND status = 'pending'`
	).bind(paymentId || null, istNow(), donationId).run();

	if (flip.meta.changes === 0) return false;
	await issueReceipt(env, donationId);
	return true;
}

export async function issueReceipt(env, donationId) {
	const d = await env.DB.prepare("SELECT * FROM donations WHERE id = ?").bind(donationId).first();
	if (!d) throw new Error(`donation ${donationId} not found`);

	if (!d.receipt_no) {
		const seq = await env.DB.prepare(
			"UPDATE orgs SET receipt_seq = receipt_seq + 1 WHERE id = ? RETURNING receipt_seq, receipt_prefix"
		).bind(d.org_id).first();
		d.receipt_no = `${seq.receipt_prefix}/${finYear(d.paid_at || d.created_at)}/${String(seq.receipt_seq).padStart(4, "0")}`;
		await env.DB.prepare("UPDATE donations SET receipt_no = ? WHERE id = ?").bind(d.receipt_no, d.id).run();
	}
	const org = await env.DB.prepare("SELECT * FROM orgs WHERE id = ?").bind(d.org_id).first();
	await logEvent(env, org, d.id, "paid", `${(MODES[d.mode] || d.mode).split(" / ")[0]}${d.rzp_payment_id ? `, ${d.rzp_payment_id}` : d.reference ? `, ${d.reference}` : ""}`);
	await sendReceipt(env, org, d);
	return d.receipt_no;
}

// The PDF for a receipt: the organisation's own design through Browser Rendering when
// available, otherwise the built-in layout.
export async function receiptPdfBytes(env, org, d) {
	const custom = org.plan === "growth"
		? await env.DB.prepare("SELECT html FROM designs WHERE org_id = ? AND kind = 'receipt'").bind(org.id).first()
		: null;
	const pdf = await htmlToPdf(env, receiptHtml(env, org, d, { template: custom?.html || "" }));
	return pdf || renderReceipt(org, d, receiptLink(env, d));
}

// Emails the receipt (and sends it on WhatsApp when switched on). Failures are logged
// in the history; they never undo the payment. Returns "sent" when any channel worked,
// "failed" when every one tried failed, and "none" when the donor has neither.
export async function sendReceipt(env, org, d, { what = "Receipt", actor = "" } = {}) {
	const pdf = await receiptPdfBytes(env, org, d);
	let tried = false, ok = false;
	const name = `receipt-${d.receipt_no.replace(/\//g, "-")}.pdf`;
	if (d.donor_email) {
		try {
			const sent = await sendMail(env, {
				to: d.donor_email,
				toName: d.donor_name,
				replyTo: org.email,
				subject: `${what === "Receipt" ? "Your donation receipt" : what} from ${org.name} (${d.receipt_no})`,
				text: receiptEmail(env, org, d, what),
				attachments: [{ name, content: toBase64(pdf) }],
			});
			await logEvent(env, org, d.id, sent ? "sent" : "failed", sent ? `${what} emailed to ${d.donor_email}` : `${what} not emailed: email sending isn't set up`, actor);
			tried = true;
			ok = ok || !!sent;
		} catch (e) {
			tried = true;
			console.error(`receipt email for donation ${d.id} failed:`, e.message);
			await logEvent(env, org, d.id, "failed", `${what} email to ${d.donor_email} failed`, actor);
		}
	}
	if (org.wa_receipts && d.donor_phone && atLeast(org, "pro")) {
		const wa = await sendWhatsApp(env, org, d, receiptLink(env, d) + ".pdf").catch((e) => (console.error("whatsapp:", e.message), false));
		await logEvent(env, org, d.id, wa ? "sent" : "failed", `${what} ${wa ? "sent" : "not sent"} on WhatsApp to ${d.donor_phone}`, actor);
		tried = true;
		ok = ok || wa;
	}
	return ok ? "sent" : tried ? "failed" : "none";
}

function receiptEmail(env, org, d, what) {
	const first = String(d.donor_name).split(/\s+/)[0];
	return [
		`Dear ${first},`,
		"",
		what === "Receipt"
			? `Thank you for your donation of Rs. ${rupees(d.amount)} to ${org.name}${d.purpose ? ` for “${d.purpose}”` : ""}. Your receipt (${d.receipt_no}) is attached.`
			: `${what} for your donation of Rs. ${rupees(d.amount)} to ${org.name} is attached (${d.receipt_no}).`,
		d.status === "refunded" ? "This donation was refunded, so the receipt is cancelled." : "",
		"",
		d.eligible_80g && org.urn_80g && d.status !== "refunded" ? `${taxLaw(d).eligible} ${taxLaw(d).certificate}` : "",
		"",
		`You can also see the receipt online: ${receiptLink(env, d)}`,
		"",
		"With gratitude,",
		org.name,
	].filter((l, i, a) => l || a[i - 1]).join("\n");
}

// The built-in PDF, used when Browser Rendering isn't set up. It follows the same
// layout as the HTML receipt with the standard fonts, so it stays in English.
export function renderReceipt(org, d, link = "") {
	const pg = new Page(); // A4, 595 x 842
	const ink = [0.09, 0.09, 0.09], ink2 = [0.25, 0.25, 0.25], muted = [0.4, 0.43, 0.5], line = [0.89, 0.91, 0.95];
	const blue = [0.12, 0.36, 1];
	const L = 44, W = 507, R = L + W, C = L + 120; // C: where section bodies start
	const t = (s, x, y, o) => pg.text(ascii(s), x, y, o);
	const right = (s, y, o = {}) => t(s, R - pg.width(ascii(s), o), y, o);
	const day = (s) => { const [yy, m, dd] = String(s || "").slice(0, 10).split("-"); return m ? `${Number(dd)} ${MON[Number(m) - 1]} ${yy}` : ""; };
	const wrap = (s, w, o) => pg.wrap(ascii(s), w, o);

	// Header: name and address on the left, receipt number on the right.
	pg.rect(L, 772, 30, 30, { r: 7, color: ink });
	t(initials(org.name), L + 15 - pg.width(initials(org.name), { size: 10.5, bold: true }) / 2, 783, { size: 10.5, bold: true, color: [1, 1, 1] });
	t(org.name, L + 42, 792, { size: 10.5, bold: true });
	t(org.address, L + 42, 778, { size: 8.5, color: muted });
	right("Donation receipt", 794, { size: 8.5, color: muted });
	right(d.receipt_no, 778, { size: 13, bold: true });
	pg.line(L, 752, R, 752, { width: 1.2, color: ink });

	let y = 726;
	if (d.status === "refunded") {
		pg.rect(L, y - 8, W, 26, { r: 8, color: [1, 0.91, 0.93] });
		t(`Refunded on ${day(d.refunded_at)}. This receipt is cancelled.`, L + 12, y + 1, { size: 10, bold: true, color: [0.71, 0.14, 0.24] });
		y -= 40;
	}

	// Who gave, and how much: the amount is the biggest thing on the page.
	const amt = `Rs. ${(d.amount / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
	const paise = d.amount % 100;
	const words = `Rupees ${inWords(Math.floor(d.amount / 100)).toLowerCase()}${paise ? ` and ${inWords(paise).toLowerCase()} paise` : ""} only`;
	const idLine = d.id_number ? `${ID_TYPES[d.id_type] || "ID"} ${d.id_type === "aadhaar" ? `XXXX XXXX ${d.id_number.slice(-4)}` : d.id_number}` : "";
	t("Received with thanks from", L, y, { size: 8.5, color: muted });
	t(d.donor_name, L, y - 18, { size: 13, bold: true });
	let yl = y - 34;
	for (const l of [idLine, d.donor_address].filter(Boolean)) for (const w of wrap(l, W * 0.5, { size: 8.5 })) { t(w, L, yl, { size: 8.5, color: ink2 }); yl -= 12; }
	right(amt, y - 36, { size: 40, bold: true });
	right(words, y - 54, { size: 8.5, color: muted });
	y = Math.min(yl, y - 54) - 18;
	pg.line(L, y, R, y, { color: line });

	// What it was for, when it came in through one of the organisation's pages.
	if (d.purpose) {
		y -= 22;
		t("For", L, y, { size: 8.5, color: muted });
		t(wrap(d.purpose, R - C, { size: 10, bold: true })[0], C, y, { size: 10, bold: true });
		if (d.purpose_detail) for (const l of wrap(d.purpose_detail, R - C, { size: 9 }).slice(0, 3)) { y -= 13; t(l, C, y, { size: 9, color: ink2 }); }
		y -= 16;
		pg.line(L, y, R, y, { color: line });
	}

	// Facts.
	y -= 22;
	const facts = [["Date", day(d.paid_at)], ["Paid by", d.rzp_payment_id ? "UPI or card" : (MODES[d.mode] || d.mode).split(" / ")[0]],
		["Reference", d.rzp_payment_id || d.reference || "None"], ["Donation type", TYPES[d.type] || d.type]];
	facts.forEach(([k, v], i) => {
		t(k, L + i * (W / 4), y, { size: 8.5, color: muted });
		t(wrap(v, W / 4 - 8, { size: 10, bold: true })[0], L + i * (W / 4), y - 14, { size: 10, bold: true });
	});
	y -= 30;
	pg.line(L, y, R, y, { color: line });

	// Sections: a label on the left, the body to its right.
	const section = (head, draw) => {
		y -= 22;
		t(head, L, y, { size: 8.5, color: muted });
		y = draw(y) - 16;
		pg.line(L, y, R, y, { color: line });
	};
	section("Received by", (yy) => {
		t(org.name, C, yy, { size: 10, bold: true }); yy -= 14;
		for (const l of [org.pan && `PAN ${org.pan}`, [org.email, org.phone].filter(Boolean).join(", ")].filter(Boolean)) { t(l, C, yy, { size: 9, color: ink2 }); yy -= 12; }
		return yy + 12;
	});

	const is80g = d.eligible_80g && org.urn_80g, law = taxLaw(d);
	const note = !org.urn_80g
		? `${org.name} is not registered for tax-deductible donations, so this donation can't be claimed as a deduction.`
		: !d.eligible_80g
		? (d.mode === "kind" ? "Donations in kind are not eligible for a tax deduction." : "Cash donations above Rs. 2,000 are not eligible for a tax deduction.")
		: law.certificate;
	section("Tax deduction", (yy) => {
		if (is80g) {
			pg.line(C, yy + 3, C + 3, yy, { width: 1.6, color: blue }); pg.line(C + 3, yy, C + 9, yy + 7, { width: 1.6, color: blue });
		} else {
			pg.line(C + 1, yy + 7, C + 8, yy, { width: 1.6, color: muted }); pg.line(C + 1, yy, C + 8, yy + 7, { width: 1.6, color: muted });
		}
		t(is80g ? `Eligible under ${law.section}` : "Not eligible for a tax deduction", C + 16, yy, { size: 10, bold: true });
		yy -= 22;
		if (is80g) {
			const valid = org.urn_80g_from && org.urn_80g_to ? `${day(org.urn_80g_from)} to ${day(org.urn_80g_to)}` : org.urn_80g_date ? `From ${day(org.urn_80g_date)}` : "Not given";
			[["Registration number", org.urn_80g], ["Valid", valid]].forEach(([k, v], i) => {
				t(k, C + i * 190, yy, { size: 8.5, color: muted });
				t(v, C + i * 190, yy - 13, { size: 9.5, bold: true });
			});
			yy -= 32;
		}
		for (const l of wrap(note, R - C, { size: 9 })) { t(l, C, yy, { size: 9, color: ink2 }); yy -= 12; }
		return yy + 12;
	});

	// Thanks and who issued it.
	y -= 26;
	for (const l of wrap(org.thanks_note || `Thank you, ${String(d.donor_name).split(/\s+/)[0]}. Your gift keeps our work going.`, W * 0.75, { size: 10.5 })) { t(l, L, y, { size: 10.5 }); y -= 15; }
	y -= 4;
	t(`Issued by ${org.signatory || org.name}${org.signatory_title ? `, ${org.signatory_title}` : ""}${d.revised_at ? `. Revised on ${day(d.revised_at)}` : ""}.`, L, y, { size: 9, color: ink2 });

	// Footer: a QR code that opens this receipt on Deedo, so anyone can check it.
	pg.line(L, 106, R, 106, { color: line });
	if (link) {
		const m = encode(new TextEncoder().encode(link)), s = 46 / m.length;
		m.forEach((row, r) => row.forEach((on, c) => on && pg.rect(L + c * s, 96 - (r + 1) * s, s + 0.05, s + 0.05, { color: ink })));
		t("Scan to check this receipt is genuine", L + 60, 70, { size: 8.5, color: muted });
		const url = link.replace(/^https?:\/\//, "");
		wrap(url.replace(/\//g, "/ "), 300, { size: 8.5 }).forEach((l, i) => t(l.replace(/\/ /g, "/"), L + 60, 57 - i * 11, { size: 8.5, bold: true }));
	}
	if (org.plan !== "growth") right("Sent with Deedo", 57, { size: 8.5, color: muted });

	return pg.bytes();
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const initials = (n) => String(n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

// Standard PDF fonts only cover WinAnsi; replace what they can't draw.
export function ascii(s) {
	return String(s ?? "")
		.replace(/₹/g, "Rs.")
		.replace(/[‘’]/g, "'")
		.replace(/[“”]/g, '"')
		.replace(/[–—]/g, "-")
		.replace(/×/g, "x")
		.replace(/[^\x20-\x7e\n]/g, "?")
		.replace(/\s*\n\s*/g, ", ");
}


const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
	"Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigits(n) {
	return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? " " + ONES[n % 10] : ""}`;
}

// Indian numbering: crore, lakh, thousand, hundred.
export function inWords(n) {
	n = Math.floor(n);
	if (n === 0) return "Zero";
	const parts = [];
	for (const [div, name] of [[10000000, "Crore"], [100000, "Lakh"], [1000, "Thousand"], [100, "Hundred"]]) {
		if (n >= div) {
			const q = Math.floor(n / div);
			parts.push(`${div === 10000000 ? inWords(q) : twoDigits(q)} ${name}`);
			n %= div;
		}
	}
	if (n) parts.push(twoDigits(n));
	return parts.join(" ");
}

// The Income-tax Act, 2025 applies from 1 April 2026: section 80G became section 133,
// and Forms 10BD and 10BE became Forms 113 and 114. Older receipts keep the old wording.
export function taxLaw(d) {
	if (String(d.paid_at) >= "2026-04-01") {
		return {
			section: "section 133 of the Income-tax Act, 2025",
			eligible: "This donation is eligible for deduction under section 133 of the Income-tax Act, 2025 (formerly section 80G).",
			certificate: "A certificate in Form 114 will be issued after the end of the tax year, once the statement of donations (Form 113) is filed.",
		};
	}
	return {
		section: "section 80G",
		eligible: "This donation is eligible for deduction under section 80G of the Income Tax Act, 1961.",
		certificate: "A certificate in Form 10BE will be issued after the end of the financial year, once the statement of donations (Form 10BD) is filed.",
	};
}
