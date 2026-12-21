-- Server-side business logic. The browser sends ids and quantities only; prices, tax and totals are calculated here.
alter table restaurant_settings add column order_counter bigint not null default 0, add column blocked_slots text[] not null default '{}';
alter table payments add column idempotency_key text;
create unique index one_payment_key on payments (restaurant_id, idempotency_key) where idempotency_key is not null;
create unique index one_account_one_restaurant on restaurant_members (user_id) where active;
create table rate_events (key text not null, at timestamptz not null default now());
create index rate_events_idx on rate_events (key, at);
alter table rate_events enable row level security; -- no policies: only functions touch it

create function client_key() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', 'unknown') $$;
create function hit(k text, max_hits int, secs int) returns void language plpgsql security definer set search_path = public as $$
begin
  delete from rate_events where at < now() - interval '1 hour';
  if (select count(*) from rate_events where key = k and at > now() - secs * interval '1 second') >= max_hits then raise exception 'Too many requests. Please wait a moment.'; end if;
  insert into rate_events (key) values (k);
end $$;
create function hash_token(t text) returns text language sql immutable as $$ select encode(sha256(convert_to(coalesce(t, ''), 'UTF8')), 'hex') $$;
create function ist_now() returns timestamp language sql stable as $$ select now() at time zone 'Asia/Kolkata' $$;

-- A diner may act only with the token of an open session for that table
create function check_session(p_slug text, p_code text, p_token text, out rid uuid, out tid uuid, out sid uuid) language plpgsql security definer set search_path = public as $$
begin
  select r.id, t.id, s.id into rid, tid, sid from restaurants r join restaurant_tables t on t.restaurant_id = r.id and t.code = upper(p_code)
    join table_sessions s on s.table_id = t.id and s.closed_at is null and s.expires_at > now() and s.token_hash = hash_token(p_token)
    where r.slug = p_slug and r.active;
  if sid is null then raise exception 'Ask the staff to open your table for ordering'; end if;
end $$;

create function build_order(rid uuid, items jsonb, pct numeric, coupon text) returns jsonb language plpgsql security definer set search_path = public as $$
declare e jsonb; mi menu_items; v menu_variants; a menu_addons; o offers; q int; unit numeric; label text; adds jsonb; lines jsonb := '[]';
  sub numeric := 0; incl boolean; tax numeric := 0; disc numeric; off numeric := 0; base numeric; raw numeric; total numeric; factor numeric; oid uuid;
  t time := ist_now()::time;
