import { test } from "node:test";
import assert from "node:assert/strict";
import { activePlan, guessState, invoicePdf, quote } from "../src/billing.js";

const free = { plan: "free", plan_until: "", address: "12 Temple Street, Madurai 625001" };

test("new Pro in Tamil Nadu splits GST", () => {
	const q = quote(free, "pro", "Tamil Nadu", null, "2026-12-28");
	assert.deepEqual([q.from, q.to, q.base, q.taxable, q.cgst, q.sgst, q.igst, q.total], ["2026-12-28", "2027-12-27", 599900, 599900, 54000, 54000, 0, 707900]);
});

test("outside Tamil Nadu is IGST", () => {
	const q = quote(free, "growth", "Karnataka", null, "2026-12-28");
	assert.equal(q.igst, 432000);
	assert.equal(q.total, 2832000);
});

test("upgrade the same day credits all of Pro", () => {
	const org = { plan: "pro", plan_until: "2027-12-27" };
	const last = { plan: "pro", period_from: "2026-12-28", period_to: "2027-12-27", taxable: 599900 };
	const q = quote(org, "growth", "Tamil Nadu", last, "2026-12-28");
	assert.equal(q.credit, 599900);
	assert.equal(q.taxable, 1800100);
	assert.equal(q.cgst + q.sgst, 324000);
	assert.equal(q.total, 2124100);
});

test("renewal starts the day after the plan ends", () => {
	const q = quote({ plan: "pro", plan_until: "2027-12-27" }, "pro", "Tamil Nadu", null, "2027-12-10");
	assert.deepEqual([q.from, q.to, q.credit], ["2027-12-28", "2028-12-27", 0]);
});

test("can't move down while a plan runs, can after it lapses", () => {
	const org = { plan: "growth", plan_until: "2027-06-30" };
	assert.ok(quote(org, "pro", "Tamil Nadu", null, "2027-01-01").err);
	assert.equal(activePlan(org, "2027-07-01"), "free");
	assert.ok(!quote(org, "pro", "Tamil Nadu", null, "2027-07-01").err);
});

test("leap day plans end a year later", () => {
	assert.equal(quote(free, "pro", "Kerala", null, "2028-02-29").to, "2029-02-28");
});

test("state guess from address and pincode", () => {
	assert.equal(guessState(free), "Tamil Nadu");
	assert.equal(guessState({ address: "MG Road, Bengaluru, Karnataka 560001" }), "Karnataka");
	assert.equal(guessState({ address: "Puducherry 605001" }), "Puducherry");
});

test("invoice PDF renders", () => {
	const b = invoicePdf({ no: "MTPL/DD/2026-27/0001", plan: "pro", period_from: "2026-12-28", period_to: "2027-12-27", base: 599900, credit: 0, taxable: 599900, cgst: 54000, sgst: 54000, igst: 0, total: 707900, bill_name: "Arunodaya Children's Trust", bill_address: "12 Temple Street, Madurai 625001", bill_state: "Tamil Nadu", gstin: "", paid_at: "2026-12-28 10:00:00", rzp_payment_id: "pay_X" });
	assert.equal(new TextDecoder().decode(b.slice(0, 5)), "%PDF-");
});
