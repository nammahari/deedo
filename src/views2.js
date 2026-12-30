// Views for managing donations, Form 113/114, settings tabs, plans and the designers.
// Same rules as views.js: semantic markup, feedback on the thing you touched.
import { atLeast, html, ID_TYPES, MODES, PLANS, planOf, raw, TYPES } from "./lib.js";
import { app, checked, doc, errLine, field, inr, longDate, mark, sel, select, shortDate, submit } from "./views.js";
import { activePlan, gstOn } from "./billing.js";
import { LANGS } from "./rx.js";
import { CONTACT } from "./config.js";

const when = (s, today) => `${shortDate(s, today)}, ${String(s).slice(11, 16)}`;

// ---- One donation: details, actions and history ----

const EVENT_TITLE = {
	paid: "Payment received", sent: "Receipt sent", failed: "Couldn't send", edited: "Donor details changed",
	refunded: "Refunded", form114: "Form 114 sent", blocked: "Foreign payment refunded", monthly: "Monthly gift",
};

export function donationPage(org, d, events, { notice, err, today }) {
	const refunded = d.status === "refunded";
	const idText = d.id_number ? (d.id_type === "aadhaar" ? `XXXX XXXX ${d.id_number.slice(-4)}` : d.id_number) : "None";
	return app(org, "donations", `${d.donor_name}, Donations`, html`
<a class="back" href="/dash?fy=${d.paid_at.slice(0, 4) >= "2000" ? fyOf(d.paid_at) : ""}">← Donations</a>
<div class="mh"><h1 class="nm">${d.donor_name}</h1>${refunded ? html`<span class="pill ref">Refunded</span>` : d.revised_at ? html`<span class="pill rev">Revised receipt</span>` : ""}</div>
${notice ? html`<p class="status" role="status">${notice}</p>` : ""}
${errLine(err)}
<div class="dgrid">
	<div class="card">
		<div class="big ${refunded ? "gone" : ""}">${inr(d.amount)}</div>
		<p class="muted">${MODES[d.mode]?.split(" / ")[0] || d.mode} on ${longDate(d.paid_at)}. ${refunded
			? `Refunded on ${longDate(d.refunded_at)}, so the receipt is cancelled and left out of Form 113.`
			: d.eligible_80g ? "Eligible for a tax deduction." : "Not eligible for a tax deduction."}</p>
		<dl class="facts">
			<div><dt>Receipt</dt><dd>${d.receipt_no || "None"}</dd></div>
			<div><dt>${d.rzp_payment_id ? "Razorpay payment" : "Reference"}</dt><dd>${d.rzp_payment_id || d.reference || "Not given"}</dd></div>
			<div><dt>Email</dt><dd>${d.donor_email || "Not given"}</dd></div>
			<div><dt>Phone</dt><dd>${d.donor_phone || "Not given"}</dd></div>
			<div><dt>${ID_TYPES[d.id_type] || "PAN"}</dt><dd>${idText}</dd></div>
			${d.purpose ? html`<div><dt>For</dt><dd>${d.purpose}${d.purpose_detail ? html`<br><small>${d.purpose_detail}</small>` : ""}</dd></div>` : ""}
			<div><dt>Donation type</dt><dd>${TYPES[d.type] || d.type}</dd></div>
		</dl>
		<div class="acts">
			${refunded ? "" : html`<a class="btn ink sm" href="/dash/donations/${d.id}/donor"><span class="lbl">Edit donor details</span></a>`}
			<a class="btn line sm" href="/r/${d.id}/${d.receipt_token}" target="_blank"><span class="lbl">Open receipt</span></a>
			${refunded ? "" : html`<form method="post" action="/dash/donations/${d.id}/resend" data-busy="Sending"><button class="btn line sm" type="submit" data-idle="Resend receipt"><span class="lbl">Resend receipt</span></button></form>`}
			<span class="grow"></span>
			${refunded ? "" : html`<button class="btn danger sm" type="button" data-open="refund"><span class="lbl">Issue refund</span></button>`}
		</div>
	</div>
	<section class="card hist" aria-label="History">
		<h2>History</h2>
		<ol>${events.map((e, i) => html`<li class="${i === 0 ? "now" : ""}"><b>${EVENT_TITLE[e.kind] || e.kind}</b>
			${String(e.detail).split("\n").map((l) => html`<span class="ln">${l}</span>`)}
			<small>${e.actor ? `${e.actor}, ` : ""}${when(e.created_at, today)}</small></li>`)}</ol>
		<p class="muted">History can't be edited or deleted.</p>
	</section>
</div>
${refunded ? "" : html`<dialog id="refund" class="dlg">
	<form method="post" action="/dash/donations/${d.id}/refund" data-busy="Refunding">
		<h2>Refund ${d.donor_name}'s ${inr(d.amount)}?</h2>
		${select("reason", "Reason", { "Donor asked for it": "Donor asked for it", "Paid twice": "Paid twice", "Wrong amount": "Wrong amount", "Foreign contribution": "Foreign contribution", Other: "Other" })}
		<ul>
			<li>${d.rzp_payment_id ? html`Razorpay sends ${inr(d.amount)} back to where it came from. It usually arrives in 5 to 7 days.` : "This donation came in outside Deedo. Return the money yourself; this records the refund."}</li>
			<li>Receipt ${d.receipt_no} is cancelled${d.donor_email ? ", and the donor is told by email" : ""}.</li>
			<li>The donation comes off your Form 113 for ${fyOf(d.paid_at)}.</li>
		</ul>
		<div class="acts"><button class="btn red sm" type="submit" data-idle="Refund ${inr(d.amount)}"><span class="lbl">Refund ${inr(d.amount)}</span></button>
			<button class="btn line sm" type="button" data-close><span class="lbl">Keep donation</span></button></div>
	</form>
</dialog>`}`);
}

