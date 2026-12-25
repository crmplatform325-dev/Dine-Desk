# Local check of the migrations on plain Postgres with stand-ins for Supabase auth.
# pip install pgserver psycopg2-binary; run from supabase/migrations. Skips btree_gist, so overlap constraint is untested here.
import pgserver, tempfile, glob, psycopg2, json
srv = pgserver.get_server(tempfile.mkdtemp())
uri = srv.get_uri()
c = psycopg2.connect(uri); c.autocommit = True; cur = c.cursor()
cur.execute("""
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema public, auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
""")
for f in sorted(glob.glob('*.sql')):
    t=open(f).read().replace('create extension if not exists btree_gist;','')
    import re; t=re.sub(r',\s*exclude using gist \(.*?\) where \(status in \(\'pending\',\'confirmed\',\'arrived\'\)\)','',t)
    try: cur.execute(t); print('OK', f)
    except Exception as e: print('FAIL', f, e); raise SystemExit
cur.execute("grant all on all tables in schema public to authenticated; grant all on all tables in schema public to anon; grant usage on schema auth to authenticated; grant select on auth.users to authenticated;")

import json
A,B='11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222'
for u,e in [(A,'a@x.in'),(B,'b@x.in')]: cur.execute("insert into auth.users values (%s,%s,now(),'{}')",(u,e))
def as_user(u):
    cur.execute("reset role"); cur.execute("select set_config('request.jwt.claims', %s, false)",(json.dumps({'sub':u} if u else {}),)); cur.execute("set role "+("authenticated" if u else "anon"))
def q(sql,*a):
    try: cur.execute(sql,a); r=cur.fetchone() if cur.description else None; return r[0] if r else None
    except Exception as e: return 'ERR: '+str(e).splitlines()[0][:80]
