// Razorpay over plain fetch: orders, refunds, subscriptions, signatures, and OAuth.
//
// An organisation pays through its own Razorpay account in one of two ways:
// connected with OAuth (Deedo holds an access token), or with API keys pasted
// in Settings. credsOf() hides the difference from the rest of the code.
import { decrypt, hmacHex, safeEqual } from "./lib.js";

const API = "https://api.razorpay.com/v1";
const AUTH = "https://auth.razorpay.com";

// Connected by OAuth and not revoked, or keys saved.
export const oauthLive = (org) => !!(org.rzp_access && !org.rzp_revoked_at);
export const payReady = (org) => oauthLive(org) || !!(org.rzp_key_id && org.rzp_secret);

// auth: the Authorization header for API calls. key: what Checkout opens with.
// sig: the secret that signs Checkout callbacks (the app's client secret under OAuth).
export async function credsOf(env, org) {
	if (oauthLive(org)) {
		return { auth: "Bearer " + await decrypt(env.SECRET_KEY, org.rzp_access), key: org.rzp_public_token, sig: env.RZP_CLIENT_SECRET };
	}
	if (org.rzp_key_id && org.rzp_secret) {
		const secret = await decrypt(env.SECRET_KEY, org.rzp_secret);
		return { auth: "Basic " + btoa(`${org.rzp_key_id}:${secret}`), key: org.rzp_key_id, sig: secret };
	}
	return null;
}

async function call(c, method, path, body) {
	const res = await fetch(API + path, {
		method,
		headers: { "content-type": "application/json", authorization: c.auth },
		body: body ? JSON.stringify(body) : undefined,
	});
	const out = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(out?.error?.description || `razorpay ${path} failed (${res.status})`);
	return out;
}

export async function createOrder(c, amount, receipt, notes) {
	const o = await call(c, "POST", "/orders", { amount, currency: "INR", receipt, notes });
	if (!o.id) throw new Error("razorpay order failed: no id");
	return o.id;
}

// Refunds a captured payment in full. Razorpay returns the refund id.
export async function refundPayment(c, paymentId, notes) {
	return (await call(c, "POST", `/payments/${paymentId}/refund`, { notes })).id;
}

// Monthly giving: one plan per amount, one subscription per donor (UPI Autopay or card).
export async function createSubscription(c, amount, notes) {
	const plan = await call(c, "POST", "/plans", {
		period: "monthly", interval: 1,
		item: { name: `Monthly donation of Rs. ${amount / 100}`, amount, currency: "INR" },
	});
	const sub = await call(c, "POST", "/subscriptions", { plan_id: plan.id, total_count: 120, customer_notify: 1, notes });
	return sub.id;
}

// Stops a subscription at once: no more payments are taken.
export const cancelSubscription = (c, subId) => call(c, "POST", `/subscriptions/${subId}/cancel`, { cancel_at_cycle_end: false });

export const fetchPayment = (c, paymentId) => call(c, "GET", `/payments/${paymentId}`);

// Checkout signature: HMAC_SHA256(order_id + "|" + payment_id, secret).
export async function verifyCheckout(secret, a, b, signature) {
	if (!secret || !a || !b || !signature) return false;
	return safeEqual(await hmacHex(secret, `${a}|${b}`), signature);
}

// Webhook signature: HMAC_SHA256(raw body, webhook secret).
export async function verifyWebhook(hookSecret, rawBody, signature) {
	if (!hookSecret || !signature) return false;
	return safeEqual(await hmacHex(hookSecret, rawBody), signature);
}

// ---- OAuth (Deedo is a Razorpay Technology Partner) ----

export const redirectUri = (env) => `${env.BASE_URL}/dash/razorpay/callback`;

export function authorizeUrl(env, state) {
	const q = new URLSearchParams({ client_id: env.RZP_CLIENT_ID, response_type: "code", redirect_uri: redirectUri(env), scope: "read_write", state });
	return `${AUTH}/authorize?${q}`;
}

async function token(env, body) {
	const res = await fetch(`${AUTH}/token`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ client_id: env.RZP_CLIENT_ID, client_secret: env.RZP_CLIENT_SECRET, ...body }),
	});
	const out = await res.json().catch(() => ({}));
	if (!res.ok || !out.access_token) throw new Error(out?.error?.description || out?.error_description || `razorpay token failed (${res.status})`);
	return out;
}

// Returns { access_token, refresh_token, public_token, expires_in, razorpay_account_id }.
export const exchangeCode = (env, code) => token(env, { grant_type: "authorization_code", redirect_uri: redirectUri(env), code, mode: env.RZP_MODE || "live" });
export const refreshToken = (env, refresh) => token(env, { grant_type: "refresh_token", refresh_token: refresh });

export async function revokeToken(env, tok, hint) {
	const res = await fetch(`${AUTH}/revoke`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ client_id: env.RZP_CLIENT_ID, client_secret: env.RZP_CLIENT_SECRET, token_type_hint: hint, token: tok }),
	});
	if (!res.ok) throw new Error(`razorpay revoke failed (${res.status})`);
}