const fyOf = (s) => {
	const y = Number(String(s).slice(0, 4)), m = Number(String(s).slice(5, 7));
	const st = m >= 4 ? y : y - 1;
	return `${st}-${String(st + 1).slice(2)}`;
};

// ---- Form 113 and Form 114 ----

export function formsPage(org, { fy, check, certs, donors, notice, err, today }) {
	const end = Number(fy.slice(0, 4)) + 1, days = Math.round((Date.parse(`${end}-05-31`) - Date.parse(today)) / 86400000);
	const matched = certs.filter((c) => c.pan), unsent = matched.filter((c) => !c.sent_at && c.donor_email);
	return app(org, "donations", `Form 113 and 114, ${fy}`, html`
<a class="back" href="/dash?fy=${fy}">← Donations</a>
<div class="mh"><h1>Form 113 and 114 for ${fy}</h1><span class="muted">${days >= 0 ? `Due 31 May ${end}, ${days} day${days === 1 ? "" : "s"} left` : `Was due 31 May ${end}`}</span></div>
${notice ? html`<p class="status" role="status">${notice}</p>` : ""}${errLine(err)}
<div class="steps">
	<div class="step"><span class="n">1</span><div class="card">
		<h2>File Form 113</h2><p class="sub">The statement of donations you file on the income tax portal.</p>
		<ul class="checks">
			<li class="${check.ready ? "" : "skip"}"><i>${check.ready ? "✓" : "–"}</i><span><b>${check.ready} donation${check.ready === 1 ? "" : "s"}</b> ready, checked against the template's rules</span></li>
			${check.problems.length ? html`<li class="bad"><i>!</i><span><b>${check.problems.length}</b> need${check.problems.length === 1 ? "s" : ""} fixing before they can go in</span><a href="#fix">Show</a></li>` : ""}
			${check.refunded ? html`<li class="skip"><i>–</i><span><b>${check.refunded} refunded</b> left out</span></li>` : ""}
			${check.notEligible ? html`<li class="skip"><i>–</i><span><b>${check.notEligible} not eligible</b> (large cash or in kind) left out</span></li>` : ""}
			${check.orgIssues.map((x) => html`<li class="bad"><i>!</i><span>${x.text}</span><a href="${x.href}">Fix</a></li>`)}
		</ul>
		${check.problems.length ? html`<ul class="fix" id="fix">${check.problems.slice(0, 50).map((p) => html`<li><a href="/dash/donations/${p.id}/donor">${p.name}</a><span>${p.issue}</span></li>`)}</ul>` : ""}
		${check.ready ? html`<div class="acts"><a class="btn ink sm" href="/dash/export/form-113?fy=${fy}" data-download="Downloaded" data-idle="Download Form 113"><span class="lbl">Download Form 113</span></a>
			<span class="muted">${check.problems.length
				? `Has the ${check.ready} ready donation${check.ready === 1 ? "" : "s"} only. Fix the rest and download again before you file.`
				: "Then upload it on the income tax portal under e-File, Income Tax Forms."}</span></div>`
			: html`<p class="muted acts">Download opens once a donation is ready. Fix the ones above first.</p>`}
	</div></div>
	<div class="step" id="certs"><span class="n">2</span><div class="card">
		<h2>Send Form 114 to donors</h2><p class="sub">About a day after you file, the portal makes a certificate for each donor. Download them there, add them here, and Deedo sends each one to the right donor.</p>
		<form class="drop" method="post" action="/dash/forms/114?fy=${fy}" enctype="multipart/form-data" data-busy="Reading certificates" data-drop>
			<span class="fi">ZIP</span><div><b>Add the ZIP or PDFs from the portal</b><span class="muted">Drop them here or choose files. Each is matched to a donor by PAN.</span></div>
			<input type="file" name="files" accept=".zip,.pdf" multiple required aria-label="Certificates">
			<button class="btn line sm" type="submit" data-idle="Add"><span class="lbl">Add</span></button>
		</form>
		${certs.length ? html`<div class="match"><table>
			<thead><tr><th>File</th><th>Donor</th><th class="r">Amount</th><th>Status</th></tr></thead>
			<tbody>${certs.map((c) => html`<tr>
				<td><a href="/dash/forms/114/${c.id}" target="_blank">${c.file_name}</a></td>
				<td>${c.pan ? html`${c.donor_name}<small>${c.pan}</small>` : html`<form class="assign" method="post" action="/dash/forms/114/assign?fy=${fy}"><input type="hidden" name="cert" value="${c.id}">
					<select name="pan" aria-label="Donor for ${c.file_name}"><option value="">Choose the donor</option>${donors.map((x) => html`<option value="${x.pan}">${x.name}, ${x.pan}</option>`)}</select>
					<button class="btn line sm" type="submit"><span class="lbl">Match</span></button></form>`}</td>
				<td class="r amt">${c.amount ? inr(c.amount) : ""}</td>
				<td>${c.sent_at ? html`<span class="ok-dot">Sent ${shortDate(c.sent_at, today)}</span>` : !c.pan ? html`<span class="ok-dot no">Not matched</span>` : c.donor_email ? html`<span class="ok-dot wait">Ready</span>` : html`<span class="ok-dot no">No email</span>`}</td>
			</tr>`)}</tbody></table></div>` : ""}
		${unsent.length ? html`<form class="acts" method="post" action="/dash/forms/114/send?fy=${fy}" data-busy="Sending">
			<button class="btn blue sm" type="submit" data-idle="Send to ${unsent.length} donor${unsent.length === 1 ? "" : "s"}"><span class="lbl">Send to ${unsent.length} donor${unsent.length === 1 ? "" : "s"}</span></button></form>` : ""}
	</div></div>
</div>`);
}

