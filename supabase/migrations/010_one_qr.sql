-- One QR code per restaurant. The guest picks their table in the ordering page; each phone gets its own private session for that table.
alter table restaurants add column qr_key text not null default replace(gen_random_uuid()::text, '-', '');
alter table table_sessions add column guest_ref text;
drop index one_open_session;
create unique index one_open_session on table_sessions (table_id, coalesce(guest_ref, '')) where closed_at is null;

create or replace function check_session(p_slug text, p_code text, p_token text, out rid uuid, out tid uuid, out sid uuid) language plpgsql security definer set search_path = public as $$
declare k text; rk text; ref text; ok boolean := false;
begin
  select r.id, t.id, t.qr_key, r.qr_key into rid, tid, k, rk from restaurants r join restaurant_tables t on t.restaurant_id = r.id and t.code = upper(p_code)
    where r.slug = p_slug and r.active;
  if rid is null then raise exception 'Choose your table first'; end if;
  if p_token = k then ok := true; -- older printed per-table codes keep working
  elsif split_part(p_token, ':', 1) = rk and length(split_part(p_token, ':', 2)) between 16 and 64 then ok := true; ref := split_part(p_token, ':', 2);
  end if;
  if ok then
    perform 1 from restaurant_tables where id = tid for update;
    -- a new party: the old session expired, or all its orders were paid over 15 minutes ago
    update table_sessions s set closed_at = now() where s.table_id = tid and s.closed_at is null and s.guest_ref is not distinct from ref and (s.expires_at <= now() or (
      exists (select 1 from orders o where o.session_id = s.id and o.status <> 'cancelled')
      and not exists (select 1 from orders o where o.session_id = s.id and o.status <> 'cancelled'
        and (o.total > (select coalesce(sum(amount), 0) from payments where order_id = o.id)
          or exists (select 1 from payments where order_id = o.id and created_at > now() - interval '15 minutes')))));
    select id into sid from table_sessions where table_id = tid and closed_at is null and guest_ref is not distinct from ref;
    if sid is null then
      if ref is not null then perform hit('qrs:' || tid, 40, 60); end if;
      insert into table_sessions (restaurant_id, table_id, token_hash, expires_at, via_qr, guest_ref) values (rid, tid, hash_token(coalesce(ref, k)), now() + interval '3 hours', true, ref) returning id into sid;
    end if;
  else
    select id into sid from table_sessions where table_id = tid and closed_at is null and expires_at > now() and token_hash = hash_token(p_token);
  end if;
  if sid is null then raise exception 'Choose your table, or ask the staff'; end if;
end $$;

create function public_tables(p_slug text) returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(t.code order by t.code), '[]') from restaurant_tables t join restaurants r on r.id = t.restaurant_id
  where r.slug = p_slug and r.active and t.status <> 'unavailable' and t.merged_into is null $$;
grant execute on function public_tables(text) to anon, authenticated;
