// Form 113 (statement of donations; Form 10BD before the Income-tax Act, 2025) as a CSV
// for upload on the income tax portal. Column order follows the old 10BD template.
// Check it, and the section code, against the portal's current Form 113 template before filing.
import { dmy, fyRange } from "./lib.js";

const ID_CODES = { pan: "1", aadhaar: "2", taxid: "3", passport: "4", voter: "5", dl: "6", ration: "7" };
const TYPE_NAMES = { others: "Others", corpus: "Corpus", specific: "Specific grant" };
const MODE_NAMES = {
	electronic: "Electronic modes including account payee cheque/draft",
	cheque: "Electronic modes including account payee cheque/draft",
	cash: "Cash",
	kind: "Kind",
};

const HEADER = [
	"Sr. No.", "Pre Acknowledgement Number", "ID Code", "Unique Identification Number",
	"Section Code", "Unique Registration Number (URN)", "Date of Issuance of Unique Registration Number",
	"Name of donor", "Address of donor", "Donation Type", "Mode of receipt", "Amount of donation (Indian rupees)",
];

// What stops one eligible donation from going into Form 113, or "" when it's ready.
// The check page and the download both use this, so they never disagree.
export function issueOf(d) {
	if (!d.id_number || !d.id_type) return "Needs the donor's PAN or another ID";
	if (d.id_type === "pan" && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(d.id_number.toUpperCase())) return "PAN isn't in the right format";
	if (d.id_type === "aadhaar" && !/^\d{12}$/.test(d.id_number)) return "Aadhaar should be 12 digits";
	if (!String(d.donor_address).trim()) return "Needs the donor's address";
	if (!String(d.donor_name).trim()) return "Needs the donor's name";
	return "";
}

// Returns { csv, rows, skipped }. Only donations that pass issueOf() go in, grouped
// per donor, donation type and mode as the template asks; skipped counts the rest.
export async function buildForm113(env, org, fy) {
	const r = fyRange(fy);
	if (!r) throw new Error("invalid financial year");

	const { results } = await env.DB.prepare(
		`SELECT donor_name, donor_address, id_type, id_number, type, mode, amount FROM donations
		 WHERE org_id = ? AND status = 'paid' AND eligible_80g = 1 AND paid_at BETWEEN ? AND ?
		 ORDER BY donor_name, id`
	).bind(org.id, r.from, r.to).all();

	const groups = new Map();
	let skipped = 0;
	for (const d of results) {
		if (issueOf(d)) { skipped++; continue; }
		const mode = d.mode === "cheque" ? "electronic" : d.mode;
		const key = [d.id_type, d.id_number.toUpperCase(), d.type, mode].join("|");
		const g = groups.get(key);
		if (g) g.total += d.amount;
		else groups.set(key, { ...d, mode, total: d.amount });
	}

	const urnDate = org.urn_80g_from || org.urn_80g_date;
	const lines = [HEADER.map(cell).join(",")];
	[...groups.values()].forEach((d, i) => {
		lines.push([
			i + 1, "", ID_CODES[d.id_type] || "", d.id_number.toUpperCase(),
			"Section 80G", org.urn_80g, dmy(urnDate),
			d.donor_name, d.donor_address, TYPE_NAMES[d.type] || "Others",
			MODE_NAMES[d.mode] || "Others", Math.round(d.total / 100),
		].map(cell).join(","));
	});

	return { csv: lines.join("\r\n") + "\r\n", rows: groups.size, skipped };
}

export function cell(v) {
	const s = String(v ?? "").replace(/\s*\n\s*/g, ", ");
	return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Checks each eligible donation against the template's rules before download, so a
// rejected upload on the portal doesn't cost a day. Returns counts and the problems.
export async function checkForm113(env, org, fy) {
	const r = fyRange(fy);
	const { results } = await env.DB.prepare(
		`SELECT id, donor_name, donor_address, id_type, id_number, status, eligible_80g, amount FROM donations
		 WHERE org_id = ? AND status IN ('paid', 'refunded') AND paid_at BETWEEN ? AND ?`
	).bind(org.id, r.from, r.to).all();

	const problems = [];
	let ready = 0, refunded = 0, notEligible = 0;
	for (const d of results) {
		if (d.status === "refunded") { refunded++; continue; }
		if (!d.eligible_80g) { notEligible++; continue; }
		const issue = issueOf(d);
		if (issue) problems.push({ id: d.id, name: d.donor_name, issue });
		else ready++;
	}
	const orgIssues = [];
	if (!org.urn_80g) orgIssues.push({ text: "Add your 80G approval number.", href: "/dash/settings/compliance" });
	if (!org.urn_80g_date && !org.urn_80g_from) orgIssues.push({ text: "Add the date of your 80G approval.", href: "/dash/settings/compliance" });
	if (!String(org.address || "").trim()) orgIssues.push({ text: "Add your registered address. Receipts print it.", href: "/dash/settings/organisation" });
	return { ready, problems, refunded, notEligible, orgIssues };
}
