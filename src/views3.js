// Views for Pages: what donors see, the list, the editor and the share screen; and monthly donors.
import { atLeast, html, raw, today } from "./lib.js";
import { app, brandOf, checked, doc, donationTabs, donorPart, errLine, field, initials, inr, longDate, mark, select, submit } from "./views.js";

export { inr };

const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
// "17 January", with the year only when it isn't this one.
function dayMonth(s) {
	const [y, m, d] = String(s || "").slice(0, 10).split("-");
	return m ? `${Number(d)} ${MONTH[Number(m) - 1]}${y === today().slice(0, 4) ? "" : ` ${y}`}` : "";
}
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const paras = (s) => String(s || "").split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean).map((x) => html`<p>${x.split("\n").map((l, i) => html`${i ? raw("<br>") : ""}${l}`)}</p>`);
const oftenWords = { once: "one time", monthly: "every month", both: "once or every month" };
const btn = (href, text, kind = "line sm", attrs = "") => html`<a class="btn ${kind}" href="${href}" ${raw(attrs)}><span class="lbl">${text}</span></a>`;
const copy = (text, label = "Copy link", kind = "ink sm") => html`<button class="btn ${kind}" type="button" data-copy="${text}" data-idle="${label}"><span class="lbl">${label}</span></button>`;

// ---- What donors see ----

const orgLine = (org, logo) => html`<div class="org">${logo}<div><b>${org.name}</b>${org.urn_80g || org.city ? html`<small>${org.urn_80g ? "80G registered" : org.city}</small>` : ""}</div></div>`;

function goalBar(p, { you = false } = {}) {
	const pct = Math.min(100, (p.raised / p.goal) * 100);
	return html`<div class="g-goal" data-goal="${p.goal / 100}" data-raised="${p.raised / 100}">
		<div class="money">${inr(p.raised)}</div><span class="sub1">raised of ${inr(p.goal)}</span>
		<div class="gbar" role="img" aria-label="${Math.floor(pct)}% raised"><i style="width:${pct.toFixed(1)}%"></i>${you ? raw('<i class="you" data-you></i>') : ""}</div>
		<div class="gmeta"><span>${p.donors ? html`<b>${p.donors}</b> donor${p.donors === 1 ? "" : "s"}` : "No donations yet"}</span>${closing(p)}</div>
	</div>`;
}
const closing = (p) => (p.state === "live" ? (p.closes ? html`<span>Closes on ${dayMonth(p.closes)}</span>` : "") : html`<span>Closed on ${dayMonth(p.state === "ended" ? p.closes : p.closed_at || p.last)}</span>`);

function oftenSwitch(monthly) {
	return html`<div class="often" role="radiogroup" aria-label="How often">
		<label><input type="radio" name="often" value="once" ${checked(!monthly)}><span>Once</span></label>
		<label><input type="radio" name="often" value="monthly" ${checked(monthly)}><span>Every month</span></label></div>`;
}

function amountsBlock(p, v) {
	const max = p.left / 100;
	const list = String(p.amounts).split(",").map(Number).filter((x) => x && x <= max);
	const rest = p.stops && p.left <= 5000000 * 100 && !list.includes(max) ? max : 0;
	const on = v.preset || String(list[1] || list[0] || rest || "other");
	return html`<div class="g-pick">
	<div class="g-keys" role="radiogroup" aria-label="Choose an amount">
		${list.map((x) => html`<label><input type="radio" name="preset" value="${x}" ${checked(on === String(x))}><span>${x.toLocaleString("en-IN")}</span></label>`)}
		${p.other ? html`<label><input type="radio" name="preset" value="other" ${checked(on === "other")}><span>Other</span></label>` : ""}
	</div>
	${rest ? html`<label class="g-rest"><input type="radio" name="preset" value="${rest}" ${checked(on === String(rest))}><span><b>Give the full remaining amount</b><em>${inr(p.left)}</em></span></label>` : ""}
	${p.other ? html`<div class="f g-other" data-other><label for="amount">Amount in rupees</label><div class="box"><input id="amount" name="amount" inputmode="numeric" autocomplete="off" value="${v.amount || ""}" placeholder="1,500"></div></div>` : ""}
	</div>`;
}

const stepper = (name, n, label, min = 0) => html`<span class="stepper" data-stepper data-min="${min}"><button type="button" aria-label="One less">−</button><input name="${name}" value="${n}" inputmode="numeric" maxlength="2" aria-label="${label}"><button type="button" aria-label="One more">+</button></span>`;

