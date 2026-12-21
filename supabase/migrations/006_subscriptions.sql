-- Phase 10: subscriptions enforced on the server, platform admin, support tickets, announcements,
-- and the tables a Razorpay integration will use later. Nothing here takes or simulates a payment.

-- ---------------------------------------------------------------- plans and subscriptions
alter table subscription_plans
  add column max_members int check (max_members is null or max_members >= 0),
  add column sort int not null default 0,
  add column is_trial_default boolean not null default false,
  add column razorpay_plan_monthly text,
  add column razorpay_plan_annual text,
  add constraint plan_limits_ok check ((max_tables is null or max_tables >= 0) and (max_menu_items is null or max_menu_items >= 0)),
  add constraint plan_trial_ok check (trial_days between 0 and 90);
-- Features are the ones the database enforces: reservations, qr_ordering, offers
update subscription_plans set max_members = 3,  sort = 1, is_trial_default = true, features = '{"qr_ordering":true,"reservations":true,"offers":false}' where code = 'basic';
update subscription_plans set max_members = 10, sort = 2, features = '{"qr_ordering":true,"reservations":true,"offers":true}' where code = 'professional';
update subscription_plans set max_members = null, sort = 3, features = '{"qr_ordering":true,"reservations":true,"offers":true}' where code = 'premium';
create unique index one_trial_plan on subscription_plans (is_trial_default) where is_trial_default;

alter table subscriptions
  add column billing_source text not null default 'trial' check (billing_source in ('trial', 'complimentary', 'offline_paid', 'razorpay')),
  add column feature_overrides jsonb not null default '{}',
  add column limit_overrides jsonb not null default '{}',
  add column gateway_subscription_id text,
  add column updated_at timestamptz not null default now(),
  add constraint active_needs_source check (status <> 'active' or billing_source <> 'trial');
create unique index one_gateway_subscription on subscriptions (gateway_subscription_id) where gateway_subscription_id is not null;
alter table restaurants add column suspended_reason text;

-- ---------------------------------------------------------------- effective state (computed, so nothing needs a cron job)
create function lim(o jsonb, k text, dflt int) returns int language sql immutable as $$
  select case when o ? k then nullif(o ->> k, '')::int else dflt end $$;
create function feat(o jsonb, f jsonb, k text) returns boolean language sql immutable as $$
  select coalesce((o ->> k)::boolean, (f ->> k)::boolean, false) $$;

