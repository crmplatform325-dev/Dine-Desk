-- Online bill payment is optional per restaurant and set up only by the platform admin.
alter table razorpay_accounts add column enabled boolean not null default true;

create or replace function bill_can_pay(p_token text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from orders o join razorpay_accounts a using (restaurant_id) where a.enabled and o.bill_token = p_token and o.status <> 'cancelled') $$;

-- Secrets are write-only: this never returns them.
create function admin_payment_status(p_restaurant uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Platform admin only'; end if;
  return (select jsonb_build_object('enabled', enabled, 'key_id', key_id) from razorpay_accounts where restaurant_id = p_restaurant);
end $$;

-- Blank key fields keep what is already saved.
create function admin_set_payment(p_restaurant uuid, p_enabled boolean, p_key_id text default null, p_key_secret text default null, p_webhook_secret text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a razorpay_accounts; k text := nullif(trim(p_key_id), ''); s text := nullif(trim(p_key_secret), ''); w text := nullif(trim(p_webhook_secret), '');
begin
  if not is_platform_admin() then raise exception 'Platform admin only'; end if;
  select * into a from razorpay_accounts where restaurant_id = p_restaurant;
  k := coalesce(k, a.key_id); s := coalesce(s, a.key_secret); w := coalesce(w, a.webhook_secret);
  if k is null or s is null or w is null then raise exception 'Enter the Key ID, Key Secret and webhook secret'; end if;
  if k !~ '^rzp_(test|live)_[A-Za-z0-9]+$' then raise exception 'The Key ID should start with rzp_test_ or rzp_live_'; end if;
  insert into razorpay_accounts (restaurant_id, key_id, key_secret, webhook_secret, enabled) values (p_restaurant, k, s, w, p_enabled)
    on conflict (restaurant_id) do update set key_id = k, key_secret = s, webhook_secret = w, enabled = p_enabled;
  perform plat_audit('ADMIN_PAYMENT_SETTINGS', p_restaurant, jsonb_build_object('enabled', p_enabled, 'key_id', k));
end $$;
revoke execute on function admin_payment_status, admin_set_payment from public, anon;
grant execute on function admin_payment_status, admin_set_payment to authenticated;
