-- DineDesk schema. Money is numeric(12,2). Every tenant row carries restaurant_id and
-- child rows use composite foreign keys so a row can never point at another tenant.
create extension if not exists btree_gist;

create table roles (id smallint primary key, code text unique not null);
insert into roles values (1,'owner'),(2,'cashier'),(3,'waiter'),(4,'kitchen');

create table restaurants (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]{3,60}$'),
  name text not null, type text, owner_name text, phone text, email text, address text,
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  logo_url text, cover_url text, timezone text not null default 'Asia/Kolkata',
  active boolean not null default true, created_at timestamptz not null default now());
create table users (id uuid primary key references auth.users on delete cascade, name text, phone text, created_at timestamptz not null default now());
create table restaurant_members (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants on delete cascade,
  user_id uuid not null references users on delete cascade,
  role_id smallint not null references roles, active boolean not null default true,
  unique (restaurant_id, user_id));
create table restaurant_settings (
  restaurant_id uuid primary key references restaurants on delete cascade,
  open_time time not null default '11:00', close_time time not null default '23:00',
  currency text not null default 'INR' check (currency = 'INR'),
  tax_inclusive boolean not null default false, default_gst numeric(5,2) not null default 5,
  invoice_prefix text not null default 'DD-', invoice_footer text, invoice_counter bigint not null default 0,
  paper_size text not null default '80' check (paper_size in ('58','80','a4')),
  reservation_minutes int not null default 90, cancel_cutoff_hours int not null default 2,
  payment_methods text[] not null default '{cash,upi,debit_card,credit_card}',
  auto_accept_qr boolean not null default false, prep_minutes jsonb not null default '{}',
  notify_off text[] not null default '{}', site jsonb not null default '{}');

create table dining_areas (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, name text not null, sort int not null default 0, unique (restaurant_id, name), unique (restaurant_id, id));
create table restaurant_tables (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade,
  area_id uuid, code text not null, seats int not null check (seats > 0), x numeric(5,2) not null default 0, y numeric(5,2) not null default 0,
  status text not null default 'available' check (status in ('available','occupied','reserved','cleaning','unavailable')),
  merged_into uuid, unique (restaurant_id, code), unique (restaurant_id, id),
  foreign key (restaurant_id, area_id) references dining_areas (restaurant_id, id),
  foreign key (restaurant_id, merged_into) references restaurant_tables (restaurant_id, id));
create table table_sessions (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade,
  table_id uuid not null, token_hash text not null, expires_at timestamptz not null, closed_at timestamptz,
  unique (restaurant_id, id), foreign key (restaurant_id, table_id) references restaurant_tables (restaurant_id, id));
create unique index one_open_session on table_sessions (table_id) where closed_at is null;
create table customers (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade,
  name text, phone text not null, email text, consent_at timestamptz not null, discount_pct numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  created_at timestamptz not null default now(), unique (restaurant_id, phone), unique (restaurant_id, id));
create table reservations (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade,
  table_id uuid, customer_id uuid, code text not null, guest_name text not null, phone text, email text,
  guests int not null check (guests > 0), occasion text, notes text, during tstzrange not null,
  status text not null default 'pending' check (status in ('pending','confirmed','arrived','completed','cancelled','no_show','waiting')),
  created_at timestamptz not null default now(), unique (restaurant_id, code), unique (restaurant_id, id),
  foreign key (restaurant_id, table_id) references restaurant_tables (restaurant_id, id),
  foreign key (restaurant_id, customer_id) references customers (restaurant_id, id),
  exclude using gist (restaurant_id with =, table_id with =, during with &&) where (status in ('pending','confirmed','arrived')));