-- status: trial | active | past_due (paid period ended, 3 days of grace) | expired | cancelled | suspended
create function sub_state(rid uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s subscriptions; p subscription_plans; r restaurants; eff text; grace constant interval := interval '3 days';
begin
  select * into r from restaurants where id = rid;
  select * into s from subscriptions where restaurant_id = rid;
  if r.id is null or s.id is null then return null; end if;
  select * into p from subscription_plans where id = s.plan_id;
  eff := case
    when not r.active then 'suspended'
    when s.status = 'trial' and s.trial_ends_at is not null and s.trial_ends_at <= now() then 'expired'
    when s.status = 'active' and s.current_period_end is not null and s.current_period_end + grace <= now() then 'expired'
    when s.status = 'active' and s.current_period_end is not null and s.current_period_end <= now() then 'past_due'
    else s.status end;
  return jsonb_build_object(
    'status', eff, 'stored_status', s.status, 'plan_code', p.code, 'plan_name', p.name, 'interval', s.billing_interval, 'billing_source', s.billing_source,
    'trial_ends_at', s.trial_ends_at, 'current_period_end', s.current_period_end, 'suspended_reason', r.suspended_reason,
    'days_left', case when s.status = 'trial' then ceil(extract(epoch from (s.trial_ends_at - now())) / 86400)
                      when s.status = 'active' then ceil(extract(epoch from (s.current_period_end - now())) / 86400) end,
    'limits', jsonb_build_object('max_tables', lim(s.limit_overrides, 'max_tables', p.max_tables), 'max_menu_items', lim(s.limit_overrides, 'max_menu_items', p.max_menu_items), 'max_members', lim(s.limit_overrides, 'max_members', p.max_members)),
    'features', jsonb_build_object('reservations', feat(s.feature_overrides, p.features, 'reservations'), 'qr_ordering', feat(s.feature_overrides, p.features, 'qr_ordering'), 'offers', feat(s.feature_overrides, p.features, 'offers')));
end $$;

create function require_active(rid uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare st jsonb := sub_state(rid); guest boolean := auth.uid() is null;
begin
  if st is null then raise exception 'No subscription found for this restaurant'; end if;
  if st ->> 'status' in ('suspended', 'expired', 'cancelled') then
    if guest then raise exception 'This restaurant is not taking orders or bookings right now. Please ask the staff.'; end if;
    if st ->> 'status' = 'suspended' then raise exception 'This restaurant account is suspended. Contact DineDesk support.'; end if;
    raise exception 'Your subscription is not active. Renew your plan to continue.';
  end if;
  return st;
end $$;

-- One gate for everything a plan can restrict. It runs inside the database, so no screen or API client can skip it.
create function gate_insert() returns trigger language plpgsql security definer set search_path = public as $$
declare st jsonb; cap int; used int; what text; guest boolean := auth.uid() is null;
begin
  if tg_op = 'UPDATE' then -- only re-activating a team member can use up a slot
    if tg_table_name <> 'restaurant_members' then return new; end if;
    if not (new.active and not old.active) then return new; end if;
  end if;
  st := require_active(new.restaurant_id);
  if tg_table_name = 'orders' then
    if new.source = 'qr' and not (st #>> '{features,qr_ordering}')::boolean then
      raise exception '%', case when guest then 'QR ordering is not available at this restaurant right now. Please ask the staff.' else 'QR ordering is not included in your plan.' end;
    end if;
  elsif tg_table_name = 'reservations' then
    if not (st #>> '{features,reservations}')::boolean then
      raise exception '%', case when guest then 'Online booking is not available at this restaurant right now.' else 'Table reservations are not included in your plan.' end;
    end if;
  elsif tg_table_name = 'offers' then
    if not (st #>> '{features,offers}')::boolean then raise exception 'Offers and coupons are not included in your plan.'; end if;
  else
    what := case tg_table_name when 'menu_items' then 'menu items' when 'restaurant_tables' then 'tables' else 'team members' end;
    cap := (st -> 'limits' ->> case tg_table_name when 'menu_items' then 'max_menu_items' when 'restaurant_tables' then 'max_tables' else 'max_members' end)::int;
    if cap is not null then
      perform pg_advisory_xact_lock(hashtextextended(new.restaurant_id::text || tg_table_name, 0)); -- two requests cannot both take the last slot
      execute format('select count(*) from %I where restaurant_id = $1%s', tg_table_name, case when tg_table_name = 'restaurant_members' then ' and active' else '' end) into used using new.restaurant_id;
      if used >= cap then raise exception 'Your % plan allows up to % %. Upgrade to add more.', st ->> 'plan_name', cap, what; end if;
    end if;
  end if;
  return new;
end $$;
create trigger orders_gate before insert on orders for each row execute function gate_insert();
create trigger reservations_gate before insert on reservations for each row execute function gate_insert();
create trigger offers_gate before insert on offers for each row execute function gate_insert();
create trigger menu_items_gate before insert on menu_items for each row execute function gate_insert();
create trigger tables_gate before insert on restaurant_tables for each row execute function gate_insert();
create trigger members_gate before insert or update on restaurant_members for each row execute function gate_insert();

-- An owner may edit the restaurant row, but not lift a suspension
create function protect_suspension() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.active, new.suspended_reason) is distinct from (old.active, old.suspended_reason) and auth.uid() is not null and not is_platform_admin() then
    raise exception 'Only the platform team can change account status';
  end if;
  return new;
end $$;
create trigger restaurants_protect before update on restaurants for each row execute function protect_suspension();

-- Sign-up now uses the plan marked as the trial default, and respects its table limit
create or replace function create_restaurant(p_name text, p_type text, p_owner text, p_phone text, p_address text, p_gstin text,
  p_open time, p_close time, p_tables int, p_inclusive boolean, p_gst numeric) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); rid uuid; base text; s text; plan subscription_plans;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null) then raise exception 'Verify your email first'; end if;
  if exists (select 1 from restaurant_members m join roles r on r.id = m.role_id where m.user_id = uid and r.code = 'owner') then raise exception 'This account already owns a restaurant'; end if;
  if coalesce(length(trim(p_name)), 0) < 2 or p_tables not between 1 and 200 or p_open >= p_close or p_gst not between 0 and 100 then raise exception 'Check the restaurant details'; end if;
  select * into plan from subscription_plans where is_trial_default and active limit 1;
  if plan.id is null then raise exception 'New sign-ups are paused right now. Please try again later.'; end if;
  if plan.max_tables is not null and p_tables > plan.max_tables then raise exception 'The % plan allows up to % tables. Start with fewer and add more after upgrading.', plan.name, plan.max_tables; end if;
  base := trim(both '-' from regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'));
  if length(base) < 3 then base := 'restaurant'; end if;
  s := left(base, 50);
  while exists (select 1 from restaurants where slug = s) loop s := left(base, 50) || '-' || substr(md5(random()::text), 1, 4); end loop;
  insert into restaurants (slug, name, type, owner_name, phone, email, address, gstin)
    values (s, trim(p_name), p_type, p_owner, p_phone, (select email from auth.users where id = uid), p_address, nullif(upper(trim(p_gstin)), '')) returning id into rid;
  insert into subscriptions (restaurant_id, plan_id, status, billing_source, trial_ends_at) values (rid, plan.id, 'trial', 'trial', now() + plan.trial_days * interval '1 day');
  insert into restaurant_members (restaurant_id, user_id, role_id) values (rid, uid, 1);
  insert into restaurant_settings (restaurant_id, open_time, close_time, tax_inclusive, default_gst) values (rid, p_open, p_close, p_inclusive, p_gst);
  insert into kitchen_stations (restaurant_id, name) values (rid, 'Main course'), (rid, 'Starters'), (rid, 'Beverages'), (rid, 'Desserts'), (rid, 'Tandoor');
  insert into dining_areas (restaurant_id, name) values (rid, 'Indoor');
  insert into restaurant_tables (restaurant_id, area_id, code, seats, x, y)
    select rid, (select id from dining_areas where restaurant_id = rid), 'T' || lpad(g::text, 2, '0'), 4, ((g - 1) % 4) * 24 + 3, ((g - 1) / 4) * 25 + 5 from generate_series(1, p_tables) g;
  return json_build_object('id', rid, 'slug', s);
end $$;

-- ---------------------------------------------------------------- what a restaurant sees about itself
create function my_subscription() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare rid uuid; role text;
begin
  select m.restaurant_id, r.code into rid, role from restaurant_members m join roles r on r.id = m.role_id where m.user_id = auth.uid() and m.active limit 1;
  if rid is null then return null; end if;
  return sub_state(rid) || jsonb_build_object('role', role, 'usage', jsonb_build_object(
    'tables', (select count(*) from restaurant_tables where restaurant_id = rid),
    'menu_items', (select count(*) from menu_items where restaurant_id = rid),
    'members', (select count(*) from restaurant_members where restaurant_id = rid and active)));
end $$;

-- ---------------------------------------------------------------- announcements (written by the platform, shown to restaurants)
create table announcements (
  id uuid primary key default gen_random_uuid(), title text not null check (length(title) between 3 and 120), body text not null check (length(body) between 1 and 1000),
  audience text not null default 'all' check (audience in ('all', 'trial', 'paid')), level text not null default 'info' check (level in ('info', 'warning')),
  starts_at timestamptz not null default now(), ends_at timestamptz, active boolean not null default true, created_by uuid, created_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at));
alter table announcements enable row level security;
create policy announcements_admin on announcements for all using (is_platform_admin()) with check (is_platform_admin());
create function my_announcements() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare rid uuid; st jsonb; paid boolean;
begin
  select restaurant_id into rid from restaurant_members where user_id = auth.uid() and active limit 1;
  if rid is null then return '[]'; end if;
  st := sub_state(rid);
  paid := (st ->> 'status') in ('active', 'past_due') and (st ->> 'billing_source') in ('offline_paid', 'razorpay');
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'level', a.level, 'starts_at', a.starts_at) order by a.starts_at desc)
    from announcements a where a.active and a.starts_at <= now() and (a.ends_at is null or a.ends_at > now())
      and (a.audience = 'all' or (a.audience = 'trial' and st ->> 'status' = 'trial') or (a.audience = 'paid' and paid))), '[]');
