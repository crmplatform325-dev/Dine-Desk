const token = new URLSearchParams(location.search).get('t') || '';
const fmt = d => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
async function load() {
  const { data: b, error } = await sb.rpc('get_public_bill', { p_token: token });
  if (error || !b) return $('bill').textContent = 'This bill link is not valid.';
  const { data: canPay } = await sb.rpc('bill_can_pay', { p_token: token });
  const o = b.order, r = b.restaurant, due = Math.max(0, +o.total - +o.paid), paid = due === 0;
  document.title = `${paid ? 'Invoice' : 'Bill'} ${b.invoice_no || o.order_no} · ${r.name}`;
  const row = (k, v) => +v ? `<div class="line"><span>${k}</span><span>${money(v)}</span></div>` : '';
  $('bill').innerHTML = `<div style="text-align:center">${r.logo_url ? `<img class="logo" src="${esc(r.logo_url)}" alt="">` : ''}<h2>${esc(r.name)}</h2><small>${esc(r.address || '')}${r.phone ? ` · ${esc(r.phone)}` : ''}${r.gstin ? `<br>GSTIN ${esc(r.gstin)}` : ''}</small></div>
    <p><b>${paid ? 'Invoice' : 'Bill'} ${esc(b.invoice_no || o.order_no)}</b><br>${fmt(o.created_at)}${o.table ? ` · Table ${esc(o.table)}` : ''}${o.customer_name ? `<br>${esc(o.customer_name)}` : ''}</p>
    ${b.items.map(i => `<div class="line"><span>${i.qty} × ${esc(i.name)}</span><span>${money(i.qty * i.price)}</span></div>`).join('')}
    ${row('Subtotal', o.subtotal)}${row('Discount', o.discount)}${row('Tax', o.tax)}${row('Round off', o.round_off)}
    <div class="line total"><span>Total</span><span>${money(o.total)}</span></div>
    <p>${paid ? '<b>Paid</b>. Thank you!' : `<b>Due ${money(due)}</b>`}</p>
    ${!paid && canPay ? `<p><button class="btn primary" id="pay" style="width:100%">Pay now ${money(due)}</button></p>` : ''}
    ${paid && !b.rated ? `<h3>How was your experience?</h3><div class="stars" role="radiogroup" aria-label="Rating">${[1, 2, 3, 4, 5].map(n => `<button type="button" class="star" data-n="${n}" role="radio" aria-checked="false" aria-label="${n} star${n > 1 ? 's' : ''}">★</button>`).join('')}</div><p id="starLabel" class="note">Tap a star to rate</p><textarea id="comment" maxlength="500" rows="3" placeholder="Add a comment (optional)"></textarea><p><button class="btn primary" id="send" disabled>Submit</button></p>` : ''}
    ${b.rated ? '<p class="note">Thanks for your feedback.</p>' : ''}`;
}
const LABEL = ['Poor', 'Needs improvement', 'Okay', 'Good', 'Loved it!'];
let rating = 0;
$('bill').onclick = async e => {
  const st = e.target.closest('.star');
  if (st) {
    rating = +st.dataset.n;
    document.querySelectorAll('.star').forEach(x => { x.classList.toggle('on', +x.dataset.n <= rating); x.setAttribute('aria-checked', +x.dataset.n === rating); });
    $('starLabel').textContent = LABEL[rating - 1]; $('send').disabled = false;
  }
  if (e.target.id === 'pay') {
    e.target.disabled = true;
    const { data, error } = await sb.functions.invoke('create-payment-link', { body: { token } });
    if (error || !data?.url) { e.target.disabled = false; return toast(data?.error || 'Could not start the payment. Please try again.'); }
    location.assign(data.url);
  }
  if (e.target.id === 'send' && rating) {
    e.target.disabled = true;
    const { error } = await sb.rpc('rate_bill', { p_token: token, p_overall: rating, p_comment: $('comment').value.trim() || null });
    if (error) { e.target.disabled = false; return toast(error.message); }
    await load();
  }
};
// Back from Razorpay: the webhook records the payment, which can take a few seconds.
load().then(async () => {
  if (new URLSearchParams(location.search).get('razorpay_payment_link_status') !== 'paid') return;
  for (let i = 0; i < 5 && $('pay'); i++) {
    $('pay').disabled = true; $('pay').textContent = 'Confirming your payment…';
    await new Promise(r => setTimeout(r, 3000));
    await load();
  }
  if ($('pay')) { $('pay').disabled = true; $('pay').textContent = 'Payment received, confirmation pending'; }
});
