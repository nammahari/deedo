// Small shared helpers: HTML escaping, crypto, money, dates.

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function esc(s) {
	return String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
}

// Raw wraps already-safe HTML so html`` doesn't escape it again.
class Raw {
	constructor(s) { this.s = s; }
	toString() { return this.s; }
}
export const raw = (s) => new Raw(s);

// Tagged template that escapes every interpolated value unless it's Raw.
// Arrays are joined, so html`<ul>${items.map(...)}</ul>` works.
export function html(strings, ...vals) {
	let out = strings[0];
	for (let i = 0; i < vals.length; i++) {
		out += render(vals[i]) + strings[i + 1];
	}
	return raw(out);
}

function render(v) {
	if (v instanceof Raw) return v.s;
	if (Array.isArray(v)) return v.map(render).join("");
	if (v === null || v === undefined || v === false) return "";
	return esc(v);
}

export function page(body, status = 200, headers = {}) {
	return new Response(String(body), {
		status,
		headers: { "content-type": "text/html; charset=utf-8", ...headers },
	});
}

export function redirect(to, headers = {}) {
	return new Response(null, { status: 303, headers: { location: to, ...headers } });
}

export function json(v, status = 200) {
	return new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
}

// Money is stored in paise.
export function rupees(paise) {
	return (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Parses "1,500.50" into paise. Returns 0 on anything invalid.
export function toPaise(s) {
	const n = Number(String(s ?? "").replace(/,/g, "").trim());
	if (!Number.isFinite(n) || n <= 0) return 0;
	return Math.round(n * 100);
}

// Indian financial year (April to March) for a "YYYY-MM-DD..." date, e.g. "2026-27".
// Reads the text directly so the answer never depends on the machine's time zone.
export function finYear(s) {
	const y = Number(String(s).slice(0, 4)), m = Number(String(s).slice(5, 7));
	const start = m >= 4 ? y : y - 1;
	return `${start}-${String(start + 1).slice(2)}`;
}

export function fyRange(fy) {
	const m = /^(\d{4})-\d{2}$/.exec(fy || "");
	if (!m) return null;
	const y = Number(m[1]);
	return { from: `${y}-04-01`, to: `${y + 1}-03-31 23:59:59` };
}

// Indian Standard Time as "YYYY-MM-DD HH:MM:SS". Receipts, financial years and
// "today" are all IST: a donation at 1 AM on 1 April belongs to the new year.
export function istNow(ms = Date.now()) {
	return new Date(ms + 330 * 60000).toISOString().replace("T", " ").slice(0, 19);
}

export function today() {
	return istNow().slice(0, 10);
}

// Formats an ISO/SQLite timestamp as DD-MM-YYYY.
export function dmy(s) {
	const d = String(s || "").slice(0, 10).split("-");
	return d.length === 3 ? `${d[2]}-${d[1]}-${d[0]}` : "";
}

export function randomToken(bytes = 24) {
	const b = crypto.getRandomValues(new Uint8Array(bytes));
	return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

const enc = new TextEncoder();

export function hex(buf) {
	return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function hmacHex(secret, msg) {
	const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	return hex(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

// Constant-time string comparison for signatures and tokens.
export function safeEqual(a, b) {
	a = String(a);
	b = String(b);
	if (a.length !== b.length) return false;
	let d = 0;
	for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return d === 0;
}

// Sign-in codes: six digits, stored only as an HMAC keyed by SECRET_KEY.
export function newCode() {
	const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
	return String(n).padStart(6, "0");
}

export const codeHash = (secret, email, code) => hmacHex(secret, `${email}:${code}`);

// AES-GCM for secrets at rest (each NGO's Razorpay keys), keyed by env.SECRET_KEY.
async function aesKey(secret) {
	if (!secret || secret.length < 32) throw new Error("SECRET_KEY must be at least 32 characters");
	const digest = await crypto.subtle.digest("SHA-256", enc.encode(secret));
	return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encrypt(secret, plain) {
	if (!plain) return "";
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret), enc.encode(plain));
	return `${hex(iv)}.${hex(ct)}`;
}

export async function decrypt(secret, stored) {
	if (!stored) return "";
	const [iv, ct] = stored.split(".").map((h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16))));
	const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await aesKey(secret), ct);
	return new TextDecoder().decode(pt);
}

export function toBase64(bytes) {
	let s = "";
	for (let i = 0; i < bytes.length; i += 0x8000) {
		s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(s);
}

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
export const toSlug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
export const validSlug = (s) => SLUG_RE.test(s || "");
export const validEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s || "");

export const ID_TYPES = {
	pan: "PAN",
	aadhaar: "Aadhaar",
	passport: "Passport",
	voter: "Voter ID",
	dl: "Driving licence",
	ration: "Ration card",
	taxid: "Tax ID (foreign)",
};

export const MODES = { electronic: "Online / UPI / bank", cheque: "Cheque / DD", cash: "Cash", kind: "In kind" };
export const TYPES = { others: "General", corpus: "Corpus", specific: "Specific grant" };

// Plans. Limits are soft: going over never blocks a receipt, it only asks to upgrade.
export const PLANS = {
	free: { name: "Free", price: 0, receipts: 100, ai: 0 },
	pro: { name: "Pro", price: 5999, receipts: Infinity, ai: 4 },
	growth: { name: "Growth", price: 24000, receipts: Infinity, ai: 12 },
};
export const planOf = (org) => PLANS[org.plan] || PLANS.free;
export const atLeast = (org, plan) => ["free", "pro", "growth"].indexOf(org.plan) >= ["free", "pro", "growth"].indexOf(plan);

// Appends to a donation's history. The table refuses updates and deletes.
export function logEvent(env, org, donationId, kind, detail = "", actor = "") {
	return env.DB.prepare("INSERT INTO events (org_id, donation_id, kind, detail, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)")
		.bind(org.id ?? org, donationId, kind, detail, actor, istNow()).run();
}

// When an 80G approval ends: the last day of the 5th (regular) or 3rd (provisional)
// financial year, counting the one the approval starts in.
export function approvalEnd(from, type) {
	const [y, m] = from.split("-").map(Number);
	const fyStart = m >= 4 ? y : y - 1;
	return `${fyStart + (type === "provisional" ? 3 : 5)}-03-31`;
}