begin
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) not between 1 and 60 then raise exception 'Add at least one item'; end if;
  select tax_inclusive into incl from restaurant_settings where restaurant_id = rid;
  for e in select * from jsonb_array_elements(items) loop
    q := (e ->> 'qty')::int;
    if q is null or q not between 1 and 50 then raise exception 'Invalid quantity'; end if;
    select * into mi from menu_items where id = (e ->> 'menu_item_id')::uuid and restaurant_id = rid;
    if not found or not mi.available or (mi.available_from is not null and mi.available_to is not null and not
       (case when mi.available_from <= mi.available_to then t between mi.available_from and mi.available_to else t >= mi.available_from or t <= mi.available_to end))
    then raise exception 'An item is not available'; end if;
    unit := least(mi.price, coalesce(mi.offer_price, mi.price)); label := mi.name;
    if e ->> 'variant_id' is not null then
      select * into v from menu_variants where id = (e ->> 'variant_id')::uuid and item_id = mi.id and restaurant_id = rid;
      if not found then raise exception 'Invalid variant'; end if;
      unit := v.price; label := mi.name || ' (' || v.name || ')';
    end if;
    adds := '[]';
    for a in select * from menu_addons where restaurant_id = rid and item_id = mi.id and id::text in (select jsonb_array_elements_text(coalesce(e -> 'addon_ids', '[]'))) loop
      unit := unit + a.price; adds := adds || jsonb_build_object('name', a.name, 'price', a.price);
    end loop;
    lines := lines || jsonb_build_object('item_id', mi.id, 'name', label, 'unit_price', unit, 'gst_rate', mi.gst_rate, 'qty', q, 'addons', adds);
    sub := sub + unit * q;
  end loop;
  if coalesce(trim(coupon), '') <> '' then
    select * into o from offers where restaurant_id = rid and upper(code) = upper(trim(coupon)) and active and type in ('percent', 'flat')
      and (start_date is null or ist_now()::date >= start_date) and (end_date is null or ist_now()::date <= end_date);
    if not found or sub < o.min_order or (o.usage_limit is not null and (select count(*) from coupon_redemptions where offer_id = o.id) >= o.usage_limit)
      then raise exception 'Coupon is not valid for this order'; end if;
    base := case when cardinality(o.item_ids) = 0 then sub else
      (select coalesce(sum((x ->> 'unit_price')::numeric * (x ->> 'qty')::int), 0) from jsonb_array_elements(lines) x where (x ->> 'item_id')::uuid = any (o.item_ids)) end;
    off := case when o.type = 'percent' then base * o.value / 100 when base > 0 then o.value else 0 end;
    if o.max_discount is not null then off := least(off, o.max_discount); end if;
    off := least(off, base);
    if off <= 0 then raise exception 'Coupon is not valid for this order'; end if;
    oid := o.id;
  end if;
  disc := round(least(sub, sub * coalesce(pct, 0) / 100 + off), 2);
  factor := case when sub = 0 then 0 else (sub - disc) / sub end;
  for e in select * from jsonb_array_elements(lines) loop
    tax := tax + (e ->> 'unit_price')::numeric * (e ->> 'qty')::int * factor * (e ->> 'gst_rate')::numeric / case when incl then 100 + (e ->> 'gst_rate')::numeric else 100 end;
  end loop;
  tax := round(tax, 2);
  raw := round(sub - disc + case when incl then 0 else tax end, 2);
  total := round(raw);
  return jsonb_build_object('lines', lines, 'subtotal', round(sub, 2), 'discount', disc, 'tax', tax, 'round_off', round(total - raw, 2), 'total', total, 'inclusive', incl, 'offer_id', oid);
end $$;

create function create_order(rid uuid, src text, typ text, tid uuid, sid uuid, cname text, phone text, addr text, note text, items jsonb, pct numeric, coupon text, ikey text) returns json
language plpgsql security definer set search_path = public as $$
declare b jsonb; oid uuid; n bigint; e jsonb; a jsonb; iid uuid; r json; no text;
begin
  if ikey is not null then
    select json_build_object('order_id', id, 'order_no', order_no, 'total', total, 'duplicate', true) into r from orders where restaurant_id = rid and idempotency_key = ikey;
    if r is not null then return r; end if;
  end if;
  if typ = 'delivery' and coalesce(trim(addr), '') = '' then raise exception 'Delivery needs an address'; end if;
  b := build_order(rid, items, pct, coupon);
  update restaurant_settings set order_counter = order_counter + 1 where restaurant_id = rid returning order_counter into n;
  no := 'ORD-' || lpad(n::text, 5, '0');
  insert into orders (restaurant_id, order_no, type, source, table_id, session_id, customer_name, phone, address, delivery_status, note, subtotal, discount, tax, round_off, total, tax_inclusive, offer_id, idempotency_key)
  values (rid, no, typ, src, tid, sid, left(cname, 80), left(phone, 15), left(addr, 300), case when typ = 'delivery' then 'pending' end, left(note, 300),
    (b ->> 'subtotal')::numeric, (b ->> 'discount')::numeric, (b ->> 'tax')::numeric, (b ->> 'round_off')::numeric, (b ->> 'total')::numeric, (b ->> 'inclusive')::boolean, (b ->> 'offer_id')::uuid, ikey)
  returning id into oid;
  for e in select * from jsonb_array_elements(b -> 'lines') loop
    insert into order_items (restaurant_id, order_id, menu_item_id, name, unit_price, gst_rate, quantity)
    values (rid, oid, (e ->> 'item_id')::uuid, e ->> 'name', (e ->> 'unit_price')::numeric, (e ->> 'gst_rate')::numeric, (e ->> 'qty')::int) returning id into iid;
    for a in select * from jsonb_array_elements(e -> 'addons') loop
      insert into order_item_addons (restaurant_id, order_item_id, name, price) values (rid, iid, a ->> 'name', (a ->> 'price')::numeric);
    end loop;
  end loop;
  if (b ->> 'offer_id') is not null then insert into coupon_redemptions (restaurant_id, offer_id, order_id) values (rid, (b ->> 'offer_id')::uuid, oid); end if;
  return json_build_object('order_id', oid, 'order_no', no, 'total', (b ->> 'total')::numeric);