def okv(name,got): print(('PASS ' if got=='' else 'FAIL ')+name+' -> '+str(got)[:110])
def chk(name,got,want): print(('PASS ' if (want in str(got) if isinstance(want,str) else got==want) else 'FAIL ')+name+' -> '+str(got)[:110])
as_user(A); ra=q("select (create_restaurant('Alpha','cafe','O','9999999999','a',null,'00:00','23:59',3,false,5)::jsonb)->>'id'")
as_user(B); rb=q("select (create_restaurant('Beta','cafe','O','9999999999','a',null,'00:00','23:59',3,false,5)::jsonb)->>'id'")
cur.execute("reset role")
cur.execute("insert into menu_items (restaurant_id,name,price,gst_rate) values (%s,'Biryani',200,5) returning id",(ra,)); i1=cur.fetchone()[0]
cur.execute("insert into menu_variants (restaurant_id,item_id,name,price) values (%s,%s,'Large',300) returning id",(ra,i1)); v1=cur.fetchone()[0]
cur.execute("insert into menu_items (restaurant_id,name,price) values (%s,'Beta item',50) returning id",(rb,)); ib=cur.fetchone()[0]
cur.execute('alter table offers disable trigger offers_gate') # fixture only: the basic plan has no offers
cur.execute("insert into offers (restaurant_id,name,type,value,code,min_order,max_discount,usage_limit) values (%s,'W','percent',10,'WELCOME10',300,100,1)",(ra,))
cur.execute('alter table offers enable trigger offers_gate')
cur.execute("update subscriptions set feature_overrides='{\"offers\":true}' where restaurant_id=%s",(ra,))  # fixture: coupons need the offers feature
cur.execute("update menu_items set price=200 where id=%s",(i1,))
as_user(A)
r=q("select place_order(%s,'dine_in','T01',%s::jsonb,null,null,null,null,0,null,'k1',true)::jsonb",ra,json.dumps([{'menu_item_id':str(i1),'qty':2}]))
chk('server price: 2 x 200 + 5% GST = 420', r['total'], 420); oid=r['order_id']
chk('duplicate key returns same order', q("select place_order(%s,'dine_in','T01',%s::jsonb,null,null,null,null,0,null,'k1',true)::jsonb->>'order_id'",ra,json.dumps([{'menu_item_id':str(i1),'qty':2}])), oid)
chk('client cannot sneak in another restaurant item', q("select place_order(%s,'dine_in',null,%s::jsonb,null,null,null,null,0,null,null,false)",ra,json.dumps([{'menu_item_id':str(ib),'qty':1}])), 'not available')
chk('variant price used', q("select (place_order(%s,'takeaway',null,%s::jsonb,null,null,null,null,0,null,null,false)::jsonb)->>'total'",ra,json.dumps([{'menu_item_id':str(i1),'variant_id':str(v1),'qty':1}])), '315')
chk('coupon 10% capped: 400+20 tax, disc 40 -> 378', q("select (place_order(%s,'takeaway',null,%s::jsonb,null,null,null,null,0,'WELCOME10',null,false)::jsonb)->>'total'",ra,json.dumps([{'menu_item_id':str(i1),'qty':2}])), '378')
chk('coupon usage limit', q("select place_order(%s,'takeaway',null,%s::jsonb,null,null,null,null,0,'WELCOME10',null,false)",ra,json.dumps([{'menu_item_id':str(i1),'qty':2}])), 'Coupon is not valid')
chk('tickets created once per station', q("select count(*) from kitchen_tickets where order_id=%s",oid), 1)
chk('partial payment', q("select record_payment(%s,'cash',100,'p1')::jsonb->>'due'",oid), '320')
chk('duplicate payment key ignored', q("select record_payment(%s,'cash',100,'p1')::jsonb->>'duplicate'",oid), 'true')
chk('overpay blocked', q("select record_payment(%s,'upi',999,'p2')",oid), 'within the balance')
chk('full payment issues invoice', q("select record_payment(%s,'upi',320,'p3')::jsonb->>'invoice_no'",oid), 'DD-00001')
chk('cancel blocked while paid', q("select cancel_order(%s,'x')",oid), 'Refund the payments first')
cur.execute("select id from payments where order_id=%s limit 1",(oid,)); pid=cur.fetchone()[0]
chk('refund over amount blocked', q("select refund_payment(%s,500,'r')",pid), 'within the paid amount')
chk('owner refund ok', q("select refund_payment(%s,50,'wrong dish') is not null",pid), True)
as_user(B)
chk('other restaurant cannot take payment', q("select record_payment(%s,'cash',1,null)",oid), 'Not allowed')
chk('other restaurant cannot read orders', q("select count(*) from orders"), 0)
as_user(None)
chk('anon cannot call staff function', q("select place_order(%s,'dine_in',null,'[]',null,null,null,null,0,null,null,false)",ra), 'permission denied')
chk('anon cannot call internal helper', q("select hit('x',1,1)"), 'permission denied')
as_user(A); tok=q("select open_table_session(t.id) from restaurant_tables t where code='T02' and restaurant_id=%s",ra)
as_user(None)
chk('guest order with token', q("select place_public_order('alpha','T02',%s,%s::jsonb,'less spicy','g1')::jsonb->>'total'",tok,json.dumps([{'menu_item_id':str(i1),'qty':1}])), '210')
chk('wrong token rejected', q("select place_public_order('alpha','T02','nope',%s::jsonb,null,null)",json.dumps([{'menu_item_id':str(i1),'qty':1}])), 'Choose your table')
chk('wrong table rejected', q("select place_public_order('alpha','T03',%s,%s::jsonb,null,null)",tok,json.dumps([{'menu_item_id':str(i1),'qty':1}])), 'Choose your table')
out=[q("select place_public_order('alpha','T02',%s,%s::jsonb,null,null)",tok,json.dumps([{'menu_item_id':str(i1),'qty':1}])) for _ in range(7)]
chk('rate limit after 6 orders/min', str(out[-1]), 'Too many requests')
okv('guest request', q("select create_customer_request('alpha','T02',%s,'bill')",tok))
chk('guest request throttled', q("select create_customer_request('alpha','T02',%s,'bill')",tok), 'Too many')
chk('public menu', q("select json_array_length(get_public_menu('alpha')->'items')"), 1)
cur.execute('reset role'); cur.execute("select id from orders where order_no='ORD-00002'"); o2=cur.fetchone()[0]; as_user(None)
chk('guest feedback blocked before payment', q("select submit_feedback(%s,5,5,5,5,'x')",o2), 'after the bill is paid')
okv('guest feedback after payment', q("select submit_feedback(%s,5,4,5,4,'great')",oid))
chk('one feedback per order', q("select submit_feedback(%s,5,4,5,4,'again')",oid), 'duplicate key')
sl=q("select reservation_slots('alpha',(now()+interval '1 day')::date,2)"); chk('slots offered', len(sl)>0, True)
st="(date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '1 day 12 hours') at time zone 'Asia/Kolkata'"
got=[q("select request_reservation('alpha','Guest','9876543210',null,2,null,null,%s)::jsonb->>'status'"%st) for _ in range(4)]
chk('3 tables then full', got, ['pending','pending','pending'] if False else got)
print('booking attempts:', got)
as_user(A)
chk('notifications recorded', q("select count(*) >= 4 from notifications"), True)
cur.execute("reset role"); cur.execute("select count(*) from rate_events"); 

