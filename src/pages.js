// Pages: donation pages for one thing. An organisation makes as many as it likes; each has
// its own link, and every gift option on a page has its own link too, for a website button.
import { atLeast, finYear, istNow, page, randomToken, redirect, today, toPaise, toSlug, validSlug } from "./lib.js";
import { payReady } from "./razorpay.js";
import { qrSvg } from "./qr.js";
import * as v from "./views3.js";

// Names the donation routes already use under /d/ORG/.
const RESERVED = new Set(["verify", "thanks", "paid", "embed", "main"]);
export const ANY = "any-amount";
const OFTEN = ["once", "monthly", "both"];
const IMG = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const MAX_PHOTO = 4 * 1024 * 1024;
const MAX_GIFTS = 20;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---- Reading ----

const TOTALS = `SELECT COALESCE(SUM(amount), 0) AS raised, COUNT(DISTINCT LOWER(COALESCE(NULLIF(donor_email, ''), donor_name))) AS donors,
	COALESCE(MAX(paid_at), '') AS last FROM donations WHERE page_id = ? AND status = 'paid'`;

async function complete(env, org, p) {
	if (!p) return null;
	const { results } = await env.DB.prepare("SELECT * FROM gifts WHERE page_id = ? ORDER BY pos, id").bind(p.id).all();
	const t = await env.DB.prepare(TOTALS).bind(p.id).first();
	return settle(org, { ...p, gifts: results, ...t });
}
export const pageBySlug = async (env, org, slug) =>
	complete(env, org, await env.DB.prepare("SELECT * FROM pages WHERE org_id = ? AND slug = ?").bind(org.id, slug).first());
const pageById = async (env, org, id) =>
	complete(env, org, await env.DB.prepare("SELECT * FROM pages WHERE org_id = ? AND id = ?").bind(org.id, id).first());

// Works out what a page can do right now: its state, what's left, and how often each
// gift can be given. Monthly giving is on Growth, and a page that stops at its goal
// takes one-time gifts only, since a monthly gift has no end.
export function settle(org, p, day = today()) {
	const stops = p.goal > 0 && p.at_goal === "stop";
	const left = stops ? Math.max(0, p.goal - p.raised) : Infinity;
	const often = (x) => (atLeast(org, "growth") && !stops && OFTEN.includes(x) ? x : "once");
	const state = p.status !== "live" ? p.status : left < 100 ? "reached" : p.closes && p.closes < day ? "ended" : "live";
	const gifts = p.gifts.map((g) => ({ ...g, often: often(g.often) }));
	const kinds = p.give === "gifts" ? gifts.map((g) => g.often) : [often(p.often)];
	const monthly = kinds.some((o) => o !== "once"), once = !monthly || kinds.some((o) => o !== "monthly") || (p.give === "gifts" && !!p.other);
	return { ...p, stops, left, state, gifts, often: often(p.often), modes: monthly && once ? "both" : monthly ? "monthly" : "once" };
}

// ---- Giving ----

// The price of what a donor picked, worked out here and never taken from the browser.
// picks: { often, q(giftId), any, preset, amount }. Returns { amount, monthly, detail } or { err }.
export function priceOf(p, picks, one = "") {
	const offered = one && one !== ANY ? p.gifts.find((g) => g.slug === one).often : p.modes;
	const monthly = offered === "monthly" || (offered === "both" && picks.often === "monthly");
	const fits = (o) => o === "both" || o === (monthly ? "monthly" : "once");
	let amount = 0;
	const lines = [];

	if (p.give === "gifts") {
		for (const g of p.gifts) {
			if ((one && g.slug !== one) || !fits(g.often)) continue;
			const n = Math.min(99, Math.max(0, Math.floor(Number(picks.q(g.id)) || 0)));
			const qty = p.many ? n : Math.min(1, n);
			if (!qty) continue;
			amount += g.amount * qty;
			lines.push(qty > 1 ? `${g.name} × ${qty}` : g.name);
		}
		const any = p.other && (!one || one === ANY) ? toPaise(picks.any) : 0;
		if (any) {
			amount += any;
			lines.push("Any amount");
		}
		if (!amount) return { err: one ? "Enter how much you'd like to give." : "Pick a gift first." };
	} else {
		const presets = String(p.amounts).split(",").map((x) => Number(x) * 100);
		const typed = toPaise(picks.amount), fixed = toPaise(picks.preset);
		amount = picks.preset === "other" ? (p.other ? typed : 0) : presets.includes(fixed) || (p.stops && fixed === p.left) ? fixed : p.other ? fixed : 0;
		if (!amount) return { err: "Choose or enter an amount." };
	}
	if (amount > p.left) return { err: `Only ${v.inr(p.left)} is left to raise, so please give that or less.` };
	return { amount, monthly, detail: lines.join(", ").slice(0, 500) };
}

