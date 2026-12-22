-- Permanent table QR codes and owner-managed team.
alter table restaurant_tables add column qr_key text not null default replace(gen_random_uuid()::text, '-', '');
alter table table_sessions add column via_qr boolean not null default false;

-- The printed key never changes. Behind it, short sessions keep one guest party's orders apart from the next.
create or replace function check_session(p_slug text, p_code text, p_token text, out rid uuid, out tid uuid, out sid uuid) language plpgsql security definer set search_path = public as $$
declare k text;
begin
  select r.id, t.id, t.qr_key into rid, tid, k from restaurants r join restaurant_tables t on t.restaurant_id = r.id and t.code = upper(p_code)
    where r.slug = p_slug and r.active;
  if p_token = k then
    perform 1 from restaurant_tables where id = tid for update;
    -- new party: the old session expired, or all its orders were paid over 15 minutes ago
    update table_sessions s set closed_at = now() where s.table_id = tid and s.closed_at is null and (s.expires_at <= now() or (
      exists (select 1 from orders o where o.session_id = s.id and o.status <> 'cancelled')
      and not exists (select 1 from orders o where o.session_id = s.id and o.status <> 'cancelled'
        and (o.total > (select coalesce(sum(amount), 0) from payments where order_id = o.id)
          or exists (select 1 from payments where order_id = o.id and created_at > now() - interval '15 minutes')))));
    select id into sid from table_sessions where table_id = tid and closed_at is null;
    if sid is null then
      insert into table_sessions (restaurant_id, table_id, token_hash, expires_at, via_qr) values (rid, tid, hash_token(k), now() + interval '3 hours', true) returning id into sid;
    end if;
  else
    select id into sid from table_sessions where table_id = tid and closed_at is null and expires_at > now() and token_hash = hash_token(p_token);
  end if;
  if sid is null then raise exception 'Ask the staff, or scan the QR code on your table'; end if;
end $$;
alter function session_orders(text, text, text) volatile;

create function list_team() returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', m.id, 'name', u.name, 'email', a.email, 'role', r.code, 'active', m.active) order by r.id, u.name), '[]')
  from restaurant_members m join roles r on r.id = m.role_id join users u on u.id = m.user_id join auth.users a on a.id = m.user_id
  where has_role(m.restaurant_id, array['owner']) $$;

create or replace function invite_member(p_email text, p_role text) returns void language plpgsql security definer set search_path = public as $$
declare rid uuid; uid uuid; role smallint;
begin
  select m.restaurant_id into rid from restaurant_members m join roles r on r.id = m.role_id where m.user_id = auth.uid() and m.active and r.code = 'owner';
  if rid is null then raise exception 'Only the owner can add team members'; end if;
  select id into role from roles where code = p_role and code <> 'owner';
  if role is null then raise exception 'Invalid role'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email)) and email_confirmed_at is not null;
  if uid is null then raise exception 'Ask them to register and verify their email first'; end if;
  if exists (select 1 from restaurant_members where user_id = uid and active) then raise exception 'This person is already on a restaurant team'; end if;
  update restaurant_members set active = true, role_id = role where restaurant_id = rid and user_id = uid;
  if not found then insert into restaurant_members (restaurant_id, user_id, role_id) values (rid, uid, role); end if;
end $$;

-- Change role or remove/restore access. Owner rows cannot be changed here.
create function update_member(p_id uuid, p_role text, p_active boolean) returns void language plpgsql security definer set search_path = public as $$
declare m restaurant_members; role smallint;
begin
  select * into m from restaurant_members where id = p_id;
  if not found or not has_role(m.restaurant_id, array['owner']) or m.role_id = 1 then raise exception 'Not allowed'; end if;
  select id into role from roles where code = p_role and code <> 'owner';
  if role is null then raise exception 'Invalid role'; end if;
  if p_active and not m.active and exists (select 1 from restaurant_members where user_id = m.user_id and active) then raise exception 'This person has joined another restaurant'; end if;
  update restaurant_members set role_id = role, active = p_active where id = p_id;
end $$;
revoke execute on function list_team(), update_member(uuid, text, boolean), check_session(text, text, text) from public, anon;
grant execute on function list_team(), update_member(uuid, text, boolean) to authenticated;