end $$;

-- Sends only the quantities not yet sent, one ticket per station
create function kitchen_send(p_order uuid) returns int language plpgsql security definer set search_path = public as $$
declare o orders; st record; tid uuid; n int := 0; main uuid;
begin
  select * into o from orders where id = p_order;
  select id into main from kitchen_stations where restaurant_id = o.restaurant_id and name = 'Main course';
  for st in select distinct coalesce(mi.station_id, main) as sid from order_items oi left join menu_items mi on mi.id = oi.menu_item_id where oi.order_id = p_order and oi.quantity > oi.sent_qty loop
    insert into kitchen_tickets (restaurant_id, order_id, station_id) values (o.restaurant_id, p_order, st.sid) returning id into tid;
    insert into kitchen_ticket_items (restaurant_id, ticket_id, order_item_id, quantity)
      select o.restaurant_id, tid, oi.id, oi.quantity - oi.sent_qty from order_items oi left join menu_items mi on mi.id = oi.menu_item_id
      where oi.order_id = p_order and oi.quantity > oi.sent_qty and coalesce(mi.station_id, main) is not distinct from st.sid;
    n := n + 1;
  end loop;
  update order_items set sent_qty = quantity where order_id = p_order and quantity > sent_qty;
  update orders set status = 'confirmed' where id = p_order and status = 'new';
  return n;
end $$;

-- Staff: POS, waiter and counter orders
create function place_order(p_restaurant uuid, p_type text, p_table text, p_items jsonb, p_note text, p_customer text, p_phone text, p_address text, p_discount_pct numeric, p_coupon text, p_key text, p_send boolean) returns json
language plpgsql security definer set search_path = public as $$
declare tid uuid; r json; pct numeric := 0;
begin
  if not has_role(p_restaurant, array['owner', 'cashier', 'waiter']) then raise exception 'Not allowed'; end if;
  if p_type not in ('dine_in', 'takeaway', 'delivery') then raise exception 'Invalid order type'; end if;
  if has_role(p_restaurant, array['owner', 'cashier']) then pct := least(100, greatest(0, coalesce(p_discount_pct, 0))); end if;
  if coalesce(p_table, '') <> '' then select id into tid from restaurant_tables where restaurant_id = p_restaurant and code = upper(p_table); if tid is null then raise exception 'Unknown table'; end if; end if;
  r := create_order(p_restaurant, 'pos', p_type, tid, null, p_customer, p_phone, p_address, p_note, p_items, pct, p_coupon, p_key);
  if p_send and not coalesce((r ->> 'duplicate')::boolean, false) then perform kitchen_send((r ->> 'order_id')::uuid); end if;
  return r;
end $$;
create function accept_order(p_order uuid) returns int language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where id = p_order;
  if not found or not has_role(o.restaurant_id, array['owner', 'cashier', 'waiter']) then raise exception 'Not allowed'; end if;
  if o.status = 'cancelled' then raise exception 'Order is cancelled'; end if;
  return kitchen_send(p_order);
end $$;

create function open_table_session(p_table uuid) returns text language plpgsql security definer set search_path = public as $$
declare t restaurant_tables; tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  select * into t from restaurant_tables where id = p_table;
  if not found or not has_role(t.restaurant_id, array['owner', 'cashier', 'waiter']) then raise exception 'Not allowed'; end if;
  update table_sessions set closed_at = now() where table_id = p_table and closed_at is null;
  insert into table_sessions (restaurant_id, table_id, token_hash, expires_at) values (t.restaurant_id, p_table, hash_token(tok), now() + interval '3 hours');
  return tok; -- shown once; only its hash is stored
