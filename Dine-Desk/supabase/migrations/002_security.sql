-- Row Level Security. Money, orders and invoices have no direct write policies:
-- they change only through security-definer functions added in Phase 9B.
create function has_role(rid uuid, wanted text[]) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from restaurant_members m join roles r on r.id = m.role_id
    where m.restaurant_id = rid and m.user_id = auth.uid() and m.active and r.code = any (wanted)) $$;
create function is_platform_admin() returns boolean language sql stable as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'platform_admin')::boolean, false) $$;
revoke execute on function has_role, is_platform_admin from public, anon;
grant execute on function has_role, is_platform_admin to authenticated;

do $$ declare t text; all_roles text := $r$array['owner','cashier','waiter','kitchen']$r$; begin
  -- Everyone on the team reads; only the owner edits configuration
  foreach t in array array['dining_areas','restaurant_tables','menu_categories','menu_items','menu_variants','menu_addons','kitchen_stations','offers','restaurant_settings'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (has_role(restaurant_id, %s))', t || '_read', t, all_roles);
    execute format('create policy %I on %I for all using (has_role(restaurant_id, array[''owner''])) with check (has_role(restaurant_id, array[''owner'']))', t || '_owner', t);
  end loop;
  -- Team reads; changes come from functions
  foreach t in array array['orders','order_items','order_item_addons','table_sessions','customer_requests','notifications','feedback'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (has_role(restaurant_id, %s))', t || '_read', t, all_roles);
  end loop;
  -- Money and audit data: owner and cashier read only
  foreach t in array array['payments','invoices','refunds','loyalty_transactions','coupon_redemptions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (has_role(restaurant_id, array[''owner'',''cashier'']))', t || '_read', t);
  end loop;
  -- Staff manage guests and bookings
  foreach t in array array['customers','reservations'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for all using (has_role(restaurant_id, array[''owner'',''cashier'',''waiter''])) with check (has_role(restaurant_id, array[''owner'',''cashier'',''waiter'']))', t || '_staff', t);
  end loop;
  -- Kitchen works its own tickets
  foreach t in array array['kitchen_tickets','kitchen_ticket_items'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (has_role(restaurant_id, %s))', t || '_read', t, all_roles);
    execute format('create policy %I on %I for update using (has_role(restaurant_id, array[''owner'',''kitchen''])) with check (has_role(restaurant_id, array[''owner'',''kitchen'']))', t || '_kitchen', t);
  end loop;
end $$;
create policy feedback_owner on feedback for update using (has_role(restaurant_id, array['owner'])) with check (has_role(restaurant_id, array['owner']));
create policy notifications_mark on notifications for update using (has_role(restaurant_id, array['owner','cashier','waiter','kitchen'])) with check (has_role(restaurant_id, array['owner','cashier','waiter','kitchen']));

alter table restaurants enable row level security;
create policy restaurants_read on restaurants for select using (has_role(id, array['owner','cashier','waiter','kitchen']) or is_platform_admin());
create policy restaurants_owner on restaurants for update using (has_role(id, array['owner'])) with check (has_role(id, array['owner']));
alter table users enable row level security;
create policy users_own on users for all using (id = auth.uid()) with check (id = auth.uid());
alter table roles enable row level security;
create policy roles_read on roles for select to authenticated using (true);
alter table restaurant_members enable row level security;
create policy members_read on restaurant_members for select using (user_id = auth.uid() or has_role(restaurant_id, array['owner']));
create policy members_owner on restaurant_members for all using (has_role(restaurant_id, array['owner'])) with check (has_role(restaurant_id, array['owner']));
alter table subscription_plans enable row level security;
create policy plans_read on subscription_plans for select to authenticated using (active or is_platform_admin());
create policy plans_admin on subscription_plans for all using (is_platform_admin()) with check (is_platform_admin());
alter table subscriptions enable row level security;
create policy subs_read on subscriptions for select using (has_role(restaurant_id, array['owner']) or is_platform_admin());
create policy subs_admin on subscriptions for all using (is_platform_admin()) with check (is_platform_admin());
alter table audit_logs enable row level security;
create policy audit_read on audit_logs for select using (has_role(restaurant_id, array['owner']) or is_platform_admin());

-- Audit trail for sensitive changes
create function audit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (restaurant_id, actor, action, entity, entity_id, details)
  values (coalesce(new.restaurant_id, old.restaurant_id), auth.uid(), tg_op, tg_table_name, coalesce(to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'id'), to_jsonb(coalesce(new, old)));
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['restaurant_members','restaurant_settings','offers','refunds','menu_items'] loop
    execute format('create trigger %I after insert or update or delete on %I for each row execute function audit()', t || '_audit', t);
  end loop;
end $$;

-- Images live under <restaurant_id>/..., writable only by that restaurant's owner
insert into storage.buckets (id, name, public) values ('restaurant-images', 'restaurant-images', true) on conflict do nothing;
create policy images_write on storage.objects for all to authenticated
  using (bucket_id = 'restaurant-images' and has_role((split_part(name, '/', 1))::uuid, array['owner']))
  with check (bucket_id = 'restaurant-images' and has_role((split_part(name, '/', 1))::uuid, array['owner']));