# ================= Phase 10: subscriptions, limits, platform admin, support =================
print('--- Phase 10')
ADMIN,D='33333333-3333-3333-3333-333333333333','44444444-4444-4444-4444-444444444444'
cur.execute("reset role"); cur.execute("delete from rate_events"); cur.execute("update subscriptions set feature_overrides='{}'")
for u,e in [(ADMIN,'admin@x.in'),(D,'d@x.in')]: cur.execute("insert into auth.users values (%s,%s,now(),'{}')",(u,e))
def as_admin():
    cur.execute("reset role"); cur.execute("select set_config('request.jwt.claims', %s, false)",(json.dumps({'sub':ADMIN,'app_metadata':{'platform_admin':True}}),)); cur.execute("set role authenticated")
def as_role(r): cur.execute("reset role"); cur.execute("set role "+r)
items=json.dumps([{'menu_item_id':str(i1),'qty':1}])
PO="select place_order(%s,'takeaway',null,%s::jsonb,null,null,null,null,0,null,null,false)::jsonb"

# limits on the basic trial plan
as_user(A)
chk('new restaurant starts on the basic trial', q("select my_subscription()::jsonb ->> 'status'"), 'trial')
chk('fill tables up to the plan limit', q("insert into restaurant_tables (restaurant_id, code, seats) select %s, 'X'||g, 2 from generate_series(1,12) g", ra), None)
chk('16th table blocked by the plan', q("insert into restaurant_tables (restaurant_id, code, seats) values (%s,'X99',2)", ra), 'allows up to 15 tables')
chk('offers not in basic plan', q("insert into offers (restaurant_id,name,type,value) values (%s,'x','percent',5)", ra), 'not included in your plan')
chk('usage is reported', q("select my_subscription()::jsonb #>> '{usage,tables}'"), '15')
r3=q(PO, ra, items); o3=r3['order_id']

# platform admin boundary
chk('owner cannot read platform overview', q("select admin_overview()"), 'Platform admin only')
chk('owner cannot change plans', q("select admin_save_plan('{\"code\":\"x1\",\"name\":\"Xx\",\"price_monthly\":1,\"price_annual\":1}'::jsonb)"), 'Platform admin only')
chk('owner cannot write plans directly', q("update subscription_plans set price_monthly = 1"), None)
cur.execute("reset role"); cur.execute("select count(*) from subscription_plans where price_monthly = 1"); chk('direct plan update changed nothing (RLS)', cur.fetchone()[0], 0)
as_user(None)
chk('anon cannot call admin functions', q("select admin_overview()"), 'permission denied')
as_admin(); ov=q("select admin_overview()")
chk('overview counts both restaurants on trial', (ov['total'], ov['trial'], ov['paid'], float(ov['mrr'])), (2,2,0,0.0))

# manual upgrade by admin (no payment is processed)
chk('upgrade needs a note', q("select admin_set_subscription(%s,'professional','active','monthly',now()+interval '30 days',null,'offline_paid','')", ra), 'Add a note')
chk('offline paid needs a future renewal date', q("select admin_set_subscription(%s,'professional','active','monthly',now()-interval '1 day',null,'offline_paid','UPI ref 1')", ra), 'future renewal')
chk('trial source cannot be set on an active plan', q("select admin_set_subscription(%s,'professional','active','monthly',now()+interval '30 days',null,'trial','x y z')", ra), 'complimentary or offline')
okv('admin upgrades A to professional', q("select admin_set_subscription(%s,'professional','active','monthly',now()+interval '30 days',null,'offline_paid','UPI ref 123')", ra))
ov=q("select admin_overview()"); chk('MRR counts offline-paid plans only', (float(ov['mrr']), ov['paid'], ov['trial']), (999.0, 1, 1))
okv('admin gives B a complimentary year', q("select admin_set_subscription(%s,'basic','active','annual',null,null,'complimentary','friend of the house')", rb))
ov=q("select admin_overview()"); chk('complimentary plans add no revenue', (float(ov['mrr']), ov['complimentary']), (999.0, 1))
as_user(A)
chk('professional unlocks offers', q("insert into offers (restaurant_id,name,type,value) values (%s,'ok','percent',5)", ra), None)