end $$;
create function close_table_session(p_table uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update table_sessions set closed_at = now() where table_id = p_table and closed_at is null and has_role(restaurant_id, array['owner', 'cashier', 'waiter']);
end $$;

-- Diners (no account): validated by the table session token
create function place_public_order(p_slug text, p_table text, p_token text, p_items jsonb, p_note text, p_key text) returns json
language plpgsql security definer set search_path = public as $$
declare s record; r json;
begin
  select * into s from check_session(p_slug, p_table, p_token);
  perform hit('order:' || s.sid, 6, 60);
  r := create_order(s.rid, 'qr', 'dine_in', s.tid, s.sid, null, null, null, p_note, p_items, 0, null, p_key);
  if (select auto_accept_qr from restaurant_settings where restaurant_id = s.rid) and not coalesce((r ->> 'duplicate')::boolean, false) then perform kitchen_send((r ->> 'order_id')::uuid); end if;
  return r;
end $$;
create function create_customer_request(p_slug text, p_table text, p_token text, p_type text) returns void language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if p_type not in ('waiter', 'water', 'bill') then raise exception 'Invalid request'; end if;
  select * into s from check_session(p_slug, p_table, p_token);
  perform hit('req:' || s.sid || p_type, 1, 60);
  insert into customer_requests (restaurant_id, table_id, session_id, type) values (s.rid, s.tid, s.sid, p_type);
end $$;

create function record_payment(p_order uuid, p_method text, p_amount numeric, p_key text) returns json language plpgsql security definer set search_path = public as $$
declare o orders; paid numeric; s restaurant_settings; no text; pid uuid; inv text;
begin
  select * into o from orders where id = p_order for update;
  if not found or not has_role(o.restaurant_id, array['owner', 'cashier']) then raise exception 'Not allowed'; end if;
  if o.status = 'cancelled' then raise exception 'Order is cancelled'; end if;
  select * into s from restaurant_settings where restaurant_id = o.restaurant_id;
  if not (p_method = any (s.payment_methods)) then raise exception 'That payment method is switched off'; end if;
  if p_key is not null and exists (select 1 from payments where restaurant_id = o.restaurant_id and idempotency_key = p_key) then
    return json_build_object('duplicate', true);
  end if;
  select coalesce(sum(amount), 0) into paid from payments where order_id = p_order;
  if p_amount is null or p_amount <= 0 or paid + p_amount > o.total then raise exception 'Amount must be above zero and within the balance'; end if;
  insert into payments (restaurant_id, order_id, method, amount, source, idempotency_key) values (o.restaurant_id, p_order, p_method, p_amount, 'manual', p_key) returning id into pid;
  paid := paid + p_amount;
  if paid >= o.total and not exists (select 1 from invoices where order_id = p_order) then
    update restaurant_settings set invoice_counter = invoice_counter + 1 where restaurant_id = o.restaurant_id returning invoice_prefix || lpad(invoice_counter::text, 5, '0') into inv;
    insert into invoices (restaurant_id, order_id, invoice_no, snapshot) values (o.restaurant_id, p_order, inv, jsonb_build_object(
      'order', to_jsonb(o), 'items', (select jsonb_agg(to_jsonb(i)) from order_items i where i.order_id = p_order),
      'payments', (select jsonb_agg(to_jsonb(p)) from payments p where p.order_id = p_order)));
  end if;
  return json_build_object('payment_id', pid, 'paid', paid, 'due', o.total - paid, 'invoice_no', inv, 'recorded_as', 'manual');
end $$;

create function refund_payment(p_payment uuid, p_amount numeric, p_reason text) returns uuid language plpgsql security definer set search_path = public as $$
declare p payments; done numeric; new_id uuid;
begin
  select * into p from payments where id = p_payment for update;
  if not found or not has_role(p.restaurant_id, array['owner']) then raise exception 'Only the owner can authorise refunds'; end if;
  select coalesce(sum(amount), 0) into done from refunds where payment_id = p_payment;
  if coalesce(trim(p_reason), '') = '' or p_amount is null or p_amount <= 0 or done + p_amount > p.amount then raise exception 'Give a reason and an amount within the paid amount'; end if;
  insert into refunds (restaurant_id, payment_id, amount, reason, approved_by) values (p.restaurant_id, p_payment, p_amount, trim(p_reason), auth.uid()) returning id into new_id;
  return new_id;
end $$;
create function cancel_order(p_order uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where id = p_order for update;
  if not found or not has_role(o.restaurant_id, array['owner', 'cashier']) then raise exception 'Not allowed'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason'; end if;
  if (select coalesce(sum(amount), 0) from payments where order_id = p_order) - (select coalesce(sum(amount), 0) from refunds where payment_id in (select id from payments where order_id = p_order)) > 0
    then raise exception 'Refund the payments first'; end if;
  update orders set status = 'cancelled', cancel_reason = trim(p_reason) where id = p_order;
  update kitchen_tickets set status = 'cancelled' where order_id = p_order;
  insert into notifications (restaurant_id, type, body) values (o.restaurant_id, 'cancel', 'Order ' || o.order_no || ' cancelled: ' || trim(p_reason));
end $$;

create function invite_member(p_email text, p_role text) returns void language plpgsql security definer set search_path = public as $$
declare rid uuid; uid uuid;
begin
  select m.restaurant_id into rid from restaurant_members m join roles r on r.id = m.role_id where m.user_id = auth.uid() and r.code = 'owner';
  if rid is null then raise exception 'Only the owner can add team members'; end if;
  if p_role not in ('cashier', 'waiter', 'kitchen') then raise exception 'Invalid role'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email)) and email_confirmed_at is not null;
  if uid is null then raise exception 'Ask them to register and verify their email first'; end if;
  insert into restaurant_members (restaurant_id, user_id, role_id) values (rid, uid, (select id from roles where code = p_role));