function giftRows(p, v) {
	const row = (id, name, note, sum, often, act, on) => html`<div class="gift${on ? " on" : ""}" data-gift data-name="${name}" data-price="${sum / 100}" data-often="${often}">
		<div class="tx"><b>${name}</b>${note ? html`<small>${note}</small>` : ""}</div>
		<span class="amt">${sum ? inr(sum) : ""}<small data-per ${often === "monthly" ? "" : raw("hidden")}>${sum ? " a month" : ""}</small></span>
		<div class="act"><button class="btn line sm" type="button" data-add aria-label="Add ${name}"><span class="lbl">Add</span></button>${act}</div></div>`;
	return html`<div class="gifts">${p.gifts.map((g) => row(g.id, g.name, g.note, g.amount, g.often,
		p.many ? stepper(`q_${g.id}`, v[`q_${g.id}`] || 0, `How many: ${g.name}`)
			: html`<label class="took"><input type="checkbox" name="q_${g.id}" value="1" ${checked(v[`q_${g.id}`] === "1")}><span>Added</span></label>`, Number(v[`q_${g.id}`]) > 0))}
	${p.other ? row("any", "Any amount", "You choose how much.", 0, "both", html`<span class="any"><i aria-hidden="true">₹</i><input name="any" inputmode="numeric" autocomplete="off" value="${v.any || ""}" aria-label="Amount in rupees"></span>`, !!v.any) : ""}</div>`;
}

const PHOTO = (key, preview, cls = "g-photo") => (key ? html`<img class="${cls}" src="/${key}" alt="" data-photo>` : preview ? html`<img class="${cls}" alt="" data-photo hidden>` : "");