// ---- Settings ----

const TAB_NAMES = { organisation: "Organisation", payments: "Payments", compliance: "Compliance", website: "Website", receipts: "Receipts", plan: "Plan" };

export function settingsTab(org, tab, o) {
	const body = { organisation, payments, compliance, website, receipts, plan }[tab](org, o);
	return app(org, "settings", `${TAB_NAMES[tab]}, Settings`, html`
<div class="mh"><h1>Settings</h1></div>
<nav class="tabs" aria-label="Settings">${Object.entries(TAB_NAMES).map(([k, n]) => html`<a href="/dash/settings/${k}" ${k === tab ? raw('aria-current="page"') : ""}>${n}</a>`)}</nav>
${o.err && !(tab === "plan" && o.v.plan) ? html`<p class="err-line" role="alert" data-shake>${o.err}</p>` : ""}
${o.notice && o.notice !== "Saved." ? html`<p class="status" role="status">${o.notice}</p>` : ""}
${body}`);
}

const saveBar = (o, text = "Save") => html`<div class="foot">${submit(text, { done: o.notice === "Saved." ? "Saved" : "" })}</div>`;
const locked = (org, plan, what) => atLeast(org, plan) ? "" : html`<p class="planbar"><span><b>${what}</b> on ${PLANS[plan].name}.</span><a href="/dash/settings/plan">See plans</a></p>`;

function organisation(org, o) {
	return html`<form method="post" class="page-form" data-busy="Saving" novalidate>
	<div class="card stack">
		${field("name", "Name", org.name, { required: true })}
		${field("address", "Address", org.address, { hint: "Printed on receipts." })}
		<div class="f"><label for="about">About</label><textarea id="about" name="about">${org.about}</textarea><small class="hint">Shown on your donation page. One or two lines works best.</small></div>
		<div class="grid2">${field("email", "Email", org.email, { type: "email", attrs: 'data-rule="email"' })}${field("phone", "Phone", org.phone)}</div>
		<div class="grid2">${field("pan", "Organisation PAN", org.pan, { attrs: 'data-rule="pan" data-upper="1" maxlength="10"' })}
			${field("receipt_prefix", "Receipt prefix", org.receipt_prefix, { required: true, hint: `${org.receipt_prefix || "GRT"} gives ${org.receipt_prefix || "GRT"}/2026-27/0001.`, attrs: 'data-upper="1"' })}</div>
	</div>${saveBar(o)}</form>`;
}

function payments(org, o) {
	const keys = org.rzp_key_id && org.rzp_secret;
	return html`<form method="post" class="page-form" data-busy="Saving" novalidate>
	<div class="card stack"><div><h2>Razorpay</h2><p class="sub">Donations are paid into your own Razorpay account. Deedo takes no cut; Razorpay charges its usual fee.</p></div>
		${org.rzp_access ? connected(org, o) : html`
		<div class="rzp"><div class="rzp-a">${keys
			? html`<b><i class="dot on"></i>Connected with API keys</b><small>Key <span class="mono">${org.rzp_key_id}</span>. Connecting with Razorpay replaces the keys.</small>`
			: html`<b><i class="dot"></i>Not connected</b><small>Donors see “Donations not open yet” until you connect.</small>`}</div>
			<a class="btn ${keys ? "line" : "ink"} sm" href="/dash/razorpay/connect">Connect with Razorpay</a></div>
		<p class="muted">You'll log in to Razorpay and click Allow. You can disconnect any time.</p>
		<details class="apikeys" ${/Key ID|secret/i.test(o.err || "") ? raw("open") : ""}><summary>${keys ? "Change API keys" : "Use API keys instead"}</summary><div class="stack">
			<p class="muted">For accounts that can't use Connect. In Razorpay, add a webhook for <b>payment.captured</b>${atLeast(org, "growth") ? html`, <b>subscription.charged</b>, <b>pending</b>, <b>halted</b>, <b>cancelled</b> and <b>completed</b>` : ""} pointing here, with a secret of your choice.</p>
			<div class="copyrow"><div class="code" id="hook">${o.hookUrl}</div><button class="btn line sm" type="button" data-copy="${o.hookUrl}" data-idle="Copy" data-flash="hook"><span class="lbl">Copy</span></button></div>
			${field("rzp_key_id", "Key ID", org.rzp_key_id, { attrs: 'placeholder="rzp_live_…"' })}
			<div class="grid2">${field("rzp_secret", "Key secret", "", { type: "password", hint: org.rzp_secret ? "Saved. Leave blank to keep it." : "" })}
				${field("rzp_hook_secret", "Webhook secret", "", { type: "password", hint: org.rzp_hook_secret ? "Saved. Leave blank to keep it." : "" })}</div>
		</div></details>`}
	</div>
	<div class="card stack"><div class="trow"><span><b>Monthly giving on your main page</b><small class="muted">Donors can give every month with UPI Autopay or a card. Each payment gets its own receipt. On your other pages, you choose this for each gift.</small></span>
		<label class="toggle"><input type="checkbox" name="monthly" value="1" ${checked(org.monthly)} ${atLeast(org, "growth") ? "" : raw("disabled")}><i></i></label></div>
		${locked(org, "growth", "Monthly giving is")}</div>
	${saveBar(o)}</form>
	${org.rzp_access && !org.rzp_revoked_at ? html`<dialog id="disconnect" class="dlg">
	<form method="post" action="/dash/razorpay/disconnect" data-busy="Disconnecting">
		<h2>Disconnect Razorpay?</h2>
		<ul>
			<li>Your donation page shows “Donations not open yet” until you connect again.</li>
			<li>Donations already received, receipts and Form 113 stay as they are.</li>
			<li>Refunds and monthly giving stop working until you reconnect.</li>
		</ul>
		<div class="acts"><button class="btn red sm" type="submit" data-idle="Disconnect"><span class="lbl">Disconnect</span></button>
			<button class="btn line sm" type="button" data-close><span class="lbl">Stay connected</span></button></div>
	</form>
</dialog>` : ""}`;
}

