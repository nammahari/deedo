// A minimal single-page PDF writer: text in the standard Helvetica fonts, lines,
// filled rectangles with rounded corners and circles. Enough for a receipt, and it
// keeps the Worker free of a PDF library.

// Approximate average glyph width of Helvetica as a fraction of font size,
// used for word wrapping. Slightly generous so lines never overflow.
const AVG = { F1: 0.53, F2: 0.58 };
// Exact Helvetica widths for figures, so right-aligned amounts line up.
const GLYPH = { ",": 0.278, ".": 0.278, " ": 0.278, "-": 0.333, "/": 0.278 };
for (const d of "0123456789") GLYPH[d] = 0.556;

export class Page {
	constructor(width = 595, height = 842) {
		this.w = width;
		this.h = height;
		this.ops = [];
	}

	// Draws one line of text. x, y are from the bottom-left corner, as in PDF.
	text(s, x, y, { size = 10, bold = false, color = [0.1, 0.1, 0.1] } = {}) {
		this.ops.push(`BT ${rgb(color)} rg /${bold ? "F2" : "F1"} ${size} Tf ${n(x)} ${n(y)} Td (${escape(s)}) Tj ET`);
	}

	line(x1, y1, x2, y2, { width = 0.5, color = [0.6, 0.6, 0.6] } = {}) {
		this.ops.push(`${rgb(color)} RG ${n(width)} w ${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`);
	}

	// A filled rectangle, optionally with rounded corners. x, y is the bottom-left corner.
	rect(x, y, w, h, { r = 0, color = [0, 0, 0] } = {}) {
		if (!r) return this.ops.push(`${rgb(color)} rg ${n(x)} ${n(y)} ${n(w)} ${n(h)} re f`);
		const k = r * 0.5523;
		this.ops.push(`${rgb(color)} rg ${n(x + r)} ${n(y)} m ${n(x + w - r)} ${n(y)} l ` +
			`${n(x + w - r + k)} ${n(y)} ${n(x + w)} ${n(y + r - k)} ${n(x + w)} ${n(y + r)} c ${n(x + w)} ${n(y + h - r)} l ` +
			`${n(x + w)} ${n(y + h - r + k)} ${n(x + w - r + k)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)} c ${n(x + r)} ${n(y + h)} l ` +
			`${n(x + r - k)} ${n(y + h)} ${n(x)} ${n(y + h - r + k)} ${n(x)} ${n(y + h - r)} c ${n(x)} ${n(y + r)} l ` +
			`${n(x)} ${n(y + r - k)} ${n(x + r - k)} ${n(y)} ${n(x + r)} ${n(y)} c f`);
	}

	circle(cx, cy, r, { color = [0, 0, 0] } = {}) {
		this.rect(cx - r, cy - r, 2 * r, 2 * r, { r, color });
	}

	// Rough text width, for right-aligning.
	width(s, { size = 10, bold = false } = {}) {
		let w = 0;
		for (const ch of String(s)) w += GLYPH[ch] ?? AVG[bold ? "F2" : "F1"];
		return w * size;
	}

	// Splits text into lines that fit maxWidth at the given size.
	wrap(s, maxWidth, { size = 10, bold = false } = {}) {
		const perChar = size * AVG[bold ? "F2" : "F1"];
		const max = Math.max(1, Math.floor(maxWidth / perChar));
		const out = [];
		let line = "";
		for (const word of String(s).split(/\s+/)) {
			const next = line ? `${line} ${word}` : word;
			if (next.length > max && line) {
				out.push(line);
				line = word;
			} else {
				line = next;
			}
		}
		if (line) out.push(line);
		return out.length ? out : [""];
	}

	// Serialises the page into a complete PDF file.
	bytes() {
		const content = this.ops.join("\n");
		const objs = [
			"<< /Type /Catalog /Pages 2 0 R >>",
			"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
			`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.w} ${this.h}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
			"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
			"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
			`<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
		];

		let out = "%PDF-1.4\n";
		const offsets = [];
		objs.forEach((o, i) => {
			offsets.push(out.length);
			out += `${i + 1} 0 obj\n${o}\nendobj\n`;
		});
		const xref = out.length;
		out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
		out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
		out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

		// Content is ASCII only (see ascii() in receipt.js), so length == bytes.
		return new TextEncoder().encode(out);
	}
}

const n = (v) => Number(v.toFixed(2));
const rgb = (c) => c.map(n).join(" ");
const escape = (s) => String(s).replace(/[\\()]/g, (c) => `\\${c}`);