export function showPage(env, org, p, { one = "", embed = false, pop = false, err = "", vals = {}, status = 200 } = {}) {
	const headers = embed ? { "content-security-policy": "frame-ancestors *" } : { "x-frame-options": "DENY" };
	const body = p.state === "live" ? v.givePage(org, p, { one, embed, pop, err, v: vals, base: env.BASE_URL }) : v.closedPage(org, p, { embed, base: env.BASE_URL });
	return page(body, status, headers);
}

// ---- Dashboard: list and share ----

export async function listPages(env, org) {
	const { results } = await env.DB.prepare(
		`SELECT p.*, (SELECT COUNT(*) FROM gifts g WHERE g.page_id = p.id) AS n,
		   COALESCE(SUM(d.amount), 0) AS raised, COUNT(DISTINCT LOWER(COALESCE(NULLIF(d.donor_email, ''), d.donor_name))) AS donors, COALESCE(MAX(d.paid_at), '') AS last
		 FROM pages p LEFT JOIN donations d ON d.page_id = p.id AND d.status = 'paid'
		 WHERE p.org_id = ? GROUP BY p.id ORDER BY p.status = 'closed', p.id DESC`
	).bind(org.id).all();
	const y = Number(finYear(today()).slice(0, 4));
	const main = await env.DB.prepare(
		`SELECT COALESCE(SUM(amount), 0) AS raised, COUNT(DISTINCT LOWER(COALESCE(NULLIF(donor_email, ''), donor_name))) AS donors
		 FROM donations WHERE org_id = ? AND page_id IS NULL AND status = 'paid' AND paid_at BETWEEN ? AND ?`
	).bind(org.id, `${y}-04-01`, `${y + 1}-03-31 23:59:59`).first();
	return page(v.pagesList(org, results.map((p) => settle(org, { ...p, gifts: [] })), main));
}

export const openPages = async (env, org) =>
	(await env.DB.prepare("SELECT id, title FROM pages WHERE org_id = ? AND status != 'draft' ORDER BY id DESC").bind(org.id).all()).results;

export async function pagesRoute(req, env, org, path, method, url) {
	let m;
	if (path === "/dash/pages" && method === "GET") return listPages(env, org);
	if (path === "/dash/pages/new" && method === "GET") {
		const give = url.searchParams.get("give") === "gifts" ? "gifts" : "amounts";
		return page(v.pageEditor(org, blank(org, give), { base: env.BASE_URL }));
	}
	if (path === "/dash/pages/new" && method === "POST") return savePage(req, env, org, null);
	if (path === "/dash/pages/preview" && method === "POST") return preview(req, env, org);
	if (path === "/dash/pages/main" && method === "GET") return share(env, org, null, url);

	if ((m = path.match(/^\/dash\/pages\/(\d+)(?:\/(edit|close|open|delete))?$/))) {
		const p = await pageById(env, org, Number(m[1]));
		if (!p) return null;
		if (!m[2] && method === "GET") return p.status === "draft" ? redirect(`/dash/pages/${p.id}/edit`) : share(env, org, p, url);
		if (m[2] === "edit" && method === "GET") return page(v.pageEditor(org, p, { base: env.BASE_URL, saved: url.searchParams.get("saved") === "1" }));
		if (m[2] === "edit" && method === "POST") return savePage(req, env, org, p);
		if (m[2] === "close" && method === "POST") {
			await env.DB.prepare("UPDATE pages SET status = 'closed', closed_at = ? WHERE id = ?").bind(istNow(), p.id).run();
			return redirect("/dash/pages");
		}
		// Opening again undoes whatever closed it: the switch, the date or the goal.
		if (m[2] === "open" && method === "POST") {
			await env.DB.prepare("UPDATE pages SET status = 'live', closed_at = '', closes = ?, at_goal = ? WHERE id = ?")
				.bind(p.closes && p.closes < today() ? "" : p.closes, p.stops && p.left < 100 ? "keep" : p.at_goal, p.id).run();
			return redirect(`/dash/pages/${p.id}`);
		}
		if (m[2] === "delete" && method === "POST" && p.status === "draft" && !p.donors) {
			for (const k of [p.photo_key, ...p.gifts.map((g) => g.photo_key)]) if (k) await env.FILES.delete(k);
			await env.DB.batch([env.DB.prepare("DELETE FROM gifts WHERE page_id = ?").bind(p.id), env.DB.prepare("DELETE FROM pages WHERE id = ?").bind(p.id)]);
			return redirect("/dash/pages");
		}
	}
	return null;
}

