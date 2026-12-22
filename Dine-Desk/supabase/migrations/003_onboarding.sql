create function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into users (id, name) values (new.id, new.raw_user_meta_data ->> 'name') on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- Creates the restaurant, owner membership, settings, stations, first tables and trial in one transaction
create function create_restaurant(p_name text, p_type text, p_owner text, p_phone text, p_address text, p_gstin text,
  p_open time, p_close time, p_tables int, p_inclusive boolean, p_gst numeric) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); rid uuid; base text; s text; plan uuid; n int := 0;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null) then raise exception 'Verify your email first'; end if;
  if exists (select 1 from restaurant_members m join roles r on r.id = m.role_id where m.user_id = uid and r.code = 'owner') then raise exception 'This account already owns a restaurant'; end if;
  if coalesce(length(trim(p_name)), 0) < 2 or p_tables not between 1 and 200 or p_open >= p_close or p_gst not between 0 and 100 then raise exception 'Check the restaurant details'; end if;
  base := trim(both '-' from regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'));
  if length(base) < 3 then base := 'restaurant'; end if;
  s := left(base, 50);
  while exists (select 1 from restaurants where slug = s) loop s := left(base, 50) || '-' || substr(md5(random()::text), 1, 4); end loop;
  insert into restaurants (slug, name, type, owner_name, phone, email, address, gstin)
    values (s, trim(p_name), p_type, p_owner, p_phone, (select email from auth.users where id = uid), p_address, nullif(upper(trim(p_gstin)), '')) returning id into rid;
  insert into restaurant_members (restaurant_id, user_id, role_id) values (rid, uid, 1);
  insert into restaurant_settings (restaurant_id, open_time, close_time, tax_inclusive, default_gst) values (rid, p_open, p_close, p_inclusive, p_gst);
  insert into kitchen_stations (restaurant_id, name) values (rid, 'Main course'), (rid, 'Starters'), (rid, 'Beverages'), (rid, 'Desserts'), (rid, 'Tandoor');
  insert into dining_areas (restaurant_id, name) values (rid, 'Indoor');
  insert into restaurant_tables (restaurant_id, area_id, code, seats, x, y)
    select rid, (select id from dining_areas where restaurant_id = rid), 'T' || lpad(g::text, 2, '0'), 4, ((g - 1) % 4) * 24 + 3, ((g - 1) / 4) * 25 + 5 from generate_series(1, p_tables) g;
  select id into plan from subscription_plans where code = 'basic';
  insert into subscriptions (restaurant_id, plan_id, status, trial_ends_at) values (rid, plan, 'trial', now() + (select trial_days from subscription_plans where id = plan) * interval '1 day');
  return json_build_object('id', rid, 'slug', s);
end $$;
revoke execute on function create_restaurant from public, anon;
grant execute on function create_restaurant to authenticated;
