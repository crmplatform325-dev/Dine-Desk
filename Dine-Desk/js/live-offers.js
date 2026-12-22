// Owner-only offers manager. Rows are written straight to the offers table under Row Level Security;
// the plan check (offers feature) happens in the database and its message is shown here.
let me, menu = [];
const q = async p => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
const act = async (fn, after) => { try { await fn(); } catch (e) { toast(friendly(e.message)); return; } if (after) after(); };
const friendly = m => /foreign key|violates/i.test(m) ? 'This offer has been used on orders. Switch it off instead of deleting it.' : /offer_code|duplicate key/i.test(m) ? 'That code is already in use.' : m;
const day = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
async function load() {
  const [offers, used, items] = await Promise.all([
    q(sb.from('offers').select('id,name,code,type,value,min_order,max_discount,start_date,end_date,usage_limit,item_ids,active').eq('restaurant_id', me.id).order('name')),
    q(sb.from('coupon_redemptions').select('offer_id').eq('restaurant_id', me.id)),
    q(sb.from('menu_items').select('id,name').eq('restaurant_id', me.id).order('name'))]);
  menu = items;
  if (!$('items').options.length) $('items').innerHTML = items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('');
  const count = {}; used.forEach(r => count[r.offer_id] = (count[r.offer_id] || 0) + 1);
  const names = Object.fromEntries(items.map(i => [i.id, i.name]));
  $('list').innerHTML = offers.length ? `<table><tr><th>Offer</th><th>Code</th><th>Discount</th><th>Rules</th><th>Used</th><th>Status</th><th></th></tr>${offers.map(o => {
    const rules = [o.min_order > 0 ? `min bill ${money(o.min_order)}` : '', o.max_discount ? `max ${money(o.max_discount)}` : '', o.start_date ? `from ${day(o.start_date)}` : '', o.end_date ? `until ${day(o.end_date)}` : '', o.item_ids.length ? 'only ' + o.item_ids.map(i => names[i] || 'item').join(', ') : 'whole bill'].filter(Boolean).join(' · ');
    return `<tr><td><b>${esc(o.name)}</b></td><td>${esc(o.code || '')}</td><td>${o.type === 'percent' ? esc(+o.value) + '%' : money(o.value)}</td><td><small>${esc(rules)}</small></td><td>${esc(count[o.id] || 0)}${o.usage_limit ? ' / ' + esc(o.usage_limit) : ''}</td><td><span class="tag ${o.active ? 'good' : 'mute'}">${o.active ? 'active' : 'off'}</span></td><td><button class="btn" data-a="toggle" data-id="${esc(o.id)}" data-on="${o.active}">${o.active ? 'Switch off' : 'Switch on'}</button> <button class="btn" data-a="del" data-id="${esc(o.id)}">Delete</button></td></tr>`;
  }).join('')}</table>` : '<p class="note">No offers yet.</p>';
}
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  if (b.dataset.a === 'toggle') act(() => q(sb.from('offers').update({ active: b.dataset.on !== 'true' }).eq('id', b.dataset.id)), load);
  if (b.dataset.a === 'del' && confirm('Delete this offer?')) act(() => q(sb.from('offers').delete().eq('id', b.dataset.id)), load);
});
$('form').onsubmit = e => {
  e.preventDefault();
  const f = e.target, v = Object.fromEntries(new FormData(f)), n = k => v[k] === '' || v[k] == null ? null : +v[k];
  if (v.type === 'percent' && +v.value > 100) return toast('A percent discount cannot be more than 100');
  if (v.start_date && v.end_date && v.end_date < v.start_date) return toast('The end date is before the start date');
  const row = { restaurant_id: me.id, name: v.name.trim(), code: v.code.trim().toUpperCase(), type: v.type, value: +v.value, min_order: n('min_order') || 0, max_discount: n('max_discount'),
    start_date: v.start_date || null, end_date: v.end_date || null, usage_limit: n('usage_limit'), item_ids: [...f.elements.items.selectedOptions].map(o => o.value), active: f.elements.active.checked };
  act(() => q(sb.from('offers').insert(row)), () => { f.reset(); f.elements.active.checked = true; toast('Coupon created'); load(); });
};
$('out').onclick = signOut;
(async () => {
  me = await requireRole(['owner']);
  $('who').textContent = `${me.name} (${me.role})`;
  planBanner(me);
  await load().catch(e => toast(e.message));
})();
