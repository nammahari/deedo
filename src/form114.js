// Form 114: the certificates the income tax portal issues after Form 113 is filed.
// The organisation uploads the ZIP (or PDFs) from the portal; each certificate is
// matched to a donor by the PAN printed in it, then sent on.
import { inflate, unzip } from "./zip.js";
import { fyRange, istNow, logEvent, randomToken, toBase64 } from "./lib.js";
import { sendMail } from "./mail.js";

const PAN = /\b([A-Z]{5}[0-9]{4}[A-Z])\b/g;
const MAX_FILES = 2000;

// Stores every PDF in the upload and records who it belongs to.
export async function addCertificates(env, org, fy, files) {
	const pdfs = [];
	for (const f of files) {
		const bytes = new Uint8Array(await f.arrayBuffer());
		if (/\.zip$/i.test(f.name)) pdfs.push(...(await unzip(bytes)).filter((x) => /\.pdf$/i.test(x.name)));
		else if (/\.pdf$/i.test(f.name)) pdfs.push({ name: f.name, data: bytes });
	}
	if (!pdfs.length) throw new Error("No PDF certificates found. Upload the ZIP or PDFs downloaded from the portal.");
	if (pdfs.length > MAX_FILES) throw new Error(`That's ${pdfs.length} files. Upload up to ${MAX_FILES} at a time.`);

	const donors = await donorsByPan(env, org, fy);
	let matched = 0;
	for (const p of pdfs) {
		const pans = await pansIn(p.data, p.name);
		const pan = pans.find((x) => donors[x] && x !== org.pan) || "";
		const d = donors[pan] || {};
		const key = `certs/${org.id}/${fy}/${randomToken(12)}.pdf`;
		await env.FILES.put(key, p.data, { httpMetadata: { contentType: "application/pdf" } });
		await env.DB.prepare(
			`INSERT INTO certificates (org_id, fy, file_name, r2_key, pan, donor_name, donor_email, donor_phone, amount)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
		).bind(org.id, fy, p.name, key, pan, d.name || "", d.email || "", d.phone || "", d.total || 0).run();
		if (pan) matched++;
	}
	return { total: pdfs.length, matched };
}

// Sets the donor for a certificate the PAN search couldn't place.
export async function assignCertificate(env, org, fy, certId, pan) {
	const d = (await donorsByPan(env, org, fy))[pan];
	if (!d) return false;
	await env.DB.prepare("UPDATE certificates SET pan = ?, donor_name = ?, donor_email = ?, donor_phone = ?, amount = ? WHERE id = ? AND org_id = ?")
		.bind(pan, d.name, d.email, d.phone, d.total, certId, org.id).run();
	return true;
}

// Emails each matched, unsent certificate. Returns how many went out.
export async function sendCertificates(env, org, fy, actor) {
	const { results } = await env.DB.prepare(
		"SELECT * FROM certificates WHERE org_id = ? AND fy = ? AND pan != '' AND sent_at = '' AND donor_email != ''"
	).bind(org.id, fy).all();
	let sent = 0;
	for (const c of results) {
		const obj = await env.FILES.get(c.r2_key);
		if (!obj) continue;
		let ok;
		try {
			ok = await sendMail(env, {
				to: c.donor_email,
				toName: c.donor_name,
				replyTo: org.email,
				subject: `Your Form 114 donation certificate from ${org.name} for ${fy}`,
				text: [
					`Dear ${String(c.donor_name).split(/\s+/)[0]},`, "",
					`Attached is your Form 114 certificate for your donations to ${org.name} in ${fy}.`,
					"Keep it with your tax records: it is what you use to claim the deduction.", "",
					"With gratitude,", org.name,
				].join("\n"),
				attachments: [{ name: c.file_name, content: toBase64(new Uint8Array(await obj.arrayBuffer())) }],
			});
		} catch (e) {
			console.error(`form 114 email ${c.id} failed:`, e.message);
			continue;
		}
		if (!ok) continue;
		await env.DB.prepare("UPDATE certificates SET sent_at = ? WHERE id = ?").bind(istNow(), c.id).run();
		const last = await env.DB.prepare(
			"SELECT id FROM donations WHERE org_id = ? AND UPPER(id_number) = ? AND status = 'paid' ORDER BY paid_at DESC LIMIT 1"
		).bind(org.id, c.pan).first();
		if (last) await logEvent(env, org, last.id, "form114", `Form 114 for ${fy} emailed to ${c.donor_email}`, actor);
		sent++;
	}
	return sent;
}

// Eligible donors in the year with a PAN, with their totals.
async function donorsByPan(env, org, fy) {
	const r = fyRange(fy);
	const { results } = await env.DB.prepare(
		`SELECT UPPER(id_number) AS pan, MAX(donor_name) AS name, MAX(donor_email) AS email, MAX(donor_phone) AS phone, SUM(amount) AS total
		 FROM donations WHERE org_id = ? AND status = 'paid' AND eligible_80g = 1 AND id_type = 'pan' AND paid_at BETWEEN ? AND ?
		 GROUP BY UPPER(id_number)`
	).bind(org.id, r.from, r.to).all();
	return Object.fromEntries(results.map((x) => [x.pan, x]));
}

// PANs in a PDF: from the file name first, then from its text streams.
// Portal PDFs compress their text with Flate; we inflate each stream and search it.
async function pansIn(bytes, name) {
	const found = new Set(String(name).toUpperCase().match(PAN) || []);
	const s = latin1(bytes);
	for (const m of s.matchAll(/stream\r?\n/g)) {
		const start = m.index + m[0].length, end = s.indexOf("endstream", start);
		if (end < 0) break;
		const head = s.slice(Math.max(0, m.index - 300), m.index);
		let text = s.slice(start, end);
		if (/FlateDecode/.test(head)) {
			try {
				text = latin1(await inflate(bytes.subarray(start, end)));
			} catch {
				continue;
			}
		}
		// Text in content streams sits in (...) or <...> operands; joining them catches split PANs.
		const joined = (text.match(/\((?:\\.|[^\\)])*\)/g) || []).map((t) => t.slice(1, -1).replace(/\\(.)/g, "$1")).join("");
		for (const src of [text, joined]) for (const p of src.toUpperCase().match(PAN) || []) found.add(p);
	}
	return [...found];
}

const latin1 = (b) => {
	let s = "";
	for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
	return s;
};
