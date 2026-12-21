const STATUSES = ['New', 'Confirmed', 'Preparing', 'Ready', 'Served', 'Completed', 'Cancelled'];
let asTable = false;
function allOrders() {
  const t = tickets(), delivery = store.load('dd_delivery', {});
  const sum = a => a.reduce((n, x) => n + x.amount, 0);
  const row = (o, id, extra) => ({ ...o, id, list: t.filter(k => k.ref === id && k.status !== 'Cancelled'), delivery: delivery[id] || 'Pending', total: o.t?.total ?? (o.cart || o.items).reduce((n, l) => n + l.price * l.qty, 0), ...extra });
  const bills = store.load('dd_bills', []).map(b => row(b, b.oid || b.no, { bill: b.no, paid: sum(b.pays) >= b.t.total - 0.001 ? (sum(b.refunds || []) ? 'Refunded in part or full' : 'Paid') : sum(b.pays) ? 'Part paid' : 'Unpaid' }));
  const held = store.load('dd_held', []).map(h => row(h, h.oid, { paid: 'Unpaid', held: true })).filter(h => !bills.some(b => b.id === h.id));
  const qr = store.load('dd_qr', []).filter(q => q.status === 'Waiting for staff').map(q => row({ ...q, type: 'Dine-in', cart: q.items }, q.id, { paid: 'Unpaid', waiting: true }));
  const gone = store.load('dd_cancelled', []).map(c => row(c, c.oid, { paid: 'Unpaid', cancelled: c.reason }));
  return [...qr, ...held, ...bills, ...gone].map(o => {
    const p = progress(o.list);
    return { ...o, status: o.cancelled ? 'Cancelled' : o.waiting ? 'New' : p === 'Served' && o.paid === 'Paid' ? 'Completed' : p };
  }).sort((a, b) => b.at - a.at);
}
const actions = o => `${o.status === 'Ready' ? `<button class="btn primary" data-a="serve" data-id="${esc(o.id)}">Served</button>` : ''} ${o.waiting ? '<a href="tables.html">Accept in Tables</a>' : o.cancelled ? '' : `<a href="pos.html?order=${encodeURIComponent(o.id)}">${o.bill ? 'Invoice' : 'Edit'}</a>`} ${o.list.length ? `<button class="btn" data-a="kot" data-id="${esc(o.id)}">Reprint KOT</button>` : ''} ${o.held ? `<button class="btn" data-a="cancel" data-id="${esc(o.id)}">Cancel</button>` : ''} ${o.type === 'Delivery' ? `<select data-id="${esc(o.id)}" aria-label="Delivery status">${['Pending', 'Out for delivery', 'Delivered'].map(s => `<option ${s === o.delivery ? 'selected' : ''}>${s}</option>`).join('')}</select>` : ''}`;
const info = o => `<b>${esc(o.bill || o.id)}</b> ${esc(o.type)} ${esc(o.table || '')} ${esc(o.customer || '')}`;
const detail = o => `${(o.cart || o.items).map(l => `${l.qty} × ${esc(l.name)}`).join(', ')}<br><small>${new Date(o.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' })}, ${money(o.total)}, ${o.paid}${o.note ? `, ${esc(o.note)}` : ''}${o.address ? `, ${esc(o.address)}` : ''}${o.cancelled ? `, reason: ${esc(o.cancelled)}` : ''}</small>`;
function draw() {
  const q = $('q').value.toLowerCase(), list = allOrders().filter(o => (!$('type').value || o.type === $('type').value) && `${o.bill || o.id} ${o.table} ${o.customer}`.toLowerCase().includes(q));
  $('board').className = asTable ? 'card scroll' : 'board';
  $('board').innerHTML = asTable
    ? `<table>${list.map(o => `<tr><td>${info(o)}</td><td>${detail(o)}</td><td>${o.status}</td><td>${actions(o)}</td></tr>`).join('') || '<tr><td>No matching orders.</td></tr>'}</table>`
    : STATUSES.map(s => `<section><h2>${s} (${list.filter(o => o.status === s).length})</h2>${list.filter(o => o.status === s).map(o => `<article class="card">${info(o)}<p>${detail(o)}</p>${actions(o)}</article>`).join('')}</section>`).join('');
}
$('board').onclick = e => {
  const { a, id } = e.target.dataset;
  if (!a) return;
  const o = allOrders().find(x => x.id === id);
  if (a === 'serve') putTickets(tickets().map(t => t.ref === id && t.status === 'Ready' ? { ...t, status: 'Served' } : t));
  if (a === 'kot') { $('print').innerHTML = o.list.map(t => `<h3>Kitchen ticket (reprint): ${esc(t.station)}</h3><p>${esc(t.table)}</p>${t.items.map(i => `<p>${i.qty} × ${esc(i.name)}</p>`).join('')}<p>${esc(t.note || '')}</p>`).join('<hr>'); print(); }
  if (a === 'cancel') {
    const reason = prompt('Reason for cancelling')?.trim();
    if (!reason) return;
    const held = store.load('dd_held', []), h = held.find(x => x.oid === id);
    if (!h) return draw();
    store.set('dd_cancelled', JSON.stringify([...store.load('dd_cancelled', []), { ...h, reason }]));
    store.set('dd_held', JSON.stringify(held.filter(x => x !== h)));
    cancelTickets(id); notify('cancel', `Order ${id} cancelled: ${reason}`);
  }
  draw();
};
$('board').onchange = e => {
  if (!e.target.dataset.id) return;
  store.set('dd_delivery', JSON.stringify({ ...store.load('dd_delivery', {}), [e.target.dataset.id]: e.target.value })); draw();
};
$('view').onclick = () => { asTable = !asTable; $('view').textContent = asTable ? 'Board view' : 'Table view'; draw(); };
$('q').oninput = $('type').onchange = draw;
window.onstorage = draw;
draw();
