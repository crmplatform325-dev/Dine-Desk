# DineDesk architecture

## 1. Architecture
Browser (static HTML/CSS/JS on Vercel) → Supabase Auth, Postgres (RLS), Storage, Realtime.
- Reads and simple writes go through supabase-js under RLS.
- Money, orders, coupons, reservations, invoice numbers go through Postgres RPC functions (one transaction each). The client sends IDs and quantities, never prices.
- Edge Functions hold secrets (Razorpay, webhooks, super-admin actions) and rate-limit public endpoints.
- Anonymous diners get no direct table access; they use RPCs that check a session token.

**Tenant isolation:** every tenant row has `restaurant_id`. RLS uses `is_member(restaurant_id, roles[])` (security definer) against `restaurant_members`. Child tables use composite FKs `(restaurant_id, parent_id)` so rows cannot cross tenants. Super Admin is a separate server-set claim.

**QR sessions:** the QR holds only the table code. Staff opening a table creates a short-lived `table_sessions` token; orders without a valid one wait for staff confirmation. A printed QR alone cannot prove the diner is in the restaurant.

## 2. Sitemap
- Public: `/`, `/register`, `/login`, `/forgot-password`, `/reset-password`, `/onboarding`
- Restaurant site: `/r/:slug`, `/menu?table=T05`, `/book`, `/booking/:token`, `/track/:token`, `/feedback/:token` (all under `/r/:slug`)
- App `/app/`: dashboard, pos, orders, tables, reservations, menu, customers, offers, feedback, reports, notifications, settings
- `/kitchen/` (KDS), `/admin/` (restaurants, plans, features, tickets, announcements)

Access: owner all; cashier POS, orders, invoices; waiter POS (no refunds), tables; kitchen KDS only.

## 3. Folder structure
Present now: `index.html`, `css/styles.css`, `js/data.js`, `js/app.js`, `docs/`.
Added later: `pos/ kitchen/ site/ admin/ auth/`, `js/components/`, `js/services/` (data layer that swaps sample data for Supabase), `supabase/migrations/`, `supabase/functions/`, `vercel.json` (rewrites for `/r/:slug`).

## 4. Database schema (overview)
All PKs are uuid; money is `numeric(12,2)`; rates `numeric(5,2)`; times `timestamptz`.

| Table | Key columns and constraints |
|---|---|
| restaurants | slug unique, name, type, gstin, timezone |
| users | id → auth.users, name, phone |
| roles | code: owner, cashier, waiter, kitchen |
| restaurant_members | restaurant_id, user_id, role_id; unique(restaurant, user) |
| restaurant_settings | restaurant_id unique, tax, hours, invoice prefix and counter |
| dining_areas | name, sort |
| restaurant_tables | area_id, code unique per restaurant, seats, x, y, status |
| table_sessions | table_id, token_hash, expires_at; one open per table |
| reservations | table_id, customer_id, `during tstzrange`, status; GiST exclusion on (table_id, during) for active statuses |
| menu_categories / menu_items | category_id, price, tax_rate, veg, station_id, available, schedule |
| menu_variants / menu_addons | item_id, name, price |
| orders | order_no, type, status, table_id, session_id, totals; unique(restaurant, idempotency_key) |
| order_items / order_item_addons | snapshots of name, price, tax_rate, quantity |
| kitchen_stations | name, prep_minutes |
| kitchen_tickets / kitchen_ticket_items | order_id, station_id, order_item_id, status, qty (incremental KOTs) |
| payments | order_id, method, amount, source (manual or gateway), gateway_ref unique |
| invoices | invoice_no unique per restaurant, order_id, tax snapshot |
| refunds | payment_id, amount, reason, approved_by |
| customers | phone unique per restaurant, consent_at |
| loyalty_transactions | customer_id, order_id, points |
| offers / coupon_redemptions | code, window, limits; unique(offer, order) |
| feedback | order_id unique, ratings, approved, reply |
| customer_requests | session_id, type, status |
| notifications | type, payload, read_at |
| subscription_plans / subscriptions | limits, features; restaurant_id, status, period |
| audit_logs | actor, action, entity, before, after |

`subscription_plans` and `roles` are platform-wide; `users` is global. Splits are multiple invoices and payments per order. Gallery, support tickets and announcements are not in your table list; I propose adding them in Phases 6 and 10.
Indexes: (restaurant_id, created_at), (restaurant_id, status), and every FK.

## 5. UI design system
- Colour: emerald `#047857`, ink `#14231d`, page `#f5f7f6`, surface `#fff`, line `#e2e8e5`. Status: green, red, blue, orange, grey, always with a text label.
- Type: Plus Jakarta Sans; 13/14/16/22px; tabular numerals for money.
- Shape: 10px cards, 8px controls, 1px borders, almost no shadow. Touch targets 44px.
- Layout: collapsible sidebar, top bar, summary strip, charts, tables.

## Setup
Unzip, then run `npx serve .` or `python3 -m http.server` in the folder. Needs internet for CDN fonts, icons and charts. No database yet.

## Testing Phase 1
1. Try every date filter, including a custom range and a reversed one (shows an error).
2. Collapse the sidebar; narrow below 800px for the drawer.
3. Toggle dark mode and reload.
4. Search and filter orders; search gibberish for the empty state.
5. Confirm and cancel a pending reservation.

## Demo vs live
Everything is **demo**: generated sample data, no login, no security. Changes reset on reload (theme and sidebar persist). Database dependencies start in Phase 9.

## Phase 2 (core)
Test: add an item in menu.html, see it in pos.html; bill it with a part payment; record the balance; check the dashboard. Bills live in this browser only.

## Phase 10: subscriptions and platform admin
- **Where limits live:** in Postgres. `sub_state(restaurant)` computes the effective status, plan, limits and features (plan values, then per-restaurant overrides). `gate_insert()` is a `before insert` trigger on `orders`, `reservations`, `offers`, `menu_items`, `restaurant_tables` and `restaurant_members`. A per-restaurant advisory lock stops two simultaneous requests from both taking the last slot. Screens only explain; they cannot bypass.
- **Revenue honesty:** `subscriptions.billing_source` is `trial`, `complimentary`, `offline_paid` (admin confirms money arrived outside the app) or `razorpay`. Monthly recurring revenue counts only the last two. Annual plans count as one twelfth, at today's plan price.
- **Suspension:** `restaurants.active = false`. A trigger stops owners from reactivating themselves.
- **Platform admin:** a server-set `app_metadata.platform_admin` claim. RLS policies and every `admin_*` function check it. The admin screen is `admin.html`; a non-admin who opens it gets errors, not data.
- **Razorpay later:** Edge Function verifies the HMAC signature, calls `gateway_apply_event()` with the service-role key (never in the browser). Still to build when you are ready: creating the subscription (a server function that makes the Razorpay subscription with `notes.restaurant_id` and returns the checkout id) and the Razorpay Checkout button on `billing.html`.
- **Sitemap additions:** `/admin.html` (overview, restaurants, plans, support, announcements, audit log), `/billing.html` (plan, usage, support, notices).
