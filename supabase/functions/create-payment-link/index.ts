// Deploy: supabase functions deploy create-payment-link --no-verify-jwt
// Secret: supabase secrets set SITE_URL=https://your-app.vercel.app
// The guest sends only the bill token. The amount is always worked out here.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type' };
const reply = (body: unknown) => new Response(JSON.stringify(body), { headers: { ...cors, 'content-type': 'application/json' } });
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { token } = await req.json();
    const { data: o } = await db.from('orders').select('id,restaurant_id,order_no,total,status,payments(amount)').eq('bill_token', String(token)).maybeSingle();
    if (!o || o.status === 'cancelled') return reply({ error: 'This bill cannot be paid online.' });
    const paise = Math.round(Number(o.total) * 100) - o.payments.reduce((n: number, p: { amount: number }) => n + Math.round(Number(p.amount) * 100), 0);
    if (paise < 100) return reply({ error: 'There is nothing to pay online.' });
    const { data: acc } = await db.from('razorpay_accounts').select('*').eq('restaurant_id', o.restaurant_id).maybeSingle();
    if (!acc?.enabled) return reply({ error: 'Online payment is not set up for this restaurant.' });
    const rzp = (path: string, body: unknown) => fetch(`https://api.razorpay.com/v1/payment_links${path}`, {
      method: 'POST', headers: { authorization: 'Basic ' + btoa(`${acc.key_id}:${acc.key_secret}`), 'content-type': 'application/json' }, body: JSON.stringify(body) });

    const { data: old } = await db.from('payment_links').select('*').eq('order_id', o.id).eq('status', 'open').maybeSingle();
    if (old) {
      const age = Date.now() - Date.parse(old.created_at);
      if (old.short_url && Math.round(old.amount * 100) === paise && age < 23 * 3600e3) return reply({ url: old.short_url });
      if (!old.link_id && age < 60e3) return reply({ error: 'Your payment page is being prepared. Try again in a moment.' });
      if (old.link_id && age < 24 * 3600e3 && !(await rzp(`/${old.link_id}/cancel`, {})).ok) return reply({ error: 'A payment may already be in progress. Refresh in a minute.' });
      await db.from('payment_links').update({ status: 'closed' }).eq('ref', old.ref);
    }
    // Reserve the row first, so two taps cannot create two links.
    const { data: row, error } = await db.from('payment_links').insert({ restaurant_id: o.restaurant_id, order_id: o.id, amount: paise / 100 }).select('ref').single();
    if (error) return reply({ error: 'Your payment page is being prepared. Try again in a moment.' });
    const res = await rzp('', {
      amount: paise, currency: 'INR', accept_partial: false, reference_id: row.ref, description: `Order ${o.order_no}`,
      expire_by: Math.floor(Date.now() / 1000) + 24 * 3600,
      callback_url: `${Deno.env.get('SITE_URL')}/live-bill.html?t=${token}`, callback_method: 'get' });
    const link = await res.json();
    if (!res.ok) {
      console.error('Razorpay', link);
      await db.from('payment_links').delete().eq('ref', row.ref);
      return reply({ error: 'Could not start the payment. Please pay at the counter.' });
    }
    await db.from('payment_links').update({ link_id: link.id, short_url: link.short_url }).eq('ref', row.ref);
    return reply({ url: link.short_url });
  } catch (e) {
    console.error(e);
    return reply({ error: 'Could not start the payment. Please try again.' });
  }
});