end $$;

-- Reservations
create function free_table(rid uuid, p_during tstzrange, guests int) returns uuid language plpgsql stable security definer set search_path = public as $$
declare local timestamp := lower(p_during) at time zone 'Asia/Kolkata'; blocked text[];
begin
  select blocked_slots into blocked from restaurant_settings where restaurant_id = rid;
  if to_char(local, 'YYYY-MM-DD') = any (blocked) or to_char(local, 'YYYY-MM-DD HH24:MI') = any (blocked) then return null; end if;
  return (select t.id from restaurant_tables t where t.restaurant_id = rid and t.status <> 'unavailable' and t.merged_into is null and t.seats >= guests
    and not exists (select 1 from reservations r where r.table_id = t.id and r.status in ('pending', 'confirmed', 'arrived') and r.during && p_during)
    order by t.seats, t.code limit 1);
end $$;
create function reservation_slots(p_slug text, p_date date, p_guests int) returns text[] language plpgsql stable security definer set search_path = public as $$
declare rid uuid; s restaurant_settings; out text[];
begin
  select id into rid from restaurants where slug = p_slug and active; select * into s from restaurant_settings where restaurant_id = rid;
  if rid is null then return '{}'; end if;
  select coalesce(array_agg(to_char(g, 'HH24:MI') order by g), '{}') into out
  from generate_series(p_date + s.open_time, p_date + s.close_time - s.reservation_minutes * interval '1 minute', interval '30 minutes') g
  where (g at time zone 'Asia/Kolkata') > now() and free_table(rid, tstzrange(g at time zone 'Asia/Kolkata', (g + s.reservation_minutes * interval '1 minute') at time zone 'Asia/Kolkata'), p_guests) is not null;
  return out;
