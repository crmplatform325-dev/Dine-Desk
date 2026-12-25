-- Guest star rating with an optional comment, and recent reviews on the owner's profile.
drop function rate_bill(text, int);
create function rate_bill(p_token text, p_overall int, p_comment text default null) returns void language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  perform hit('rate:' || client_key(), 10, 3600);
  select * into o from orders where bill_token = p_token and status <> 'cancelled';
  if not found or p_overall not between 1 and 5 then raise exception 'Bill not found'; end if;
  if (select coalesce(sum(amount), 0) from payments where order_id = o.id) < o.total then raise exception 'You can rate once the bill is paid'; end if;
  insert into feedback (restaurant_id, order_id, overall, comment) values (o.restaurant_id, o.id, p_overall, nullif(left(trim(coalesce(p_comment, '')), 500), '')) on conflict (order_id) do nothing;
end $$;
grant execute on function rate_bill(text, int, text) to anon, authenticated;

create or replace function restaurant_profile() returns json language plpgsql stable security definer set search_path = public as $$
declare rid uuid; r restaurants; midnight timestamptz;
begin
  select m.restaurant_id into rid from restaurant_members m join roles x on x.id = m.role_id where m.user_id = auth.uid() and m.active and x.code = 'owner';
  if rid is null then raise exception 'Only the owner can view the profile'; end if;
  select * into r from restaurants where id = rid;
  midnight := date_trunc('day', now() at time zone r.timezone) at time zone r.timezone;
  return json_build_object(
    'restaurant', json_build_object('name', r.name, 'type', r.type, 'owner_name', r.owner_name, 'phone', r.phone, 'email', r.email, 'address', r.address,
      'gstin', r.gstin, 'logo_url', r.logo_url, 'slug', r.slug, 'created_at', r.created_at, 'active', r.active),
    'plan', (select json_build_object('name', s ->> 'plan_name', 'status', s ->> 'status') from (select sub_state(rid) as s) x),
    'stats', json_build_object('today', period_stats(rid, midnight), 'week', period_stats(rid, now() - interval '7 days'),
      'month', period_stats(rid, now() - interval '30 days'), 'all', period_stats(rid, '-infinity')),
    'methods', (select coalesce(json_agg(json_build_object('method', method, 'amount', amt) order by amt desc), '[]') from (select method, sum(amount) amt from payments where restaurant_id = rid group by method) x),
    'top_items', (select coalesce(json_agg(json_build_object('name', name, 'qty', qty, 'revenue', rev) order by qty desc), '[]') from (
      select i.name, sum(i.quantity) qty, sum(i.quantity * i.unit_price) rev from order_items i join orders o on o.id = i.order_id
      where o.restaurant_id = rid and o.status <> 'cancelled' group by i.name order by qty desc limit 5) x),
    'rating', (select json_build_object('avg', round(avg(overall), 1), 'count', count(*)) from feedback where restaurant_id = rid),
    'reviews', (select coalesce(json_agg(json_build_object('rating', x.overall, 'comment', x.comment, 'created_at', x.created_at, 'bill', x.order_no, 'name', x.customer_name) order by x.created_at desc), '[]')
      from (select f.overall, f.comment, f.created_at, o.order_no, o.customer_name from feedback f join orders o on o.id = f.order_id where f.restaurant_id = rid order by f.created_at desc limit 8) x),
    'counts', json_build_object('tables', (select count(*) from restaurant_tables where restaurant_id = rid), 'menu_items', (select count(*) from menu_items where restaurant_id = rid)),
    'team', list_team());
end $$;
revoke execute on function restaurant_profile() from public, anon;
grant execute on function restaurant_profile() to authenticated;
