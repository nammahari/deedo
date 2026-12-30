// Monthly gifts: what Razorpay tells us about each subscription, and the donors behind them.
import { atLeast, istNow, logEvent, page, redirect } from "./lib.js";
import { cancelSubscription, credsOf } from "./razorpay.js";
import { sendMail } from "./mail.js";
import * as v from "./views3.js";

// The same day next month, or its last day when the month is shorter.
export function nextMonth(day) {
	const [y, m, d] = day.slice(0, 10).split("-").map(Number);
	const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
	return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}

// After a monthly payment. Razorpay's own date is used when it sent one. A gift that was
// stopped stays stopped, even if a late message about its last payment arrives after.
export async function paidMonth(env, d, sub = null) {
	const now = istNow();
	const next = sub?.charge_at ? istNow(sub.charge_at * 1000).slice(0, 10) : nextMonth(now);
	await env.DB.prepare(
		`INSERT INTO subs (org_id, donation_id, rzp_sub_id, amount, next_on, started_at, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT (rzp_sub_id) DO UPDATE SET
		   next_on = CASE WHEN subs.status IN ('stopped', 'ended') THEN '' ELSE excluded.next_on END,
		   status = CASE WHEN subs.status IN ('stopped', 'ended') THEN subs.status ELSE 'active' END, changed_at = excluded.changed_at`
	).bind(d.org_id, d.id, d.rzp_sub_id, d.amount, next, now, now).run();
}

const STATUS = {
	"subscription.pending": "retrying", "subscription.halted": "failed", "subscription.cancelled": "stopped",
	"subscription.completed": "ended", "subscription.resumed": "active",
};
export const isSubEvent = (name) => name in STATUS;

export async function subEvent(env, org, ev) {
	const id = ev.payload?.subscription?.entity?.id, status = STATUS[ev.event];
	if (!id) return false;
	const s = await env.DB.prepare("SELECT * FROM subs WHERE rzp_sub_id = ? AND org_id = ?").bind(id, org.id).first();
	if (!s || s.status === status || s.status === "stopped") return false;
	const done = ["failed", "stopped", "ended"].includes(status);
	await env.DB.prepare("UPDATE subs SET status = ?, changed_at = ?, next_on = CASE WHEN ? THEN '' ELSE next_on END, stopped_by = ? WHERE id = ?")
		.bind(status, istNow(), done ? 1 : 0, status === "stopped" ? "donor" : "", s.id).run();
	const said = { retrying: "This month's payment failed. Razorpay is trying again.", failed: "Payments kept failing, so the monthly gift is paused.", stopped: "The donor stopped the monthly gift.", ended: "The monthly gift ran its full length.", active: "The monthly gift is running again." };
	await logEvent(env, org, s.donation_id, "monthly", said[status]);
	return true;
}

export const hasMonthly = async (env, org) =>
	atLeast(org, "growth") || !!(await env.DB.prepare("SELECT 1 FROM subs WHERE org_id = ? LIMIT 1").bind(org.id).first());

export async function monthlyPage(env, org, url, err = "") {
	const { results } = await env.DB.prepare(
		`SELECT s.*, d.donor_name, d.donor_email, d.purpose, d.purpose_detail FROM subs s JOIN donations d ON d.id = s.donation_id
		 WHERE s.org_id = ? ORDER BY s.status IN ('stopped', 'ended'), s.id DESC LIMIT 500`
	).bind(org.id).all();
	const who = (k) => results.find((s) => s.id === Number(url.searchParams.get(k)))?.donor_name;
	const stopped = who("stopped"), sent = who("sent");
	const notice = stopped ? `${stopped}'s monthly gift has stopped. No more payments will be taken.` : sent ? `Sent ${sent} a link to set it up again.` : "";
	return page(v.monthlyDonors(org, results, { notice, err }), err ? 400 : 200);
}

export async function stopMonthly(env, org, id, actor, url) {
	const s = await env.DB.prepare("SELECT s.*, d.donor_name FROM subs s JOIN donations d ON d.id = s.donation_id WHERE s.id = ? AND s.org_id = ?").bind(id, org.id).first();
	if (!s) return null;
	if (["stopped", "ended"].includes(s.status)) return redirect(`/dash/monthly?stopped=${s.id}`);
	if (env.FAKE_PAYMENTS !== "1") {
		const c = await credsOf(env, org);
		if (!c) return monthlyPage(env, org, url, "Connect Razorpay in Settings first.");
		try {
			await cancelSubscription(c, s.rzp_sub_id);
		} catch (e) {
			return monthlyPage(env, org, url, `Razorpay didn't stop it: ${e.message}`);
		}
	}
	await env.DB.prepare("UPDATE subs SET status = 'stopped', stopped_by = 'org', next_on = '', changed_at = ? WHERE id = ?").bind(istNow(), s.id).run();
	await logEvent(env, org, s.donation_id, "monthly", "Monthly gift stopped.", actor);
	return redirect(`/dash/monthly?stopped=${s.id}`);
}

// A stopped UPI mandate can't be started again, so the donor gets a link to set up a new one.
export async function sendNewLink(env, org, id, actor, url) {
	const s = await env.DB.prepare(
		`SELECT s.*, d.donor_name, d.donor_email, d.purpose, p.slug FROM subs s JOIN donations d ON d.id = s.donation_id LEFT JOIN pages p ON p.id = d.page_id AND p.status = 'live'
		 WHERE s.id = ? AND s.org_id = ? AND s.status = 'failed'`
	).bind(id, org.id).first();
	if (!s) return null;
	const link = `${env.BASE_URL}/d/${org.slug}${s.slug ? `/${s.slug}` : ""}`;
	const sent = s.donor_email && await sendMail(env, {
		to: s.donor_email, toName: s.donor_name, replyTo: org.email,
		subject: `Your monthly gift to ${org.name}`,
		text: `Dear ${s.donor_name.split(/\s+/)[0]},\n\nYour monthly gift of ${v.inr(s.amount)}${s.purpose ? ` for ${s.purpose}` : ""} couldn't be collected, so it has stopped. This often happens when a card expires or an account runs short.\n\nIf you'd like to carry on, you can set it up again here: ${link}\n\nThank you for everything you've given so far.\n\n${org.name}`,
	}).catch((e) => (console.error("monthly link:", e.message), false));
	if (!sent) return monthlyPage(env, org, url, "The email couldn't be sent. Send them your page link yourself.");
	await env.DB.prepare("UPDATE subs SET link_sent = ? WHERE id = ?").bind(istNow(), s.id).run();
	await logEvent(env, org, s.donation_id, "monthly", `Link to set up the monthly gift again emailed to ${s.donor_email}.`, actor);
	return redirect(`/dash/monthly?sent=${s.id}`);
}
