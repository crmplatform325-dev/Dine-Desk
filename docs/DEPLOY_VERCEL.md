# Deploying DineDesk on Vercel (Phase 10)

The site is static files plus Supabase. Vercel runs `node scripts/build.js`, which copies the browser files into `dist/` and writes `dist/js/config.js` from two environment variables. `supabase/`, `docs/` and `scripts/` are never published.

## 1. Supabase (once)
1. Run `supabase/migrations/001` to `006` in order in the SQL editor. If 001 fails on `btree_gist`, enable it under Database > Extensions and rerun.
2. Authentication > Providers: Email on, **Confirm email** on. Turn on CAPTCHA and keep the default auth rate limits.
3. Mark yourself platform admin (see `SUPABASE_SETUP.md` step 6), then sign out and in.
4. Keep the **service-role key** to yourself. It goes only into Supabase Edge Function secrets, never into Vercel build settings or any file here.

## 2. Vercel
1. Put this folder in a Git repository (GitHub, GitLab or Bitbucket). `.gitignore` already skips `dist/`, `node_modules/` and `.env`.
2. Vercel > Add New > Project > import the repository. Framework preset: **Other**. Leave the build command and output directory alone: `vercel.json` sets them.
3. Settings > Environment Variables (all environments):
   - `SUPABASE_URL` = `https://<project-ref>.supabase.co`
   - `SUPABASE_ANON_KEY` = the **anon / publishable** key
   - optional `EXCLUDE_DEMO` = `1` to leave the old browser-storage demo screens out of production
4. Deploy. The build stops with a clear message if a value is missing, malformed, or is a service-role or secret key.
5. Back in Supabase > Authentication > URL configuration: set **Site URL** to your Vercel (or custom) domain and add `https://<your-domain>/auth.html` under Redirect URLs. Without this, verification and reset emails point to the wrong place.
6. Optional: Vercel > Domains to attach your own domain, then update step 5 with it.

Command-line alternative: `npm i -g vercel`, then `vercel link`, set the variables with `vercel env add`, and `vercel --prod`.

## 3. What the deployment gives you
- `/` sends visitors to sign-in. `/login`, `/admin` and `/billing` are short links.
- Security headers on every page: a content security policy (scripts only from this site, jsDelivr and cdnjs; network calls only to this site and Supabase), no framing, no MIME sniffing, a strict referrer policy and `noindex`. The `noindex` is right while the app is private. Relax it later for public restaurant sites.
- The demo screens (`index.html`, `pos.html`, and so on) still work on browser storage with sample data. They are not connected to Supabase and have no login. Set `EXCLUDE_DEMO=1` to keep them out of production.
- Public restaurant URLs of the form `/r/<name>` are **not** live yet: the website, booking and QR-menu pages from Phases 3, 4 and 6 are still demo. Live guest ordering works through `live-order.html`, from the QR that staff open for a table.

## 4. Testing Phase 10
Run the SQL checks (needs `pip install pgserver psycopg2-binary`): `npm run test:sql`. All checks should print PASS, with 0 FAIL. They cover limits, expiry and grace, suspension, overrides, tickets, announcements, the sign-up gate and the webhook state machine. This runs on plain Postgres with stand-ins for Supabase, so repeat the manual checks below on your real project.

Manual checks, in this order:
1. **Sign-up on the trial.** Register a second account, verify the email, create a restaurant with 20 tables. Expect "allows up to 15 tables". Use 5.
2. **Plan page.** Sign in as that owner, open `Plan and billing`: Basic, trial days left, usage bars. Send a plan-change request.
3. **Admin.** Sign in as platform admin. Overview shows the restaurant on trial. Restaurants > Manage: reply to the ticket under Support, then set Professional, Active, "Paid offline", a future date and a note. Overview now shows one paid subscriber and the monthly revenue.
4. **Limits.** In Manage, set menu items to 1 and try adding a second item in the staff screen: it is refused with the plan message. Set it back to blank.
5. **Expiry.** Set the status to Expired. On the staff screen the red banner appears; new orders, bookings and menu items are refused; recording payment on an existing bill still works. A guest ordering page shows a neutral message.
6. **Suspension.** Suspend with a reason. Confirm the owner cannot undo it from their screen. Reactivate.
7. **Announcements.** Publish one for "Trial accounts". It appears on that restaurant's staff screen and can be dismissed.
8. **Isolation.** With two restaurants, confirm neither can see the other's tickets or orders, and that a non-admin opening `/admin` sees errors and no data.
9. **Offers and ordering.** On a Premium (or Professional) restaurant open `Offers` and create a coupon, for example `WELCOME10`, 10 percent, minimum bill 300. Open `New order`, add dishes, enter the code and press Apply: the discount and total come from the server. Send the order, then record a manual payment and note the invoice number. On a Basic restaurant, creating the coupon should be refused with "not included in your plan".
10. **Headers.** Open the site, then the browser console. There should be no content-security-policy errors. If one appears, tell me which file it names.

## 5. Demo vs live
- **Live (Supabase):** sign-in, onboarding, `live-staff`, `live-kitchen`, `live-order`, `billing`, `admin`.
- **Demo (browser storage):** every other screen.
- **Not built:** online payment of subscriptions. The Razorpay webhook and database side are prepared but inactive and untested against live Razorpay. Nothing in this panel simulates a payment.

## 6. Known limits
- Staff screens do not yet offer table creation, so the table limit is checked at sign-up and in the database, and shown on the plan page.
- Plan prices changed later also change the monthly revenue figure for existing subscribers, because history is not kept per price.
- Dates in the admin panel are interpreted as end of day in India (IST).
- I could not open a real browser here. The new screens were exercised with a simulated page and a mock database client, and the SQL on plain Postgres. Please run the manual checks on your Vercel and Supabase setup.
