// QR codes for donation page links, as SVG. Byte mode, error correction level M,
// versions 1-10 (up to 213 bytes), which covers any Deedo URL.
// Follows the structure of Project Nayuki's QR code generator (MIT).

const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const NUM_BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ECL_M = 0;

export function qrSvg(text, { border = 0 } = {}) {
	const m = encode(new TextEncoder().encode(text));
	const n = m.length, d = [];
	for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) d.push(`M${x + border},${y + border}h1v1h-1z`);
	const s = n + border * 2;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges"><path d="${d.join("")}"/></svg>`;
}

export function encode(bytes) {
	let ver = 1;
	for (; ver <= 10; ver++) if (4 + (ver < 10 ? 8 : 16) + bytes.length * 8 <= dataCodewords(ver) * 8) break;
	if (ver > 10) throw new Error("text too long for a QR code");

	// Bit stream: mode, length, data, terminator, padding.
	const bits = [];
	const put = (v, len) => { for (let i = len - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
	put(4, 4);
	put(bytes.length, ver < 10 ? 8 : 16);
	for (const b of bytes) put(b, 8);
	const cap = dataCodewords(ver) * 8;
	put(0, Math.min(4, cap - bits.length));
	put(0, (8 - (bits.length % 8)) % 8);
	for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
	const data = [];
	for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));

	const size = ver * 4 + 17;
	const mod = Array.from({ length: size }, () => Array(size).fill(false));
	const fn = Array.from({ length: size }, () => Array(size).fill(false));
	const set = (x, y, dark) => { mod[y][x] = dark; fn[y][x] = true; };

	drawFunctions(ver, size, set);
	drawFormat(0, size, set); // reserve; drawn for real after the mask is chosen
	drawCodewords(interleave(ver, data), size, mod, fn);

	let best = 0, bestScore = Infinity;
	for (let k = 0; k < 8; k++) {
		applyMask(k, size, mod, fn);
		drawFormat(k, size, set);
		const p = penalty(size, mod);
		if (p < bestScore) { best = k; bestScore = p; }
		applyMask(k, size, mod, fn); // undo
	}
	applyMask(best, size, mod, fn);
	drawFormat(best, size, set);
	return mod;
}

function rawModules(ver) {
	let r = (16 * ver + 128) * ver + 64;
	if (ver >= 2) {
		const na = Math.floor(ver / 7) + 2;
		r -= (25 * na - 10) * na - 55;
		if (ver >= 7) r -= 36;
	}
	return r;
}

const dataCodewords = (ver) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ver] * NUM_BLOCKS[ver];

function alignPositions(ver, size) {
	if (ver === 1) return [];
	const na = Math.floor(ver / 7) + 2;
	const step = Math.ceil((ver * 4 + 4) / (na * 2 - 2)) * 2;
	const r = [6];
	for (let pos = size - 7; r.length < na; pos -= step) r.splice(1, 0, pos);
	return r;
}

function drawFunctions(ver, size, set) {
	for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
	for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
		for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
			const x = cx + dx, y = cy + dy, dist = Math.max(Math.abs(dx), Math.abs(dy));
			if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, dist !== 2 && dist !== 4);
		}
	}
	const al = alignPositions(ver, size), last = al.length - 1;
	for (let i = 0; i <= last; i++) for (let j = 0; j <= last; j++) {
		if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
		for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
	}
	if (ver >= 7) {
		let rem = ver;
		for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
		const v = (ver << 12) | rem;
		for (let i = 0; i < 18; i++) {
			const bit = ((v >>> i) & 1) === 1, a = size - 11 + (i % 3), b = Math.floor(i / 3);
			set(a, b, bit); set(b, a, bit);
		}
	}
}

function drawFormat(mask, size, set) {
	const data = (ECL_M << 3) | mask;
	let rem = data;
	for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
	const bits = ((data << 10) | rem) ^ 0x5412;
	const bit = (i) => ((bits >>> i) & 1) === 1;
	for (let i = 0; i <= 5; i++) set(8, i, bit(i));
	set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
	for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
	for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
	for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
	set(8, size - 8, true);
}

// Splits data into blocks, adds Reed-Solomon error correction, and interleaves.
function interleave(ver, data) {
	const nb = NUM_BLOCKS[ver], ecc = ECC_PER_BLOCK[ver], raw = Math.floor(rawModules(ver) / 8);
	const numShort = nb - (raw % nb), shortLen = Math.floor(raw / nb);
	const div = rsDivisor(ecc), blocks = [];
	for (let i = 0, k = 0; i < nb; i++) {
		const dat = data.slice(k, k + shortLen - ecc + (i < numShort ? 0 : 1));
		k += dat.length;
		const e = rsRemainder(dat, div);
		if (i < numShort) dat.push(0);
		blocks.push(dat.concat(e));
	}
	const out = [];
	for (let i = 0; i < blocks[0].length; i++) {
		blocks.forEach((b, j) => { if (i !== shortLen - ecc || j >= numShort) out.push(b[i]); });
	}
	return out;
}

function gfMul(x, y) {
	let z = 0;
	for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
	return z;
}

function rsDivisor(deg) {
	const r = Array(deg).fill(0);
	r[deg - 1] = 1;
	let root = 1;
	for (let i = 0; i < deg; i++) {
		for (let j = 0; j < deg; j++) { r[j] = gfMul(r[j], root); if (j + 1 < deg) r[j] ^= r[j + 1]; }
		root = gfMul(root, 2);
	}
	return r;
}

function rsRemainder(data, div) {
	const r = div.map(() => 0);
	for (const b of data) {
		const f = b ^ r.shift();
		r.push(0);
		div.forEach((c, i) => { r[i] ^= gfMul(c, f); });
	}
	return r;
}

function drawCodewords(data, size, mod, fn) {
	let i = 0;
	for (let right = size - 1; right >= 1; right -= 2) {
		if (right === 6) right = 5;
		for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
			const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - v : v;
			if (!fn[y][x] && i < data.length * 8) { mod[y][x] = ((data[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
		}
	}
}

const MASKS = [
	(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
	(x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
	(x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function applyMask(k, size, mod, fn) {
	for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[k](x, y)) mod[y][x] = !mod[y][x];
}

// A simplified score (runs, 2x2 blocks, dark balance); any mask decodes, this just picks a clean one.
function penalty(size, m) {
	let p = 0, dark = 0;
	for (let a = 0; a < size; a++) {
		let rr = 1, rc = 1;
		for (let b = 1; b < size; b++) {
			if (m[a][b] === m[a][b - 1]) { rr++; if (rr === 5) p += 3; else if (rr > 5) p++; } else rr = 1;
			if (m[b][a] === m[b - 1][a]) { rc++; if (rc === 5) p += 3; else if (rc > 5) p++; } else rc = 1;
		}
	}
	for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
		if (m[y][x]) dark++;
		if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) p += 3;
	}
	return p + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
}