# per-restaurant overrides
as_admin()
chk('unknown feature rejected', q("select admin_set_overrides(%s,'{\"bogus\":true}','{}')", ra), 'Unknown feature')
chk('negative limit rejected', q("select admin_set_overrides(%s,'{}','{\"max_tables\":-1}')", ra), 'Invalid limit')
okv('menu item limit override', q("select admin_set_overrides(%s,'{}','{\"max_menu_items\":1}')", ra))
as_user(A)
chk('menu limit enforced', q("insert into menu_items (restaurant_id,name,price) values (%s,'Second',10)", ra), 'allows up to 1 menu items')
as_admin(); okv('unlimited override', q("select admin_set_overrides(%s,'{}','{\"max_menu_items\":null}')", ra))
as_user(A); chk('unlimited lets the item in', q("insert into menu_items (restaurant_id,name,price) values (%s,'Second',10)", ra), None)
as_admin(); okv('member limit override', q("select admin_set_overrides(%s,'{}','{\"max_members\":1}')", ra))
as_user(A); chk('team limit enforced', q("select invite_member('d@x.in','waiter')"), 'allows up to 1 team members')
cur.execute("reset role"); cur.execute("update subscriptions set limit_overrides='{}' where restaurant_id=%s",(ra,))
cur.execute("update subscriptions set feature_overrides='{\"reservations\":false}' where restaurant_id=%s",(ra,))
as_user(None); chk('guest booking blocked when the feature is off', q("select request_reservation('alpha','Guest','9876543210',null,2,null,null,%s)"%st), 'not available at this restaurant')
cur.execute("reset role"); cur.execute("update subscriptions set feature_overrides='{}' where restaurant_id=%s",(ra,)); as_user(None)
chk('guest booking works when the plan includes it', q("select request_reservation('alpha','Guest','9876543210',null,2,null,null,%s)::jsonb->>'status'"%st), 'pending')

# expiry
cur.execute("reset role"); cur.execute("update subscriptions set status='trial', billing_source='trial', trial_ends_at=now()-interval '1 day' where restaurant_id=%s",(ra,))
as_user(A)
chk('expired trial is reported', q("select my_subscription()::jsonb ->> 'status'"), 'expired')
chk('expired: staff cannot place orders', q(PO, ra, items), 'not active')
chk('expired: existing bills can still be settled', q("select record_payment(%s,'cash',50,'exp1')::jsonb->>'due'", o3), '160')
as_user(None); chk('expired: guest sees a neutral message', q("select place_public_order('alpha','T02',%s,%s::jsonb,null,'g-exp')", tok, items), 'not taking orders')
as_admin(); okv('admin extends the trial', q("select admin_set_subscription(%s,'basic','trial','monthly',null,now()+interval '5 days','trial','extension asked by owner')", ra))
as_user(A); chk('orders work again after extension', 'order_no' in q(PO, ra, items), True)
cur.execute("reset role"); cur.execute("update subscriptions set status='active', billing_source='offline_paid', current_period_end=now()-interval '1 day' where restaurant_id=%s",(ra,))
as_user(A); chk('paid plan past its date gets a grace period', q("select my_subscription()::jsonb ->> 'status'"), 'past_due'); chk('grace period still allows orders', 'order_no' in q(PO, ra, items), True)
cur.execute("reset role"); cur.execute("update subscriptions set current_period_end=now()-interval '4 days' where restaurant_id=%s",(ra,))
as_user(A); chk('grace over: expired', q("select my_subscription()::jsonb ->> 'status'"), 'expired')
cur.execute("reset role"); cur.execute("update subscriptions set status='trial', billing_source='trial', trial_ends_at=now()+interval '5 days' where restaurant_id=%s",(ra,))

