-- Phase 10b: live staff ordering and offers.
-- 1) preview_order: shows staff the real totals (prices, GST, coupon, round-off) before they send an order. It saves nothing.
-- 2) Redeeming a coupon now also needs the "offers" feature, so a restaurant moved to a smaller plan cannot keep using old coupons.

create or replace function gate_insert() returns trigger language plpgsql security definer set search_path = public as $$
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
  elsif tg_table_name in ('offers', 'coupon_redemptions') then
    if not (st #>> '{features,offers}')::boolean then raise exception 'Offers and coupons are not included in your plan.'; end if;
  else
    what := case tg_table_name when 'menu_items' then 'menu items' when 'restaurant_tables' then 'tables' else 'team members' end;
    cap := (st -> 'limits' ->> case tg_table_name when 'menu_items' then 'max_menu_items' when 'restaurant_tables' then 'max_tables' else 'max_members' end)::int;
    if cap is not null then
      perform pg_advisory_xact_lock(hashtextextended(new.restaurant_id::text || tg_table_name, 0));
      execute format('select count(*) from %I where restaurant_id = $1%s', tg_table_name, case when tg_table_name = 'restaurant_members' then ' and active' else '' end) into used using new.restaurant_id;
      if used >= cap then raise exception 'Your % plan allows up to % %. Upgrade to add more.', st ->> 'plan_name', cap, what; end if;
    end if;
  end if;
  return new;
end $$;
create trigger redemptions_gate before insert on coupon_redemptions for each row execute function gate_insert();

create function preview_order(p_restaurant uuid, p_items jsonb, p_discount_pct numeric, p_coupon text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pct numeric := 0; b jsonb;
begin
  if not has_role(p_restaurant, array['owner', 'cashier', 'waiter']) then raise exception 'Not allowed'; end if;
  perform hit('preview:' || auth.uid(), 120, 60);
  if has_role(p_restaurant, array['owner', 'cashier']) then pct := least(100, greatest(0, coalesce(p_discount_pct, 0))); end if; -- same rule as place_order
  b := build_order(p_restaurant, p_items, pct, p_coupon);
  return (b - 'lines' - 'offer_id') || jsonb_build_object('coupon_applied', (b ->> 'offer_id') is not null);
end $$;
revoke execute on function preview_order from public, anon;
grant execute on function preview_order to authenticated;
