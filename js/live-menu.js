let me;
const act = async fn => { try { await fn(); } catch (e) { toast(e.message); } loadMenu(); };
const q = async p => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
async function loadMenu() {
  const items = await q(sb.from('menu_items').select('id,name,price,available').eq('restaurant_id', me.id).order('name')).catch(() => []);
  $('menu').innerHTML = `<table>${items.map(i => `<tr><td>${esc(i.name)}</td><td>${money(i.price)}</td><td><button class="btn" data-a="avail" data-id="${i.id}" data-on="${i.available}">${i.available ? 'Mark unavailable' : 'Mark available'}</button> <button class="btn" data-a="del" data-id="${i.id}">Delete</button></td></tr>`).join('')}</table>` || '';
}
const parse = t => t.split(',').map(x => x.split(':')).filter(x => x[0].trim() && +x[1] >= 0 && x[1]?.trim()).map(([n, p]) => ({ name: n.trim(), price: +p }));
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-a]');
  if (!b) return;
  const { a, id } = b.dataset;
  if (a === 'avail') act(() => q(sb.from('menu_items').update({ available: b.dataset.on !== 'true' }).eq('id', id)));
  if (a === 'del' && confirm('Delete this item?')) act(() => q(sb.from('menu_items').delete().eq('id', id)));
});
$('menuForm').onsubmit = e => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target)), f = e.target;
  act(async () => {
    let cat = (await q(sb.from('menu_categories').select('id').eq('restaurant_id', me.id).eq('name', v.cat.trim())))[0];
    if (!cat) cat = (await q(sb.from('menu_categories').insert({ restaurant_id: me.id, name: v.cat.trim() }).select('id')))[0];
    const [item] = await q(sb.from('menu_items').insert({ restaurant_id: me.id, category_id: cat.id, name: v.name.trim(), description: v.desc, price: +v.price, gst_rate: +v.gst, veg: f.veg.checked }).select('id'));
    const rows = (list, t) => list.length && q(sb.from(t).insert(list.map(x => ({ ...x, restaurant_id: me.id, item_id: item.id }))));
    await rows(parse(v.variants), 'menu_variants'); await rows(parse(v.addons), 'menu_addons');
    f.reset(); f.veg.checked = true; f.gst.value = 5;
  });
};
$('out').onclick = signOut;
(async () => { me = await requireRole(['owner']); $('who').textContent = me.role; await loadMenu(); })();