end $$;

-- ---------------------------------------------------------------- support tickets
create table support_tickets (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade,
  subject text not null check (length(subject) between 3 and 120), priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  status text not null default 'open' check (status in ('open', 'pending', 'closed')), created_by uuid references users,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (restaurant_id, id));
create table ticket_messages (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade, ticket_id uuid not null,
  author_kind text not null check (author_kind in ('restaurant', 'platform')), author uuid, body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now(), foreign key (restaurant_id, ticket_id) references support_tickets (restaurant_id, id) on delete cascade);
create index tickets_rid_idx on support_tickets (restaurant_id, updated_at desc);
create index tickets_status_idx on support_tickets (status, updated_at desc);
create index ticket_messages_idx on ticket_messages (ticket_id, created_at);
alter table support_tickets enable row level security;
alter table ticket_messages enable row level security;
create policy tickets_read on support_tickets for select using (has_role(restaurant_id, array['owner']) or is_platform_admin());
create policy ticket_messages_read on ticket_messages for select using (has_role(restaurant_id, array['owner']) or is_platform_admin());
-- no direct writes: tickets change only through the functions below

create function owner_restaurant() returns uuid language sql stable security definer set search_path = public as $$
  select m.restaurant_id from restaurant_members m join roles r on r.id = m.role_id where m.user_id = auth.uid() and m.active and r.code = 'owner' limit 1 $$;

