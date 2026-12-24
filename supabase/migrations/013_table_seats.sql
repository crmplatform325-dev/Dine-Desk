-- Guests choosing a table see its name and seating capacity.
create or replace function public_tables(p_slug text) returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('code', t.code, 'seats', t.seats) order by t.code), '[]') from restaurant_tables t join restaurants r on r.id = t.restaurant_id
  where r.slug = p_slug and r.active and t.status <> 'unavailable' and t.merged_into is null $$;
