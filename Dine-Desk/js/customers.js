function rows() {
  const q = $('q').value.toLowerCase(), res = store.load('dd_res', []);
  return Object.entries(getCustomers()).map(([phone, c]) => {
    const bills = liveBills(phone);
    return { phone, ...c, bills, visits: new Set(bills.map(b => new Date(b.at).toDateString())).size, value: bills.reduce((n, b) => n + netPaid(b), 0), points: points(phone), bookings: res.filter(r => r.phone === phone) };
  }).filter(c => `${c.name} ${c.phone}`.toLowerCase().includes(q) && (!$('repeat').checked || c.visits > 1));
}
function draw() {
  $('list').innerHTML = rows().map(c => `<tr><td>${esc(c.name || 'Guest')}<br><small>${esc(c.phone)}</small></td><td>${c.visits} visits${c.visits > 1 ? ' (repeat)' : ''}</td><td>${money(c.value)}</td><td>${c.points} points</td><td><button class="btn" data-p="${esc(c.phone)}">View</button></td></tr>`).join('') || '<tr><td>No customers yet. Tick “Save customer details” in POS when a guest agrees.</td></tr>';
}
$('list').onclick = e => {
  const c = rows().find(x => x.phone === e.target.dataset.p);
  if (!c) return;
  const fb = store.load('dd_feedback', []).filter(f => c.bills.some(b => b.cart.some(l => l.qr === f.order)));
  $('dlg').innerHTML = `<h2>${esc(c.name || 'Guest')}</h2><h2>Orders</h2>${c.bills.map(b => `<p>${b.no}, ${new Date(b.at).toLocaleDateString('en-IN')}, ${money(b.t.total)}</p>`).join('') || '<p>None</p>'}<h2>Reservations</h2>${c.bookings.map(r => `<p>${r.date} ${r.time}, ${r.status}</p>`).join('') || '<p>None</p>'}<h2>Feedback</h2>${fb.map(f => `<p>${esc(f.Overall)}/5 ${esc(f.text)}</p>`).join('') || '<p>None</p>'}
  <p><label>Email <input id="email" type="email" value="${esc(c.email || '')}"></label></p><p><label>Personal discount % <input id="pct" type="number" min="0" max="100" value="${+c.discount || 0}"></label></p><button class="btn primary" id="saveC">Save</button> <button class="btn" id="removeC">Delete customer profile</button><form method="dialog"><button class="btn">Close</button></form>`;
  const update = fn => { const all = getCustomers(); fn(all); store.set('dd_cust', JSON.stringify(all)); $('dlg').close(); draw(); };
  $('saveC').onclick = () => update(all => Object.assign(all[c.phone], { email: $('email').value, discount: Math.min(100, Math.max(0, +$('pct').value)) }));
  $('removeC').onclick = () => confirm('Delete this profile? Invoices are kept.') && update(all => delete all[c.phone]);
  $('dlg').showModal();
};
$('export').onclick = () => download('customers.csv', [['name', 'phone', 'email', 'visits', 'total', 'points'], ...rows().map(c => [c.name, c.phone, c.email, c.visits, c.value, c.points])]);
$('q').oninput = $('repeat').onchange = draw;
draw();
