// AI impact reports: Claude writes the report as Markdown, which we render to
// HTML ourselves so nothing the model returns is ever injected as raw HTML.
import { esc, rupees } from "./lib.js";

const MAX_DATA = 100000; // characters of uploaded programme data sent to the model

const SYSTEM = `You write impact reports for Indian NGOs, for CSR partners and donors.
Use only the facts and numbers given to you. Never invent figures, names, quotes or outcomes.
If something a funder would expect is missing, leave it out rather than guess.
Write in plain, warm, professional language. Use the requested language.
Output Markdown only, using: # and ## headings, short paragraphs, "- " bullet lists,
**bold**, and simple pipe tables. No HTML, no images, no links.
Structure: a title; a 2-3 sentence summary with the headline numbers; "Highlights";
"Programme activities"; "Funds received" (from the donation figures given);
"Stories from the field" only if the notes contain real stories; "Next steps" only if given.`;

export async function generateReport(env, org, { title, from, to, language, notes, data }, donations) {
	if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");

	const prompt = [
		`Organisation: ${org.name}`,
		org.about ? `About: ${org.about}` : "",
		`Report title: ${title}`,
		`Period: ${from} to ${to}`,
		`Language: ${language === "ta" ? "Tamil" : "English"}`,
		"",
		"Donations received in this period:",
		`- Total: Rs. ${rupees(donations.total)} from ${donations.count} donations by ${donations.donors} donors`,
		...donations.byType.map((t) => `- ${t.type}: Rs. ${rupees(t.total)}`),
		"",
		"Programme notes from the NGO:",
		notes || "(none)",
		"",
		"Programme data (CSV or text exported by the NGO):",
		data ? data.slice(0, MAX_DATA) : "(none)",
	].filter((l) => l !== "").join("\n");

	const res = await fetch("https://api.anthropic.com/v1/messages", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"x-api-key": env.ANTHROPIC_API_KEY,
			"anthropic-version": "2023-06-01",
		},
		body: JSON.stringify({
			model: env.CLAUDE_MODEL,
			max_tokens: 4000,
			system: SYSTEM,
			messages: [{ role: "user", content: prompt }],
		}),
	});

	const body = await res.json().catch(() => ({}));
	if (!res.ok) {
		throw new Error(`claude request failed (${res.status}): ${body?.error?.message || "unknown error"}`);
	}
	const text = (body.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n").trim();
	if (!text) throw new Error("claude returned an empty report");
	return text;
}

// Minimal Markdown renderer for the subset the prompt allows. Everything is
// escaped first; only our own tags are added.
export function markdown(md) {
	const lines = String(md).replace(/\r/g, "").split("\n");
	const out = [];
	let para = [], list = [], table = [];

	const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
	const flushPara = () => { if (para.length) out.push(`<p>${inline(para.join(" "))}</p>`); para = []; };
	const flushList = () => { if (list.length) out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join("")}</ul>`); list = []; };
	const flushTable = () => {
		if (!table.length) return;
		const rows = table.filter((r) => !/^\|?\s*:?-{2,}/.test(r)).map((r) =>
			r.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
		const [head, ...rest] = rows;
		out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>`
			+ rest.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")
			+ "</tbody></table>");
		table = [];
	};
	const flush = () => { flushPara(); flushList(); flushTable(); };

	for (const line of lines) {
		const t = line.trim();
		let m;
		if (!t) { flush(); continue; }
		if ((m = /^(#{1,3})\s+(.*)$/.exec(t))) {
			flush();
			const n = m[1].length;
			out.push(`<h${n}>${inline(m[2])}</h${n}>`);
		} else if ((m = /^[-*]\s+(.*)$/.exec(t))) {
			flushPara(); flushTable();
			list.push(m[1]);
		} else if (t.startsWith("|")) {
			flushPara(); flushList();
			table.push(t);
		} else {
			flushList(); flushTable();
			para.push(t);
		}
	}
	flush();
	return out.join("\n");
}
