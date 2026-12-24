(async () => {
  if (!sb) return toast('Supabase is not configured. See js/config.js.');
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return location.href = 'auth.html';
  if (await myRole()) return location.href = 'live-dashboard.html';
  $('out').onclick = async () => { await sb.auth.signOut(); location.href = 'auth.html'; };
  $('form').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, v = Object.fromEntries(new FormData(f)), logo = f.logo.files[0];
    if (logo && (logo.size > 2e6 || !/^image\/(png|jpeg|webp)$/.test(logo.type))) return toast('Logo must be a PNG, JPEG or WebP under 2 MB');
    f.querySelectorAll('button').forEach(b => b.disabled = true);
    const { data, error } = await sb.rpc('create_restaurant', { p_name: v.name, p_type: v.type, p_owner: v.owner, p_phone: v.phone, p_address: v.address, p_gstin: v.gstin, p_open: v.open, p_close: v.close, p_tables: +v.tables, p_inclusive: f.inclusive.checked, p_gst: +v.gst });
    if (error) { f.querySelectorAll('button').forEach(b => b.disabled = false); return toast(error.message); }
    if (logo) {
      const path = `${data.id}/logo.${logo.type.split('/')[1]}`;
      const up = await sb.storage.from('restaurant-images').upload(path, logo, { upsert: true });
      if (up.error) toast('Restaurant created, but the logo upload failed. Add it in Settings later.');
      else await sb.from('restaurants').update({ logo_url: sb.storage.from('restaurant-images').getPublicUrl(path).data.publicUrl }).eq('id', data.id);
    }
    location.href = 'live-dashboard.html';
  };
})();