end $$;
create function request_reservation(p_slug text, p_name text, p_phone text, p_email text, p_guests int, p_occasion text, p_notes text, p_start timestamptz) returns json
language plpgsql security definer set search_path = public as $$
declare rid uuid; s restaurant_settings; d tstzrange; tid uuid; code text := upper(substr(md5(random()::text), 1, 6)); l time := (p_start at time zone 'Asia/Kolkata')::time;
begin
  select id into rid from restaurants where slug = p_slug and active; select * into s from restaurant_settings where restaurant_id = rid;
  if rid is null then raise exception 'Restaurant not found'; end if;
  perform hit('res:' || client_key(), 5, 3600);
  if coalesce(trim(p_name), '') = '' or p_phone !~ '^[0-9]{10}$' or p_guests not between 1 and 20 or p_start <= now() or l < s.open_time or l > s.close_time - s.reservation_minutes * interval '1 minute'
    then raise exception 'Check the booking details and opening hours'; end if;
  d := tstzrange(p_start, p_start + s.reservation_minutes * interval '1 minute');
  tid := free_table(rid, d, p_guests);
  if tid is null then raise exception 'No table is free at that time'; end if;
  begin
    insert into reservations (restaurant_id, table_id, code, guest_name, phone, email, guests, occasion, notes, during) values (rid, tid, code, left(trim(p_name), 80), p_phone, left(p_email, 120), p_guests, left(p_occasion, 80), left(p_notes, 300), d);
  exception when exclusion_violation then raise exception 'That slot was just taken. Choose another time.'; end;
  return json_build_object('code', code, 'status', 'pending');
end $$;
create function get_reservation(p_slug text, p_code text, p_phone text) returns json language plpgsql security definer set search_path = public as $$
begin
  perform hit('resl:' || client_key(), 20, 3600);
  return (select json_build_object('code', r.code, 'name', r.guest_name, 'guests', r.guests, 'start', lower(r.during), 'status', r.status) from reservations r join restaurants x on x.id = r.restaurant_id
    where x.slug = p_slug and r.code = upper(p_code) and r.phone = p_phone);
end $$;
create function cancel_reservation(p_slug text, p_code text, p_phone text) returns void language plpgsql security definer set search_path = public as $$
declare r reservations;
begin
  perform hit('resl:' || client_key(), 20, 3600);
  select r2.* into r from reservations r2 join restaurants x on x.id = r2.restaurant_id where x.slug = p_slug and r2.code = upper(p_code) and r2.phone = p_phone for update of r2;
  if not found or r.status not in ('pending', 'confirmed') then raise exception 'Booking not found or cannot be changed'; end if;
  if lower(r.during) - (select cancel_cutoff_hours from restaurant_settings where restaurant_id = r.restaurant_id) * interval '1 hour' < now() then raise exception 'Too late to cancel online. Please call the restaurant.'; end if;
  update reservations set status = 'cancelled' where id = r.id;
  insert into notifications (restaurant_id, type, body) values (r.restaurant_id, 'cancel', 'Reservation ' || r.code || ' cancelled by guest');
end $$;

create function submit_feedback(p_order uuid, p_overall int, p_food int, p_service int, p_ambience int, p_comment text) returns void language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where id = p_order;
  if not found or o.status = 'cancelled' or (select coalesce(sum(amount), 0) from payments where order_id = p_order) < o.total then raise exception 'Feedback opens after the bill is paid'; end if;
  perform hit('fb:' || client_key(), 10, 3600);
  insert into feedback (restaurant_id, order_id, overall, food, service, ambience, comment) values (o.restaurant_id, p_order, p_overall, p_food, p_service, p_ambience, left(p_comment, 500));
end $$;

