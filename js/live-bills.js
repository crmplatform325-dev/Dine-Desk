let me, rows = [];
const q = async p => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
const fmt = d => { const x = new Date(d), p = n => String(n).padStart(2, '0'); return `${p(x.getDate())}/${p(x.getMonth() + 1)}/${x.getFullYear()} ${p(x.getHours())}:${p(x.getMinutes())}`; };
const billUrl = o => new URL(`live-bill.html?t=${o.bill_token}`, location.href).href;
const amount = n => String(+(+n).toFixed(2));
function message(o) {
  const paid = o.payments.reduce((n, p) => n + +p.amount, 0) >= +o.total, name = o.customer_name || 'Guest';
  return `Dear ${name},\n\nThank you for your recent order at ${me.name}!\nYour ${paid ? 'invoice' : 'bill'} is now available. 🪄\n\n💰 Amount : Rs.${amount(o.total)}\n📅 Date : ${fmt(o.created_at)}\n🔗 View ${paid ? 'Invoice' : 'Bill'} : ${billUrl(o)}\n\nHow was your experience with your order at *${me.name}* today? You can tell us on the ${paid ? 'invoice' : 'bill'} page.`;
}
const waUrl = o => `https://wa.me/91${o.phone}?text=${encodeURIComponent(message(o))}`;
function draw() {
  const t = $('find').value.trim().toLowerCase();
  const list = rows.filter(o => !t || [o.order_no, o.customer_name, o.phone, o.invoices?.[0]?.invoice_no].some(v => String(v || '').toLowerCase().includes(t)));
  $('bills').innerHTML = `<table><tr><th>Bill</th><th>Date</th><th>Customer</th><th>Amount</th><th>Status</th><th></th></tr>${list.map(o => {
    const paid = o.payments.reduce((n, p) => n + +p.amount, 0), due = +o.total - paid;
    return `<tr><td>${esc(o.invoices?.[0]?.invoice_no || o.order_no)}</td><td>${fmt(o.created_at)}</td><td>${esc(o.customer_name || '')}<br><small>${esc(o.phone || 'No number')}</small></td><td>${money(o.total)}</td><td>${due > 0 ? `Due ${money(due)}` : 'Paid'}</td>
      <td><a class="btn" href="${billUrl(o)}" target="_blank" rel="noopener">View</a> ${o.phone ? `<a class="btn primary" href="${esc(waUrl(o))}" target="_blank" rel="noopener">WhatsApp</a>` : `<button class="btn primary" data-id="${o.id}">WhatsApp</button>`}</td></tr>`;
  }).join('')}</table>${list.length ? '' : '<p class="note">No bills found.</p>'}`;
}
async function load() {
  const since = new Date(Date.now() - $('range').value * 864e5).toISOString();
  rows = await q(sb.from('orders').select('id,order_no,created_at,total,customer_name,phone,bill_token,payments(amount),invoices(invoice_no)').eq('restaurant_id', me.id).neq('status', 'cancelled').gte('created_at', since).order('created_at', { ascending: false }).limit(200)).catch(e => (toast(e.message), []));
  draw();
}
$('bills').onclick = async e => {
  const b = e.target.closest('button[data-id]');
  if (!b) return;
  const phone = prompt("Customer's WhatsApp number (10 digits)");
  if (!phone) return;
  const o = rows.find(x => x.id === b.dataset.id), w = window.open('about:blank', '_blank');
  try {
    await q(sb.rpc('set_order_phone', { p_order: o.id, p_phone: phone }));
    await load();
    const n = rows.find(x => x.id === o.id);
    w.location = waUrl(n);
  } catch (err) { w.close(); toast(err.message); }
};
$('range').onchange = load; $('find').oninput = draw; $('out').onclick = signOut;
(async () => { me = await requireRole(['owner', 'cashier']); $('who').textContent = me.role; await load(); })();
