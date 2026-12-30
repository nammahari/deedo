import { test } from "node:test";
import assert from "node:assert/strict";
import { ANY, priceOf, problemWith, readForm, settle, unusedSlug } from "../src/pages.js";
import { nextMonth } from "../src/monthly.js";
import { receiptParts } from "../src/rx.js";

const growth = { plan: "growth" }, free = { plan: "free" };
const gifts = [
	{ id: 1, slug: "feed-a-cow", name: "Feed a cow", amount: 500000, often: "both" },
	{ id: 2, slug: "adopt", name: "Adopt a cow", amount: 1000000, often: "monthly" },
	{ id: 3, slug: "medicine", name: "Medicine", amount: 250000, often: "once" },
];
const cows = { status: "live", give: "gifts", gifts, other: 1, many: 1, often: "once", goal: 0, at_goal: "stop", closes: "", raised: 0, amounts: "" };
const lab = { status: "live", give: "amounts", gifts: [], other: 1, many: 1, often: "both", amounts: "500,1000", goal: 8500000, at_goal: "stop", closes: "2027-01-17", raised: 5750000 };
const pick = (q = {}, rest = {}) => ({ q: (id) => q[id], ...rest });

test("gifts add up on the server and only count in the chosen mode", () => {
	const p = settle(growth, cows);
	assert.deepEqual(priceOf(p, pick({ 1: "2", 3: "1", 2: "1" })), { amount: 1250000, monthly: false, detail: "Feed a cow × 2, Medicine" });
	assert.deepEqual(priceOf(p, pick({ 1: "1", 3: "5" }, { often: "monthly" })), { amount: 500000, monthly: true, detail: "Feed a cow" });
	assert.equal(priceOf(p, pick({}, { any: "1,500" })).amount, 150000);
	assert.ok(priceOf(p, pick()).err);
	assert.ok(priceOf(p, pick({ 1: "-3" })).err);
});

test("a single gift's page takes that gift only", () => {
	const p = settle(growth, cows);
	assert.deepEqual(priceOf(p, pick({ 1: "1", 3: "9" }, { any: "99" }), "feed-a-cow"), { amount: 500000, monthly: false, detail: "Feed a cow" });
	assert.equal(priceOf(p, pick({ 2: "1" }), "adopt").monthly, true);
	assert.equal(priceOf(p, pick({ 1: "1" }, { any: "250" }), ANY).amount, 25000);
	assert.equal(priceOf({ ...p, many: 0 }, pick({ 1: "7" }), "feed-a-cow").amount, 500000);
});

test("monthly giving needs Growth, and never runs on a page that stops at its goal", () => {
	assert.equal(settle(free, cows).modes, "once");
	assert.equal(priceOf(settle(free, cows), pick({ 1: "1" }, { often: "monthly" })).monthly, false);
	assert.equal(settle(growth, cows).modes, "both");
	assert.equal(settle(growth, lab).modes, "once");
	assert.equal(settle(growth, { ...lab, at_goal: "keep" }).modes, "both");
	assert.equal(settle(growth, { ...cows, other: 0, gifts: [gifts[1]] }).modes, "monthly");
});

test("no one can give more than what is left, and the rest can be given exactly", () => {
	const p = settle(growth, lab, "2026-12-30");
	assert.equal(p.left, 2750000);
	assert.equal(priceOf(p, pick({}, { preset: "27500" })).amount, 2750000);
	assert.match(priceOf(p, pick({}, { preset: "other", amount: "27501" })).err, /27,500/);
	assert.equal(priceOf(settle(growth, { ...lab, at_goal: "keep" }), pick({}, { preset: "other", amount: "90000" })).amount, 9000000);
	assert.ok(priceOf({ ...p, other: 0 }, pick({}, { preset: "other", amount: "1" })).err);
	assert.ok(priceOf({ ...p, other: 0 }, pick({}, { preset: "7" })).err);
});

test("a page closes by hand, at its goal, or after its last day", () => {
	assert.equal(settle(free, lab, "2027-01-17").state, "live");
	assert.equal(settle(free, lab, "2027-01-18").state, "ended");
	assert.equal(settle(free, { ...lab, raised: 8500000 }, "2027-01-01").state, "reached");
	assert.equal(settle(free, { ...lab, raised: 9000000, at_goal: "keep" }, "2027-01-01").state, "live");
	assert.equal(settle(free, { ...lab, status: "closed" }).state, "closed");
});

test("the editor form reads rows in order and ignores ids that aren't the page's", () => {
	const f = new FormData();
	for (const [k, v] of [["title", "Cows"], ["give", "gifts"], ["any", "1"], ["gift_id", "1"], ["gift_name", "Feed a cow"], ["gift_note", ""], ["gift_amount", "5,000"], ["gift_often", "both"],
		["gift_id", "99"], ["gift_name", "New one"], ["gift_note", "x"], ["gift_amount", ""], ["gift_often", "junk"], ["gift_id", ""], ["gift_name", ""], ["gift_note", ""], ["gift_amount", ""], ["gift_often", "once"]]) f.append(k, v);
	const p = readForm(f, { id: 5, status: "live", gifts: [gifts[0]] });
	assert.deepEqual(p.gifts.map((g) => [g.id, g.slug, g.amount, g.often]), [[1, "feed-a-cow", 500000, "both"], [0, "", 0, "once"]]);
	assert.match(problemWith(p), /New one/);
	assert.equal(problemWith({ ...p, gifts: [p.gifts[0]] }), "");
	assert.ok(problemWith({ ...p, gifts: [], other: 0 }));
	assert.ok(problemWith({ ...p, gifts: [p.gifts[0]], show_goal: true, goal: 0 }));
});

test("links are unique and never clash", () => {
	const used = new Set([ANY]);
	assert.equal(unusedSlug("Feed a cow", used, "gift"), "feed-a-cow");
	assert.equal(unusedSlug("Feed a cow!", used, "gift"), "feed-a-cow-2");
	assert.equal(unusedSlug("பசு", used, "gift"), "gift");
	assert.equal(unusedSlug("Any amount", used, "gift"), "any-amount-2");
});

test("next month keeps to real dates", () => {
	assert.equal(nextMonth("2026-12-30"), "2027-01-30");
	assert.equal(nextMonth("2027-01-31"), "2027-02-28");
	assert.equal(nextMonth("2028-01-31 10:00:00"), "2028-02-29");
});

test("receipts say what the gift was for, escaped", () => {
	const d = { id: 1, receipt_token: "t", receipt_no: "A/1", amount: 100, mode: "electronic", type: "others", donor_name: "P", paid_at: "2026-12-30", purpose: "Look <b>after", purpose_detail: "Feed a cow × 2" };
	const org = { name: "X", plan: "free", address: "" };
	assert.match(receiptParts({ BASE_URL: "" }, org, d).facts, /Look &lt;b&gt;after<\/b><p>Feed a cow × 2/);
	assert.doesNotMatch(receiptParts({ BASE_URL: "" }, org, { ...d, purpose: "" }).facts, /class="sec"/);
});
