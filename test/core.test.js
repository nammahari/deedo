import { test } from "node:test";
import assert from "node:assert/strict";
import { codeHash, esc, finYear, html, istNow, newCode, toPaise, toSlug } from "../src/lib.js";
import { encode } from "../src/qr.js";
import { CASH_80G_LIMIT, inWords, isEligible } from "../src/receipt.js";
import { markdown } from "../src/report.js";

test("financial year turns over at IST midnight on 1 April", () => {
	assert.equal(finYear("2027-03-31 23:59:59"), "2026-27");
	assert.equal(finYear("2027-04-01 00:00:00"), "2027-28");
	assert.equal(finYear("2026-12-09"), "2026-27");
	// 31 Mar 19:00 UTC is already 1 Apr 00:30 in India.
	assert.equal(istNow(Date.UTC(2027, 2, 31, 19, 0)), "2027-04-01 00:30:00");
	assert.equal(finYear(istNow(Date.UTC(2027, 2, 31, 19, 0))), "2027-28");
});

test("amounts parse to paise and reject junk", () => {
	assert.equal(toPaise("2,500"), 250000);
	assert.equal(toPaise("1500.50"), 150050);
	assert.equal(toPaise("0"), 0);
	assert.equal(toPaise("-5"), 0);
	assert.equal(toPaise("abc"), 0);
	assert.equal(toPaise(""), 0);
});

test("80G: cash above Rs 2,000 and in-kind donations are not eligible", () => {
	assert.equal(isEligible("cash", CASH_80G_LIMIT), true);
	assert.equal(isEligible("cash", CASH_80G_LIMIT + 1), false);
	assert.equal(isEligible("kind", 100), false);
	assert.equal(isEligible("electronic", 5000000), true);
	assert.equal(isEligible("cheque", 5000000), true);
});

test("amount in words uses the Indian system", () => {
	assert.equal(inWords(0), "Zero");
	assert.equal(inWords(2500), "Two Thousand Five Hundred");
	assert.equal(inWords(150000), "One Lakh Fifty Thousand");
	assert.equal(inWords(12000000), "One Crore Twenty Lakh");
});

test("html escapes values", () => {
	assert.equal(esc(`<a href="x">'&`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
	assert.equal(String(html`<p>${"<b>"}</p>`), "<p>&lt;b&gt;</p>");
});

test("report markdown never passes HTML through", () => {
	const out = markdown("# Title\n\n<script>alert(1)</script>\n\n**bold** [x](javascript:alert(1))");
	assert.ok(!out.includes("<script>"));
	assert.ok(out.includes("&lt;script&gt;"));
	assert.ok(!out.includes("<a"), "links are never rendered");
	assert.ok(out.includes("<strong>bold</strong>"));
});

test("toSlug makes page links from organisation names", () => {
	assert.equal(toSlug("Sample Foundation"), "sample-foundation");
	assert.equal(toSlug("  Anbu & Co. Trust!! "), "anbu-co-trust");
	assert.equal(toSlug("ஆ Trust"), "trust");
});

test("sign-in codes are six digits and hashed per email", async () => {
	for (let i = 0; i < 50; i++) assert.match(newCode(), /^\d{6}$/);
	const k = "0123456789abcdef0123456789abcdef";
	assert.equal(await codeHash(k, "a@b.org", "123456"), await codeHash(k, "a@b.org", "123456"));
	assert.notEqual(await codeHash(k, "a@b.org", "123456"), await codeHash(k, "c@b.org", "123456"));
});

test("qr codes have the right size and fixed patterns", () => {
	const short = encode(new TextEncoder().encode("https://deedo.mahathaan.com/d/sample"));
	assert.equal(short.length % 4, 1); // 4v+17
	const long = encode(new TextEncoder().encode("https://deedo.mahathaan.com/d/" + "a".repeat(150)));
	assert.ok(long.length > short.length);
	for (const m of [short, long]) {
		const n = m.length;
		// Finder pattern corners and the always-dark module.
		assert.ok(m[0][0] && m[0][n - 1] && m[n - 1][0] && !m[1][1] && m[2][2]);
		assert.ok(m[n - 8][8]);
	}
	assert.throws(() => encode(new Uint8Array(300)));
});

import { cleanTemplate, fill, missingParts } from "../src/rx.js";
import { renderReceipt } from "../src/receipt.js";
import { unzip } from "../src/zip.js";
import { missing } from "../src/design.js";

test("custom templates lose scripts and handlers, and must keep the required parts", () => {
	const t = cleanTemplate('<p onclick="x()">Hi</p><script>alert(1)</script><a href="javascript:x">y</a><iframe src=x></iframe>{{ hero }}');
	assert.equal(/script|onclick|iframe|javascript:/i.test(t), false);
	assert.deepEqual(missingParts("{{ hero }}{{ facts }}"), ["tax_details"]);
	assert.deepEqual(missing("form", "{{ amounts }}{{donor_fields}}"), ["the Give button"]);
	assert.equal(fill("Dear {{ donor.first_name }}, {{ nope }}", { "donor.first_name": "Priya" }), "Dear Priya, ");
});

test("built-in receipt PDF renders for paid and refunded donations", () => {
	const org = { name: "Green Roots Trust", address: "Chennai", pan: "AAATG1234F", urn_80g: "AAATG1234FF20221", urn_80g_from: "2022-04-01", urn_80g_to: "2027-03-31", plan: "free" };
	const d = { receipt_no: "GRT/2026-27/0001", amount: 250050, mode: "electronic", type: "others", donor_name: "Priya Raman", donor_address: "Besant Nagar", id_type: "aadhaar", id_number: "123412341234", eligible_80g: 1, paid_at: "2026-12-08 10:00:00", status: "paid" };
	const pdf = new TextDecoder().decode(renderReceipt(org, d, "https://deedo.mahathaan.com/r/1/abc"));
	assert.ok(pdf.startsWith("%PDF-1.4") && pdf.trimEnd().endsWith("%%EOF"));
	assert.ok(pdf.includes("XXXX XXXX 1234") && !pdf.includes("123412341234"));
	assert.ok(pdf.includes("section 133"));
	const refunded = new TextDecoder().decode(renderReceipt(org, { ...d, status: "refunded", refunded_at: "2026-12-10 09:00:00" }));
	assert.ok(refunded.includes("This receipt is cancelled"));
});

test("unzip reads stored entries", async () => {
	const name = new TextEncoder().encode("ABCDE1234F.pdf"), data = new TextEncoder().encode("%PDF-1.4 test");
	const u16 = (n) => [n & 255, n >> 8], u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24];
	const local = [...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...name, ...data];
	const central = [...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...name];
	const end = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(1), ...u16(1), ...u32(central.length), ...u32(local.length), ...u16(0)];
	const files = await unzip(new Uint8Array([...local, ...central, ...end]));
	assert.equal(files.length, 1);
	assert.equal(files[0].name, "ABCDE1234F.pdf");
	assert.equal(new TextDecoder().decode(files[0].data), "%PDF-1.4 test");
});

