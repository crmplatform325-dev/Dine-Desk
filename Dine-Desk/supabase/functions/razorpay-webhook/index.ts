// Razorpay subscription webhook. NOT ACTIVE until you deploy it and set the secrets, and it has not been run against live Razorpay.
// Deploy:  supabase functions deploy razorpay-webhook --no-verify-jwt     (Razorpay cannot send a Supabase JWT; the signature is the proof)
// Secrets: supabase secrets set RAZORPAY_WEBHOOK_SECRET=...               (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase here, never in the browser)
// What it does: checks Razorpay's HMAC signature on the raw body, then hands the event to gateway_apply_event(), which is idempotent
// (the same event id is applied once) and only changes a subscription whose notes.restaurant_id and plan ids match.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const secret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET') ?? '';
const enc = new TextEncoder();

async function validSignature(body: string, signature: string): Promise<boolean> {
  if (!secret || !signature) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(body)));
  const expected = Array.from(mac, b => b.toString(16).padStart(2, '0')).join('');
  if (expected.length !== signature.length) return false;
  let diff = 0; // constant-time comparison
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const body = await req.text(); // the signature covers the exact raw bytes, so read the text before parsing
  if (!(await validSignature(body, req.headers.get('x-razorpay-signature') ?? ''))) return new Response('Bad signature', { status: 401 });
  const eventId = req.headers.get('x-razorpay-event-id');
  let payload: { event?: string };
  try { payload = JSON.parse(body); } catch { return new Response('Bad JSON', { status: 400 }); }
  if (!eventId || !payload.event) return new Response('Missing event', { status: 400 });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('gateway_apply_event', { p_event_id: eventId, p_type: payload.event, p_payload: payload });
  if (error) return new Response('Could not apply event', { status: 500 }); // Razorpay will retry
  return new Response(JSON.stringify({ result: data }), { status: 200, headers: { 'content-type': 'application/json' } });
});
