# Deedo

Donation pages, 80G receipts and Form 113 for Indian non-profits.

Deedo is one Cloudflare Worker with a D1 database and an R2 bucket. It has no runtime npm dependencies. A hosted copy runs at [deedo.mahathaan.com](https://deedo.mahathaan.com).

## Features

- **Donation page** for each organisation. UPI, cards and net banking go through the organisation's own Razorpay account, so Deedo never holds the money.
- **Pages for one cause**, with a goal and closing date, or a list of gifts at fixed prices. Every gift has its own link for a button on the organisation's website.
- **Monthly giving** through UPI Autopay or card, chosen per gift.
- **Website form**: `embed.js` shows the form inside another website, or opens it in a window when a donate link is clicked.
- **80G receipts** as PDFs, numbered per financial year, by email and WhatsApp. Labels in Tamil, Hindi, Kannada, Telugu, Malayalam, Marathi and Bengali.
- **Cash, cheques and bank transfers** recorded by hand, with the same receipts.
- **Form 113** (Form 10BD before the Income-tax Act, 2025): checks every donation and exports the CSV. **Form 114**: matches certificates from the portal to donors and emails them.
- **Refunds and history**: refunds go through Razorpay and cancel the receipt. Every change is kept.
- **Foreign cards** are refunded automatically when the organisation has no FCRA registration.
- **Impact reports** and receipt designs drafted by Claude (optional).

## Run locally

Needs Node 20 or later.

```sh
npm install
cp wrangler.example.toml wrangler.toml
cp .dev.vars.example .dev.vars        # FAKE_PAYMENTS=1 skips Razorpay
npm run db:local
npm run dev
```

Open <http://localhost:8787/signup>. Sign-in is by emailed code; without an email key, the code is printed in the terminal (`[auth] code for …`).

```sh
npm test
```

## Host your own

1. Edit `src/config.js`: your site address, contact email, source link and company details.
2. Create the database and bucket, and put the database ID in `wrangler.toml`:

   ```sh
   npx wrangler login
   npx wrangler d1 create deedo
   npx wrangler r2 bucket create deedo-files
   npm run db:init
   ```

3. Set the secrets with `npx wrangler secret put <NAME>`.

   | Secret | For |
   |---|---|
   | `SECRET_KEY` | Required. 32 or more random characters. Encrypts saved Razorpay keys and signs sign-in codes. If you lose or change it, organisations must enter their keys again. |
   | `BREVO_API_KEY` | Required. Sends sign-in codes and receipts. |
   | `ADMIN_TOKEN` | Creating organisations through `POST /admin/orgs`. |
   | `RZP_CLIENT_SECRET`, `RZP_WEBHOOK_SECRET` | "Connect with Razorpay", with `RZP_CLIENT_ID` in `wrangler.toml`. Needs a Razorpay partner app. Without it, organisations paste their own API keys. |
   | `ANTHROPIC_API_KEY` | Impact reports and "Design with AI". |
   | `WA_PHONE_ID`, `WA_TOKEN`, `WA_TEMPLATE` | Receipts on WhatsApp, through the WhatsApp Cloud API. |
   | `CF_ACCOUNT_ID`, `CF_BROWSER_TOKEN` | Browser Rendering, for receipt PDFs in Indian languages and custom designs. |

4. `npm run deploy`

When you upgrade, run any new file in `migrations/` once, in order, before deploying.

### Razorpay webhooks

- Partner app: `https://<your site>/webhook/razorpay`, with `payment.captured`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed` and `account.app.authorization_revoked`.
- An organisation using its own API keys: `https://<your site>/webhook/<page link>`. The address is shown in Settings.

### Plans

The hosted copy has Free, Pro and Growth plans. On your own copy you can give an organisation everything:

```sh
npx wrangler d1 execute deedo --remote --command "UPDATE orgs SET plan = 'growth' WHERE slug = '<page link>'"
```

Limits and prices are in `PLANS` in `src/lib.js`.

## Before you rely on it

Tax rules change and this software comes with no warranty. Have a chartered accountant check a sample receipt and the Form 113 file against the current template, and have a native speaker check the receipt labels in `src/rx.js`.

## Code

| Path | What |
|---|---|
| `src/index.js` | Routes, donations, webhooks |
| `src/pages.js`, `src/monthly.js` | Pages, gifts, monthly donors |
| `src/views.js`, `views2.js`, `views3.js` | HTML |
| `src/receipt.js`, `rx.js`, `pdf.js` | Receipts |
| `src/form113.js`, `form114.js` | Tax forms |
| `src/billing.js` | Plan payments and GST invoices |
| `public/static/` | Stylesheets and browser scripts |

Dates are stored in IST, so receipts and financial years change at Indian midnight.

## Licence

[AGPL-3.0](LICENSE). If you run a changed version for other people, you must offer them its source code. The Geist font is under the [SIL Open Font License](public/static/fonts/OFL.txt). "Deedo" and its logo are not covered by the code licence.