create function create_ticket(p_subject text, p_body text, p_priority text default 'normal') returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid := owner_restaurant(); tid uuid;
begin
  if rid is null then raise exception 'Only the owner can contact support'; end if;
  if p_priority not in ('low', 'normal', 'high') or length(trim(coalesce(p_subject, ''))) < 3 or length(trim(coalesce(p_body, ''))) < 1 then raise exception 'Add a subject and a message'; end if;
  perform hit('ticket:' || auth.uid(), 5, 3600);
  insert into support_tickets (restaurant_id, subject, priority, created_by) values (rid, left(trim(p_subject), 120), p_priority, auth.uid()) returning id into tid;
  insert into ticket_messages (restaurant_id, ticket_id, author_kind, author, body) values (rid, tid, 'restaurant', auth.uid(), left(trim(p_body), 2000));
  return tid;
end $$;

create function reply_ticket(p_ticket uuid, p_body text) returns void language plpgsql security definer set search_path = public as $$
declare t support_tickets; admin boolean := is_platform_admin();
begin
  select * into t from support_tickets where id = p_ticket;
  if t.id is null or not (admin or has_role(t.restaurant_id, array['owner'])) then raise exception 'Ticket not found'; end if;
  if length(trim(coalesce(p_body, ''))) < 1 then raise exception 'Write a message first'; end if;
  perform hit('reply:' || auth.uid(), 20, 3600);
  insert into ticket_messages (restaurant_id, ticket_id, author_kind, author, body) values (t.restaurant_id, t.id, case when admin then 'platform' else 'restaurant' end, auth.uid(), left(trim(p_body), 2000));
  update support_tickets set status = case when admin then 'pending' else 'open' end, updated_at = now() where id = t.id;
  if admin then insert into notifications (restaurant_id, type, body) values (t.restaurant_id, 'support', 'DineDesk support replied: ' || left(t.subject, 80)); end if;
