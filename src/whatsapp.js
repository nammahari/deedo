// Receipts on WhatsApp through the Cloud API. Pro sends from Deedo's verified number
// (WA_PHONE_ID, WA_TOKEN); Growth can send from the organisation's own number, which
// we set up with them. Uses an approved template with a document header.
import { decrypt } from "./lib.js";

export async function sendWhatsApp(env, org, d, pdfUrl) {
	let phoneId = env.WA_PHONE_ID, token = env.WA_TOKEN;
	if (org.plan === "growth" && org.wa_phone_id && org.wa_token) {
		phoneId = org.wa_phone_id;
		token = await decrypt(env.SECRET_KEY, org.wa_token);
	}
	if (!phoneId || !token) {
		console.log(`[whatsapp] not configured, skipping receipt ${d.receipt_no}`);
		return false;
	}
	const to = toE164(d.donor_phone);
	if (!to) return false;

	const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
		method: "POST",
		headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
		body: JSON.stringify({
			messaging_product: "whatsapp",
			to,
			type: "template",
			template: {
				name: env.WA_TEMPLATE || "donation_receipt",
				language: { code: "en" },
				components: [
					{ type: "header", parameters: [{ type: "document", document: { link: pdfUrl, filename: `receipt-${d.receipt_no.replace(/\//g, "-")}.pdf` } }] },
					{ type: "body", parameters: [
						{ type: "text", text: String(d.donor_name).split(/\s+/)[0] },
						{ type: "text", text: org.name },
						{ type: "text", text: `Rs. ${(d.amount / 100).toLocaleString("en-IN")}` },
					] },
				],
			},
		}),
	});
	if (!res.ok) throw new Error(`send failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
	return true;
}

// Indian numbers without a country code get +91.
function toE164(phone) {
	const digits = String(phone || "").replace(/\D/g, "");
	if (digits.length === 10) return `91${digits}`;
	if (digits.length >= 11 && digits.length <= 15) return digits.replace(/^0+/, "");
	return "";
}