create function get_public_menu(p_slug text) returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'restaurant', json_build_object('name', r.name, 'slug', r.slug, 'logo_url', r.logo_url, 'cover_url', r.cover_url, 'phone', r.phone, 'address', r.address, 'open', s.open_time, 'close', s.close_time, 'site', s.site),
    'categories', (select coalesce(json_agg(json_build_object('id', c.id, 'name', c.name) order by c.sort, c.name), '[]') from menu_categories c where c.restaurant_id = r.id),
    'items', (select coalesce(json_agg(json_build_object('id', i.id, 'category_id', i.category_id, 'name', i.name, 'description', i.description, 'price', i.price, 'offer_price', i.offer_price, 'veg', i.veg, 'spicy', i.spicy,
        'bestseller', i.bestseller, 'recommended', i.recommended, 'special', i.special, 'allergens', i.allergens, 'combo', i.combo_includes, 'image_url', i.image_url,
        'variants', (select coalesce(json_agg(json_build_object('id', v.id, 'name', v.name, 'price', v.price)), '[]') from menu_variants v where v.item_id = i.id),
        'addons', (select coalesce(json_agg(json_build_object('id', a.id, 'name', a.name, 'price', a.price)), '[]') from menu_addons a where a.item_id = i.id)) order by i.sort, i.name), '[]') from menu_items i where i.restaurant_id = r.id and i.available),
    'offers', (select coalesce(json_agg(json_build_object('name', o.name, 'code', o.code, 'min_order', o.min_order)), '[]') from offers o where o.restaurant_id = r.id and o.active and (o.end_date is null or o.end_date >= ist_now()::date)),
    'reviews', (select coalesce(json_agg(json_build_object('rating', f.overall, 'comment', f.comment, 'reply', f.reply)), '[]') from (select * from feedback where restaurant_id = r.id and approved order by created_at desc limit 6) f))
  from restaurants r join restaurant_settings s on s.restaurant_id = r.id where r.slug = p_slug and r.active $$;

-- Notifications from database events
create function make_note() returns trigger language plpgsql security definer set search_path = public as $$
declare t text; b text;
begin
  if tg_table_name = 'orders' then if new.source <> 'qr' then return null; end if; t := 'order'; b := 'New QR order ' || new.order_no;
  elsif tg_table_name = 'customer_requests' then t := case when new.type = 'bill' then 'bill' else 'request' end; b := initcap(new.type) || ' requested';
  elsif tg_table_name = 'feedback' then t := 'feedback'; b := 'New feedback, ' || new.overall || '/5';
  elsif tg_table_name = 'reservations' then if new.status <> 'pending' then return null; end if; t := 'reservation'; b := 'Reservation request from ' || new.guest_name;
  else if new.status <> 'ready' or old.status = 'ready' then return null; end if; t := 'ready'; b := 'A kitchen ticket is ready to serve'; end if;
  if exists (select 1 from restaurant_settings where restaurant_id = new.restaurant_id and t = any (notify_off)) then return null; end if;
  insert into notifications (restaurant_id, type, body) values (new.restaurant_id, t, b);
  return null;
end $$;
create trigger n_orders after insert on orders for each row execute function make_note();
create trigger n_requests after insert on customer_requests for each row execute function make_note();
create trigger n_feedback after insert on feedback for each row execute function make_note();
create trigger n_reservations after insert on reservations for each row execute function make_note();
create trigger n_ready after update on kitchen_tickets for each row execute function make_note();

create function sync_order_status() returns trigger language plpgsql security definer set search_path = public as $$
declare s text;
begin
  select case when bool_and(status = 'served') then 'served' when bool_and(status in ('ready', 'served')) then 'ready' when bool_or(status in ('preparing', 'ready', 'served')) then 'preparing' else 'confirmed' end
    into s from kitchen_tickets where order_id = new.order_id and status <> 'cancelled';
  if s is not null then update orders set status = s where id = new.order_id and status not in ('cancelled', 'completed'); end if;
  return null;
end $$;
create trigger t_sync after update of status on kitchen_tickets for each row execute function sync_order_status();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table orders, order_items, kitchen_tickets, kitchen_ticket_items, customer_requests, notifications, reservations, restaurant_tables;
  end if;
end $$;

-- Who may call what: internal helpers are not callable by anyone; staff functions need a signed-in user
do $$ declare r record; begin
  for r in select p.oid::regprocedure sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array[
    'client_key','hit','hash_token','ist_now','check_session','build_order','create_order','kitchen_send','free_table','make_note','sync_order_status',
    'place_order','accept_order','open_table_session','close_table_session','record_payment','refund_payment','cancel_order','invite_member']) loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    if r.proname = any (array['client_key','hit','hash_token','ist_now','check_session','build_order','create_order','kitchen_send','free_table','make_note','sync_order_status']) then
      execute format('revoke execute on function %s from authenticated', r.sig);
    end if;
  end loop;
end $$;