import { encrypt } from "../src/lib.js";
import { authorizeUrl, credsOf, payReady } from "../src/razorpay.js";
import { finishConnect } from "../src/connect.js";

test("razorpay: OAuth wins over keys, a revoked connection falls back to keys", async () => {
	const env = { SECRET_KEY: "k".repeat(32), RZP_CLIENT_SECRET: "client-secret" };
	const keys = { rzp_key_id: "rzp_live_abc", rzp_secret: await encrypt(env.SECRET_KEY, "keysecret") };
	const oauth = { rzp_access: await encrypt(env.SECRET_KEY, "tok"), rzp_public_token: "rzp_live_oauth_pub", rzp_revoked_at: "" };

	assert.equal(payReady({}), false);
	assert.equal(await credsOf(env, {}), null);
	const k = await credsOf(env, keys);
	assert.deepEqual(k, { auth: "Basic " + btoa("rzp_live_abc:keysecret"), key: "rzp_live_abc", sig: "keysecret" });
	const o = await credsOf(env, { ...keys, ...oauth });
	assert.deepEqual(o, { auth: "Bearer tok", key: "rzp_live_oauth_pub", sig: "client-secret" });
	assert.equal(payReady({ ...oauth, rzp_revoked_at: "2027-01-02 10:00:00" }), false);
	assert.equal((await credsOf(env, { ...keys, ...oauth, rzp_revoked_at: "x" })).key, "rzp_live_abc");
});

test("razorpay: authorize link and callback refuse a mismatched state", async () => {
	const env = { BASE_URL: "https://deedo.example", RZP_CLIENT_ID: "cid" };
	const u = new URL(authorizeUrl(env, "s1.settings"));
	assert.equal(u.origin + u.pathname, "https://auth.razorpay.com/authorize");
	assert.equal(u.searchParams.get("redirect_uri"), "https://deedo.example/dash/razorpay/callback");
	assert.equal(u.searchParams.get("scope"), "read_write");

	const org = { id: 1, slug: "x" };
	const go = (q, cookie) => finishConnect(env, org, "a@b.c", new URL(`https://deedo.example/dash/razorpay/callback?${q}`), cookie);
	assert.equal((await go("error=access_denied&state=s1.settings", "s1.settings")).headers.get("location"), "/dash/settings/payments?rzp=denied");
	assert.equal((await go("code=c&state=s1.settings", "other.settings")).headers.get("location"), "/dash/settings/payments?rzp=expired");
	assert.equal((await go("code=c&state=s1.setup", "")).headers.get("location"), "/setup/pay?rzp=expired");
});