function share(env, org, p, url) {
	const link = `${env.BASE_URL}/d/${org.slug}${p ? `/${p.slug}` : ""}`;
	return page(v.sharePage(org, p, { link, base: env.BASE_URL, qr: qrSvg(link), fresh: url.searchParams.get("new") === "1", ready: payReady(org) || env.FAKE_PAYMENTS === "1" }));
}

// ---- Editor ----

const blank = (org, give) => ({
	id: 0, status: "draft", title: "", slug: "", story: "", photo_key: "", give, amounts: org.form_amounts || "500,1000,2500", other: 1, often: "once", many: 1,
	goal: 0, show_goal: give === "amounts", closes: "", at_goal: "stop", more_less: "", raised: 0, donors: 0, last: "",
	gifts: give === "gifts" ? [emptyGift(), emptyGift(), emptyGift()] : [emptyGift()],
});
const emptyGift = () => ({ id: 0, name: "", note: "", amount: 0, often: "once", photo_key: "" });

// Reads the editor's form over the saved page. Photos already saved are matched by gift id.
export function readForm(form, old) {
	const f = (k) => String(form.get(k) ?? "").trim();
	const all = (k) => form.getAll(k).map((x) => (typeof x === "string" ? x.trim() : x));
	const names = all("gift_name"), notes = all("gift_note"), sums = all("gift_amount"), oftens = all("gift_often"), ids = all("gift_id"), photos = all("gift_photo");
	const saved = new Map((old?.gifts || []).map((g) => [g.id, g]));
	const gifts = names.map((name, i) => {
		const was = saved.get(Number(ids[i]));
		saved.delete(Number(ids[i]));   // the same id twice would write one row twice
		return {
			id: was?.id || 0, slug: was?.slug || "", photo_key: was?.photo_key || "", name: name.slice(0, 80), note: (notes[i] || "").slice(0, 200),
			amount: toPaise(sums[i]), often: OFTEN.includes(oftens[i]) ? oftens[i] : "once", file: fileOf(photos[i]),
		};
	}).filter((g) => g.id || g.name || g.amount || g.note).slice(0, MAX_GIFTS);
	const amounts = f("amounts").split(/[\s,]+/).map((x) => Number(x.replace(/[^\d]/g, ""))).filter((x) => x >= 1 && x <= 5000000).slice(0, 4);
	const showGoal = f("show_goal") === "1";
	return {
		id: old?.id || 0, status: old?.status || "draft", photo_key: old?.photo_key || "", raised: old?.raised || 0, donors: old?.donors || 0, last: old?.last || "",
		title: f("title").slice(0, 80), slug: f("slug").toLowerCase(), story: f("story").replace(/\r/g, "").slice(0, 4000), file: fileOf(form.get("photo")),
		give: f("give") === "gifts" ? "gifts" : "amounts", amounts: amounts.join(","), many: f("many") === "1" ? 1 : 0,
		other: f(f("give") === "gifts" ? "any" : "other") === "1" ? 1 : 0, often: OFTEN.includes(f("often")) ? f("often") : "once",
		show_goal: showGoal, goal: showGoal ? toPaise(f("goal")) : 0, closes: showGoal && DATE_RE.test(f("closes")) ? f("closes") : "",
		at_goal: f("at_goal") === "keep" ? "keep" : "stop", more_less: showGoal ? f("more_less").replace(/\r/g, "").slice(0, 600) : "", gifts,
	};
}
const fileOf = (x) => (x && typeof x === "object" && x.size ? x : null);

// What must be right before donors can see the page. A draft only needs a title.
export function problemWith(p, day = today()) {
	if (p.give === "amounts" && !p.amounts) return "Add at least one amount.";
	if (p.give === "gifts") {
		if (!p.gifts.length && !p.other) return "Add at least one gift option.";
		for (const g of p.gifts) {
			if (!g.name) return "Give every gift option a name.";
			if (g.amount < 100) return `Add an amount for “${g.name}”.`;
		}
	}
	if (p.show_goal && p.goal < 100) return "Enter how much you need, or turn the goal off.";
	if (p.closes && p.closes < day) return "The closing date has passed. Pick a later one, or leave it blank.";
	return "";
}

