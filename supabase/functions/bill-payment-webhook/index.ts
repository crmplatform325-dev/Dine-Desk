// Deploy: supabase functions deploy bill-payment-webhook --no-verify-jwt
// In each restaurant's Razorpay dashboard add a webhook for payment_link.paid:
//   https://<project-ref>.supabase.co/functions/v1/bill-payment-webhook?r=<restaurant_id>
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const enc = new TextEncoder();

Deno.serve(async (req) => {
  const rid = new URL(req.url).searchParams.get('r') ?? '';
  const body = await req.text(); // the signature covers the raw bytes
  const sig = req.headers.get('x-razorpay-signature') ?? '';
  const { data: acc } = await db.from('razorpay_accounts').select('webhook_secret').eq('restaurant_id', rid).maybeSingle();
  if (!acc || !/^[0-9a-f]{64}$/.test(sig)) return new Response('Bad signature', { status: 401 });
  const key = await crypto.subtle.importKey('raw', enc.encode(acc.webhook_secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const bytes = Uint8Array.from(sig.match(/../g)!, h => parseInt(h, 16));
  if (!(await crypto.subtle.verify('HMAC', key, bytes, enc.encode(body)))) return new Response('Bad signature', { status: 401 });

  const e = JSON.parse(body);
  if (e.event !== 'payment_link.paid') return new Response('Ignored');
  const link = e.payload.payment_link.entity, pay = e.payload.payment.entity;
  const method = pay.method === 'card' ? (pay.card?.type === 'debit' ? 'debit_card' : 'credit_card')
    : ['upi', 'netbanking', 'wallet'].includes(pay.method) ? pay.method : 'credit_card';
  const { data, error } = await db.rpc('gateway_record_payment', { p_restaurant: rid, p_link: link.id, p_payment: pay.id, p_amount: pay.amount / 100, p_method: method });
  if (error) { console.error(error); return new Response('Retry', { status: 500 }); }
  return new Response(data);
});
