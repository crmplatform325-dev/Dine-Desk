const token = new URLSearchParams(location.search).get('t') || '';
const fmt = d => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
async function load() {
  const { data: b, error } = await sb.rpc('get_public_bill', { p_token: token });
  if (error || !b) return $('bill').textContent = 'This bill link is not valid.';
  const o = b.order, r = b.restaurant, due = Math.max(0, +o.total - +o.paid), paid = due === 0;
  document.title = `${paid ? 'Invoice' : 'Bill'} ${b.invoice_no || o.order_no} · ${r.name}`;
  const row = (k, v) => +v ? `<div class="line"><span>${k}</span><span>${money(v)}</span></div>` : '';
  $('bill').innerHTML = `<div style="text-align:center">${r.logo_url ? `<img class="logo" src="${esc(r.logo_url)}" alt="">` : ''}<h2>${esc(r.name)}</h2><small>${esc(r.address || '')}${r.phone ? ` · ${esc(r.phone)}` : ''}${r.gstin ? `<br>GSTIN ${esc(r.gstin)}` : ''}</small></div>
    <p><b>${paid ? 'Invoice' : 'Bill'} ${esc(b.invoice_no || o.order_no)}</b><br>${fmt(o.created_at)}${o.table ? ` · Table ${esc(o.table)}` : ''}${o.customer_name ? `<br>${esc(o.customer_name)}` : ''}</p>
    ${b.items.map(i => `<div class="line"><span>${i.qty} × ${esc(i.name)}</span><span>${money(i.qty * i.price)}</span></div>`).join('')}
    ${row('Subtotal', o.subtotal)}${row('Discount', o.discount)}${row('Tax', o.tax)}${row('Round off', o.round_off)}
    <div class="line total"><span>Total</span><span>${money(o.total)}</span></div>
    <p>${paid ? '<b>Paid</b>. Thank you!' : `<b>Due ${money(due)}</b>`}</p>
    ${paid && !b.rated ? `<h3>How was your experience?</h3><div class="row"><button class="btn primary" data-r="5">Loved it!</button><button class="btn" data-r="3">Okay</button><button class="btn" data-r="2">Needs improvement</button></div>` : ''}
    ${b.rated ? '<p class="note">Thanks for your feedback.</p>' : ''}`;
}
$('bill').onclick = async e => {
  const n = e.target.dataset.r;
  if (!n) return;
  const { error } = await sb.rpc('rate_bill', { p_token: token, p_overall: +n });
  if (error) return toast(error.message);
  await load();
};
load();
