# TAFTAF Kenya Property Marketplace

This folder contains the editable source for the TAFTAF property marketplace, its admin workspace, and its Worker API. The frontend and backend run together as one Cloudflare Worker. Structured data uses D1; uploaded images use R2.

## Run locally

Requirements: Node.js 22 or later and npm.

```sh
npm install
npm run db:migrate:local
npm run dev
```

Open `http://127.0.0.1:8787`. The marketplace runs against local D1 and R2 emulators, so local listings, inquiries, analytics, and photo files stay on this machine under `.wrangler/state`. The local database starts empty.

For local dashboard development, set the four admin values listed below in an untracked `.dev.vars` file and restart the server. Generate independent local keys and a local setup code. Open `/staff/<SUPER_ADMIN_ENTRY_KEY>` and create the local super admin with the code. Local development uses the same username and password flow on loopback.

`npm run dev` rebuilds the Worker when you save changes under `src/`, `worker/`, `scripts/`, or `.openai/`. Wrangler reloads the Worker after a build; reload your browser tab to see frontend changes. If you add a database migration, run `npm run db:migrate:local` again. The command targets local data only.

## Change the brand and design

- Replace `src/assets/taftaf-logo.webp` to change the supplied site logo. Keep the `.webp` filename, or update `scripts/build.mjs` if you use another supported image extension (`.png`, `.jpg`, or `.jpeg`). The build embeds this image into the header, admin login, footer, and favicon.
- Edit `src/theme.css` to change the core brand colors, text colors, borders, and shadows in one readable place.
- Edit `src/styles.css` for typography, layout, spacing, responsive styling, and detailed marketplace or admin dashboard appearance.
- Edit `src/index.html` for page metadata, font imports, and the document shell.
- Edit `src/app.js` for site wording, navigation, property cards, form fields, category amenities, and dashboard UI.
- Edit `worker/index.js` for API behavior, authorization, data validation, analytics, and image handling.

The local dev server rebuilds as you save. Wrangler reloads the Worker after a build; reload the browser tab to see frontend changes.

## Project files

- `src/` — complete customer and admin frontend source, editable theme variables, styles, and the supplied logo.
- `worker/index.js` — secure API and page-serving Worker.
- `drizzle/` — ordered SQL migrations for listings, inquiries, analytics, audit records, and image metadata.
- `scripts/build.mjs` — embeds source assets into the Worker build.
- `scripts/dev.mjs` — rebuilds the Worker while you edit and starts local Wrangler.
- `scripts/validate-worker.mjs` — checks the generated Worker artifact.
- `wrangler.local.jsonc` — local-only D1 and R2 bindings for development.
- `.openai/hosting.json` — Sites project identifier and production binding names.
- `dist/` — generated deployment artifact, recreated by `npm run build`.

## Production and live publishing

For hosting under the company's own Cloudflare account and domain, use the [production deployment guide](DEPLOYMENT.md).

The live TAFTAF site is published through TAFTAF Sites. Its connected source repository is separate from this download, so the archive does not contain repository credentials. Keep using the authenticated Sites publishing workflow for the current live site after editing the source. `.openai/hosting.json` identifies that project and its `DB` and `BUCKET` bindings.

`wrangler.local.jsonc` is for local development only. A separate Cloudflare deployment needs your own Cloudflare account, production D1 database, R2 bucket, and the admin runtime secrets below.

To generate and validate the production Worker artifact:

```sh
npm run build
npm run validate
```

### Admin access

Configure these four runtime secrets as 64-character lowercase hexadecimal values. Generate each random key and the one-time setup code independently from 32 bytes, for example using `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.

- `SUPER_ADMIN_ENTRY_KEY` controls the private Super Admin page at `/staff/<SUPER_ADMIN_ENTRY_KEY>`.
- `ADMIN_ENTRY_KEY` controls the separate sign-in link for regular admins. **Manage admins** displays this link to the Super Admin.
- `ADMIN_PASSWORD_PEPPER` is the key used to protect the stored password hashes. Retain it across deployments because existing passwords depend on it.
- `ADMIN_SETUP_CODE_SHA256` is the SHA-256 hex digest of the 64-character setup code, computed on the text of the code. Give the original code privately to the owner. The database allows the setup to succeed once.

Open the private Super Admin page, enter the setup code, and choose a name, username, email address, and password. Sign in on the same page with the new username and password. Use **Manage admins** to create regular admins. Share the regular admin link and username privately, and send the temporary password separately. New admins replace their temporary password at first sign-in before reaching the dashboard. Previous email-only admin approvals require TAFTAF credentials created through **Manage admins**.

The Worker stores salted, peppered password hashes and hashes of session tokens in D1. It checks session expiry and account permissions server-side. Public visitors can still browse the marketplace and submit property inquiries.

Each signed-in admin gets a dashboard link on the public site. The Worker matches the session cookie to the browser's device cookie and requires a fresh sign-in after 30 minutes of inactivity or eight hours since sign-in. The browser caches only the current session state in memory for navigation, and the Worker sends admin data with `Cache-Control: no-store`. This change requires a fresh sign-in on previously signed-in devices.

Regular admins manage their own listings and inquiries and see their own analytics. The Super Admin sees marketplace-wide analytics and can open a performance report or the activity log for each account in **Manage admins**. Suspending or revoking an account ends its sessions. Password resets issue a temporary password for private handoff. Deletion removes the account's sign-in details and device records and keeps its listings and activity history.

Use **Listing contacts** to set the email and optional international phone number shown to visitors on property detail pages. Existing listings use the original creator when the creation log matches a TAFTAF account. Listings without an identifiable or active owner use TAFTAF's office contacts and can be managed by the Super Admin.

For new admin accounts, enter the email handle. The form and server append `@taftaf.co.ke`. Property forms require a county, and the marketplace search supports all 47 counties. County filtering also recognizes older listings whose city field contains a county name, Eldoret, or Nanyuki. The overview uses Nairobi time for greetings and updates changed dashboard sections every 10 seconds while the tab is visible.

## Operations

The homepage contact form saves submissions in D1. The Super Admin can review them under **Customer inquiries → Website contact messages**. To also deliver new submissions to `info@taftaf.co.ke`, follow the [cPanel relay setup](integrations/cpanel/README.md). The dashboard records whether the relay accepted each message.

- The production D1 database stores listings, inquiries, view events, audit records, rate limits, and image metadata.
- R2 stores image bytes. A listing accepts up to eight JPEG, PNG, or WebP images, up to 8 MB each.
- Admin inquiry views refresh every 10 seconds. Reply links open a prefilled message in the admin's email application; automatic email sending requires a separate mail provider.
- The initial database has no property listings. Add verified properties from the admin dashboard after signing in with the owner account.
