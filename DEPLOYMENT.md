# Run TAFTAF on the company domain

Use a **Cloudflare account owned by TAFTAF**. Deploy the existing Cloudflare Worker there with its own D1 database and private R2 bucket. This keeps the public site, admin login, images, and inquiry APIs on one origin. cPanel can continue to host the mailbox and the contact form’s mail relay.

The official public address is `https://taftaf.co.ke`. The production configuration already uses this address. If you serve `www.taftaf.co.ke`, redirect visitors to the same path on `https://taftaf.co.ke`.

## 1. Inventory and protect existing services

- Record the existing DNS configuration, registrar access, email routing, and which hostname currently serves the company website. Save the current DNS zone before changing nameservers. Preserve the mail hostname, MX records, SPF, DKIM, DMARC, and any verification records. Follow the registrar’s DNSSEC procedure if a DNSSEC delegation exists. [Cloudflare full DNS setup](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/)
- The public DNS check showed that the MX record for `taftaf.co.ke` points to `taftaf.co.ke` and that `mail.taftaf.co.ke` is an alias of the same hostname. Before moving the main website, ask the cPanel provider for the correct dedicated mail hostname or server address. Have them update the mail hostname and MX records so they point directly to the mail service. Ask them to verify that SPF still authorizes the outgoing mail server. In Cloudflare, keep mail hostnames **DNS only**. Test sending and receiving with an external mailbox before attaching the Worker to `taftaf.co.ke`. [Cloudflare email DNS guidance](https://developers.cloudflare.com/dns/troubleshooting/email-issues/)
- If you plan to carry over live listings, inquiries, website contact messages, admin accounts, or uploaded photos, confirm that you can obtain a **complete production D1 backup and R2 object export** from the current Sites environment. The editable source download and local `.wrangler` directory are separate from that production data. Ask the existing hosting provider for the export if the managed account does not expose it. Treat database exports as confidential because they include customer messages and credential hashes. For a fresh launch, create an empty D1 database and a new private R2 bucket.
- Enable MFA for the company’s Cloudflare and registrar accounts. Grant only the staff who need deployment, storage, or DNS access those permissions.

## 2. Build and create your production resources

From the workspace with Node.js installed:

```sh
npm ci
npm run build
npm run validate
npx wrangler login
npx wrangler d1 create taftaf-production
npx wrangler r2 bucket create taftaf-production-images
```

Copy `wrangler.production.example.jsonc` to `wrangler.production.jsonc`. Set `database_id` to the D1 ID returned by Wrangler. Use `taftaf.co.ke` in `routes` and `https://taftaf.co.ke` in `PUBLIC_ORIGIN` for production. Keep the bindings `DB` and `BUCKET` and the bucket private. Check that Wrangler is logged in to the company account before creating, importing, or deploying resources. [Workers custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) · [R2 bucket access](https://developers.cloudflare.com/r2/buckets/public-buckets/)

## 3. Prepare the database and photos

### Fresh launch

Apply the migrations to the new D1 database. This creates the tables and leaves the website inventory and admin accounts empty. With a new private R2 bucket, you can proceed directly to [credentials and email](#4-configure-credentials-and-email).

```sh
npx wrangler d1 migrations apply taftaf-production --remote --config wrangler.production.jsonc
```

### Carry over existing data

For a **data-only** export compatible with the project schema, run the migrations command above before importing the data-only file. For a **full schema and data** export, restore it to an empty destination first and verify its migration history before applying pending migrations. Rehearse the import in a separate database. [Cloudflare D1 import and export](https://developers.cloudflare.com/d1/best-practices/import-export-data/)

```sh
npx wrangler d1 execute taftaf-production --remote --file=taftaf-data.sql --config wrangler.production.jsonc
```

- For a source D1 database available in a Cloudflare account you control, the export command is `npx wrangler d1 export SOURCE_DATABASE --remote --output=taftaf-data.sql --no-schema`, using the source account and its configuration. Use the managed provider’s supported export for a Sites-owned database.
- Copy R2 objects to the destination with their exact keys and media metadata. Use scoped credentials on each side, keep the bucket private, and test uploaded photos on the destination rather than relying on old public image URLs. Verify counts for each restored table and compare image metadata to the object export. [R2 S3-compatible access](https://developers.cloudflare.com/r2/get-started/s3/)
- Reserve a migration window. Set `WRITE_PAUSED=true` on the old published site before taking the final snapshot. The Worker will keep read requests available and reject writes. Import the final snapshot into the prepared destination before reopening submissions. Remove the old pause only for a deliberate rollback after reconciling any writes on the new host.

## 4. Configure credentials and email

Create the Worker in the company account and configure its secrets before opening the production route. You can deploy it initially with an empty `routes` array, `workers_dev: false`, and `preview_urls: false`, then attach the production route at cutover. Enter secret values at the prompt rather than putting them in Wrangler config, source, terminal arguments, or chat. [Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

```sh
npx wrangler secret put SUPER_ADMIN_ENTRY_KEY --config wrangler.production.jsonc
npx wrangler secret put ADMIN_ENTRY_KEY --config wrangler.production.jsonc
npx wrangler secret put ADMIN_PASSWORD_PEPPER --config wrangler.production.jsonc
npx wrangler secret put REQUEST_HASH_KEY --config wrangler.production.jsonc
```

- Generate the two entry keys and `REQUEST_HASH_KEY` independently from 32 random bytes each, encoded as lowercase hexadecimal. Share each role’s new sign-in URL privately. The app recognizes the account role after login and keeps admin APIs protected server-side.
- When migrating existing accounts, restore the same `ADMIN_PASSWORD_PEPPER` through an approved secret-transfer process, or plan a verified account recovery and reprovisioning procedure before launch. The value of a masked secret cannot be reconstructed from the account hashes. For a genuinely fresh account database, set a new pepper and add `ADMIN_SETUP_CODE_SHA256` following the [admin setup instructions](README.md#admin-access). Remove the setup secret once registration is complete. Existing browser sessions require fresh sign-in on the new hostname. Exclude session and remembered-device records from the transfer where possible.
- Connect the [cPanel mail relay](integrations/cpanel/README.md) with `CONTACT_RELAY_URL` and `CONTACT_RELAY_TOKEN`. Use a separate HTTPS hostname that points to the cPanel server for the relay. The Worker serves every path on `taftaf.co.ke`. Keep the SMTP password in the private cPanel config. Send a consented test message and verify mailbox receipt. Until a relay is connected, messages are available in the Super Admin’s website inbox.

## 5. Stage and test, then attach the company hostname

1. Rehearse with a staging Worker and a separate D1 database and R2 bucket. Set `SITE_NOINDEX=true` there and use restricted access for staging. Test the checklist below with sample data, then dry-run the production build.
2. Add `taftaf.co.ke` to the company’s Cloudflare account. Compare the imported DNS records with the backup and verify the updated mail records. If Cloudflare is taking over DNS, activate the zone by setting the assigned Cloudflare nameservers at the registrar after reviewing DNSSEC and mail settings. Keep the existing website record in place until the cutover window. Test email again after the zone becomes active. [Cloudflare full DNS setup](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/)
3. During cutover, attach `taftaf.co.ke` in **Workers & Pages → your Worker → Settings → Domains & Routes → Add → Custom Domain**, or use the `routes` entry in the example config and run `npx wrangler deploy --config wrangler.production.jsonc`. Cloudflare provisions the hostname and certificate when it can attach the Custom Domain. Confirm TLS, the final database and bucket, and mailbox delivery. Check that production has `SITE_NOINDEX` and `WRITE_PAUSED` unset. Test ordinary cPanel mail as well as the website contact form. [Workers custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
4. Point any alternate company hostname to the corresponding URL on the canonical hostname with a permanent redirect. Keep the previous deployment available during cutover. If the old host offers route-level redirects, map its public listing URLs to the same paths on the new hostname. If it cannot redirect, confirm its canonical or indexing configuration with the hosting provider before retiring it. [Google site moves](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes)
5. Add the canonical hostname to Search Console. Submit `/sitemap.xml`, inspect the home page and a published property, and confirm that the sitemap and canonical URLs use the final hostname. The sitemap automatically includes published listings. Filtered results carry `noindex, follow` to reduce duplicate indexing. [Google sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)

## Release acceptance checklist

- **Public marketplace:** open the home page, browse by county, test search, open a real property, verify its contact details, and load its gallery. Check both desktop and mobile. An unknown URL should return 404 and the sitemap should exclude drafts.
- **Forms and email:** submit a property inquiry and a general contact message with permission to send. Verify each in the correct admin inbox. Confirm general messages actually arrive at `info@taftaf.co.ke` when mail delivery is enabled.
- **Admin roles:** test Super Admin setup or sign-in, regular admin sign-in and ownership boundaries, password reset, session timeout, listing creation and archive, photo upload and removal, and inquiry resolution. Test status changes with a temporary account rather than an existing team member. Check that the public side never sees draft photos or private inquiry data.
- **Operational readiness:** retain the original backup and previous deployable version. Restore a backup to staging before cutover, verify that assets work, and write down who can roll back DNS or the Worker and how they will preserve new inquiries during rollback. Record D1 recovery procedures and back up R2 independently. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)

## Improvements to prioritize before public cutover

| Priority | Improvement |
| --- | --- |
| Before cutover | Require MFA for staff. Use the company identity provider with MFA in front of staff pages and `/api/admin/*`, and test that the public sessions, inquiries, and listings continue working. The application’s own username and password still enforce listing ownership and admin roles. [Cloudflare Access private application setup](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) |
| Before cutover | Add edge rate limits for sign-in, contact forms, inquiry submissions, and repeated listing-view traffic. Consider Turnstile with server-side validation when spam warrants it. Review failed sign-ins, contact relay failures, and Worker errors in production. [Cloudflare Turnstile validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) |
| Before cutover | Verify the contact mailbox path, keep backups private, and publish a privacy notice that reflects the site’s actual collection, contact details, retention, and deletion process. Have the data owner review the process for Kenyan requirements. [Kenya Office of the Data Protection Commissioner](https://www.odpc.go.ke/) |
| Next | Add a monitored recovery path for the Super Admin, off-account backups with restore drills, and image validation or transcoding beyond file-size and signature checks. Measure real visitor performance and Google indexing after launch. |