create table menu_categories (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, name text not null, sort int not null default 0, unique (restaurant_id, name), unique (restaurant_id, id));
create table kitchen_stations (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, name text not null, prep_minutes int not null default 15 check (prep_minutes > 0), unique (restaurant_id, name), unique (restaurant_id, id));
create table menu_items (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade,
  category_id uuid, station_id uuid, name text not null, description text, allergens text, combo_includes text, image_url text,
  price numeric(12,2) not null check (price >= 0), offer_price numeric(12,2) check (offer_price >= 0), gst_rate numeric(5,2) not null default 5 check (gst_rate between 0 and 100),
  veg boolean not null default true, spicy boolean not null default false, bestseller boolean not null default false, recommended boolean not null default false,
  special boolean not null default false, available boolean not null default true, available_from time, available_to time, sort int not null default 0,
  unique (restaurant_id, id),
  foreign key (restaurant_id, category_id) references menu_categories (restaurant_id, id),
  foreign key (restaurant_id, station_id) references kitchen_stations (restaurant_id, id));
create table menu_variants (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, item_id uuid not null, name text not null, price numeric(12,2) not null check (price >= 0), foreign key (restaurant_id, item_id) references menu_items (restaurant_id, id) on delete cascade);
create table menu_addons (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, item_id uuid not null, name text not null, price numeric(12,2) not null check (price >= 0), foreign key (restaurant_id, item_id) references menu_items (restaurant_id, id) on delete cascade);

create table offers (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade,
  name text not null, type text not null check (type in ('percent','flat','bogo')), value numeric(12,2) not null default 0 check (value >= 0), code text,
  min_order numeric(12,2) not null default 0, max_discount numeric(12,2), start_date date, end_date date, from_time time, to_time time,
  item_ids uuid[] not null default '{}', require_all boolean not null default false, first_order_only boolean not null default false,
  usage_limit int, active boolean not null default true, unique (restaurant_id, id));
create unique index offer_code on offers (restaurant_id, upper(code)) where code is not null;
create table orders (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade,
  order_no text not null, type text not null check (type in ('dine_in','takeaway','delivery')), source text not null check (source in ('pos','qr','waiter')),
  status text not null default 'new' check (status in ('new','confirmed','preparing','ready','served','completed','cancelled')),
  table_id uuid, session_id uuid, customer_id uuid, customer_name text, phone text, address text,
  delivery_status text check (delivery_status in ('pending','out_for_delivery','delivered')), note text, cancel_reason text,
  subtotal numeric(12,2) not null default 0, discount numeric(12,2) not null default 0, tax numeric(12,2) not null default 0, round_off numeric(12,2) not null default 0, total numeric(12,2) not null default 0,
  tax_inclusive boolean not null default false, igst boolean not null default false, offer_id uuid, idempotency_key text,
  created_at timestamptz not null default now(), unique (restaurant_id, order_no), unique (restaurant_id, idempotency_key), unique (restaurant_id, id),
  foreign key (restaurant_id, table_id) references restaurant_tables (restaurant_id, id),
  foreign key (restaurant_id, session_id) references table_sessions (restaurant_id, id),
  foreign key (restaurant_id, customer_id) references customers (restaurant_id, id),
  foreign key (restaurant_id, offer_id) references offers (restaurant_id, id));
create table order_items (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, order_id uuid not null, menu_item_id uuid,
  name text not null, unit_price numeric(12,2) not null check (unit_price >= 0), gst_rate numeric(5,2) not null, quantity int not null check (quantity > 0), sent_qty int not null default 0, unique (restaurant_id, id),
  foreign key (restaurant_id, order_id) references orders (restaurant_id, id) on delete cascade);
create table order_item_addons (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, order_item_id uuid not null, name text not null, price numeric(12,2) not null, foreign key (restaurant_id, order_item_id) references order_items (restaurant_id, id) on delete cascade);
create table kitchen_tickets (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, order_id uuid not null, station_id uuid,
  status text not null default 'new' check (status in ('new','accepted','preparing','ready','served','cancelled')), created_at timestamptz not null default now(), unique (restaurant_id, id),
  foreign key (restaurant_id, order_id) references orders (restaurant_id, id) on delete cascade, foreign key (restaurant_id, station_id) references kitchen_stations (restaurant_id, id));
create table kitchen_ticket_items (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, ticket_id uuid not null, order_item_id uuid not null, quantity int not null check (quantity > 0), ready boolean not null default false,
  foreign key (restaurant_id, ticket_id) references kitchen_tickets (restaurant_id, id) on delete cascade, foreign key (restaurant_id, order_item_id) references order_items (restaurant_id, id));