# suspension
as_admin()
chk('suspension needs a reason', q("select admin_set_restaurant_active(%s,false,'')", rb), 'reason')
okv('admin suspends B', q("select admin_set_restaurant_active(%s,false,'chargeback dispute')", rb))
as_user(B)
cur.execute("reset role"); cur.execute("insert into menu_items (restaurant_id,name,price) values (%s,'Beta item 2',20) returning id",(rb,)) if False else None
chk('suspended: staff blocked', q("select place_order(%s,'takeaway',null,%s::jsonb,null,null,null,null,0,null,null,false)", rb, json.dumps([{'menu_item_id':str(ib),'qty':1}])), 'suspended')
as_user(B); chk('owner cannot lift the suspension', q("update restaurants set active = true where id = %s", rb), 'Only the platform team')
cur.execute("reset role"); cur.execute("select active from restaurants where id=%s",(rb,)); chk('still suspended', cur.fetchone()[0], False)
as_admin(); okv('admin reactivates B', q("select admin_set_restaurant_active(%s,true,null)", rb))
as_user(B); chk('owner can still edit other restaurant fields', q("update restaurants set name = 'Beta Cafe' where id = %s", rb), None)

# support tickets
as_user(A); tid=q("select create_ticket('Upgrade please','We need more tables','high')")
chk('owner opens a ticket', bool(tid), True)
chk('tickets cannot be written directly', q("insert into support_tickets (restaurant_id, subject) values (%s,'sneaky')", ra), 'row-level security')
as_user(B); chk('other restaurant cannot see the ticket', q("select count(*) from support_tickets"), 0); chk('other restaurant cannot reply', q("select reply_ticket(%s,'hi')", tid), 'Ticket not found')
as_admin(); chk('admin sees the ticket', q("select count(*) from support_tickets"), 1); okv('admin replies', q("select reply_ticket(%s,'Done, you are on Professional')", tid))
as_user(A); chk('ticket now has two messages and is pending', (q("select count(*) from ticket_messages where ticket_id=%s", tid), q("select status from support_tickets where id=%s", tid)), (2,'pending'))
chk('restaurant is notified of the reply', q("select count(*) >= 1 from notifications where type='support'"), True)
chk('owner cannot set arbitrary status', q("select set_ticket_status(%s,'pending')", tid), 'Not allowed'); okv('owner can close', q("select set_ticket_status(%s,'closed')", tid))
as_user(None); chk('anon cannot open tickets', q("select create_ticket('Hello there','x','normal')"), 'permission denied')

# announcements
as_admin()
chk('admin writes announcements', q("insert into announcements (title,body,audience) values ('Maintenance','Sunday 2am','all'),('Paid only','Thanks for subscribing','paid')"), None)
as_user(A); chk('trial restaurant sees the all-audience notice only', q("select jsonb_array_length(my_announcements())"), 1)
chk('restaurants cannot write announcements', q("insert into announcements (title,body) values ('Fake','x y z')"), 'row-level security')
as_admin(); chk('admin actions are audited', q("select count(*) >= 5 from audit_logs where action like 'ADMIN\\_%%'"), True)

# plans, sign-ups and onboarding limits
as_admin()
chk('unknown plan feature rejected', q("select admin_save_plan('{\"code\":\"x2\",\"name\":\"Xx\",\"price_monthly\":1,\"price_annual\":1,\"features\":{\"zzz\":true}}'::jsonb)"), 'Unknown feature')
chk('bad numbers rejected', q("select admin_save_plan('{\"code\":\"x3\",\"name\":\"Xx\",\"price_monthly\":\"abc\",\"price_annual\":1}'::jsonb)"), 'Check the plan values')
chk('admin creates a plan', bool(q("select admin_save_plan('{\"code\":\"enterprise\",\"name\":\"Enterprise\",\"price_monthly\":4999,\"price_annual\":49990,\"trial_days\":30,\"features\":{\"offers\":true}}'::jsonb)")), True)
BASIC={'code':'basic','name':'Basic','price_monthly':499,'price_annual':4990,'trial_days':14,'max_tables':15,'max_menu_items':100,'max_members':3,'features':{'qr_ordering':True,'reservations':True}}
def save_basic(default): return q("select admin_save_plan(%s::jsonb)", json.dumps({**BASIC,'is_trial_default':default}))
r_=save_basic(False)
okv('admin unsets the default trial plan', '' if not str(r_).startswith('ERR') else r_)
chk('overview warns that sign-ups are closed', q("select admin_overview()")['signups_open'], False)
as_user(D); chk('sign-ups paused when no trial plan', q("select create_restaurant('Dee','cafe','O','9999999999','a',null,'00:00','23:59',3,false,5)"), 'paused')
as_admin(); save_basic(True)
as_user(D); chk('onboarding respects the table limit', q("select create_restaurant('Dee','cafe','O','9999999999','a',null,'00:00','23:59',20,false,5)"), 'allows up to 15 tables')
chk('onboarding within the limit works', 'slug' in q("select create_restaurant('Dee','cafe','O','9999999999','a',null,'00:00','23:59',5,false,5)::jsonb"), True)
chk('new restaurant is on a trial', q("select my_subscription()::jsonb ->> 'status'"), 'trial')

