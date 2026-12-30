// Transactional email through Brevo's HTTP API.

export async function sendMail(env, { to, toName, replyTo, subject, text, attachments = [] }) {
	if (!env.BREVO_API_KEY) {
		// No key in local dev: log instead of failing the whole request.
		console.log(`[mail] BREVO_API_KEY not set, skipping mail to ${to}: ${subject}`);
		return false;
	}

	const res = await fetch("https://api.brevo.com/v3/smtp/email", {
		method: "POST",
		headers: { "content-type": "application/json", "api-key": env.BREVO_API_KEY },
		body: JSON.stringify({
			sender: { email: env.FROM_EMAIL, name: env.FROM_NAME },
			to: [{ email: to, name: toName || to }],
			replyTo: replyTo ? { email: replyTo } : undefined,
			subject,
			textContent: text,
			attachment: attachments.length ? attachments : undefined,
		}),
	});
	if (!res.ok) {
		throw new Error(`brevo send failed (${res.status}): ${await res.text()}`);
	}
	return true;
}