// One page for a goal, for gift options, or for a single gift. One form; on a desktop the
// story sits on the left and the money on the right, on a phone they run in reading order.
export function givePage(org, p, { one = "", embed = false, pop = false, preview = false, err = "", v = {}, base = "" } = {}) {
	const b = brandOf(org), gifts = p.give === "gifts";
	const gift = one && p.gifts.find((g) => g.slug === one), any = !!one && !gift;
	const modes = gift ? gift.often : p.modes;
	const monthly = modes === "monthly" || (modes === "both" && v.often === "monthly");
	const title = gift ? gift.name : p.title, bare = embed || pop;
	const photo = (gift && gift.photo_key) || p.photo_key;
	const path = `/d/${org.slug}/${p.slug}`;
	const start = gift ? Math.max(1, Number(v[`q_${gift.id}`]) || 1) : 0;

	const often = modes === "both" ? oftenSwitch(monthly) : modes === "monthly" ? html`<p class="only-m">Given every month.</p>` : "";
	const story = gift ? html`${gift.note ? html`<p>${gift.note}</p>` : ""}` : html`${paras(p.story)}${p.more_less ? html`<h2>If we raise more or less</h2>${paras(p.more_less)}` : ""}`;

	let pick;
	if (gift) {
		pick = html`<div class="g-pick" data-one data-gift data-name="${gift.name}" data-price="${gift.amount / 100}" data-often="${gift.often}">
			<div class="price"><span class="money" data-total>${inr(gift.amount * start)}</span><span class="per" data-per ${monthly ? "" : raw("hidden")}>every month</span></div>${often}
			${p.many ? html`<div class="qty"><span>How many</span>${stepper(`q_${gift.id}`, start, "How many", 1)}</div>` : html`<input type="hidden" name="q_${gift.id}" value="1">`}</div>`;
	} else if (any) {
		pick = html`<div class="g-pick" data-gift data-name="Any amount" data-price="0" data-often="both">${often}
			<div class="f"><label for="any">Amount in rupees</label><div class="box"><input id="any" name="any" inputmode="numeric" autocomplete="off" value="${v.any || ""}" placeholder="1,500"></div></div></div>`;
	} else if (gifts) {
		pick = html`<div class="g-pick g-sum"><h2>Your donation</h2><p class="none" data-none>Add a gift from the list.</p><dl class="g-lines" data-lines></dl><div class="g-total" data-sum hidden><span>Total<span data-per hidden> every month</span></span><b data-total>₹0</b></div></div>`;
	} else {
		pick = html`${often}${amountsBlock(p, v)}`;
	}

	const body = html`${b.style}
<form class="give${bare ? " bare" : ""}${pop ? " pop" : ""}${gifts && !one ? " has-gifts" : ""}" method="post" action="${path}${one ? `/${one}` : ""}${embed ? `?embed=1${pop ? "&pop=1" : ""}` : ""}" data-give="${gifts ? "gifts" : "amounts"}" ${p.left === Infinity ? "" : raw(`data-left="${p.left / 100}"`)}
	data-org="${org.name}" data-busy="Opening payment" novalidate ${preview ? raw("data-preview") : ""}>
	${bare ? html`<div class="g-head"><p class="g-org">${org.name}</p><h1>${title}</h1></div>` : html`<div class="g-top">${orgLine(org, b.logo)}</div>`}
	<div class="g-cols">
		<div class="g-left">
			${bare ? "" : PHOTO(photo, preview)}
			${bare ? "" : html`<h1>${title}</h1>`}
			${bare && gift && !gift.note ? "" : html`<div class="g-story">${story}</div>`}
			${gifts && !one ? html`<div class="g-gifts">${often}${giftRows(p, v)}</div>` : ""}
			${one && !bare ? html`<a class="g-else" href="${path}">See all gifts</a>` : ""}
		</div>
		<div class="g-right"><div class="g-card">
			${p.goal && !one ? goalBar(p, { you: true }) : ""}
			${pick}
			<div class="g-donor stack">${donorPart(org, v)}</div>
			<div class="g-pay">${err ? html`<p class="err-line" role="alert" data-err>${err}</p>` : html`<p class="err-line" role="alert" data-err hidden></p>`}
				<button class="btn blue wide" type="submit" ${err ? raw("data-shake") : ""}><span class="lbl">${gift ? `${monthly ? "Give" : "Pay"} ${inr(gift.amount * start)}${monthly ? " monthly" : ""}` : "Give"}</span></button>
				<small class="via" data-via data-mail="${org.email}">UPI, card or net banking through Razorpay</small></div>
		</div>
		${b.growth ? "" : html`<p class="g-by">${bare ? "Secured by" : "Page by"} ${mark(base || "/")}</p>`}</div>
	</div>
</form>`;
	return doc(gift ? `${title}, ${org.name}` : `${title}, ${org.name}`, body, {
		theme: b.color || "#F5F7FC", css: ["give"], js: ["give", ...(bare || preview ? ["frame"] : [])],
		share: { text: (gift ? gift.note : p.story.split("\n")[0]).slice(0, 200) || `Give to ${org.name}`, image: photo ? `${base}/${photo}` : "" },
	});
}

// The same page once it no longer takes money: reached, past its date, or closed by hand.
export function closedPage(org, p, { embed = false, base = "" } = {}) {
	const b = brandOf(org), done = p.state === "reached" || (p.goal > 0 && p.raised >= p.goal);
	const say = done ? `This goal has been reached. Thank you to ${p.donors === 1 ? "the donor who gave it all" : `all ${p.donors} donors`}.` : p.donors ? `Thank you to ${p.donors === 1 ? "the donor who gave" : `the ${p.donors} donors who gave`}.` : "";
	return doc(`${p.title}, ${org.name}`, html`${b.style}
<div class="give shut${embed ? " bare" : ""}">
	${embed ? html`<div class="g-head"><p class="g-org">${org.name}</p><h1>${p.title}</h1></div>` : html`<div class="g-top">${orgLine(org, b.logo)}</div>`}
	<div class="g-cols">
		<div class="g-left">${embed ? "" : html`${PHOTO(p.photo_key)}<h1>${p.title}</h1>`}<div class="g-story">${paras(p.story)}</div></div>
		<div class="g-right"><div class="g-card">
			${say ? html`<p class="g-say">${say}</p>` : ""}
			${p.goal ? goalBar(p) : p.donors ? html`<div class="g-goal"><div class="money">${inr(p.raised)}</div><span class="sub1">raised</span></div>` : ""}
			<p class="g-shut">This page has stopped taking donations. You can still give to ${org.name}.</p>
			<a class="btn ink wide" href="/d/${org.slug}${embed ? "?embed=1" : ""}"><span class="lbl">Give to ${org.name}</span></a>
			${done ? html`<a class="btn line wide" href="https://wa.me/" data-wa="${p.title} has reached its goal of ${inr(p.goal)}." data-path="/d/${org.slug}/${p.slug}" target="_blank" rel="noopener"><span class="lbl">Share on WhatsApp</span></a>` : ""}
		</div>
		${b.growth ? "" : html`<p class="g-by">Page by ${mark(base || "/")}</p>`}</div>
	</div>
</div>`, { theme: b.color || "#F5F7FC", css: ["give"], js: embed ? ["frame"] : [] });
}

