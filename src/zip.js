// Reads the files out of a ZIP archive using the central directory.
// Handles stored and deflated entries, which is what the tax portal produces.
export async function unzip(buf) {
	const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
	let end = -1;
	for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
		if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
	}
	if (end < 0) throw new Error("not a zip file");

	const count = dv.getUint16(end + 10, true);
	let p = dv.getUint32(end + 16, true);
	const out = [];
	for (let n = 0; n < count; n++) {
		if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("broken zip directory");
		const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
		const nameLen = dv.getUint16(p + 28, true), extra = dv.getUint16(p + 30, true), comment = dv.getUint16(p + 32, true);
		const local = dv.getUint32(p + 42, true);
		const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nameLen));
		p += 46 + nameLen + extra + comment;
		if (name.endsWith("/")) continue;

		const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
		const raw = b.subarray(start, start + size);
		let data;
		if (method === 0) data = raw.slice();
		else if (method === 8) data = await inflate(raw, "deflate-raw");
		else throw new Error(`${name}: unsupported compression`);
		out.push({ name: name.split("/").pop(), data });
	}
	return out;
}

export async function inflate(bytes, format = "deflate") {
	const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}
