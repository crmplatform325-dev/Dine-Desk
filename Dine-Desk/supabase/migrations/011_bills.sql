-- Shareable bills: each order gets a private link token; guests can leave their WhatsApp number when ordering.
alter table orders add column bill_token text not null default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
create unique index orders_bill_token on orders (bill_token);

create function clean_phone(p text) returns text language sql immutable as $$
  select case when length(d) >= 10 then right(d, 10) end from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x $$;

drop function place_public_order(text, text, text, jsonb, text, text);
create function place_public_order(p_slug text, p_table text, p_token text, p_items jsonb, p_note text, p_key text, p_name text default null, p_phone text default null) returns json
language plpgsql security definer set search_path = public as $$
declare s record; r json; ph text := clean_phone(p_phone);
begin
  if coalesce(trim(p_phone), '') <> '' and ph is null then raise exception 'Enter a 10-digit mobile number'; end if;
  select * into s from check_session(p_slug, p_table, p_token);
  perform hit('order:' || s.sid, 6, 60);
  r := create_order(s.rid, 'qr', 'dine_in', s.tid, s.sid, nullif(trim(p_name), ''), ph, null, p_note, p_items, 0, null, p_key);
  if (select auto_accept_qr from restaurant_settings where restaurant_id = s.rid) and not coalesce((r ->> 'duplicate')::boolean, false) then perform kitchen_send((r ->> 'order_id')::uuid); end if;
  return r;
end $$;
grant execute on function place_public_order(text, text, text, jsonb, text, text, text, text) to anon, authenticated;

create function get_public_bill(p_token text) returns json language plpgsql security definer set search_path = public as $$
declare o orders; r restaurants; paid numeric;
begin
  perform hit('bill:' || client_key(), 60, 60);
  select * into o from orders where bill_token = p_token and status <> 'cancelled';
  if not found then raise exception 'Bill not found'; end if;
  select * into r from restaurants where id = o.restaurant_id;
  select coalesce(sum(amount), 0) into paid from payments where order_id = o.id;
  return json_build_object(
    'restaurant', json_build_object('name', r.name, 'logo_url', r.logo_url, 'address', r.address, 'phone', r.phone, 'gstin', r.gstin),
    'order', json_build_object('order_no', o.order_no, 'created_at', o.created_at, 'customer_name', o.customer_name, 'table', (select code from restaurant_tables where id = o.table_id),
      'subtotal', o.subtotal, 'discount', o.discount, 'tax', o.tax, 'round_off', o.round_off, 'total', o.total, 'paid', paid),
    'invoice_no', (select invoice_no from invoices where order_id = o.id),
    'rated', exists (select 1 from feedback where order_id = o.id),
    'items', (select coalesce(json_agg(json_build_object('name', i.name, 'qty', i.quantity, 'price', i.unit_price) order by i.id), '[]') from order_items i where i.order_id = o.id));
end $$;

create function rate_bill(p_token text, p_overall int) returns void language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  perform hit('rate:' || client_key(), 10, 3600);
  select * into o from orders where bill_token = p_token and status <> 'cancelled';
  if not found or p_overall not between 1 and 5 then raise exception 'Bill not found'; end if;
  if (select coalesce(sum(amount), 0) from payments where order_id = o.id) < o.total then raise exception 'You can rate once the bill is paid'; end if;
  insert into feedback (restaurant_id, order_id, overall) values (o.restaurant_id, o.id, p_overall) on conflict (order_id) do nothing;
end $$;

-- Staff add or fix the number a bill is sent to.
create function set_order_phone(p_order uuid, p_phone text, p_name text default null) returns void language plpgsql security definer set search_path = public as $$
declare o orders; ph text := clean_phone(p_phone);
begin
  select * into o from orders where id = p_order;
  if not found or not has_role(o.restaurant_id, array['owner', 'cashier']) then raise exception 'Not allowed'; end if;
  if ph is null then raise exception 'Enter a 10-digit mobile number'; end if;
  update orders set phone = ph, customer_name = coalesce(nullif(trim(p_name), ''), customer_name) where id = p_order;
end $$;
revoke execute on function set_order_phone(uuid, text, text) from public, anon;
grant execute on function get_public_bill(text), rate_bill(text, int) to anon, authenticated;
grant execute on function set_order_phone(uuid, text, text) to authenticated;