// ---- The list ----

const thumb = (key, name) => (key ? html`<img class="thumb" src="/${key}" alt="">` : html`<span class="thumb none">${initials(name)}</span>`);

export function pagesList(org, pages, main) {
	const row = ({ img, name, link, raised, donors, when, acts }) => html`<tr><td><div class="pg">${img}<div><b>${name}</b><small>${link}</small></div></div></td>
		<td>${raised}</td><td class="r hide-m">${donors}</td><td class="hide-m">${when}</td><td><div class="acts2">${acts}</div></td></tr>`;
	const table = html`<div class="ledger pages stacks"><table><thead><tr><th>Page</th><th>Raised</th><th class="r hide-m">Donors</th><th class="hide-m">Closes</th><th><span class="sr">Actions</span></th></tr></thead><tbody>
		${row({ img: html`<span class="thumb none">${initials(org.name)}</span>`, name: "Main donation page", link: `/d/${org.slug}`, raised: html`${inr(main.raised)}<small>this year</small>`, donors: main.donors, when: "Always open",
			acts: html`${btn("/dash/pages/main", "Share")}${btn("/dash/settings/website", "Edit")}` })}
		${pages.map((p) => row({
			img: thumb(p.photo_key, p.title), name: p.title, link: `/d/${org.slug}/${p.slug}`,
			raised: p.status === "draft" ? html`<span class="muted">Draft</span>` : p.goal
				? html`${inr(p.raised)} <span class="muted">of ${inr(p.goal)}</span><div class="mini"><i style="width:${Math.min(100, (p.raised / p.goal) * 100).toFixed(1)}%"></i></div>`
				: html`${inr(p.raised)}${p.give === "gifts" ? html`<small>${plural(p.n, "gift option")}</small>` : ""}`,
			donors: p.status === "draft" ? "" : p.donors,
			when: p.status === "draft" ? "Not published" : p.state === "live" ? (p.closes ? dayMonth(p.closes) : "No date") : p.state === "reached" ? "Goal reached" : `Closed ${dayMonth(p.state === "ended" ? p.closes : p.closed_at)}`,
			acts: p.status === "draft" ? btn(`/dash/pages/${p.id}/edit`, "Finish it", "ink sm") : p.state === "live" ? html`${btn(`/dash/pages/${p.id}`, "Share")}${btn(`/dash/pages/${p.id}/edit`, "Edit")}`
				: html`<form method="post" action="/dash/pages/${p.id}/open" data-busy="Opening"><button class="btn line sm" type="submit"><span class="lbl">Open again</span></button></form>${btn(`/dash/pages/${p.id}/edit`, "Edit")}`,
		}))}</tbody></table></div>`;
	const start = (h, t, give, b) => html`<div class="card"><h2>${h}</h2><p class="muted">${t}</p>${btn(`/dash/pages/new?give=${give}`, b, "ink sm")}</div>`;
	return app(org, "pages", `Pages, ${org.name}`, html`
<div class="mh"><h1>Pages</h1>${pages.length ? html`<button class="btn ink sm" type="button" data-open="newpage"><span class="lbl">New page</span></button>` : ""}</div>
${table}
${pages.length ? html`<p class="note-line">Cash and cheques you record can count towards a page too.</p>
<dialog class="dlg pick2" id="newpage"><h2>What is the page for?</h2>
	<a href="/dash/pages/new?give=amounts"><b>Raise money for one thing</b><small>A 3D printer, a borewell, a surgery. Set how much you need.</small></a>
	<a href="/dash/pages/new?give=gifts"><b>Offer gift options</b><small>Feed a cow, sponsor a meal. Each one gets its own link.</small></a>
	<div class="acts"><button class="btn line sm" type="button" data-close><span class="lbl">Cancel</span></button></div></dialog>`
	: html`<h2 class="newh">Make a page for something specific</h2><div class="grid2 starts">
		${start("Raise money for one thing", "A 3D printer, a borewell, a surgery. Set how much you need and when it closes.", "amounts", "Start with a goal")}
		${start("Offer gift options", "Feed a cow, sponsor a meal, buy a school kit. Each one gets its own link for your website.", "gifts", "Start with gift options")}</div>`}`);
}