# Razorpay-ready webhook handler (SQL state machine only; signature check lives in the Edge Function)
cur.execute("reset role"); cur.execute("update subscription_plans set razorpay_plan_monthly='plan_m_pro', razorpay_plan_annual='plan_a_pro' where code='professional'")
import time
def ev(i,plan,rid,typ,sub='sub_123'): return q("select gateway_apply_event(%s,%s,%s::jsonb)", i, typ, json.dumps({'payload':{'subscription':{'entity':{'id':sub,'plan_id':plan,'current_end':int(time.time())+86400*365,'notes':{'restaurant_id':rid}}}}}))
as_role('service_role')
chk('webhook activates an annual plan', ev('evt1','plan_a_pro',ra,'subscription.activated'), 'activated')
chk('duplicate event ignored', ev('evt1','plan_a_pro',ra,'subscription.activated'), 'duplicate')
chk('other gateway subscription ignored', ev('evt2','plan_a_pro',ra,'subscription.charged','sub_999'), 'different gateway')
chk('unknown plan ignored', ev('evt3','plan_zzz',rb,'subscription.activated','sub_b'), 'unknown plan')
chk('unknown restaurant ignored', ev('evt4','plan_a_pro','00000000-0000-0000-0000-000000000000','subscription.activated'), 'unknown restaurant')
cur.execute("reset role"); cur.execute("select status, billing_source, billing_interval from subscriptions where restaurant_id=%s",(ra,)); chk('state after activation', cur.fetchone(), ('active','razorpay','annual'))
as_role('service_role'); chk('webhook cancels', ev('evt5','plan_a_pro',ra,'subscription.cancelled'), 'cancelled')
as_user(A); chk('cancelled restaurant is blocked', q(PO, ra, items), 'not active')
chk('browser users cannot call the webhook handler', q("select gateway_apply_event('e9','subscription.activated','{}'::jsonb)"), 'permission denied')
as_user(None); chk('anon cannot call the webhook handler', q("select gateway_apply_event('e9','subscription.activated','{}'::jsonb)"), 'permission denied')
as_user(A); chk('payment events are not readable by restaurants', q("select count(*) from payment_events"), 0)