// The OAuth connection: live, or lost (revoked in Razorpay, or a refresh that failed).
function connected(org, o) {
	if (org.rzp_revoked_at) {
		return html`<div class="rzp lost"><div class="rzp-a"><b><i class="dot"></i>Disconnected</b><small>Deedo lost access to Razorpay on ${longDate(org.rzp_revoked_at)}. Donations are paused.</small></div>
			<a class="btn ink sm" href="/dash/razorpay/connect">Reconnect</a></div>`;
	}
	const fresh = (o.notice || "").startsWith("Razorpay is connected");
	return html`<div class="rzp${fresh ? " fresh" : ""}"><div class="rzp-a"><b><i class="dot on"></i>Connected</b>
			<small>Account <span class="mono">${org.rzp_account_id}</span>${org.rzp_connected_by ? `, connected by ${org.rzp_connected_by}` : ""}${org.rzp_connected_at ? ` on ${longDate(org.rzp_connected_at)}` : ""}</small></div>
			<button class="btn line sm" type="button" data-open="disconnect">Disconnect</button></div>
		<p class="muted">Payments, refunds and monthly giving go through this account. Razorpay tells us about payments directly, so there's no webhook to set up.</p>`;
}

function compliance(org, o) {
	const to = org.urn_80g_to, left = to ? Math.round((Date.parse(to) - Date.parse(o.today)) / 86400000) : null;
	return html`<form method="post" class="page-form" data-busy="Saving" novalidate>
	<div class="card stack"><div><h2>80G approval</h2><p class="sub">Printed on every receipt. We email you six months before it runs out.</p></div>
		<div class="grid2">${field("urn_80g", "Approval number (URN)", org.urn_80g, { attrs: 'data-upper="1"', hint: "Leave blank if you don't have 80G approval." })}
			${select("urn_80g_type", "Approval type", { regular: "Regular (5 years)", provisional: "Provisional (3 years)" }, org.urn_80g_type)}</div>
		<div class="grid2">${field("urn_80g_from", "Valid from", org.urn_80g_from || org.urn_80g_date, { type: "date" })}${field("urn_80g_to", "Valid until", org.urn_80g_to, { type: "date" })}</div>
		${left !== null && left < 183 ? html`<p class="callout ${left < 0 ? "bad" : "warn"}"><span><b>${left < 0 ? `Your approval ended on ${longDate(to)}.` : `Your approval ends on ${longDate(to)}.`}</b> ${left < 0 ? "Receipts now say they aren't eligible for a deduction until you add the renewed approval." : "Apply for renewal on the income tax portal before then, or receipts after it stop being eligible."}</span></p>` : ""}
	</div>
	<div class="card stack"><div><h2>Foreign donations</h2><p class="sub">Without FCRA registration, you can't accept money from foreign citizens or foreign cards.</p></div>
		<label class="opt"><input type="radio" name="fcra" value="0" ${checked(!org.fcra)}><span><b>We don't have FCRA registration</b><small class="muted">Foreign card payments are refunded automatically, and you're told. NRIs can still give with Indian UPI or Indian cards.</small></span></label>
		<label class="opt"><input type="radio" name="fcra" value="1" ${checked(org.fcra)}><span><b>We have FCRA registration</b><small class="muted">Add your FCRA number. Foreign money must reach your FCRA account at SBI, New Delhi Main Branch, so connect that account's Razorpay.</small></span></label>
		<div data-show-if="fcra=1">${field("fcra_no", "FCRA registration number", org.fcra_no)}</div>
	</div>
	<div class="card stack"><h2>Donor ID numbers</h2>
		<p class="callout"><span>Receipts show only the last 4 digits of an Aadhaar number. Form 113 needs the full number, so it is stored with the donation.</span></p></div>
	${saveBar(o)}</form>`;
}

