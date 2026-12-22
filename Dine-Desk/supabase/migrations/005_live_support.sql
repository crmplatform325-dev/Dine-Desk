create function resolve_request(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update customer_requests set status = 'done' where id = p_id and has_role(restaurant_id, array['owner', 'cashier', 'waiter']);
end $$;
-- Guests cannot read tables directly, so they poll this with their session token
create function session_orders(p_slug text, p_table text, p_token text) returns json language plpgsql stable security definer set search_path = public as $$
declare s record;
begin
  select * into s from check_session(p_slug, p_table, p_token);
  return (select coalesce(json_agg(json_build_object('id', o.id, 'order_no', o.order_no, 'status', o.status, 'total', o.total,
    'paid', (select coalesce(sum(amount), 0) from payments where order_id = o.id) >= o.total, 'reviewed', exists (select 1 from feedback f where f.order_id = o.id)) order by o.created_at desc), '[]')
    from orders o where o.session_id = s.sid);
end $$;
revoke execute on function resolve_request from public, anon;
