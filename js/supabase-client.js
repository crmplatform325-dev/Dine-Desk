const sb = SUPABASE_URL && SUPABASE_ANON_KEY && window.supabase ? supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
async function myRole() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  // an owner can also see their staff rows, so always ask for this user's own membership
  const { data } = await sb.from('restaurant_members').select('roles(code), restaurants(id, name, slug, logo_url, qr_key)').eq('user_id', session.user.id).eq('active', true).limit(1);
  return data?.[0] ? { role: data[0].roles.code, ...data[0].restaurants } : null;
}
const HOME = { owner: 'live-dashboard.html', cashier: 'live-dashboard.html', waiter: 'live-dashboard.html', kitchen: 'live-kitchen.html' };
