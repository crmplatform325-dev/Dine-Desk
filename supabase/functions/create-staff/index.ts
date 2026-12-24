// Lets a restaurant owner create staff logins (email + password, no email verification) and reset a staff password.
// Deploy: Supabase dashboard > Edge Functions > Deploy a new function > name "create-staff" > paste this file. Keep "Verify JWT" ON.
// Or CLI: supabase functions deploy create-staff.   SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const ROLES = ['cashier', 'waiter', 'kitchen'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return reply({ error: 'Please sign in again' }, 401);

    // Only an active owner may do this, and only for their own restaurant.
    const { data: owner } = await admin.from('restaurant_members').select('restaurant_id, roles!inner(code)').eq('user_id', user.id).eq('active', true).eq('roles.code', 'owner').maybeSingle();
    if (!owner) return reply({ error: 'Only the owner can manage staff' }, 403);

    const b = await req.json();
    if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 72) return reply({ error: 'Password must be 8 to 72 characters' }, 400);

    if (b.action === 'password') {
      const { data: m } = await admin.from('restaurant_members').select('user_id, roles!inner(code)').eq('id', b.member_id).eq('restaurant_id', owner.restaurant_id).neq('roles.code', 'owner').maybeSingle();
      if (!m) return reply({ error: 'Staff member not found' }, 404);
      const { error } = await admin.auth.admin.updateUserById(m.user_id, { password: b.password });
      return error ? reply({ error: error.message }, 400) : reply({ ok: true });
    }

    const name = String(b.name ?? '').trim(), email = String(b.email ?? '').trim().toLowerCase();
    if (!name || name.length > 80) return reply({ error: 'Enter the staff name' }, 400);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return reply({ error: 'Enter a valid email' }, 400);
    if (!ROLES.includes(b.role)) return reply({ error: 'Choose a role' }, 400);

    const { data: role } = await admin.from('roles').select('id').eq('code', b.role).single();
    const { data: created, error: e1 } = await admin.auth.admin.createUser({ email, password: b.password, email_confirm: true, user_metadata: { name } });
    if (e1 || !created.user) return reply({ error: /already|registered|exists/i.test(e1?.message ?? '') ? 'This email already has an account' : (e1?.message ?? 'Could not create the account') }, 400);

    const { error: e2 } = await admin.from('restaurant_members').insert({ restaurant_id: owner.restaurant_id, user_id: created.user.id, role_id: role!.id });
    if (e2) { // for example the plan's team limit: undo the login so nothing is left behind
      await admin.auth.admin.deleteUser(created.user.id);
      return reply({ error: e2.message }, 400);
    }
    return reply({ ok: true });
  } catch (e) {
    return reply({ error: 'Something went wrong. Try again.' }, 500);
  }
});