end $$;

create function set_ticket_status(p_ticket uuid, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare t support_tickets; admin boolean := is_platform_admin();
begin
  select * into t from support_tickets where id = p_ticket;
  if t.id is null or not (admin or has_role(t.restaurant_id, array['owner'])) then raise exception 'Ticket not found'; end if;
  if p_status not in ('open', 'pending', 'closed') or (not admin and p_status <> 'closed') then raise exception 'Not allowed'; end if;
  update support_tickets set status = p_status, updated_at = now() where id = t.id;
end $$;

-- ---------------------------------------------------------------- platform admin (every function checks the server-set claim itself)
create function plat_audit(p_action text, p_rid uuid, p_details jsonb) returns void language sql security definer set search_path = public as $$
  insert into audit_logs (restaurant_id, actor, action, entity, entity_id, details) values (p_rid, auth.uid(), p_action, 'platform', p_rid::text, p_details) $$;

create function audit_platform() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (actor, action, entity, entity_id, details) values (auth.uid(), 'ADMIN_' || tg_op, tg_table_name, coalesce(to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'id'), to_jsonb(coalesce(new, old)));
  return null;
end $$;
create trigger announcements_audit after insert or update or delete on announcements for each row execute function audit_platform();

create function admin_overview() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o jsonb;
begin
  if not is_platform_admin() then raise exception 'Platform admin only'; end if;
  with e as (
    select r.created_at, st.v ->> 'status' as status, s.billing_source as src, s.billing_interval as intv, p.price_monthly, p.price_annual
    from restaurants r left join subscriptions s on s.restaurant_id = r.id left join subscription_plans p on p.id = s.plan_id
    cross join lateral (select sub_state(r.id) v) st)
  select jsonb_build_object(
    'total', count(*),
    'active_accounts', count(*) filter (where status in ('trial', 'active', 'past_due')),
    'trial', count(*) filter (where status = 'trial'),
    'paid', count(*) filter (where status in ('active', 'past_due') and src in ('offline_paid', 'razorpay')),
    'complimentary', count(*) filter (where status in ('active', 'past_due') and src = 'complimentary'),
    'expired', count(*) filter (where status in ('expired', 'cancelled')),
    'suspended', count(*) filter (where status = 'suspended'),
    'mrr', coalesce(sum(case when status in ('active', 'past_due') and src in ('offline_paid', 'razorpay') then case when intv = 'annual' then price_annual / 12 else price_monthly end end), 0)::numeric(12, 2),
    'new_30d', count(*) filter (where created_at > now() - interval '30 days')) into o from e;
  return o || jsonb_build_object(
    'by_plan', coalesce((select jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name, 'count', (select count(*) from subscriptions s where s.plan_id = p.id)) order by p.sort, p.price_monthly) from subscription_plans p), '[]'),
    'signups_by_week', coalesce((select jsonb_agg(jsonb_build_object('week', to_char(w, 'DD Mon'), 'count', (select count(*) from restaurants where created_at >= w and created_at < w + interval '7 days')) order by w)
      from generate_series(date_trunc('week', now()) - interval '7 weeks', date_trunc('week', now()), interval '1 week') w), '[]'),
    'open_tickets', (select count(*) from support_tickets where status <> 'closed'),
    'signups_open', exists (select 1 from subscription_plans where is_trial_default and active));
end $$;