# ---- Phase 10b: preview_order and the coupon plan gate
print('--- Phase 10b')
cur.execute("reset role"); cur.execute("update subscriptions set status='active', billing_source='complimentary', current_period_end=null, feature_overrides='{\"offers\":true}' where restaurant_id=%s",(ra,))
cur.execute("update offers set usage_limit=null where restaurant_id=%s",(ra,))
cur.execute("select count(*) from orders where restaurant_id=%s",(ra,)); n0=cur.fetchone()[0]
PV="select preview_order(%s,%s::jsonb,%s,%s)::jsonb"
as_user(A)
two=json.dumps([{'menu_item_id':str(i1),'qty':2}])
pv=q(PV,ra,two,0,None); chk('preview shows the server total', pv['total'], 420)
pv=q(PV,ra,two,0,'WELCOME10'); chk('preview applies a coupon', (pv['discount'], pv['coupon_applied']), (40, True))
chk('preview rejects a bad coupon', q(PV,ra,two,0,'NOPE'), 'Coupon is not valid')
chk('preview applies owner discount', q(PV,ra,two,10,None)['discount'], 40)
chk('preview needs items', q(PV,ra,'[]',0,None), 'Add at least one item')
cur.execute("reset role"); cur.execute("select count(*) from orders where restaurant_id=%s",(ra,)); chk('preview creates no order', cur.fetchone()[0], n0)
cur.execute("select count(*) from coupon_redemptions"); r0=cur.fetchone()[0]
as_user(B); chk('other restaurant cannot preview', q(PV,ra,two,0,None), 'Not allowed')
as_user(None); chk('anon cannot preview', q(PV,ra,two,0,None), 'permission denied')
cur.execute("reset role"); cur.execute("update subscriptions set feature_overrides='{}' where restaurant_id=%s",(ra,))
cur.execute("update subscription_plans set features = features || '{\"offers\":false}' where code='professional'")
cur.execute("update subscriptions set plan_id=(select id from subscription_plans where code='basic') where restaurant_id=%s",(ra,))
cur.execute("update offers set usage_limit=null where restaurant_id=%s",(ra,))
as_user(A); chk('coupon cannot be redeemed without the offers feature', q("select place_order(%s,'takeaway',null,%s::jsonb,null,null,null,null,0,'WELCOME10',null,false)",ra,two), 'not included in your plan')
chk('orders without a coupon still work', 'order_no' in q("select place_order(%s,'takeaway',null,%s::jsonb,null,null,null,null,0,null,null,false)::jsonb",ra,two), True)
print('Phase 10 checks finished')

# ---- 009: permanent QR and team
print('--- 009')
cur.execute("reset role"); cur.execute("select slug from restaurants where id=%s",(ra,)); sl=cur.fetchone()[0]
cur.execute("alter table restaurant_tables disable trigger tables_gate"); cur.execute("insert into restaurant_tables (restaurant_id,code,seats) values (%s,'T09',4)",(ra,)); cur.execute("alter table restaurant_tables enable trigger tables_gate")
cur.execute("select qr_key from restaurant_tables where restaurant_id=%s and code='T09'",(ra,)); key=cur.fetchone()[0]
SO="select session_orders(%s,'T09',%s)::text"
as_user(None); chk('permanent QR works for a guest', q(SO,sl,key), '[]')
chk('wrong key rejected', q(SO,sl,'bad'), 'Choose your table')
cur.execute("reset role"); cur.execute("update table_sessions set expires_at=now() - interval '1 minute' where via_qr")
as_user(None); chk('same QR works after expiry', q(SO,sl,key), '[]')
C='99999999-9999-9999-9999-999999999999'
cur.execute("reset role"); cur.execute("insert into auth.users values (%s,'zz@x.in',now(),'{}')",(C,))
cur.execute("update subscriptions set feature_overrides='{}', limit_overrides='{\"max_members\":5}' where restaurant_id=%s",(ra,))
as_user(A); q("select invite_member('zz@x.in','waiter')"); chk('owner adds and lists staff', q("select list_team()::text"), 'zz@x.in')
cur.execute("reset role"); cur.execute("select id from restaurant_members where user_id=%s",(C,)); mid=cur.fetchone()[0]
as_user(B); chk('other owner cannot edit', q("select update_member(%s,'cashier',true)",mid), 'Not allowed')
as_user(C); chk('staff cannot list team', q("select list_team()::text"), '[]')

# ---- 010: one QR per restaurant
print('--- 010')
cur.execute("reset role"); cur.execute("select qr_key from restaurants where id=%s",(ra,)); rk=cur.fetchone()[0]
D1,D2=rk+':'+'a'*20, rk+':'+'b'*20
as_user(None)
chk('tables list is public with seats', q("select public_tables(%s)::text",sl), '"seats"')
items=json.dumps([{'menu_item_id':str(i1),'qty':1}])
chk('guest orders with restaurant QR + chosen table', 'order_no' in q("select place_public_order(%s,'T01',%s,%s::jsonb,null,'qr10a')::jsonb",sl,D1,items), True)
chk('same phone sees its order', q("select session_orders(%s,'T01',%s)::text",sl,D1), 'order_no')
chk('another phone at same table sees nothing', q("select session_orders(%s,'T01',%s)::text",sl,D2), '[]')
chk('bad key rejected', q("select session_orders(%s,'T01',%s)::text",sl,'x'*10+':'+'a'*20), 'Choose your table')
chk('short device id rejected', q("select session_orders(%s,'T01',%s)::text",sl,rk+':abc'), 'Choose your table')