create table payments (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, order_id uuid not null,
  method text not null check (method in ('cash','upi','debit_card','credit_card')), amount numeric(12,2) not null check (amount > 0),
  source text not null default 'manual' check (source in ('manual','gateway')), gateway_ref text, created_at timestamptz not null default now(), unique (restaurant_id, id),
  foreign key (restaurant_id, order_id) references orders (restaurant_id, id));
create unique index one_gateway_ref on payments (restaurant_id, gateway_ref) where gateway_ref is not null;
create table invoices (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, order_id uuid not null, invoice_no text not null, issued_at timestamptz not null default now(), snapshot jsonb not null,
  unique (restaurant_id, invoice_no), unique (restaurant_id, order_id), foreign key (restaurant_id, order_id) references orders (restaurant_id, id));
create table refunds (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, payment_id uuid not null, amount numeric(12,2) not null check (amount > 0), reason text not null, approved_by uuid references users, created_at timestamptz not null default now(),
  foreign key (restaurant_id, payment_id) references payments (restaurant_id, id));
create table loyalty_transactions (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, customer_id uuid not null, order_id uuid, points int not null, reason text, created_at timestamptz not null default now(),
  foreign key (restaurant_id, customer_id) references customers (restaurant_id, id), foreign key (restaurant_id, order_id) references orders (restaurant_id, id));
create table coupon_redemptions (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, offer_id uuid not null, order_id uuid not null, customer_id uuid, unique (offer_id, order_id),
  foreign key (restaurant_id, offer_id) references offers (restaurant_id, id), foreign key (restaurant_id, order_id) references orders (restaurant_id, id));
create table feedback (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, order_id uuid not null unique,
  overall smallint not null check (overall between 1 and 5), food smallint check (food between 1 and 5), service smallint check (service between 1 and 5), ambience smallint check (ambience between 1 and 5),
  comment text, reply text, approved boolean not null default false, created_at timestamptz not null default now(),
  foreign key (restaurant_id, order_id) references orders (restaurant_id, id));
create table customer_requests (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, table_id uuid not null, session_id uuid, type text not null check (type in ('waiter','water','bill')), status text not null default 'open' check (status in ('open','done')), created_at timestamptz not null default now(),
  foreign key (restaurant_id, table_id) references restaurant_tables (restaurant_id, id));
create table notifications (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, type text not null, body text not null, read_at timestamptz, created_at timestamptz not null default now());
create table subscription_plans (id uuid primary key default gen_random_uuid(), code text unique not null, name text not null, price_monthly numeric(10,2) not null, price_annual numeric(10,2) not null, trial_days int not null default 14, max_tables int, max_menu_items int, features jsonb not null default '{}', active boolean not null default true);
insert into subscription_plans (code, name, price_monthly, price_annual, max_tables, max_menu_items) values ('basic','Basic',499,4990,15,100),('professional','Professional',999,9990,40,400),('premium','Premium',1999,19990,null,null);
create table subscriptions (id uuid primary key default gen_random_uuid(), restaurant_id uuid unique not null references restaurants on delete cascade, plan_id uuid not null references subscription_plans, status text not null check (status in ('trial','active','expired','cancelled')), billing_interval text not null default 'monthly' check (billing_interval in ('monthly','annual')), trial_ends_at timestamptz, current_period_end timestamptz, gateway_customer_id text);
create table audit_logs (id bigint generated always as identity primary key, restaurant_id uuid, actor uuid, action text not null, entity text not null, entity_id text, details jsonb, created_at timestamptz not null default now());

do $$ declare t text; begin
  for t in select table_name from information_schema.columns where table_schema = 'public' and column_name = 'restaurant_id' loop
    execute format('create index if not exists %I on %I (restaurant_id)', t || '_rid_idx', t);
  end loop;
end $$;
create index orders_by_date on orders (restaurant_id, created_at desc);
create index orders_by_status on orders (restaurant_id, status);
create index reservations_by_day on reservations (restaurant_id, lower(during));