create function admin_restaurants(p_search text default null, p_status text default 'all', p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Platform admin only'; end if;
  return (
    with e as (
      select r.id, r.name, r.slug, r.email, r.phone, r.active, r.suspended_reason, r.created_at, st.v as state, s.feature_overrides, s.limit_overrides
      from restaurants r left join subscriptions s on s.restaurant_id = r.id cross join lateral (select sub_state(r.id) v) st
      where coalesce(trim(p_search), '') = '' or position(lower(trim(p_search)) in lower(r.name || ' ' || r.slug || ' ' || coalesce(r.email, ''))) > 0),
    f as (select * from e where p_status = 'all' or state ->> 'status' = p_status),
    pg as (select * from f order by created_at desc limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0))
    select jsonb_build_object('total', (select count(*) from f), 'rows', coalesce(jsonb_agg(jsonb_build_object(
      'id', pg.id, 'name', pg.name, 'slug', pg.slug, 'email', pg.email, 'phone', pg.phone, 'active', pg.active, 'created_at', pg.created_at, 'state', pg.state,
      'feature_overrides', pg.feature_overrides, 'limit_overrides', pg.limit_overrides,
      'usage', jsonb_build_object('tables', (select count(*) from restaurant_tables t where t.restaurant_id = pg.id), 'menu_items', (select count(*) from menu_items i where i.restaurant_id = pg.id),
        'members', (select count(*) from restaurant_members m where m.restaurant_id = pg.id and m.active), 'orders_30d', (select count(*) from orders o where o.restaurant_id = pg.id and o.created_at > now() - interval '30 days'))
      ) order by pg.created_at desc), '[]')) from pg);
end $$;

