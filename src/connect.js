// "Connect with Razorpay": OAuth start, callback, disconnect, and the daily token refresh.
// Tokens are stored encrypted. Access tokens last about 90 days and refresh tokens 180,
// so the daily job renews any access token due within 20 days.
import { encrypt, decrypt, istNow, randomToken, redirect, page } from "./lib.js";
import { sendMail } from "./mail.js";
import { authorizeUrl, exchangeCode, refreshToken, revokeToken } from "./razorpay.js";
import * as v from "./views.js";

const STATE_COOKIE = "rzp_state";
const RENEW_DAYS = 20;

// Where to land after Razorpay, by where the person started.
const BACK = { setup: "/setup/done", settings: "/dash/settings/payments" };
const BACK_FAIL = { setup: "/setup/pay", settings: "/dash/settings/payments" };

// The state ties Razorpay's redirect to this browser: random, kept in a short-lived cookie.
export function startConnect(env, from) {
	if (!env.RZP_CLIENT_ID || !env.RZP_CLIENT_SECRET) {
		return page(v.message("Connect Razorpay", "One-click connect isn't switched on yet. Add your Razorpay API keys in Settings, or book a setup call and we'll do it with you."), 503);
	}
	const state = `${randomToken(16)}.${from === "setup" ? "setup" : "settings"}`;
	return redirect(authorizeUrl(env, state), {
		"set-cookie": `${STATE_COOKIE}=${state}; Path=/; Max-Age=900; HttpOnly; Secure; SameSite=Lax`,
	});
}

export async function finishConnect(env, org, who, url, cookieState) {
	const state = url.searchParams.get("state") || "";
	const from = state.endsWith(".setup") ? "setup" : "settings";
	const clear = { "set-cookie": `${STATE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` };
	const fail = (why) => redirect(`${BACK_FAIL[from]}?rzp=${why}`, clear);

	if (url.searchParams.get("error")) return fail("denied");
	const code = url.searchParams.get("code");
	if (!code || !state || state !== cookieState) return fail("expired");

	let t;
	try {
		t = await exchangeCode(env, code);
	} catch (e) {
		console.error(`razorpay connect for ${org.slug} failed:`, e.message);
		return fail("failed");
	}
	await env.DB.prepare(
		`UPDATE orgs SET rzp_account_id = ?, rzp_access = ?, rzp_refresh = ?, rzp_public_token = ?, rzp_token_exp = ?,
		   rzp_connected_by = ?, rzp_connected_at = ?, rzp_revoked_at = '' WHERE id = ?`
	).bind(t.razorpay_account_id || "", await encrypt(env.SECRET_KEY, t.access_token), await encrypt(env.SECRET_KEY, t.refresh_token || ""),
		t.public_token || "", Date.now() + (Number(t.expires_in) || 0) * 1000, who, istNow(), org.id).run();
	return redirect(`${BACK[from]}?rzp=connected`, clear);
}

// Revokes both tokens at Razorpay (best effort) and forgets them.
export async function disconnect(env, org) {
	for (const [col, hint] of [["rzp_access", "access_token"], ["rzp_refresh", "refresh_token"]]) {
		if (!org[col]) continue;
		try {
			await revokeToken(env, await decrypt(env.SECRET_KEY, org[col]), hint);
		} catch (e) {
			console.error(`razorpay revoke for ${org.slug}:`, e.message);
		}
	}
	await forget(env, org.id);
	return redirect("/dash/settings/payments?rzp=disconnected");
}

const forget = (env, id) => env.DB.prepare(
	`UPDATE orgs SET rzp_account_id = '', rzp_access = '', rzp_refresh = '', rzp_public_token = '', rzp_token_exp = 0,
	   rzp_connected_by = '', rzp_connected_at = '', rzp_revoked_at = '' WHERE id = ?`
).bind(id).run();

// Marks a connection lost (revoked in Razorpay, or a refresh that failed) and tells the organisation.
export async function markRevoked(env, org, why) {
	if (org.rzp_revoked_at) return;
	await env.DB.prepare("UPDATE orgs SET rzp_revoked_at = ? WHERE id = ?").bind(istNow(), org.id).run();
	if (!org.email) return;
	await sendMail(env, {
		to: org.email,
		subject: `${org.name}: Razorpay is disconnected`,
		text: `${why} Your donation page is paused until you reconnect.\n\nReconnect in one click: ${env.BASE_URL}/dash/settings/payments`,
	}).catch((e) => console.error("revoked mail:", e.message));
}

export async function renewTokens(env) {
	const { results } = await env.DB.prepare(
		"SELECT * FROM orgs WHERE rzp_refresh != '' AND rzp_revoked_at = '' AND rzp_token_exp < ?"
	).bind(Date.now() + RENEW_DAYS * 86400000).all();
	for (const org of results) {
		try {
			const t = await refreshToken(env, await decrypt(env.SECRET_KEY, org.rzp_refresh));
			await env.DB.prepare("UPDATE orgs SET rzp_access = ?, rzp_refresh = ?, rzp_public_token = ?, rzp_token_exp = ? WHERE id = ?")
				.bind(await encrypt(env.SECRET_KEY, t.access_token), await encrypt(env.SECRET_KEY, t.refresh_token || ""),
					t.public_token || org.rzp_public_token, Date.now() + (Number(t.expires_in) || 0) * 1000, org.id).run();
		} catch (e) {
			console.error(`razorpay refresh for ${org.slug}:`, e.message);
			await markRevoked(env, org, "Deedo couldn't renew its access to your Razorpay account.");
		}
	}
}
