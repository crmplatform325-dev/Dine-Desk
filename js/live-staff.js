const LBL = { cash: 'Cash', upi: 'UPI', debit_card: 'Debit card', credit_card: 'Credit card' };
let me, timer;
const act = async fn => { try { await fn(); } catch (e) { toast(e.message); } load(); };
const q = async p => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
async function load() {
  const since = new Date(Date.now() - 12 * 36e5).toISOString(), owner = me.role === 'owner', cashier = owner || me.role === 'cashier';
  const [orders, reqs, tables] = await Promise.all([
    q(sb.from('orders').select('id,order_no,status,type,total,note,restaurant_tables(code),order_items(name,quantity),payments(id,amount,method)').eq('restaurant_id', me.id).neq('status', 'cancelled').gte('created_at', since).order('created_at', { ascending: false }).limit(50)),
    q(sb.from('customer_requests').select('id,type,restaurant_tables(code)').eq('restaurant_id', me.id).eq('status', 'open')),
    q(sb.from('restaurant_tables').select('id,code').eq('restaurant_id', me.id).order('code'))]).catch(e => (toast(e.message), [[], [], []]));
  $('reqs').innerHTML = reqs.map(r => `<p>${esc(r.restaurant_tables?.code)}: ${esc(r.type)} <button class="btn" data-a="done" data-id="${r.id}">Done</button></p>`).join('') || '<p class="note">No requests.</p>';
  $('orders').innerHTML = orders.map(o => {
    const paid = (o.payments || []).reduce((n, p) => n + +p.amount, 0), due = +o.total - paid;
    return `<article class="card"><b>${esc(o.order_no)}</b> ${esc(o.type)} ${esc(o.restaurant_tables?.code || '')}: ${esc(o.status)}<br>${o.order_items.map(i => `${i.quantity} × ${esc(i.name)}`).join(', ')} ${esc(o.note || '')}<br>${money(o.total)}${cashier ? `, paid ${money(paid)}, due ${money(due)}` : ''}<p class="row">
      ${o.status === 'new' ? `<button class="btn primary" data-a="accept" data-id="${o.id}">Accept</button>` : ''}
      ${cashier && due > 0 ? `<select aria-label="Method">${Object.entries(LBL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><input type="number" min="0.01" step="0.01" value="${due}" aria-label="Amount"><button class="btn" data-a="pay" data-id="${o.id}">Record payment (manual)</button>` : ''}
      ${cashier && !paid ? `<button class="btn" data-a="cancel" data-id="${o.id}">Cancel</button>` : ''}
      ${owner ? (o.payments || []).map(p => `<button class="btn" data-a="refund" data-id="${p.id}" data-max="${p.amount}">Refund ${LBL[p.method]} ${money(p.amount)}</button>`).join('') : ''}</p></article>`;
  }).join('') || '<p class="note">No orders yet.</p>';
  $('tables').innerHTML = tables.map(t => `<button class="btn" data-a="session" data-id="${t.id}" data-code="${esc(t.code)}">${esc(t.code)}: start guest ordering</button>`).join('');
  if (owner) loadMenu();
}
async function loadMenu() {
  $('menuBox').hidden = false;
  const items = await q(sb.from('menu_items').select('id,name,price,available').eq('restaurant_id', me.id).order('name')).catch(() => []);
  $('menu').innerHTML = `<table>${items.map(i => `<tr><td>${esc(i.name)}</td><td>${money(i.price)}</td><td><button class="btn" data-a="avail" data-id="${i.id}" data-on="${i.available}">${i.available ? 'Mark unavailable' : 'Mark available'}</button> <button class="btn" data-a="del" data-id="${i.id}">Delete</button></td></tr>`).join('')}</table>`;
}
const parse = t => t.split(',').map(x => x.split(':')).filter(x => x[0].trim() && +x[1] >= 0 && x[1]?.trim()).map(([n, p]) => ({ name: n.trim(), price: +p }));
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-a]');
  if (!b) return;
  const { a, id } = b.dataset, row = b.closest('article');
  if (a === 'done') act(() => rpc('resolve_request', { p_id: id }));
  if (a === 'accept') act(() => api.acceptOrder(id));
  if (a === 'pay') act(async () => { const r = await api.recordPayment(id, row.querySelector('select').value, +row.querySelector('input').value); if (r.invoice_no) toast('Invoice ' + r.invoice_no); });
  if (a === 'cancel') { const why = prompt('Reason for cancelling')?.trim(); if (why) act(() => api.cancelOrder(id, why)); }
  if (a === 'refund') { const amt = +prompt(`Refund amount, up to ${b.dataset.max}`, b.dataset.max), why = prompt('Reason for refund')?.trim(); if (amt > 0 && why) act(() => api.refund(id, amt, why)); }
  if (a === 'avail') act(() => q(sb.from('menu_items').update({ available: b.dataset.on !== 'true' }).eq('id', id)));
  if (a === 'del' && confirm('Delete this item?')) act(() => q(sb.from('menu_items').delete().eq('id', id)));
  if (a === 'session') act(async () => {
    const token = await api.openSession(id), url = new URL(`live-order.html?r=${me.slug}&table=${encodeURIComponent(b.dataset.code)}&s=${token}`, location.href).href;
    $('dlg').innerHTML = `<h2>Table ${esc(b.dataset.code)}</h2><p>Show this code to the guest. It works for 3 hours.</p><div id="qr"></div><p><a href="${esc(url)}" target="_blank">Open ordering page</a></p><form method="dialog"><button class="btn">Close</button></form>`;
    $('dlg').showModal();
    if (window.QRCode) new QRCode($('qr'), { text: url, width: 200, height: 200 });
  });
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
(async () => {
  me = await requireRole(['owner', 'cashier', 'waiter']);
  $('who').textContent = `${me.name} (${me.role})`;
  planBanner(me);
  $('who').insertAdjacentHTML('afterend', '<a class="btn" href="live-pos.html">New order</a>' + (me.role === 'owner' ? '<a class="btn" href="live-offers.html">Offers</a><a class="btn" href="billing.html">Plan and billing</a>' : ''));
  await load();
  listen(me.id, ['orders', 'customer_requests', 'kitchen_tickets', 'notifications'], (t, e) => {
    if (t === 'notifications' && e.eventType === 'INSERT') toast(e.new.body);
    clearTimeout(timer); timer = setTimeout(load, 300);
  });
})();