// ---- Share: links for buttons, the pop-up, WhatsApp and the QR poster ----

export function sharePage(org, p, { link, base, qr, fresh, ready }) {
	const pro = atLeast(org, "pro"), title = p ? p.title : "Main donation page";
	const short = (u) => u.replace(`${base}/d/${org.slug}`, "") || `/d/${org.slug}`;
	const row = (name, sub, url, key) => html`<tr><td><div class="pg">${thumb(key, name)}<div><b>${name}</b><small>${sub}</small></div></div></td><td class="hide-m">${short(url)}</td>
		<td><div class="acts2">${btn(url, "Open page", "line sm hide-m", 'target="_blank"')}${copy(url)}</div></td></tr>`;
	const gifts = p && p.give === "gifts";
	const links = gifts ? [...p.gifts.map((g) => [g.name, `${link}/${g.slug}`]), ...(p.other ? [["Any amount", `${link}/any-amount`]] : [])] : [[title, link]];
	const script = `<script src="${base}/static/embed.js" async></script>`;
	const mail = `mailto:?subject=${encodeURIComponent("Donate buttons for our website")}&body=${encodeURIComponent(`Please link each donate button on our website to its page:\n\n${links.map(([n, u]) => `${n}: ${u}`).join("\n")}${pro ? `\n\nThen paste this once, just before </body>, so the forms open on our website:\n\n${script}` : ""}`)}`;
	return app(org, "pages", `${title}, Pages`, html`
<a class="back" href="/dash/pages">← Pages</a>
<div class="mh"><h1>${title}</h1>${btn(p ? `/dash/pages/${p.id}/edit` : "/dash/settings/website", "Edit")}${btn(link, "Open page", "line sm", 'target="_blank"')}</div>
${fresh ? html`<p class="status" role="status">Published. Anyone with the link can give.</p>` : ""}
${p && p.state !== "live" ? html`<p class="planbar"><span><b>This page isn't taking donations.</b> ${p.state === "reached" ? "It reached its goal." : p.state === "ended" ? `It closed on ${dayMonth(p.closes)}.` : "You closed it."}</span></p>` : ""}
${ready ? "" : html`<p class="alertbar" style="margin-top:16px"><span><b>Razorpay isn't connected.</b> Donors can't pay until you connect it.</span><a href="/dash/settings/payments">Connect</a></p>`}
<h2 class="secth">${gifts ? "Buttons for your website" : "Button for your website"}</h2>
<p class="lead">${gifts ? "Every gift has its own page. On your website, edit each button and paste its link." : "On your website, edit your donate button and paste this link."} It works in WordPress, Wix, Zoho Sites and anything else with buttons.</p>
<div class="ledger pages stacks links"><table><thead><tr><th>Button for</th><th class="hide-m">Link</th><th><span class="sr">Copy</span></th></tr></thead><tbody>
	${gifts ? p.gifts.map((g) => row(g.name, `${inr(g.amount)}, ${oftenWords[g.often]}`, `${link}/${g.slug}`, g.photo_key || p.photo_key)) : ""}
	${gifts && p.other ? row("Any amount", "Donor types it", `${link}/any-amount`, p.photo_key) : ""}
	${gifts ? row("All gifts together", "The whole page, with every gift on it", link, p.photo_key) : row(title, p?.goal ? `${inr(p.goal)} goal` : "Donors choose the amount", link, p?.photo_key)}
</tbody></table></div>
<div class="grid2 sharebox">
	<div class="card"><h2>Show the form on your website</h2><p>Paste this code once. ${gifts ? "Every button above" : "The button"} then opens the form in a window on your site. On phones it opens the page instead, so UPI apps work.</p>
		${pro ? html`<div class="snip" id="pop">${script}</div><div class="row"><button class="btn ink sm" type="button" data-copy="${script}" data-idle="Copy code" data-flash="pop"><span class="lbl">Copy code</span></button>${btn(mail, "Email to your web developer")}</div>`
			: html`<p class="planbar"><span><b>This is on Pro.</b> On Free, buttons open your page on Deedo.</span><a href="/dash/settings/plan">See plans</a></p><div class="row">${btn(mail, "Email the links to your web developer")}</div>`}</div>
	<div class="card"><h2>Share without a website</h2><div class="noweb"><div><p class="lk">${link.replace(/^https?:\/\//, "")}</p><div class="row">
		${btn(`https://wa.me/?text=${encodeURIComponent(`${p ? p.title : `Support ${org.name}`}. Give here: ${link}`)}`, "Share on WhatsApp", "line sm", 'target="_blank" rel="noopener"')}${btn(`/dash/poster${p ? `?page=${p.slug}` : ""}`, "Print QR poster", "line sm", 'target="_blank"')}</div></div><span class="qr">${raw(qr)}</span></div></div>
</div>`);
}

// ---- Editor ----

const GRIP = raw('<svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true"><path d="M1 5h12M1 9h12M1 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>');
const CROSS = raw('<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>');
const rupees = (paise) => (paise ? String(paise / 100) : "");

export function pageEditor(org, p, { err = "", base = "", saved = false } = {}) {
	const growth = atLeast(org, "growth"), draft = p.status === "draft";
	const showGoal = p.show_goal ?? (p.goal > 0 || !!p.closes);
	const toggle = (name, on, title, sub = "") => html`<div class="trow"><span><b>${title}</b>${sub ? html`<small>${sub}</small>` : ""}</span><label class="toggle"><input type="checkbox" name="${name}" value="1" ${checked(on)} aria-label="${title}"><i></i></label></div>`;
	const oftens = (cur) => Object.entries({ once: "One time", monthly: "Every month", both: "Donor chooses" }).map(([k, n]) => html`<option value="${k}" ${k === cur ? raw("selected") : ""} ${k !== "once" && !growth ? raw("disabled") : ""}>${n}${k !== "once" && !growth ? " (Growth)" : ""}</option>`);
	const gift = (g) => html`<div class="gr" data-row>
		<button class="grip" type="button" data-grip aria-label="Move this gift. Use the arrow keys">${GRIP}</button>
		<label class="gphoto${g.photo_key ? " has" : ""}" title="Photo"><img alt="" ${g.photo_key ? raw(`src="/${g.photo_key}"`) : raw("hidden")}><span aria-hidden="true">+</span><input type="file" name="gift_photo" accept="image/png,image/jpeg,image/webp" aria-label="Photo for this gift" data-photo-in="900"></label>
		<input type="hidden" name="gift_id" value="${g.id || ""}">
		<input class="gname" name="gift_name" value="${g.name}" maxlength="80" placeholder="Feed a cow for a month" aria-label="Gift">
		<div class="rs"><i aria-hidden="true">₹</i><input name="gift_amount" value="${rupees(g.amount)}" inputmode="numeric" placeholder="5,000" aria-label="Amount in rupees"></div>
		<button class="gx" type="button" data-remove aria-label="Remove this gift">${CROSS}</button>
		<input class="gnote" name="gift_note" value="${g.note}" maxlength="200" placeholder="What it pays for" aria-label="What it pays for">
		<select class="goften" name="gift_often" aria-label="How often">${oftens(g.often)}</select></div>`;
	const act = draft
		? html`<button class="btn line sm" type="submit" name="do" value="draft" data-idle="Save draft"><span class="lbl">${saved ? "Draft saved" : "Save draft"}</span></button><button class="btn ink sm" type="submit" name="do" value="publish"><span class="lbl">Publish</span></button>`
		: html`${btn(`/dash/pages/${p.id}`, "Share")}<button class="btn ink sm" type="submit" name="do" value="save" data-idle="Save"><span class="lbl">${saved ? "Saved" : "Save"}</span></button>`;

	return app(org, "pages", `${p.title || "New page"}, Pages`, html`
<a class="back" href="/dash/pages">← Pages</a>
<form method="post" enctype="multipart/form-data" id="pf" data-editor novalidate>
<input type="hidden" name="id" value="${p.id || ""}">
<div class="mh stick"><h1>${p.id ? p.title : "New page"}</h1>${act}</div>
${errLine(err)}
<div class="ed2"><div class="edl">
	<div class="card stack"><h2>Details</h2>
		<div class="f"><span class="label">Photo</span><label class="photo${p.photo_key ? " has" : ""}"><img alt="" ${p.photo_key ? raw(`src="/${p.photo_key}"`) : raw("hidden")}><span class="btn line sm"><span class="lbl">${p.photo_key ? "Change photo" : "Choose photo"}</span></span><input type="file" name="photo" accept="image/png,image/jpeg,image/webp" aria-label="Photo" data-photo-in="1600"></label></div>
		${field("title", "Title", p.title, { required: true, attrs: `maxlength="80" placeholder="${p.give === "gifts" ? "Look after a cow" : "A 3D printer for our school lab"}" data-empty="Give the page a title."` })}
		<div class="f"><label for="slug">Link</label><div class="box pre2"><span><i>${base.replace(/^https?:\/\//, "")}</i>/d/${org.slug}/</span><input id="slug" name="slug" value="${p.slug}" maxlength="40" autocomplete="off" spellcheck="false" ${p.slug ? raw("data-set") : ""}></div>${draft ? "" : html`<small class="hint">If you change this, links you've already shared stop working.</small>`}</div>
		<div class="f"><label for="story">Story</label><textarea id="story" name="story" maxlength="4000" placeholder="Who needs it, and what changes when they get it. Leave a blank line between paragraphs.">${p.story}</textarea></div>
	</div>
	<div class="card stack" data-give-card><h2>How donors give</h2>
		<div class="often seg" role="radiogroup" aria-label="How donors give"><label><input type="radio" name="give" value="amounts" ${checked(p.give !== "gifts")}><span>Amounts</span></label><label><input type="radio" name="give" value="gifts" ${checked(p.give === "gifts")}><span>Gift options</span></label></div>
		<div class="stack" data-show-if="give=amounts">
			${field("amounts", "Amounts in rupees", String(p.amounts).split(",").join(", "), { hint: "Up to four, separated by commas." })}
			${toggle("other", p.other, "Let donors type their own amount")}
			<div class="f" data-no-stop><label for="often">How often</label><select id="often" name="often">${oftens(p.often)}</select></div>
		</div>
		<div data-show-if="give=gifts"><div class="grows" data-rows>${p.gifts.map(gift)}</div>
			<template data-new>${gift({ id: 0, name: "", note: "", amount: 0, often: "once", photo_key: "" })}</template>
			<button class="btn line sm addrow" type="button" data-addrow><span class="lbl">Add an option</span></button>
			<div class="stack gopt">${toggle("many", p.many, "Let donors choose how many", "For example, feed three cows.")}
			${toggle("any", p.other, 'Add "Any amount" at the end', "Donors type their own amount.")}</div></div>
		${growth ? html`<p class="muted" data-no-stop>Monthly gifts run on UPI Autopay or card. UPI allows up to ₹15,000 a month. Turn on UPI in Razorpay under Subscriptions, Settings.</p>`
			: html`<p class="muted" data-no-stop>Monthly gifts are on Growth. <a href="/dash/settings/plan">See plans</a></p>`}
		<p class="muted" data-stop-note hidden>This page stops at its goal, so it takes one-time gifts only.</p>
	</div>
	<div class="card stack">${toggle("show_goal", showGoal, "Show a goal", "Donors see how much is raised and how much is left.")}
		<div class="stack" data-show-if="show_goal=1">
			<div class="grid2"><div class="f"><label for="goal">Amount you need</label><div class="rs"><i aria-hidden="true">₹</i><input id="goal" name="goal" value="${rupees(p.goal)}" inputmode="numeric" placeholder="85,000"></div></div>
				${field("closes", "Closing date", p.closes, { type: "date", hint: "Optional.", attrs: `min="${today()}"` })}</div>
			${select("at_goal", "When the goal is reached", { stop: "Stop taking donations", keep: "Keep taking donations" }, p.at_goal)}
			<details class="apikeys" ${p.more_less ? raw("open") : ""}><summary>Say what happens if you raise more or less</summary><div class="stack"><div class="f"><textarea name="more_less" maxlength="600" aria-label="If you raise more or less" style="min-height:84px" placeholder="Anything extra buys filament. If we fall short, we buy a smaller printer.">${p.more_less}</textarea><small class="hint">Shown on the page, so donors know before they give.</small></div></div></details>
		</div>
	</div>
	${p.id && p.status !== "closed" ? html`<div class="edend">${draft ? html`<button class="btn danger sm" type="submit" form="pdel"><span class="lbl">Delete draft</span></button>` : html`<button class="btn line sm" type="button" data-open="shut"><span class="lbl">Close this page</span></button><small>Donors stop giving here. You can open it again.</small>`}</div>` : ""}
</div>
<div class="preview edp"><iframe title="How donors see it on a phone" data-live></iframe><p class="muted">How donors see it on a phone</p></div></div>
</form>
${p.id && draft ? html`<form id="pdel" method="post" action="/dash/pages/${p.id}/delete"></form>` : ""}
${p.id && p.status === "live" ? html`<dialog class="dlg" id="shut"><form method="post" action="/dash/pages/${p.id}/close" data-busy="Closing"><h2>Close “${p.title}”?</h2>
	<ul><li>The link still opens, and says the page has stopped taking donations.</li><li>Monthly gifts already running carry on until you stop them.</li><li>You can open it again any time.</li></ul>
	<div class="acts"><button class="btn ink sm" type="submit"><span class="lbl">Close page</span></button><button class="btn line sm" type="button" data-close><span class="lbl">Keep it open</span></button></div></form></dialog>` : ""}`, { js: ["editor"] });
}

// ---- Monthly donors ----

export function monthlyDonors(org, subs, { notice, err }) {
	const live = subs.filter((s) => s.status === "active" || s.status === "retrying");
	const state = (s) => ({
		active: ["Active", ""], retrying: ["Payment failed. Trying again", "no"], failed: [`Payment failed on ${dayMonth(s.changed_at)}`, "no"],
		stopped: [`Stopped by ${s.stopped_by === "org" ? "you" : "donor"}, ${dayMonth(s.changed_at)}`, "off"], ended: [`Ended ${dayMonth(s.changed_at)}`, "off"],
	})[s.status];
	return app(org, "donations", `Monthly donors, ${org.name}`, html`
<div class="mh"><h1>Donations</h1></div>
${donationTabs("monthly")}
${notice ? html`<p class="status" role="status">${notice}</p>` : ""}${errLine(err)}
<div class="total mtotal"><div class="k">Expected every month</div><div class="v">${inr(live.reduce((n, s) => n + s.amount, 0))}</div><div class="meta"><span>from <b>${live.length}</b> donor${live.length === 1 ? "" : "s"}</span></div></div>
<div class="ledger${subs.length ? " stacks" : ""}">${subs.length ? html`<table><thead><tr><th>Donor</th><th class="r">Every month</th><th class="hide-m">Since</th><th class="hide-m">Next payment</th><th>Status</th><th><span class="sr">Actions</span></th></tr></thead><tbody>
${subs.map((s) => { const [say, cls] = state(s); return html`<tr>
	<td><a class="who" href="/dash/donations/${s.donation_id}">${s.donor_name}</a><small>${s.purpose_detail || s.purpose || "Main donation page"}</small></td>
	<td class="r amt nw">${inr(s.amount)}</td><td class="hide-m nw">${longDate(s.started_at).replace(/^\d+ /, "")}</td><td class="hide-m nw">${s.next_on ? dayMonth(s.next_on) : "None"}</td><td><span class="st ${cls}">${say}</span></td>
	<td class="r">${s.status === "active" || s.status === "retrying" ? html`<button class="btn line sm" type="button" data-open="stop-${s.id}"><span class="lbl">Stop</span></button>`
		: s.status === "failed" ? (s.link_sent ? html`<small>Link sent ${dayMonth(s.link_sent)}</small>` : html`<form method="post" action="/dash/monthly/${s.id}/link" data-busy="Sending"><button class="btn line sm" type="submit"><span class="lbl">Send a new link</span></button></form>`) : ""}</td></tr>`; })}
</tbody></table>` : html`<div class="empty"><b>No monthly donors yet</b>On a page, set a gift to “Every month” or “Donor chooses”. Donors who pick it show up here.</div>`}</div>
${live.map((s) => html`<dialog class="dlg" id="stop-${s.id}"><form method="post" action="/dash/monthly/${s.id}/stop" data-busy="Stopping"><h2>Stop ${s.donor_name}'s monthly gift?</h2>
	<ul><li>No more payments of ${inr(s.amount)} are taken. Past donations and receipts stay.</li><li>It can't be switched back on. ${s.donor_name.split(/\s+/)[0]} would have to set up a new one.</li></ul>
	<div class="acts"><button class="btn red sm" type="submit"><span class="lbl">Stop monthly gift</span></button><button class="btn line sm" type="button" data-close><span class="lbl">Keep it</span></button></div></form></dialog>`)}`);
}