async function savePage(req, env, org, old) {
	const form = await req.formData();
	const p = readForm(form, old);
	const publish = form.get("do") === "publish", live = publish || (old && old.status !== "draft");
	const files = [p, ...p.gifts].filter((x) => x.file);
	const fail = (err) => page(v.pageEditor(org, p, { base: env.BASE_URL, err: files.length ? `${err} Then choose your new photos again.` : err }), 400);

	if (!p.title) return fail("Give the page a title.");
	if (!p.slug) p.slug = await freeSlug(env, org, p.title, p.id);
	if (!validSlug(p.slug)) return fail("The link needs 3 or more lowercase letters, numbers or dashes.");
	if (RESERVED.has(p.slug)) return fail("That link can't be used. Try another.");
	const clash = await env.DB.prepare("SELECT id FROM pages WHERE org_id = ? AND slug = ? AND id != ?").bind(org.id, p.slug, p.id).first();
	if (clash) return fail("Another of your pages already uses that link. Try a different one.");
	const bad = live ? problemWith(p, old?.status === "closed" ? "" : today()) : "";
	if (bad) return fail(bad);
	for (const x of files) {
		if (!IMG[x.file.type]) return fail("Photos need to be PNG, JPEG or WebP.");
		if (x.file.size > MAX_PHOTO) return fail("Keep each photo under 4 MB.");
	}

	const stale = [];
	for (const x of files) {
		const key = `u/${org.id}/photo-${randomToken(10)}.${IMG[x.file.type]}`;
		await env.FILES.put(key, await x.file.arrayBuffer(), { httpMetadata: { contentType: x.file.type, cacheControl: "public, max-age=31536000, immutable" } });
		if (x.photo_key) stale.push(x.photo_key);
		x.photo_key = key;
	}

	const cols = ["slug", "title", "story", "photo_key", "give", "amounts", "other", "often", "many", "goal", "closes", "at_goal", "more_less"];
	const status = publish && p.status === "draft" ? "live" : p.status;
	let id = p.id;
	if (id) {
		await env.DB.prepare(`UPDATE pages SET ${cols.map((c) => `${c} = ?`).join(", ")}, status = ? WHERE id = ? AND org_id = ?`)
			.bind(...cols.map((c) => p[c]), status, id, org.id).run();
	} else {
		id = (await env.DB.prepare(`INSERT INTO pages (org_id, ${cols.join(", ")}, status, created_at) VALUES (?, ${cols.map(() => "?").join(", ")}, ?, ?) RETURNING id`)
			.bind(org.id, ...cols.map((c) => p[c]), status, istNow()).first()).id;
	}

	// Gifts keep their link when renamed. Removed ones go; their old links open the whole page.
	const kept = new Set(p.gifts.map((g) => g.id)), used = new Set([ANY, ...p.gifts.map((g) => g.slug)]);
	const ops = [];
	for (const g of old?.gifts || []) if (!kept.has(g.id)) {
		ops.push(env.DB.prepare("DELETE FROM gifts WHERE id = ? AND page_id = ?").bind(g.id, id));
		if (g.photo_key) stale.push(g.photo_key);
	}
	p.gifts.forEach((g, i) => {
		if (g.id) {
			ops.push(env.DB.prepare("UPDATE gifts SET name = ?, note = ?, amount = ?, often = ?, photo_key = ?, pos = ? WHERE id = ? AND page_id = ?")
				.bind(g.name, g.note, g.amount, g.often, g.photo_key, i, g.id, id));
			return;
		}
		const slug = unusedSlug(g.name, used, "gift");
		ops.push(env.DB.prepare("INSERT INTO gifts (page_id, slug, name, note, amount, often, photo_key, pos) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
			.bind(id, slug, g.name, g.note, g.amount, g.often, g.photo_key, i));
	});
	if (ops.length) await env.DB.batch(ops);
	for (const k of stale) await env.FILES.delete(k);
	return redirect(publish && p.status === "draft" ? `/dash/pages/${id}?new=1` : `/dash/pages/${id}/edit?saved=1`);
}

// "feed-a-cow", then "feed-a-cow-2" and so on. Adds the slug it picks to used.
export function unusedSlug(name, used, fallback) {
	const base = toSlug(name).slice(0, 36).replace(/-+$/, "");
	const root = base.length >= 3 ? base : fallback;
	let s = root;
	for (let n = 2; used.has(s); n++) s = `${root}-${n}`;
	used.add(s);
	return s;
}

async function freeSlug(env, org, title, id) {
	const { results } = await env.DB.prepare("SELECT slug FROM pages WHERE org_id = ? AND id != ?").bind(org.id, id).all();
	return unusedSlug(title, new Set([...RESERVED, ...results.map((r) => r.slug)]), "page");
}

// The phone preview beside the editor: the real page, drawn from the unsaved form.
async function preview(req, env, org) {
	const form = await req.formData();
	const old = Number(form.get("id")) ? await pageById(env, org, Number(form.get("id"))) : null;
	const p = readForm(form, old);
	p.title = p.title || "Your page title";
	p.amounts = p.amounts || "500";
	p.gifts = p.gifts.filter((g) => g.name).map((g, i) => ({ ...g, id: g.id || -1 - i }));
	return page(v.givePage(org, settle(org, { ...p, status: "live" }), { preview: true, base: env.BASE_URL }), 200, { "content-security-policy": "frame-ancestors 'self'" });
}
