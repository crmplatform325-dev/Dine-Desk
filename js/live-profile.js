const PERIODS = { today: 'Today', week: 'Last 7 days', month: 'Last 30 days', all: 'All time' }, METHOD = { cash: 'Cash', upi: 'UPI', debit_card: 'Debit card', credit_card: 'Credit card' };
const ROLE = { owner: 'Owner', cashier: 'Cashier', waiter: 'Waiter', kitchen: 'Kitchen' };
let p, period = 'month', me;
const stat = (k, v) => `<div class="stat"><small>${k}</small><b>${v}</b></div>`;
const fact = (k, v) => v ? `<p><small>${k}</small><br>${v}</p>` : '';
function draw() {
  const r = p.restaurant, s = p.stats[period], net = +s.collected - +s.refunded, all = p.stats.all, outstanding = +all.sales - +all.collected;
  const orderUrl = new URL(`live-order.html?r=${r.slug}`, location.href).href;
  $('profile').innerHTML = `
  <section class="card"><div class="row">${r.logo_url ? `<img class="logo big" src="${esc(r.logo_url)}" alt="">` : ''}<div><h2>${esc(r.name)}</h2><p>${esc(r.type || 'Restaurant')} · ${r.active ? 'Active' : 'Suspended'} · Plan: ${esc(p.plan?.name || 'None')}${p.plan?.status ? ` (${esc(p.plan.status)})` : ''}</p><p><small>Member since ${new Date(r.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</small></p></div></div>
    <div class="facts">${fact('Owner', esc(r.owner_name || ''))}${fact('Phone', esc(r.phone || ''))}${fact('Email', esc(r.email || ''))}${fact('Address', esc(r.address || ''))}${fact('GSTIN', esc(r.gstin || ''))}${fact('Tables', p.counts.tables)}${fact('Menu items', p.counts.menu_items)}${fact('Guest rating', p.rating.count ? `<span class="gold">★</span> ${p.rating.avg} / 5 (${p.rating.count} ${p.rating.count === 1 ? 'review' : 'reviews'})` : 'No reviews yet')}</div>
    <p><a class="btn" href="live-team.html">Edit logo and team</a> <a class="btn" href="live-qr.html">QR code</a> <a class="btn" href="billing.html">Plan and billing</a></p></section>
  <section class="card"><h2>Sales and earnings</h2><div class="row">${Object.entries(PERIODS).map(([k, v]) => `<button class="btn ${k === period ? 'primary' : ''}" data-p="${k}">${v}</button>`).join('')}</div>
    <div class="stats">${stat('Orders', s.orders)}${stat('Total sales', money(s.sales))}${stat('Collected', money(s.collected))}${stat('Refunded', money(s.refunded))}${stat('Net earnings', money(net))}${stat('Average order', money(s.orders ? s.sales / s.orders : 0))}${stat('Tax in sales', money(s.tax))}${stat('Still to collect (all time)', money(outstanding))}</div>
    <p class="note">Total sales is the value of all orders except cancelled ones. Net earnings is money received minus refunds.</p></section>
  <section class="card"><h2>Payments received (all time)</h2>${p.methods.length ? `<table>${p.methods.map(m => `<tr><td>${METHOD[m.method] || esc(m.method)}</td><td>${money(m.amount)}</td></tr>`).join('')}</table>` : '<p class="note">No payments yet.</p>'}</section>
  <section class="card"><h2>Top dishes</h2>${p.top_items.length ? `<table>${p.top_items.map(i => `<tr><td>${esc(i.name)}</td><td>${i.qty} sold</td><td>${money(i.revenue)}</td></tr>`).join('')}</table>` : '<p class="note">No orders yet.</p>'}</section>
  <section class="card"><h2>Recent guest reviews</h2>${p.reviews.length ? p.reviews.map(v => `<div class="rowline"><div><span class="gold">${'★'.repeat(v.rating)}</span><span class="grey">${'★'.repeat(5 - v.rating)}</span> <small>${esc(v.name || 'Guest')} · bill ${esc(v.bill)} · ${new Date(v.created_at).toLocaleDateString('en-IN')}</small>${v.comment ? `<br>${esc(v.comment)}` : ''}</div></div>`).join('') : '<p class="note">Guest ratings and comments appear here after customers rate their bill.</p>'}</section>
  <section class="card"><h2>Team (${p.team.filter(m => m.active).length} active)</h2><table>${p.team.map(m => `<tr><td>${esc(m.name || '')}<br><small>${esc(m.email)}</small></td><td>${ROLE[m.role] || esc(m.role)}</td><td>${m.active ? 'Active' : 'No access'}</td></tr>`).join('')}</table></section>
  <section class="card"><h2>Ordering link</h2><p><small>Guests scan your QR code. Menu preview:</small><br><a href="${esc(orderUrl)}" target="_blank" rel="noopener">${esc(orderUrl)}</a></p></section>`;
}
$('profile').onclick = e => { const k = e.target.dataset.p; if (k) { period = k; draw(); } };
$('out').onclick = signOut;
(async () => {
  me = await requireRole(['owner']);
  $('who').textContent = me.role;
  const { data, error } = await sb.rpc('restaurant_profile');
  if (error) return $('profile').textContent = error.message;
  p = data; draw();
})();
