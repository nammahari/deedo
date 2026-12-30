// Plan payments. Organisations pay for Pro or Growth a year at a time, through
// Mahathaan's own Razorpay account (the "mahathaan" organisation in Deedo, connected
// like any other), and get a GST tax invoice from Mahathaan for each payment.
import { finYear, istNow, logEvent, PLANS, today, toBase64 } from "./lib.js";
import { sendMail } from "./mail.js";
import { Page } from "./pdf.js";
import { createOrder, credsOf, payReady, verifyCheckout } from "./razorpay.js";
import { ascii, inWords } from "./receipt.js";
import { BILLING_ORG, CONTACT, INVOICE_PREFIX as INV_PREFIX, SELLER } from "./config.js";

const RANK = ["free", "pro", "growth"];

// GST state codes: the first two digits of a GSTIN.
export const STATES = {
	"01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
	"06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
	"12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
	"18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
	"24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
	"31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands",
	"36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
};
const STATE_NAMES = Object.values(STATES);
export const GSTIN_RE = /^(\d{2})[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

// Best guess at the state from a free-text address, so the form starts filled.
export function guessState(org) {
	if (org.bill_state) return org.bill_state;
	if (GSTIN_RE.test(org.gstin)) return STATES[org.gstin.slice(0, 2)] || "";
	const a = String(org.address || "").toLowerCase();
	return STATE_NAMES.find((s) => a.includes(s.toLowerCase())) || (/\b6[0-4]\d{4}\b/.test(a) && !/\b605\d{3}\b/.test(a) ? "Tamil Nadu" : "");
}

const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
const oneYear = (from) => addDays(`${Number(from.slice(0, 4)) + 1}${from.slice(4)}`, -1);
const roundRupee = (p) => Math.round(p / 100) * 100;

// The plan an organisation is paying for now, or "free".
export const activePlan = (org, day = today()) => org.plan !== "free" && (!org.plan_until || org.plan_until >= day) ? org.plan : "free";

// GST on a plan's yearly price, for showing next to it.
export const gstOn = (key) => roundRupee(PLANS[key].price * 100 * 0.18);

// What paying for `key` costs today, or { err }. `last` is the latest paid invoice.
export function quote(org, key, state, last, day = today()) {
	if (!["pro", "growth"].includes(key)) return { err: "Choose Pro or Growth." };
	const cur = activePlan(org, day);
	if (RANK.indexOf(key) < RANK.indexOf(cur)) return { err: `You're on ${PLANS[cur].name} until ${longDate(org.plan_until)}. You can move to ${PLANS[key].name} after that.` };
	if (cur !== "free" && !org.plan_until) return { err: `Your plan was set up by hand. Write to ${CONTACT} to change it.` };

	let from = day, credit = 0;
	if (cur === key) {
		from = addDays(org.plan_until, 1);
	} else if (cur !== "free" && last && last.plan === cur && last.period_to >= day) {
		// Moving up: the unused days of the current plan come off the price.
		const all = daysBetween(last.period_from, last.period_to) + 1, left = daysBetween(day, last.period_to) + 1;
		credit = roundRupee(last.taxable * Math.min(1, left / all));
	}
	const base = PLANS[key].price * 100;
	credit = Math.min(credit, base);
	const taxable = base - credit, gst = roundRupee(taxable * 0.18);
	const intra = state === SELLER.state;
	const cgst = intra ? roundRupee(gst / 2) : 0;
	return {
		plan: key, from, to: oneYear(from), base, credit, taxable,
		cgst, sgst: intra ? gst - cgst : 0, igst: intra ? 0 : gst, gst, total: taxable + gst, state,
	};
}

export const lastPaid = (env, org) =>
	env.DB.prepare("SELECT * FROM invoices WHERE org_id = ? AND status = 'paid' ORDER BY id DESC LIMIT 1").bind(org.id).first();

export const invoicesOf = (env, org) =>
	env.DB.prepare("SELECT * FROM invoices WHERE org_id = ? AND status = 'paid' ORDER BY id DESC").bind(org.id).all().then((r) => r.results);

async function biller(env) {
	const b = await env.DB.prepare("SELECT * FROM orgs WHERE slug = ?").bind(env.BILLING_ORG || BILLING_ORG).first();
	if (!b || !payReady(b)) throw new Error("billing account isn't connected to Razorpay");
	return b;
}

// Saves the bill-to details, records a pending invoice and opens a Razorpay order
// on Mahathaan's account. Returns { inv, key, orderId } or { err }.
export async function startPayment(env, org, { plan, gstin, state }) {
	gstin = String(gstin || "").toUpperCase().replace(/\s+/g, "");
	if (gstin && !GSTIN_RE.test(gstin)) return { err: "That GSTIN doesn't look right. It has 15 characters, like 33AAATA1234C1Z5." };
	if (gstin) state = STATES[gstin.slice(0, 2)] || "";
	if (!STATE_NAMES.includes(state)) return { err: "Choose your state. It decides how GST is split on the invoice." };
	if (!org.address) return { err: "Add your organisation's address in Settings first. It goes on the tax invoice." };

	const q = quote(org, plan, state, await lastPaid(env, org));
	if (q.err) return q;

	await env.DB.prepare("UPDATE orgs SET gstin = ?, bill_state = ? WHERE id = ?").bind(gstin, state, org.id).run();
	const inv = await env.DB.prepare(
		`INSERT INTO invoices (org_id, plan, period_from, period_to, base, credit, taxable, cgst, sgst, igst, total, bill_name, bill_address, bill_state, gstin)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`
	).bind(org.id, q.plan, q.from, q.to, q.base, q.credit, q.taxable, q.cgst, q.sgst, q.igst, q.total, org.name, org.address, state, gstin).first();

	if (env.FAKE_PAYMENTS === "1") {
		const orderId = `order_test_inv_${inv.id}`;
		await env.DB.prepare("UPDATE invoices SET rzp_order_id = ? WHERE id = ?").bind(orderId, inv.id).run();
		return { inv, key: "", orderId };
	}
	const c = await credsOf(env, await biller(env));
	const orderId = await createOrder(c, inv.total, `deedo-inv-${inv.id}`, { invoice_id: String(inv.id), org: org.slug, plan: q.plan });
	await env.DB.prepare("UPDATE invoices SET rzp_order_id = ? WHERE id = ?").bind(orderId, inv.id).run();
	return { inv, key: c.key, orderId };
}

// The Checkout callback. Returns the paid invoice, or null if the signature is wrong.
export async function verifyPayment(env, org, { orderId, paymentId, sig }) {
	const inv = await env.DB.prepare("SELECT * FROM invoices WHERE rzp_order_id = ? AND org_id = ?").bind(orderId, org.id).first();
	if (!inv) return null;
	if (env.FAKE_PAYMENTS === "1") return orderId.startsWith("order_test_") && paymentId ? markPaid(env, inv, paymentId) : null;
	const c = await credsOf(env, await biller(env));
	if (!c || !(await verifyCheckout(c.sig, orderId, paymentId, sig))) return null;
	return markPaid(env, inv, paymentId);
}

// Razorpay's webhook for Mahathaan's account, the backup for a closed browser.
// Returns true if the payment belonged to an invoice.
export async function invoiceCaptured(env, billOrg, p) {
	if (billOrg.slug !== (env.BILLING_ORG || BILLING_ORG) || !p.notes?.invoice_id) return false;
	const inv = await env.DB.prepare("SELECT * FROM invoices WHERE rzp_order_id = ?").bind(p.order_id).first();
	if (!inv) return true;
	if (p.amount !== inv.total) {
		console.error(`invoice ${inv.id}: paid ${p.amount}, want ${inv.total}`);
		return true;
	}
	await markPaid(env, inv, p.id);
	return true;
}

// Numbers the invoice, moves the organisation to the plan and emails the invoice.
// Safe to call twice: only the first call finds the invoice pending.
async function markPaid(env, inv, paymentId) {
	const now = istNow(), fy = finYear(now);
	const paid = await env.DB.prepare(
		`UPDATE invoices SET status = 'paid', paid_at = ?, rzp_payment_id = ?, fy = ?,
		 no = ? || '/' || ? || '/' || printf('%04d', (SELECT COUNT(*) + 1 FROM invoices WHERE status = 'paid' AND fy = ?))
		 WHERE id = ? AND status = 'pending' RETURNING *`
	).bind(now, paymentId, fy, INV_PREFIX, fy, fy, inv.id).first();
	if (!paid) return env.DB.prepare("SELECT * FROM invoices WHERE id = ?").bind(inv.id).first();

	await env.DB.prepare("UPDATE orgs SET plan = ?, plan_until = ?, plan_reminded = '' WHERE id = ?").bind(paid.plan, paid.period_to, paid.org_id).run();
	await logEvent(env, paid.org_id, null, "plan", `${PLANS[paid.plan].name} paid until ${paid.period_to}, invoice ${paid.no}`);

	const org = await env.DB.prepare("SELECT * FROM orgs WHERE id = ?").bind(paid.org_id).first();
	if (org.email) {
		await sendMail(env, {
			to: org.email, replyTo: SELLER.email,
			subject: `Deedo ${PLANS[paid.plan].name} is on until ${longDate(paid.period_to)}`,
			text: `Thank you. ${org.name} is on Deedo ${PLANS[paid.plan].name} from ${longDate(paid.period_from)} to ${longDate(paid.period_to)}.\n\nYour tax invoice ${paid.no} for Rs. ${rs(paid.total)} is attached, and kept under Settings > Plan:\n${env.BASE_URL}/dash/settings/plan\n\n${SELLER.name}`,
			attachments: [{ name: `invoice-${paid.no.replace(/\//g, "-")}.pdf`, content: toBase64(invoicePdf(paid)) }],
		}).catch((e) => console.error("invoice mail:", e.message));
	}
	return paid;
}

// Daily: reminds 30 and 7 days before a plan ends, and moves lapsed plans to Free.
export async function billingDaily(env, day = today()) {
	const lapsed = await env.DB.prepare(
		"UPDATE orgs SET plan = 'free' WHERE plan != 'free' AND plan_until != '' AND plan_until < ? RETURNING id, name, email, plan_until"
	).bind(day).all();
	for (const o of lapsed.results) {
		await logEvent(env, o.id, null, "plan", `Back to Free: plan ended ${o.plan_until}`);
		if (o.email) await sendMail(env, {
			to: o.email, replyTo: SELLER.email, subject: `${o.name} is back on Deedo Free`,
			text: `Your paid plan ended on ${longDate(o.plan_until)}, so ${o.name} is on Free now. Every receipt still goes out, and nothing was deleted.\n\nRenew any time: ${env.BASE_URL}/dash/settings/plan`,
		}).catch((e) => console.error("lapse mail:", e.message));
	}
	for (const days of [30, 7]) {
		const end = addDays(day, days);
		const { results } = await env.DB.prepare(
			"SELECT * FROM orgs WHERE plan != 'free' AND plan_until = ? AND plan_reminded != ? AND email != ''"
		).bind(end, `${end}:${days}`).all();
		for (const o of results) {
			const price = PLANS[o.plan].price * 100, total = price + gstOn(o.plan);
			await sendMail(env, {
				to: o.email, replyTo: SELLER.email, subject: `Deedo ${PLANS[o.plan].name} ends on ${longDate(end)}`,
				text: `${o.name}'s Deedo ${PLANS[o.plan].name} plan ends on ${longDate(end)}, in ${days} days. Renew for Rs. ${rs(total)} (Rs. ${rs(price)} + 18% GST) to keep it for another year:\n${env.BASE_URL}/dash/settings/plan\n\nIf you don't renew, ${o.name} moves to Free. Receipts keep going out and nothing is deleted.`,
			}).catch((e) => console.error("renewal mail:", e.message));
			await env.DB.prepare("UPDATE orgs SET plan_reminded = ? WHERE id = ?").bind(`${end}:${days}`, o.id).run();
		}
	}
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const longDate = (d) => { const [y, m, dd] = String(d || "").slice(0, 10).split("-"); return m ? `${Number(dd)} ${MONTHS[Number(m) - 1]} ${y}` : ""; };
const shortDay = (d) => { const s = longDate(d); return s.replace(/(\d+ \w{3})\w*/, "$1"); };
const rs = (p) => (p / 100).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

// The GST tax invoice, drawn with the built-in PDF writer.
export function invoicePdf(inv) {
	const pg = new Page();
	const ink = [0.09, 0.09, 0.09], muted = [0.4, 0.43, 0.5], line = [0.89, 0.91, 0.95], crimson = [0.62, 0.04, 0.16];
	const L = 50, R = 545, W = R - L;
	const t = (s, x, y, o) => pg.text(ascii(s), x, y, o);
	const right = (s, x, y, o = {}) => t(s, x - pg.width(ascii(s), o), y, o);

	t("MAHATHAAN", L, 790, { size: 16, bold: true });
	right("Tax invoice", R, 794, { size: 9, color: muted });
	right(inv.no, R, 778, { size: 13, bold: true });
	pg.rect(L, 760, W, 2, { color: crimson });

	const block = (x, y, title, lines) => {
		t(title, x, y, { size: 8.5, color: muted });
		lines.filter(Boolean).forEach((l, i) => t(l, x, y - 15 - i * 13, { size: i ? 9 : 10, bold: !i, color: ink }));
	};
	block(L, 735, "From", [SELLER.name, ...SELLER.address, `GSTIN ${SELLER.gstin}`, `CIN ${SELLER.cin}`, SELLER.email]);
	block(310, 735, "Billed to", [inv.bill_name, ...pg.wrap(ascii(inv.bill_address), 230, { size: 9 }).slice(0, 2), inv.gstin ? `GSTIN ${inv.gstin}` : "Not registered for GST", `Place of supply: ${inv.bill_state}`]);

	let y = 640;
	t("Invoice date", L, y, { size: 8.5, color: muted }); t(shortDay(inv.paid_at), L, y - 14, { size: 10, bold: true });
	t("Paid by", 200, y, { size: 8.5, color: muted }); t("Razorpay", 200, y - 14, { size: 10, bold: true });
	t("Payment reference", 310, y, { size: 8.5, color: muted }); t(inv.rzp_payment_id, 310, y - 14, { size: 10, bold: true });

	y = 590;
	pg.line(L, y + 14, R, y + 14, { color: line });
	t("Description", L, y, { size: 8.5, color: muted }); t("SAC", 340, y, { size: 8.5, color: muted }); right("Amount (Rs.)", R, y, { size: 8.5, color: muted });
	pg.line(L, y - 8, R, y - 8, { color: line });
	const row = (label, sac, amount, o = {}) => {
		y -= 26;
		t(label, L, y, { size: 10, ...o }); if (sac) t(sac, 340, y, { size: 10 }); right(amount, R, y, { size: 10, ...o });
	};
	row(`Deedo ${PLANS[inv.plan].name} plan, ${shortDay(inv.period_from)} to ${shortDay(inv.period_to)}`, SELLER.sac, rs(inv.base));
	if (inv.credit) row("Less: unused days of the previous plan", "", `-${rs(inv.credit)}`);
	y -= 10; pg.line(L, y, R, y, { color: line });
	row("Taxable value", "", rs(inv.taxable), { bold: true });
	if (inv.igst) row("IGST 18%", "", rs(inv.igst));
	else { row("CGST 9%", "", rs(inv.cgst)); row("SGST 9%", "", rs(inv.sgst)); }
	y -= 12; pg.line(L, y, R, y, { width: 1, color: ink });
	y -= 24; t("Total", L, y, { size: 12, bold: true }); right(`Rs. ${rs(inv.total)}`, R, y, { size: 12, bold: true });
	y -= 18; t(`Rupees ${inWords(Math.floor(inv.total / 100)).toLowerCase()} only`, L, y, { size: 9, color: muted });

	t("Paid in full. Tax is not payable on reverse charge.", L, 150, { size: 9, color: muted });
	t(`For ${SELLER.name}`, L, 120, { size: 9.5, bold: true });
	t("Authorised signatory. This invoice is generated electronically and needs no signature.", L, 106, { size: 8.5, color: muted });
	pg.line(L, 70, R, 70, { color: line });
	t(`Deedo is run by ${SELLER.name}`, L, 56, { size: 8, color: muted });
	return pg.bytes();
}
