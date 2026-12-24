const sb = SUPABASE_URL && SUPABASE_ANON_KEY && window.supabase ? supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
async function myRole() {
  const { data } = await sb.from('restaurant_members').select('roles(code), restaurants(id, name, slug, logo_url, qr_key)').eq('active', true).limit(1);
  return data?.[0] ? { role: data[0].roles.code, ...data[0].restaurants } : null;
}
const HOME = { owner: 'live-dashboard.html', cashier: 'live-dashboard.html', waiter: 'live-dashboard.html', kitchen: 'live-kitchen.html' };
