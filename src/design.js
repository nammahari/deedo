// Growth: the organisation's own donation form and receipt. Each design is kept as
// blocks (for the drag and drop editor) and as an HTML template (what's rendered).
// Templates use {{ placeholders }} for the parts Deedo fills in; the required ones
// can't be removed, and nothing in a template can run code.
import { istNow, json } from "./lib.js";
import { cleanTemplate, missingParts } from "./rx.js";

export const KINDS = {
	receipt: { required: ["hero", "facts", "tax_details"], names: { hero: "the amount", facts: "the facts row", tax_details: "the tax details" } },
	form: { required: ["amounts", "donor_fields", "give_button"], names: { amounts: "the amounts", donor_fields: "the donor's details", give_button: "the Give button" } },
};

export async function getDesign(env, org, kind) {
	return env.DB.prepare("SELECT * FROM designs WHERE org_id = ? AND kind = ?").bind(org.id, kind).first();
}

export function missing(kind, html) {
	if (kind === "receipt") return missingParts(html).map((k) => KINDS.receipt.names[k]);
	return KINDS[kind].required.filter((k) => !new RegExp(`{{\\s*${k}\\s*}}`).test(html)).map((k) => KINDS[kind].names[k]);
}

// Saves blocks and HTML from the editor. An empty HTML puts the standard design back.
export async function saveDesign(req, env, org, kind, actor) {
	let b;
	try {
		b = await req.json();
	} catch {
		return json({ error: "Send the design as JSON." }, 400);
	}
	const html = cleanTemplate(b.html || "");
	if (html) {
		const gone = missing(kind, html);
		if (gone.length) return json({ error: `Put back ${gone.join(" and ")}. They have to be on the ${kind}.` }, 400);
	}
	const blocks = JSON.stringify(Array.isArray(b.blocks) ? b.blocks : []).slice(0, 60000);
	if (!html) {
		await env.DB.prepare("DELETE FROM designs WHERE org_id = ? AND kind = ?").bind(org.id, kind).run();
		return json({ ok: true, reset: true });
	}
	await env.DB.prepare(
		`INSERT INTO designs (org_id, kind, blocks, html, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
		 ON CONFLICT (org_id, kind) DO UPDATE SET blocks = excluded.blocks, html = excluded.html, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
	).bind(org.id, kind, blocks, html, actor, istNow()).run();
	return json({ ok: true, at: istNow() });
}

const SYSTEM = {
	receipt: `You design donation receipts for an Indian non-profit, as JSON blocks for a visual editor.
Return only JSON: {"blocks":[...],"summary":"one short sentence saying what you changed"}.
Block types and their props:
- header {} - logo, name, address and receipt number
- hero {bg, color} - REQUIRED, the amount in large type
- facts {} - REQUIRED, date, payment method, reference, donation type
- parties {} - donor and organisation details
- tax_details {} - REQUIRED, tax deduction details
- text {text, size (12-40), weight (400|600|800), align (left|center|right), color, bg}
- note {text} - the thank-you message; may use {{ donor.first_name }}
- image {src, height} - only use "{{ org.logo }}" as src unless the user gives a URL
- signature {} and seal {} - the organisation's uploaded images
- divider {color}
- spacer {height}
- issued_by {}
- check_code {} - the QR code to verify the receipt
Keep header, hero, facts, tax_details, issued_by and check_code. Colours are #rrggbb.
Plain, warm, specific words. No gradients, no emoji, no exclamation marks.`,
	form: `You design donation forms for an Indian non-profit, as JSON blocks for a visual editor.
Return only JSON: {"blocks":[...],"summary":"one short sentence saying what you changed"}.
Block types and their props:
- heading {text, size (20-48), align, color}
- text {text, size (13-20), align, color}
- photo {src, height} - use "" for a placeholder the organisation fills in
- goal {target (rupees), label} - progress towards a yearly goal
- amounts {} - REQUIRED, the amount buttons
- monthly {} - once or monthly switch
- impact {text} - e.g. "Rs. 500 plants one tree"
- quote {text, by}
- divider {color}
- spacer {height}
- donor_fields {} - REQUIRED, name, email, PAN
- give_button {bg, color} - REQUIRED
Colours are #rrggbb. Plain, warm, specific words. Never invent numbers or quotes the user didn't give;
use a clear placeholder like "Add a donor's words here" instead. No gradients, no emoji.`,
};

// Asks Claude for a new set of blocks from the current ones and the request.
export async function aiDesign(req, env, org, kind) {
	if (!env.ANTHROPIC_API_KEY) return json({ error: "AI isn't switched on yet. Add ANTHROPIC_API_KEY to Deedo." }, 503);
	let b;
	try {
		b = await req.json();
	} catch {
		return json({ error: "Send the request as JSON." }, 400);
	}
	const ask = String(b.prompt || "").trim().slice(0, 1000);
	if (!ask) return json({ error: "Say what you'd like to change." }, 400);

	const res = await fetch("https://api.anthropic.com/v1/messages", {
		method: "POST",
		headers: { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
		body: JSON.stringify({
			model: env.CLAUDE_MODEL,
			max_tokens: 3000,
			system: SYSTEM[kind],
			messages: [{ role: "user", content: `Organisation: ${org.name}${org.about ? `. ${org.about}` : ""}\nBrand colour: ${org.brand_color || "none set"}\n\nCurrent blocks:\n${JSON.stringify(b.blocks || []).slice(0, 20000)}\n\nRequest: ${ask}` }],
		}),
	});
	const out = await res.json().catch(() => ({}));
	if (!res.ok) return json({ error: `AI couldn't do that just now (${out?.error?.message || res.status}).` }, 502);
	const text = (out.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
	const m = text.match(/\{[\s\S]*\}/);
	let parsed;
	try {
		parsed = JSON.parse(m ? m[0] : "");
	} catch {
		return json({ error: "AI's answer wasn't a design. Try saying it another way." }, 502);
	}
	if (!Array.isArray(parsed.blocks)) return json({ error: "AI's answer wasn't a design. Try saying it another way." }, 502);
	return json({ blocks: parsed.blocks.slice(0, 40), summary: String(parsed.summary || "").slice(0, 200) });
}