-- Manual plan changes. "offline_paid" means the admin confirms money arrived outside the app (bank transfer, UPI). No payment is processed here.
create function admin_set_subscription(p_restaurant uuid, p_plan text, p_status text, p_interval text, p_period_end timestamptz, p_trial_end timestamptz, p_source text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare pl subscription_plans;
begin
  if not is_platform_admin() then raise exception 'Platform admin only'; end if;
  if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Add a note: why, or the offline payment reference'; end if;
  select * into pl from subscription_plans where code = p_plan and active;
  if pl.id is null then raise exception 'Choose an active plan'; end if;
  if p_status not in ('trial', 'active', 'expired', 'cancelled') or p_interval not in ('monthly', 'annual') then raise exception 'Invalid status or interval'; end if;
  if p_status = 'trial' then
    if p_trial_end is null then raise exception 'A trial needs an end date'; end if;
    p_source := 'trial';
  elsif p_status = 'active' then
    if p_source not in ('complimentary', 'offline_paid') then raise exception 'Choose complimentary or offline paid'; end if;
    if p_source = 'offline_paid' and (p_period_end is null or p_period_end <= now()) then raise exception 'Offline paid plans need a future renewal date'; end if;
  else
    p_source := case when exists (select 1 from subscriptions where restaurant_id = p_restaurant and billing_source = 'razorpay') then 'razorpay' else 'complimentary' end;
  end if;
  update subscriptions set plan_id = pl.id, status = p_status, billing_interval = p_interval, billing_source = p_source,
    trial_ends_at = case when p_status = 'trial' then p_trial_end else trial_ends_at end,
    current_period_end = case when p_status = 'active' then p_period_end else current_period_end end, updated_at = now()
    where restaurant_id = p_restaurant;
  if not found then raise exception 'Restaurant not found'; end if;
  perform plat_audit('ADMIN_SET_SUBSCRIPTION', p_restaurant, jsonb_build_object('plan', p_plan, 'status', p_status, 'interval', p_interval, 'source', p_source, 'period_end', p_period_end, 'trial_end', p_trial_end, 'note', left(trim(p_note), 300)));
end $$;

-- Per-restaurant exceptions. An empty object resets to the plan. A limit of null means unlimited.
create function admin_set_overrides(p_restaurant uuid, p_features jsonb, p_limits jsonb) returns void language plpgsql security definer set search_path = public as $$
declare k text; v jsonb;
begin
  if not is_platform_admin() then raise exception 'Platform admin only'; end if;
  for k, v in select key, value from jsonb_each(coalesce(p_features, '{}')) loop
    if k not in ('reservations', 'qr_ordering', 'offers') or jsonb_typeof(v) <> 'boolean' then raise exception 'Unknown feature %', k; end if;
  end loop;
  for k, v in select key, value from jsonb_each(coalesce(p_limits, '{}')) loop
    if k not in ('max_tables', 'max_menu_items', 'max_members') or not (jsonb_typeof(v) = 'null' or (jsonb_typeof(v) = 'number' and (v #>> '{}') ~ '^[0-9]{1,6}$')) then raise exception 'Invalid limit %', k; end if;
  end loop;
  update subscriptions set feature_overrides = coalesce(p_features, '{}'), limit_overrides = coalesce(p_limits, '{}'), updated_at = now() where restaurant_id = p_restaurant;
  if not found then raise exception 'Restaurant not found'; end if;
  perform plat_audit('ADMIN_SET_OVERRIDES', p_restaurant, jsonb_build_object('features', p_features, 'limits', p_limits));
end $$;

create function admin_set_restaurant_active(p_restaurant uuid, p_active boolean, p_reason text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Platform admin only'; end if;
  if not p_active and length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for the suspension'; end if;
  update restaurants set active = p_active, suspended_reason = case when p_active then null else left(trim(p_reason), 300) end where id = p_restaurant;
  if not found then raise exception 'Restaurant not found'; end if;
  perform plat_audit(case when p_active then 'ADMIN_REACTIVATE' else 'ADMIN_SUSPEND' end, p_restaurant, jsonb_build_object('reason', p_reason));
end $$;

create function admin_save_plan(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid; c text := lower(trim(coalesce(p ->> 'code', ''))); k text; v jsonb; feats jsonb := coalesce(p -> 'features', '{}'); trial boolean := coalesce((p ->> 'is_trial_default')::boolean, false); act boolean := coalesce((p ->> 'active')::boolean, true);
begin
  if not is_platform_admin() then raise exception 'Platform admin only'; end if;
  if c !~ '^[a-z0-9_]{2,30}$' then raise exception 'Plan code: 2 to 30 letters, numbers or underscores'; end if;
  if length(trim(coalesce(p ->> 'name', ''))) < 2 then raise exception 'Give the plan a name'; end if;
  if trial and not act then raise exception 'The default trial plan must be active'; end if;
  for k, v in select key, value from jsonb_each(feats) loop
    if k not in ('reservations', 'qr_ordering', 'offers') or jsonb_typeof(v) <> 'boolean' then raise exception 'Unknown feature %', k; end if;
  end loop;
  if trial then update subscription_plans set is_trial_default = false where is_trial_default and code <> c; end if;
  insert into subscription_plans (code, name, price_monthly, price_annual, trial_days, max_tables, max_menu_items, max_members, features, active, is_trial_default, sort, razorpay_plan_monthly, razorpay_plan_annual)
  values (c, trim(p ->> 'name'), (p ->> 'price_monthly')::numeric, (p ->> 'price_annual')::numeric, coalesce((p ->> 'trial_days')::int, 14), nullif(p ->> 'max_tables', '')::int, nullif(p ->> 'max_menu_items', '')::int, nullif(p ->> 'max_members', '')::int,
    feats, act, trial, coalesce((p ->> 'sort')::int, 0), nullif(trim(p ->> 'razorpay_plan_monthly'), ''), nullif(trim(p ->> 'razorpay_plan_annual'), ''))
  on conflict (code) do update set name = excluded.name, price_monthly = excluded.price_monthly, price_annual = excluded.price_annual, trial_days = excluded.trial_days, max_tables = excluded.max_tables,
    max_menu_items = excluded.max_menu_items, max_members = excluded.max_members, features = excluded.features, active = excluded.active, is_trial_default = excluded.is_trial_default, sort = excluded.sort,
    razorpay_plan_monthly = excluded.razorpay_plan_monthly, razorpay_plan_annual = excluded.razorpay_plan_annual
  returning id into pid;
  perform plat_audit('ADMIN_SAVE_PLAN', null, p);
  return pid;
exception when invalid_text_representation or numeric_value_out_of_range or check_violation then raise exception 'Check the plan values (prices, limits and trial days must be valid numbers)';
end $$;

-- ---------------------------------------------------------------- Razorpay preparation (inactive until you deploy the webhook function and set its secrets)
create table payment_events (
  id bigint generated always as identity primary key, provider text not null default 'razorpay', event_id text not null, event_type text not null,
  restaurant_id uuid, payload jsonb not null, received_at timestamptz not null default now(), processed_at timestamptz, result text, unique (provider, event_id));
alter table payment_events enable row level security; -- no policies: only the server function touches it

-- Called only by the webhook Edge Function with the service-role key, after it has verified Razorpay's signature.
create function gateway_apply_event(p_event_id text, p_type text, p_payload jsonb) returns text language plpgsql security definer set search_path = public as $$
declare e jsonb := p_payload -> 'payload' -> 'subscription' -> 'entity'; rid uuid; pl subscription_plans; intv text; res text; s subscriptions;
begin
  insert into payment_events (event_id, event_type, payload) values (p_event_id, p_type, p_payload) on conflict (provider, event_id) do nothing;
  if not found then return 'duplicate'; end if;
  begin rid := (e -> 'notes' ->> 'restaurant_id')::uuid; exception when others then rid := null; end;
  select * into s from subscriptions where restaurant_id = rid;
  if s.id is null then res := 'ignored: unknown restaurant';
  elsif s.gateway_subscription_id is not null and s.gateway_subscription_id <> e ->> 'id' then res := 'ignored: different gateway subscription';
  elsif p_type in ('subscription.activated', 'subscription.charged') then
    select * into pl from subscription_plans where razorpay_plan_monthly = e ->> 'plan_id' or razorpay_plan_annual = e ->> 'plan_id' limit 1;
    if pl.id is null then res := 'ignored: unknown plan';
    else
      intv := case when pl.razorpay_plan_annual = e ->> 'plan_id' then 'annual' else 'monthly' end;
      update subscriptions set plan_id = pl.id, status = 'active', billing_source = 'razorpay', billing_interval = intv, gateway_subscription_id = e ->> 'id',
        current_period_end = to_timestamp((e ->> 'current_end')::bigint), updated_at = now() where restaurant_id = rid;
      res := 'activated';
    end if;
  elsif p_type = 'subscription.cancelled' then update subscriptions set status = 'cancelled', updated_at = now() where restaurant_id = rid; res := 'cancelled';
  elsif p_type in ('subscription.halted', 'subscription.completed') then update subscriptions set status = 'expired', updated_at = now() where restaurant_id = rid; res := 'expired';
  else res := 'logged only';
  end if;
  update payment_events set restaurant_id = rid, processed_at = now(), result = res where provider = 'razorpay' and event_id = p_event_id;
  return res;
end $$;

-- ---------------------------------------------------------------- who may call what
revoke execute on function lim, feat, sub_state, require_active, gate_insert, protect_suspension, owner_restaurant, plat_audit, audit_platform from public, anon, authenticated;
revoke execute on function my_subscription, my_announcements, create_ticket, reply_ticket, set_ticket_status, admin_overview, admin_restaurants, admin_set_subscription, admin_set_overrides, admin_set_restaurant_active, admin_save_plan from public, anon;
grant execute on function my_subscription, my_announcements, create_ticket, reply_ticket, set_ticket_status, admin_overview, admin_restaurants, admin_set_subscription, admin_set_overrides, admin_set_restaurant_active, admin_save_plan to authenticated;
revoke execute on function gateway_apply_event from public, anon, authenticated;
grant execute on function gateway_apply_event to service_role;
