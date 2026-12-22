let me, timer;
const q = async p => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
const act = async fn => { try { await fn(); } catch (e) { toast(e.message); } load(); };
async function load() {
  const list = await q(sb.from('kitchen_tickets').select('id,status,created_at,kitchen_stations(name,prep_minutes),orders(order_no,note,restaurant_tables(code)),kitchen_ticket_items(id,quantity,ready,order_items(name))')
    .eq('restaurant_id', me.id).in('status', ['new', 'accepted', 'preparing']).order('created_at')).catch(e => (toast(e.message), []));
  $('cards').innerHTML = list.map(t => {
    const age = Math.floor((Date.now() - new Date(t.created_at)) / 60000), late = age >= (t.kitchen_stations?.prep_minutes || 15);
    return `<article class="card ${late ? 'late' : ''}"><b>${esc(t.orders.order_no)}</b> ${esc(t.orders.restaurant_tables?.code || '')}<br><small>${esc(t.kitchen_stations?.name || '')}, ${age} min${late ? ', delayed' : ''}</small>
      ${t.kitchen_ticket_items.map(i => `<div class="line"><span>${i.quantity} × ${esc(i.order_items.name)}</span>${i.ready ? 'Ready' : t.status === 'preparing' ? `<button class="btn" data-item="${i.id}">Item ready</button>` : ''}</div>`).join('')}
      <p>${esc(t.orders.note || '')}</p>${t.status === 'new' ? `<button class="btn primary" data-id="${t.id}" data-to="accepted">Accept</button>` : t.status === 'accepted' ? `<button class="btn primary" data-id="${t.id}" data-to="preparing">Start preparing</button>` : ''} <button class="btn" data-id="${t.id}" data-to="ready">All ready</button></article>`;
  }).join('') || '<p>No pending tickets.</p>';
}
$('cards').onclick = e => {
  const { id, to, item } = e.target.dataset;
  if (item) act(async () => { await q(sb.from('kitchen_ticket_items').update({ ready: true }).eq('id', item)); });
  if (id) act(async () => {
    if (to === 'ready') await q(sb.from('kitchen_ticket_items').update({ ready: true }).eq('ticket_id', id));
    await q(sb.from('kitchen_tickets').update({ status: to }).eq('id', id));
  });
};
$('out').onclick = signOut;
(async () => {
  me = await requireRole(['owner', 'kitchen']);
  planBanner(me);
  await load();
  listen(me.id, ['kitchen_tickets'], () => { clearTimeout(timer); timer = setTimeout(load, 300); });
  setInterval(load, 60000);
})();
