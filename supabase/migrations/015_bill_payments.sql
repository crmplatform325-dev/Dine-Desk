-- Online bill payments with Razorpay Payment Links. Each restaurant uses its own Razorpay account.
alter table payments drop constraint payments_method_check;
alter table payments add constraint payments_method_check check (method in ('cash','upi','debit_card','credit_card','netbanking','wallet'));

create table razorpay_accounts (restaurant_id uuid primary key references restaurants on delete cascade,
  key_id text not null, key_secret text not null, webhook_secret text not null);
create table payment_links (ref uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants on delete cascade,
  order_id uuid not null references orders on delete cascade, amount numeric(12,2) not null, link_id text unique, short_url text,
  status text not null default 'open' check (status in ('open','paid','closed')), created_at timestamptz not null default now());
create unique index one_open_link on payment_links (order_id) where status = 'open';

-- Secrets and links: Edge Functions only.
alter table razorpay_accounts enable row level security;
alter table payment_links enable row level security;
revoke all on razorpay_accounts, payment_links from anon, authenticated;
grant all on razorpay_accounts, payment_links to service_role;

create function bill_can_pay(p_token text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from orders o join razorpay_accounts a using (restaurant_id) where o.bill_token = p_token and o.status <> 'cancelled') $$;
grant execute on function bill_can_pay(text) to anon, authenticated;

create function gateway_record_payment(p_restaurant uuid, p_link text, p_payment text, p_amount numeric, p_method text) returns text
language plpgsql security definer set search_path = public as $$
declare l payment_links; o orders; paid numeric; inv text;
begin
  select * into l from payment_links where link_id = p_link and restaurant_id = p_restaurant;
  if not found then return 'unknown link'; end if;
  select * into o from orders where id = l.order_id for update;
  if exists (select 1 from payments where restaurant_id = p_restaurant and gateway_ref = p_payment) then return 'duplicate'; end if;
  -- The money has been received, so always record it, even if the order was cancelled or already settled.
  insert into payments (restaurant_id, order_id, method, amount, source, gateway_ref) values (p_restaurant, o.id, p_method, p_amount, 'gateway', p_payment);
  update payment_links set status = 'paid' where ref = l.ref;
  select sum(amount) into paid from payments where order_id = o.id;
  if paid > o.total or o.status = 'cancelled' then
    insert into notifications (restaurant_id, type, body) values (p_restaurant, 'payment', 'Check order ' || o.order_no || ': online payment received on a cancelled or already paid bill. A refund may be due.');
  end if;
  if o.status <> 'cancelled' and paid >= o.total and not exists (select 1 from invoices where order_id = o.id) then
    update restaurant_settings set invoice_counter = invoice_counter + 1 where restaurant_id = p_restaurant returning invoice_prefix || lpad(invoice_counter::text, 5, '0') into inv;
    insert into invoices (restaurant_id, order_id, invoice_no, snapshot) values (p_restaurant, o.id, inv, jsonb_build_object(
      'order', to_jsonb(o), 'items', (select jsonb_agg(to_jsonb(i)) from order_items i where i.order_id = o.id),
      'payments', (select jsonb_agg(to_jsonb(p)) from payments p where p.order_id = o.id)));
  end if;
  return 'recorded';
end $$;
revoke execute on function gateway_record_payment from public, anon, authenticated;
grant execute on function gateway_record_payment to service_role;