function website(org, o) {
	const link = `${o.base}/d/${org.slug}`;
	const button = `<a class="deedo-button" href="${link}">Donate</a>\n<script src="${o.base}/static/button.js" async></script>`;
	const embed = `<div data-deedo="${org.slug}"></div>\n<script src="${o.base}/static/embed.js" async></script>`;
	const amounts = String(org.form_amounts || "500,1000,2500").split(",");
	return html`<div class="split">
	<div class="page-form" style="margin-top:0">
		${atLeast(org, "pro") ? html`
		<div class="card stack"><div><h2>Donation form on your site</h2><p class="sub">Paste this where you want the form. Donors give without leaving your site.</p></div>
			<div class="snip" id="embed">${embed}</div>
			<div class="row"><button class="btn ink sm" type="button" data-copy="${embed}" data-idle="Copy code" data-flash="embed"><span class="lbl">Copy code</span></button>
				<a class="btn line sm" href="mailto:?subject=${encodeURIComponent("Add our donation form to the website")}&body=${encodeURIComponent(`Please paste this where the donation form should go:\n\n${embed}`)}"><span class="lbl">Email to your web developer</span></a></div></div>`
		: html`
		<div class="card stack"><div><h2>Donate button</h2><p class="sub">Paste this where you want the button. It opens your donation page on Deedo.</p></div>
			<div class="snip" id="btn">${button}</div>
			<div class="row"><button class="btn ink sm" type="button" data-copy="${button}" data-idle="Copy code" data-flash="btn"><span class="lbl">Copy code</span></button></div></div>
		<p class="planbar"><span><b>Show the donation form on your own site.</b> Pro embeds it with Deedo's look. Growth uses your colours, font and logo.</span><a href="/dash/settings/plan">See plans</a></p>`}
		<form method="post" class="card stack" data-busy="Saving" novalidate><div><h2>What the form asks</h2>${atLeast(org, "growth") ? "" : html`<p class="sub">The form uses Deedo's look${atLeast(org, "pro") ? " on Pro" : ""}.</p>`}</div>
			${field("form_heading", "Heading", org.form_heading, { attrs: `placeholder="Support ${org.name}"` })}
			${field("form_amounts", "Amounts in rupees", amounts.join(", "), { hint: "Up to four, separated by commas." })}
			<div class="trow"><span><b>Let donors type their own amount</b></span><label class="toggle"><input type="checkbox" name="form_other" value="1" ${checked(org.form_other)}><i></i></label></div>
			${atLeast(org, "growth") ? html`<div class="grid2">
				<div class="f"><label for="brand_color">Colour</label><div class="box"><input id="brand_color" name="brand_color" type="color" value="${org.brand_color || "#1F5BFF"}"></div><small class="hint">Used on the form, your page and receipts.</small></div>
				${select("brand_font", "Font", Object.fromEntries(["", "Geist", "Georgia", "Inter", "Merriweather", "Poppins", "Noto Sans", "Noto Serif"].map((x) => [x, x || "Deedo's font"])), org.brand_font)}</div>` : ""}
			<div class="foot">${submit("Save", { done: o.notice ? "Saved" : "" })}</div>
		</form>
		${atLeast(org, "growth") ? html`
		<div class="card stack"><div><h2>Logo</h2><p class="sub">PNG, JPEG or WebP, up to 1 MB. Replaces the Deedo logo everywhere.</p></div>
			${uploadRow(org, "logo", "Upload logo")}</div>
		<div class="card stack"><div><h2>Form design</h2><p class="sub">Drag and drop, write HTML, or describe it to AI. No Deedo branding on Growth.</p></div>
			<div class="row"><a class="btn ink sm" href="/dash/design/form"><span class="lbl">Open designer</span></a><a class="btn line sm" href="/dash/design/form?mode=html"><span class="lbl">Edit HTML</span></a>
			<a class="btn line sm" href="/dash/design/form?ai=1"><span class="lbl">Design with AI</span></a></div>
			<small class="muted">${o.designs.form ? `Your design, saved ${shortDate(o.designs.form.updated_at, o.today)} by ${o.designs.form.updated_by}.` : "Using the standard form."}</small></div>`
		: locked(org, "growth", "Your own colours, font, logo and form design are")}
	</div>
	<div class="preview"><iframe src="/d/${org.slug}?embed=1&preview=1" title="Preview of your donation form" loading="lazy"></iframe><p class="muted">How it looks on your site</p></div>
</div>`;
}

function uploadRow(org, what, label) {
	const key = org[`${what}_key`];
	return html`<form class="slot" method="post" action="/dash/settings/upload/${what}" enctype="multipart/form-data" data-busy="Uploading" data-autosubmit>
		<span class="pv ${what}">${key ? html`<img src="/${key}" alt="">` : ""}</span>
		<span class="tx"><b>${key ? `Change ${what}` : label}</b><small class="muted">PNG with a clear background works best.</small></span>
		<input type="file" name="file" accept="image/png,image/jpeg,image/webp" aria-label="${label}">
		${key ? html`<button class="linkish" type="submit" formaction="/dash/settings/remove/${what}" formenctype="application/x-www-form-urlencoded">Remove</button>` : ""}
	</form>`;
}

function receipts(org, o) {
	const langs = String(org.langs || "en").split(",");
	return html`<form method="post" class="page-form" data-busy="Saving" novalidate>
	<div class="card stack"><div class="trow"><span><b>Send receipts on WhatsApp</b><small class="muted">To donors who give a phone number. Email still goes too.${org.plan === "growth" && org.wa_phone_id ? " From your own number." : " From Deedo Receipts, a verified business number, on your behalf."}</small></span>
		<label class="toggle"><input type="checkbox" name="wa_receipts" value="1" ${checked(org.wa_receipts)} ${atLeast(org, "pro") ? "" : raw("disabled")}><i></i></label></div>
		${locked(org, "pro", "WhatsApp receipts are")}
		${org.plan === "growth" && !org.wa_phone_id ? html`<p class="callout"><span><b>Send from your own number.</b> On Growth we set this up with you: Meta verifies your organisation, you add a number that isn't on WhatsApp yet, and we get the receipt message approved. <a href="mailto:${CONTACT}?subject=WhatsApp%20number%20for%20${encodeURIComponent(org.name)}">Ask us to set it up</a></span></p>` : ""}
	</div>
	<div class="card stack"><div><h2>Languages</h2><p class="sub">Pick one or more. Each label on the receipt shows in every language you pick.</p></div>
		<div class="langs">${Object.entries(LANGS).map(([k, n]) => html`<label class="chk"><input type="checkbox" name="langs" value="${k}" ${checked(langs.includes(k))} ${atLeast(org, "pro") ? "" : raw("disabled")}><i></i>${n}</label>`)}</div>
		${locked(org, "pro", "Receipts in your language are")}
	</div>
	<div class="card stack"><h2>Signatory and note</h2>
		<div class="grid2">${field("signatory", "Signatory", org.signatory, { attrs: 'placeholder="Name of the trustee or secretary"' })}${field("signatory_title", "Designation", org.signatory_title, { attrs: 'placeholder="Managing trustee"' })}</div>
		<div class="f"><label for="thanks_note">Thank-you note</label><textarea id="thanks_note" name="thanks_note" maxlength="300" placeholder="Thank you, {first name}. Your gift keeps our work going.">${org.thanks_note}</textarea><small class="hint">Printed on every receipt.</small></div>
	</div>
	${saveBar(o)}</form>
	<div class="page-form"><div class="card stack"><div><h2>Signature and seal</h2><p class="sub">Printed as you upload them. Without them, the receipt names who issued it.</p></div><div class="grid2">${uploadRow(org, "signature", "Upload signature")}${uploadRow(org, "seal", "Upload seal")}</div></div>
	${atLeast(org, "growth") ? html`<div class="card stack"><div><h2>Receipt design</h2><p class="sub">Drag and drop, write HTML, or describe it to AI.</p></div>
		<div class="row"><a class="btn ink sm" href="/dash/design/receipt"><span class="lbl">Open designer</span></a><a class="btn line sm" href="/dash/design/receipt?mode=html"><span class="lbl">Edit HTML</span></a>
		<a class="btn line sm" href="/dash/design/receipt?ai=1"><span class="lbl">Design with AI</span></a><a class="btn line sm" href="/dash/design/receipt/sample" target="_blank"><span class="lbl">See a sample</span></a></div>
		<small class="muted">${o.designs.receipt ? `Your design, saved ${shortDate(o.designs.receipt.updated_at, o.today)} by ${o.designs.receipt.updated_by}.` : "Using the standard receipt."}</small></div>`
	: html`<p class="planbar"><span><b>Design your own receipt.</b> On Growth: drag and drop, HTML, or AI.</span><a href="/dash/design/receipt/sample" target="_blank">See the standard receipt</a></p>`}</div>`;
}

function plan(org, o) {
	const b = o.bill, cur = activePlan(org, o.today), meta = planOf(org);
	const item = (t) => html`<li${t.startsWith("+") ? raw(' class="plus"') : ""}>${t.replace(/^\+/, "")}</li>`;
	const rs = (p) => `₹${(p / 100).toLocaleString("en-IN")}`;
	const daysLeft = org.plan_until ? Math.round((Date.parse(org.plan_until) - Date.parse(o.today)) / 86400000) : Infinity;
	const card = (key, who, items) => {
		const p = PLANS[key], on = cur === key, q = b.quotes[key];
		const action = on
			? (org.plan_until && daysLeft <= 30 ? html`<button class="btn ink sm" type="button" data-open="pay-${key}"><span class="lbl">Renew for ${rs(q.total)}</span></button>`
				: html`<span class="btn line sm off"><span class="lbl">Current plan</span></span>`)
			: key === "free" ? ""
			: q.err ? html`<span class="btn line sm off" title="${q.err}"><span class="lbl">After ${PLANS[cur].name} ends</span></span>`
			: html`<button class="btn ${key === "pro" ? "ink" : "line"} sm" type="button" data-open="pay-${key}"><span class="lbl">Move to ${p.name}</span></button>`;
		const sub = !p.price ? "" : on && org.plan_until ? html`<p class="until">Paid until ${longDate(org.plan_until)}</p>` : html`<p class="gst">+ ${rs(gstOn(key))} GST, so ${rs(p.price * 100 + gstOn(key))} a year</p>`;
		return html`<div class="plan${on ? " cur" : ""}"><div class="nm">${p.name}${on ? html`<span class="muted">Your plan</span>` : ""}</div>
		<div class="price">₹${p.price.toLocaleString("en-IN")}${p.price ? html`<small> /year</small>` : ""}</div>${sub}<p class="who">${who}</p><ul>${items.map(item)}</ul>${action}</div>`;
	};
	const dialog = (key) => {
		const q = b.quotes[key];
		if (q.err) return "";
		const v = o.v.plan === key ? o.v : {};
		const renew = cur === key;
		return html`<dialog class="dlg bill" id="pay-${key}" ${o.err && v.plan ? raw("data-autoopen") : ""}><form method="post" action="/dash/plan/pay" data-busy="Opening Razorpay">
		<input type="hidden" name="plan" value="${key}">
		<h2>${renew ? `Renew ${PLANS[key].name}` : `Move to ${PLANS[key].name}`}</h2>
		${o.err && v.plan ? html`<p class="err-line" role="alert" data-shake>${o.err}</p>` : ""}
		<div class="billto"><b>${org.name}</b><span>${org.address || "No address yet"} <a href="/dash/settings/organisation">${org.address ? "Change" : "Add address"}</a></span></div>
		<dl class="lines">
			<div><dt>${PLANS[key].name}, ${shortRange(q.from, q.to)}</dt><dd>${rs(q.base)}</dd></div>
			${q.credit ? html`<div><dt>Unused days of ${PLANS[cur].name}</dt><dd>−${rs(q.credit)}</dd></div>` : ""}
			<div><dt>GST 18%</dt><dd>${rs(q.gst)}</dd></div>
			<div class="tot"><dt>Total</dt><dd>${rs(q.total)}</dd></div>
		</dl>
		<div class="grid2">
			<div class="f"><label for="gstin-${key}">GSTIN <span class="muted">if registered</span></label><div class="box"><input id="gstin-${key}" name="gstin" value="${v.gstin ?? org.gstin}" maxlength="15" placeholder="33AAATA1234C1Z5" data-upper="1" autocomplete="off"></div>
				<small class="hint">So you can claim the GST back.</small></div>
			<div class="f"><label for="state-${key}">State</label><select id="state-${key}" name="state"><option value="">Choose</option>${b.states.map((s) => html`<option ${sel(s === b.state)}>${s}</option>`)}</select>
				<small class="hint">Decides how GST is split.</small></div>
		</div>
		<div class="acts"><button class="btn ink" type="submit"><span class="lbl">Pay ${rs(q.total)}</span></button><button class="btn line" type="button" data-close><span class="lbl">Cancel</span></button></div>
		<p class="payfine">UPI, card or net banking through Razorpay. ${PLANS[key].name} ${renew ? "continues" : "starts as soon as the payment goes through"} and runs until ${longDate(q.to)}. The tax invoice is emailed to you and kept below.</p>
		</form></dialog>`;
	};
	const over = meta.receipts !== Infinity && o.receipts > meta.receipts;
	const ending = cur !== "free" && org.plan_until && daysLeft <= 30;
	return html`
${b.paid && org.plan_until ? html`<p class="status" role="status">${PLANS[org.plan].name} is on until ${longDate(org.plan_until)}. The tax invoice is in your email and below.</p>` : ""}
${ending ? html`<p class="callout warn"><span><b>${PLANS[cur].name} ends on ${longDate(org.plan_until)}.</b> Renew to keep it another year. If you don't, you move to Free; receipts keep going out and nothing is deleted.</span></p>` : ""}
<div class="usage"><div class="card"><div class="k">Receipts this month</div><div class="v">${o.receipts}${meta.receipts === Infinity ? "" : ` of ${meta.receipts}`}</div>
	${meta.receipts === Infinity ? "" : html`<div class="meter2"><i style="width:${Math.min(100, (o.receipts / meta.receipts) * 100)}%"></i></div>`}</div>
	<div class="card"><div class="k">AI impact reports this year</div><div class="v">${meta.ai ? `${org.ai_year === fyOf(o.today) ? org.ai_used : 0} of ${meta.ai}` : "Not on Free"}</div></div></div>
${over ? html`<p class="callout warn"><span><b>You've issued more than ${meta.receipts} receipts this month.</b> Every receipt still goes out. Move to Pro to keep it that way.</span></p>` : ""}
<div class="plans">
	${card("free", "For small groups starting to take donations online.", ["100 receipts a month", "Pages with goals and gift options", "Form 113 check and Form 114 sending", "Refunds and receipt history", "Donate button for your website"])}
	${card("pro", "For trusts with regular donors.", ["+Everything in Free, and", "Unlimited receipts", "Donation form on your own website", "WhatsApp receipts from Deedo's number", "Receipts in Indian languages", "4 AI impact reports a year"])}
	${card("growth", "For NGOs that want their own branding.", ["+Everything in Pro, and", "Your colours, font and logo, no Deedo branding", "WhatsApp from your own number", "Form and receipt designer: drag and drop, HTML or AI", "Monthly giving with UPI Autopay", "12 AI impact reports a year"])}
</div>
${b.invoices.length ? html`<h2 class="invh">Invoices</h2><div class="card inv"><table>
	<thead><tr><th>Date</th><th>Invoice</th><th class="hide-m">For</th><th class="r">Amount</th><th><span class="sr">Download</span></th></tr></thead>
	<tbody>${b.invoices.map((i) => html`<tr><td>${longDate(i.paid_at)}</td><td>${i.no}</td><td class="hide-m">${PLANS[i.plan].name}, ${shortRange(i.period_from, i.period_to)}</td><td class="r">${rs(i.total)}</td>
	<td class="r"><a href="/dash/plan/invoice/${i.id}.pdf" data-download="Downloaded" data-idle="Download PDF">Download PDF</a></td></tr>`)}</tbody></table></div>` : ""}
<p class="always">Going over 100 receipts on Free never stops a receipt. Every plan keeps your full history and can export it. Deedo takes no cut of donations; Razorpay charges its usual fee.</p>
${dialog("pro")}${dialog("growth")}`;
}

const MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayShort = (d) => { const [y, m, dd] = d.split("-"); return `${Number(dd)} ${MON3[Number(m) - 1]} ${y}`; };
const shortRange = (a, b) => `${dayShort(a)} to ${dayShort(b)}`;

// Opens Razorpay for a plan payment, like the donation checkout.
export function planCheckout(org, inv, key, orderId) {
	if (!key) return doc("Test payment", html`<form class="solo" method="post" action="/dash/plan/verify" data-busy="Confirming">
	<div class="d-top">${mark()}<span>Test mode. No real money moves.</span></div><div class="amount"><div class="v">₹${(inv.total / 100).toLocaleString("en-IN")}</div></div>
	<input type="hidden" name="razorpay_order_id" value="${orderId}"><input type="hidden" name="razorpay_payment_id" value="pay_test_inv_${inv.id}"><input type="hidden" name="razorpay_signature" value="test">
	<div class="dock"><button class="btn blue wide" type="submit"><span class="lbl">Simulate payment</span></button></div></form>`);
	const opts = { key, order_id: orderId, amount: inv.total, currency: "INR", name: "Deedo", description: `${PLANS[inv.plan].name}, ${shortRange(inv.period_from, inv.period_to)}`,
		prefill: { email: org.email, contact: org.phone }, notes: { org: org.slug }, theme: { color: "#1F5BFF" } };
	return doc("Pay for Deedo", html`
<div class="solo">
	<div class="d-top">${mark()}</div>
	<div class="pad" style="padding-top:22px"><div class="org"><div class="ava">${org.name.slice(0, 1)}</div><div><b>Deedo ${PLANS[inv.plan].name}</b><small>${org.name}</small></div></div></div>
	<div class="amount"><div class="v">₹${(inv.total / 100).toLocaleString("en-IN")}</div></div>
	<form id="done" method="post" action="/dash/plan/verify"><input type="hidden" name="razorpay_order_id"><input type="hidden" name="razorpay_payment_id"><input type="hidden" name="razorpay_signature"></form>
	<div class="dock">
		<p class="err-line" id="gone" role="alert" hidden>Payment not finished. If money left your account, your plan turns on within a few minutes.</p>
		<button id="pay" class="btn blue wide" type="button" data-state="busy"><span class="lbl">Waiting for payment</span></button>
		<a class="btn line wide" href="/dash/settings/plan"><span class="lbl">Back to plans</span></a>
	</div>
</div>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script>
addEventListener("DOMContentLoaded", () => {
	const opts = ${raw(JSON.stringify(opts).replace(/</g, "\\u003c"))};
	const pay = document.getElementById("pay"), gone = document.getElementById("gone");
	if (typeof Razorpay === "undefined") { gone.textContent = "Couldn't reach Razorpay. Check your connection and try again."; gone.hidden = false; label(pay, "Reload"); pay.onclick = () => location.reload(); return; }
	let sent = false;
	opts.handler = (r) => {
		sent = true;
		const f = document.getElementById("done");
		for (const k of ["razorpay_order_id", "razorpay_payment_id", "razorpay_signature"]) f.elements[k].value = r[k] || "";
		label(pay, "Confirming", { state: "busy" });
		f.submit();
	};
	opts.modal = { ondismiss: () => { if (!sent) { gone.hidden = false; label(pay, "Pay ₹${(inv.total / 100).toLocaleString("en-IN")}"); } } };
	const rzp = new Razorpay(opts);
	pay.onclick = () => { gone.hidden = true; label(pay, "Waiting for payment", { state: "busy" }); rzp.open(); };
	rzp.open();
});
</script>`);
}

// ---- Designers ----

export function designer(org, kind, { design, mode, ai, parts }) {
	const title = kind === "form" ? "Donation form design" : "Receipt design";
	const state = { kind, blocks: design?.blocks ? JSON.parse(design.blocks) : null, html: design?.html || "", mode, ai, org: { name: org.name, slug: org.slug, color: org.brand_color || "#1F5BFF", font: org.brand_font || "", logo: org.logo_key ? `/${org.logo_key}` : "" }, parts };
	return doc(`${title}, ${org.name}`, html`
<div class="ed" data-kind="${kind}">
	<header class="ebar">
		${mark("/dash")}<span class="t">${title}</span><span class="grow"></span>
		<div class="seg" role="tablist" aria-label="Editor"><button type="button" role="tab" data-mode="visual" aria-selected="${mode !== "html"}">Visual</button><button type="button" role="tab" data-mode="html" aria-selected="${mode === "html"}">HTML</button></div>
		<span class="grow"></span>
		<button class="btn line sm" type="button" data-ai aria-keyshortcuts="Meta+K Control+K"><span class="lbl">Ask AI</span></button>
		<span class="muted saved" aria-live="polite">${design ? "Saved" : "Standard design"}</span>
		<a class="btn line sm" href="${kind === "form" ? `/d/${org.slug}?preview=1` : "/dash/design/receipt/sample"}" target="_blank"><span class="lbl">Preview</span></a>
		<button class="btn ink sm" type="button" data-publish data-idle="Publish"><span class="lbl">Publish</span></button>
		<a class="btn line sm" href="/dash/settings/${kind === "form" ? "website" : "receipts"}"><span class="lbl">Done</span></a>
	</header>
	<div class="ebody">
		<aside class="pane palette" aria-label="Elements"></aside>
		<main class="canvas" aria-label="Canvas"><div class="page" data-page></div><textarea class="codepane" spellcheck="false" aria-label="HTML" hidden></textarea></main>
		<aside class="pane props" aria-label="Properties"></aside>
	</div>
	<div class="composer" role="dialog" aria-label="Ask AI" hidden>
		<form data-ai-form><div class="row1"><textarea name="prompt" rows="2" placeholder="${kind === "form" ? "Describe the form. For example: a photo of our volunteers at the top and a goal of ₹5 lakh this year" : "Describe the receipt. For example: warmer, our logo in the middle, thank-you in Tamil and English"}"></textarea><button class="send" type="submit" aria-label="Send">↑</button></div>
		<div class="chips">${(kind === "form" ? ["Use my logo's colours", "Add a goal bar", "Add monthly giving", "Make it shorter"] : ["Use my logo's colours", "Make it more formal", "Put the logo in the middle", "Add our seal and signature"]).map((c) => html`<button type="button">${c}</button>`)}</div>
		<div class="meta"><span>AI changes only the design. Required parts stay, and amounts are never touched.</span><span>Esc to close</span></div></form>
		<div class="working" hidden><div class="hd"><b>Designing</b><small>Usually under 20 seconds</small></div><ol></ol><button class="stop" type="button">Stop</button></div>
	</div>
	<div class="result" hidden><span><b data-n></b> from AI</span><button class="btn ink sm" type="button" data-keep>Keep</button><button class="btn line sm" type="button" data-again>Try again</button><button class="btn line sm" type="button" data-undo>Undo</button></div>
</div>
<script type="application/json" id="state">${raw(JSON.stringify(state).replace(/</g, "\\u003c"))}</script>`, { css: ["dash", "design"], js: ["design"] });
}

export { inr };
