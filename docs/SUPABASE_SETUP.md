# Supabase setup (Phase 9A)

1. Create a Supabase project. In the SQL editor run, in order: `supabase/migrations/001_schema.sql`, `002_security.sql`, `003_onboarding.sql`, `004_functions.sql`, `005_live_support.sql`, `006_subscriptions.sql`, `007_grants.sql`, `008_pos_preview.sql`.
2. Authentication > Providers: keep Email on and **Confirm email** on. Authentication > URL configuration: add your site URL and `…/auth.html` as redirect URLs.
3. Copy the project URL and **anon** key into `js/config.js`. Never copy the service-role key into any file in this folder.
4. Serve the folder (`npx serve .`), open `auth.html`, register, verify the email, sign in and complete onboarding.
5. Check isolation with a second account and `supabase/rls-test.sql`.
6. Platform admin: your own user is marked in the SQL editor (the dashboard has no field for this, and users cannot set it themselves):
   ```sql
   update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"platform_admin": true}' where email = 'you@example.com';
   ```
   Sign out and sign in again so the new token carries the flag. You will land on `admin.html`.

## What is protected now
- Every tenant table has Row Level Security. Roles: owner (everything), cashier and waiter (guests, reservations, read orders; cashier also reads payments and invoices), kitchen (updates tickets).
- Orders, payments, invoices, refunds and loyalty have no direct write access. They change through functions in Phase 9B, which will recalculate prices, tax and totals on the server.
- Changes to members, settings, offers, menu items and refunds are written to `audit_logs`.

## Server functions (Phase 9B)
Staff: `place_order`, `accept_order`, `record_payment`, `refund_payment` (owner only), `cancel_order`, `open_table_session`, `invite_member` (the person registers first, then the owner adds them by email). Guests: `get_public_menu`, `place_public_order`, `create_customer_request`, `reservation_slots`, `request_reservation`, `get_reservation`, `cancel_reservation`, `submit_feedback`. `js/api.js` wraps them.
- Prices, GST, discounts, coupons and totals are calculated in the database. Duplicate orders and payments are stopped with idempotency keys.
- Guest actions need a table-session token. The database stores only its hash, and the token expires after 3 hours.
- Public functions are rate limited by session or client address. Also turn on CAPTCHA and tighter auth rate limits in Authentication settings.
- Realtime is enabled for orders, kitchen tickets, requests, notifications, reservations and tables.

## Live screens (Phase 9C)
`live-staff.html` (owner, cashier, waiter: orders, payments, refunds, requests, guest sessions, menu), `live-kitchen.html` (owner, kitchen) and `live-order.html?r=<slug>&table=T01&s=<token>` (guests). After sign-in, `auth.html` sends each role to its live page. The older demo pages still run on browser storage and are for trying the design only.
Guest flow: staff press a table's "start guest ordering" button, which shows a QR code with a 3-hour token. The guest scans it and orders.

## Not done yet
- The app screens still use demo browser storage. **Phase 9C** switches them to `js/api.js` and `listen()`.
- Not yet on the server: automatic offers, buy-one-get-one, loyalty redemption, adding items to an existing order, bill splitting, and Razorpay (only manual payments are recorded, and labelled as manual).
- `supabase/tests/run_local.py` runs the checks locally. This SQL was tested on plain PostgreSQL with stand-ins for Supabase auth and storage. The reservation overlap constraint needs the `btree_gist` extension and was not run there, so confirm migration 001 completes in Supabase.

## Phase 10: subscriptions and platform admin
`006_subscriptions.sql` adds, all enforced in the database:
- **Plan limits and features.** Triggers on orders, reservations, offers, menu items, tables and team members check the restaurant's plan before every insert, from any screen or API client. Limits: tables, menu items, team members. Features: QR ordering, reservations, offers. Lowering a limit never deletes data; it only blocks adding more.
- **Status is computed, not stored by a cron job:** `trial`, `active`, `past_due` (3 days of grace after a paid period ends), `expired`, `cancelled`, `suspended`. Expired, cancelled and suspended restaurants cannot place orders, take bookings or change the menu. Existing bills can still be settled. Guests see a neutral "not taking orders" message.
- **Platform functions** (`admin_overview`, `admin_restaurants`, `admin_set_subscription`, `admin_set_overrides`, `admin_set_restaurant_active`, `admin_save_plan`) each check the `platform_admin` claim themselves. Every admin action is written to `audit_logs` with a note.
- **Support tickets, announcements, `my_subscription()`** for the owner's plan page and the staff banner.
- **Razorpay preparation:** `payment_events`, plan id columns, `gateway_apply_event()` (service role only) and `supabase/functions/razorpay-webhook`. Inactive until you deploy it. **Paying is not built:** there is no checkout, so upgrades are recorded by the platform team ("paid offline" or "complimentary") and clearly labelled that way.
- New sign-ups use the plan marked "default for sign-ups" (Basic at first) and its table limit. If you un-mark every plan, sign-ups pause.

## Phase 10b: live offers and staff ordering
- `008_pos_preview.sql` adds `preview_order` (real totals before sending: prices, GST, coupon, round-off, nothing saved) and makes coupon redemption need the plan's "offers" feature.
- `live-offers.html` (owner): create, switch on or off and delete percent or flat coupons with dates, minimum bill, maximum discount, usage limit and eligible items.
- `live-pos.html` (owner, cashier, waiter): dishes with sizes and add-ons, table, customer, delivery address, cooking note, discount % (owner and cashier only), coupon code, server-calculated totals, send to kitchen, and a manual payment record with invoice number. The browser sends ids and quantities only.
- Not applied by the server yet: buy-one-get-one and automatic happy-hour offers, bill splitting, editing an order after sending.
