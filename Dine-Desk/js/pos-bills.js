// Saved bills: edit, cancel, refund, split, PDF and print
const refunded = b => sum(b.refunds || []);
const putBills = bills => store.set('dd_bills', JSON.stringify(bills)) || toast('Could not save: storage is blocked');

function showBills() {
  const held = store.load('dd_held', []), bills = store.load('dd_bills', []);
  const btn = (a, i, label) => `<button class="btn" data-a="${a}" data-i="${i}">${label}</button>`;
  $('dlg').onclose = null;
  $('dlg').innerHTML = `<h2>Held orders</h2>${held.map((h, i) => `<p>${esc(h.type)} ${esc(h.table)} ${esc(h.customer)} ${btn('resume', i, 'Resume')}</p>`).join('') || '<p>None</p>'}<h2>Bills</h2>${bills.map((b, i) => {
    const paid = sum(b.pays), due = r2(b.t.total - paid), back = refunded(b), net = r2(paid - back);
    return `<p>${b.no}, ${money(b.t.total)}${back ? `, refunded ${money(back)}` : ''}${b.cancelled ? `, cancelled: ${esc(b.cancelled)}` : ''}<br>${btn('pdf', i, 'PDF')} ${btn('print', i, 'Print')} ${b.cancelled ? '' : `${btn('wa', i, 'WhatsApp')} ${due > 0 ? btn('pay', i, `Record ${money(due)}`) : ''} ${!paid ? btn('edit', i, 'Edit') : ''} ${net > 0 ? btn('refund', i, 'Refund') : btn('cancel', i, 'Cancel')}`}</p>`;
  }).reverse().join('') || '<p>None</p>'}<form method="dialog"><button class="btn">Close</button></form>`;
  if (!$('dlg').open) $('dlg').showModal();
}
function load(o) {
  ({ cart, pays } = structuredClone(o));
  editNo = o.editNo ?? null;
  oid = o.oid ?? null;
  FIELDS.forEach(k => $(k).value = o[k] ?? '');
  $('incl').checked = o.incl;
  $('dlg').close(); drawCart();
}
function pdf(b) {
  if (!window.jspdf) return toast('PDF library did not load. Check your connection.');
  const size = $('paper').value, w = size === 'a4' ? 210 : +size, m = size === 'a4' ? 15 : 3;
  const rs = n => 'Rs. ' + n.toFixed(2);
  const rows = [[shopName()], [getSettings().gstin ? 'GSTIN ' + getSettings().gstin : ''], [`Invoice ${b.no}`], [new Date(b.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })], [`${b.type} ${b.table} ${b.customer}`],
    ...(b.address ? [[b.address]] : []), ...(b.cancelled ? [['CANCELLED']] : []),
    ...b.cart.map(l => [`${l.qty} x ${l.name}`, rs(l.price * l.qty)]),
    ['Subtotal', rs(b.t.sub)], ['Discount', rs(b.t.discount)],
    ...(b.t.igst ? [['IGST', rs(b.t.tax)]] : [['CGST', rs(r2(b.t.tax / 2))], ['SGST', rs(r2(b.t.tax - r2(b.t.tax / 2)))]]),
    ['Round-off', rs(b.t.round)], [b.t.incl ? 'Total (GST included)' : 'Total', rs(b.t.total)], ['Paid', rs(sum(b.pays))], ['Refunded', rs(refunded(b))], [getSettings().footer]];
  const measure = new jspdf.jsPDF({ unit: 'mm' });
  measure.setFontSize(8);
  const wrapped = rows.map(([a, v]) => [measure.splitTextToSize(a, w - 2 * m - (v ? 22 : 0)), v]);
  const h = size === 'a4' ? 297 : Math.max(w + 10, wrapped.reduce((t, [a]) => t + a.length * 4 + 1, 10));
  const doc = new jspdf.jsPDF({ unit: 'mm', format: [w, h] });
  doc.setFontSize(8);
  let y = 8;
  wrapped.forEach(([a, v]) => {
    if (y + a.length * 4 > h - 4) { doc.addPage(); y = 8; }
    doc.text(a, m, y);
    if (v) doc.text(v, w - m, y, { align: 'right' });
    y += a.length * 4 + 1;
  });
  doc.save(`${b.no}.pdf`);
}
$('dlg').onclick = e => {
  const { a, i } = e.target.dataset;
  if (!a) return;
  const held = store.load('dd_held', []), bills = store.load('dd_bills', []), b = bills[i];
  if (a === 'resume' || a === 'edit') {
    if (cart.length) return toast('Hold or bill the current order first');
    if (a === 'edit') return load({ ...b, editNo: b.no });
    const [h] = held.splice(i, 1);
    store.set('dd_held', JSON.stringify(held)); load(h);
  }
  if (a === 'pdf') pdf(b);
  if (a === 'print') {
    const size = $('paper').value;
    $('print').style.maxWidth = size === 'a4' ? '100%' : size + 'mm';
    $('dlg').close(); printSlip(slip(b) + (b.cancelled ? '<h3>CANCELLED</h3>' : ''));
  }
  if (a === 'wa') { const n = b.phone.replace(/\D/g, ''); open(`https://wa.me/${n.length === 10 ? '91' + n : n}?text=${encodeURIComponent(`${shopName()} bill ${b.no}\n${b.cart.map(l => `${l.qty} x ${l.name}`).join('\n')}\nTotal ₹${b.t.total}`)}`); }
  if (a === 'pay') { b.pays.push({ method: $('method').value, amount: r2(b.t.total - sum(b.pays)) }); putBills(bills); showBills(); }
  if (a === 'cancel') {
    const reason = prompt('Reason for cancelling')?.trim();
    if (reason) { b.cancelled = reason; cancelTickets(b.oid); notify('cancel', `Bill ${b.no} cancelled: ${reason}`); putBills(bills); showBills(); }
  }
  if (a === 'refund') {
    const max = r2(sum(b.pays) - refunded(b)), amount = r2(+prompt(`Refund amount, up to ${max}`, max));
    if (!(amount > 0 && amount <= max)) return toast('Enter an amount within the paid balance');
    const reason = prompt('Reason for refund')?.trim();
    if (!reason) return;
    (b.refunds ||= []).push({ amount, reason, at: Date.now() }); putBills(bills); showBills();
  }
};
$('split').onclick = () => {
  if (!cart.length || pays.length || editNo || $('dtype').value === 'flat' && +$('disc').value) return toast('Split a new, unpaid order with no flat discount');
  $('dlg').innerHTML = `<form method="dialog"><h2>Quantity to move to a separate bill</h2>${cart.map((l, i) => `<p>${esc(l.name)} <input type="number" name="q" min="0" max="${l.qty}" value="0" data-n="${i}"></p>`).join('')}<button class="btn" value="no">Go back</button> <button class="btn primary" value="split">Split order</button></form>`;
  $('dlg').returnValue = '';
  $('dlg').onclose = () => {
    if ($('dlg').returnValue !== 'split') return;
    const n = [...$('dlg').querySelectorAll('[name=q]')].map(x => Math.min(cart[x.dataset.n].qty, Math.max(0, Math.floor(+x.value))));
    const moved = cart.map((l, i) => ({ ...l, qty: n[i], sent: Math.min(l.sent || 0, n[i]) })).filter(l => l.qty), kept = cart.map((l, i) => ({ ...l, qty: l.qty - n[i], sent: Math.max(0, (l.sent || 0) - n[i]) })).filter(l => l.qty);
    if (!moved.length || !kept.length) return toast('Leave at least one item on each bill');
    if (!store.set('dd_held', JSON.stringify([...store.load('dd_held', []), { ...snapshot(), cart: moved, oid: newId(), at: Date.now() }]))) return toast('Could not split: storage is blocked');
    cart = kept; drawCart(); toast('Second bill is in held orders');
  };
  $('dlg').showModal();
};
$('billsBtn').onclick = showBills;
const wanted = new URLSearchParams(location.search).get('table');
if (wanted) {
  const held = store.load('dd_held', []), i = held.findIndex(h => h.table.trim().toUpperCase() === wanted);
  if (i >= 0) { const [h] = held.splice(i, 1); store.set('dd_held', JSON.stringify(held)); load(h); }
  else { $('table').value = wanted; }
  history.replaceState(null, '', location.pathname);
}
const openId = new URLSearchParams(location.search).get('order');
if (openId) {
  const held = store.load('dd_held', []), i = held.findIndex(h => h.oid === openId);
  if (i >= 0) { const [h] = held.splice(i, 1); store.set('dd_held', JSON.stringify(held)); load(h); }
  else showBills();
  history.replaceState(null, '', location.pathname);
}