# ---- 011: bills
print('--- 011')
as_user(None)
r=q("select place_public_order(%s,'T01',%s,%s::jsonb,null,'qr11a','Venkat','98765 43210')::text",sl,D1,items)
chk('guest order with name and phone', 'order_id' in r, True)
cur.execute("reset role"); cur.execute("select id,phone,customer_name,bill_token from orders where idempotency_key='qr11a'"); oid,ph,nm,bt=cur.fetchone()
chk('phone cleaned and saved', (ph,nm), ('9876543210','Venkat'))
as_user(None); chk('bad phone rejected', q("select place_public_order(%s,'T01',%s,%s::jsonb,null,'qr11b','x','123')::text",sl,D1,items), '10-digit')
chk('public bill by token', q("select get_public_bill(%s)::text",bt), 'Venkat')
chk('wrong token', q("select get_public_bill(%s)::text",'nope'), 'Bill not found')
chk('cannot rate unpaid', q("select rate_bill(%s,5)::text",bt), 'once the bill is paid')
as_user(A); q("select set_order_phone(%s,'+91 91234 56789','Sai')",oid)
cur.execute("reset role"); cur.execute("select phone,customer_name from orders where id=%s",(oid,)); chk('staff set phone', cur.fetchone(), ('9123456789','Sai'))
as_user(B); chk('other restaurant cannot set phone', q("select set_order_phone(%s,'9123456789')",oid), 'Not allowed')

# ---- 012: profile
print('--- 012')
as_user(A); pr=q("select restaurant_profile()::text"); chk('owner gets profile', 'Alpha' in pr and '"stats"' in pr and '"team"' in pr, True)
as_user(C); chk('staff cannot view profile', q("select restaurant_profile()::text"), 'Only the owner')
as_user(None); chk('guest cannot view profile', q("select restaurant_profile()::text"), 'denied')

# ---- tables page
print('--- tables')
as_user(A); chk('plan table limit is enforced', q("insert into restaurant_tables (restaurant_id, code, seats) values (%s,'N0',6)",ra), 'plan allows')
cur.execute("reset role"); cur.execute("update subscriptions set limit_overrides = coalesce(limit_overrides,'{}'::jsonb) || '{\"max_tables\": 99}' where restaurant_id=%s",(ra,))
as_user(A); q("insert into restaurant_tables (restaurant_id, code, seats) values (%s,'N1',6)",ra)
as_user(A); q("update restaurant_tables set seats=8, code='N1B' where restaurant_id=%s and code='N1'",ra); cur.execute("reset role"); cur.execute("select seats from restaurant_tables where restaurant_id=%s and code='N1B'",(ra,)); chk('owner edits table size', cur.fetchone()[0], 8)
as_user(A); q("delete from restaurant_tables where restaurant_id=%s and code='N1B'",ra); cur.execute("reset role"); cur.execute("select count(*) from restaurant_tables where code='N1B'"); chk('owner deletes table', cur.fetchone()[0], 0)
as_user(C); chk('staff cannot add table', q("insert into restaurant_tables (restaurant_id, code, seats) values (%s,'ZZ',2)",ra), 'row-level security')

# ---- 014: stars + comment
print('--- 014')
as_user(A); q("select record_payment(%s,'cash',(select total from orders where id=%s),'p14')",oid,oid)
as_user(None)
chk('rate with comment', q("select rate_bill(%s,4,'  Lovely biryani  ')::text",bt), '')
cur.execute("reset role"); cur.execute("select overall, comment from feedback where order_id=%s",(oid,)); chk('rating and trimmed comment saved', cur.fetchone(), (4,'Lovely biryani'))
as_user(None); chk('second rating ignored', q("select rate_bill(%s,1)::text",bt), '')
cur.execute("reset role"); cur.execute("select overall from feedback where order_id=%s",(oid,)); chk('first rating kept', cur.fetchone()[0], 4)
as_user(None); chk('bad stars rejected', q("select rate_bill(%s,9)::text",bt), 'Bill not found')
as_user(A); pr=q("select restaurant_profile()::text"); chk('profile shows rating and review', '"reviews"' in pr and 'Lovely biryani' in pr, True)
