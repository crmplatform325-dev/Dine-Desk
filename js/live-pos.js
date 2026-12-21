// Live staff ordering. The browser sends item ids, quantities and a coupon code only.
// Every price, GST amount, discount, round-off and total shown here comes back from the server (preview_order / place_order).
let me, cats = [], items = [], cart = [], applied = '', pvToken = 0, pvTimer, attemptKey = null, busy = false;
const q = async p => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
const LBL = { cash: 'Cash', upi: 'UPI', debit_card: 'Debit card', credit_card: 'Credit card' };
const unit = i => Math.min(+i.price, i.offer_price == null ? +i.price : +i.offer_price);
const meta = () => $('meta').elements;
const lineKey = l => [l.id, l.variantId || '', [...l.addonIds].sort().join(',')].join('|');

function drawMenu() {
  const s = $('search').value.trim().toLowerCase(), c = $('cat').value, veg = $('vegOnly').checked;
  const list = items.filter(i => (!c || i.category_id === c) && (!veg || i.veg) && (!s || i.name.toLowerCase().includes(s)));
  $('items').innerHTML = list.map(i => `<button type="button" data-id="${esc(i.id)}" ${i.available ? '' : 'disabled'}><b>${esc(i.name)}</b><span>${i.veg ? 'Veg' : 'Non-veg'}${i.variants.length ? ' · from ' : ' · '}${money(i.variants.length ? Math.min(...i.variants.map(v => +v.price)) : unit(i))}</span>${i.available ? '' : '<small>Unavailable</small>'}</button>`).join('') || '<p class="note">No dishes match.</p>';
}
function drawCart() {
  $('cart').innerHTML = cart.length ? cart.map((l, n) => `<div class="line"><span>${esc(l.name)}${l.variantName ? ` (${esc(l.variantName)})` : ''}${l.addonNames.length ? `<br><small>+ ${l.addonNames.map(esc).join(', ')}</small>` : ''}</span><span class="row"><button type="button" class="btn" data-q="-1" data-n="${n}" aria-label="Less">−</button><b>${esc(l.qty)}</b><button type="button" class="btn" data-q="1" data-n="${n}" aria-label="More">+</button><button type="button" class="btn" data-q="x" data-n="${n}" aria-label="Remove">×</button></span></div>`).join('') : '<p class="note">Tap a dish to add it.</p>';
  changed();
}
function changed() { attemptKey = null; $('place').disabled = !cart.length || busy; clearTimeout(pvTimer); pvTimer = setTimeout(preview, 250); }
const payload = coupon => ({ p_restaurant: me.id, p_items: cart.map(l => ({ menu_item_id: l.id, variant_id: l.variantId || null, addon_ids: l.addonIds, qty: l.qty })), p_discount_pct: +meta().pct.value || 0, p_coupon: coupon || null });
async function preview() {
  const t = ++pvToken;
  if (!cart.length) { $('totals').innerHTML = ''; return; }
  try {
    const r = await rpc('preview_order', payload(applied));
    if (t !== pvToken) return;
    if (applied) $('couponMsg').textContent = `Coupon ${applied} applied.`; // a rejection message stays until the next apply
    $('totals').innerHTML = [['Subtotal', r.subtotal], r.discount > 0 ? ['Discount', -r.discount] : null, [r.inclusive ? 'GST (included in prices)' : 'GST', r.tax], r.round_off != 0 ? ['Round-off', r.round_off] : null].filter(Boolean).map(([l, v]) => `<p class="line"><span>${l}</span><span>${money(v)}</span></p>`).join('') + `<p class="line"><b>Total</b><b>${money(r.total)}</b></p>`;
  } catch (e) {
    if (t !== pvToken) return;
    if (applied) { const gone = applied; applied = ''; $('couponMsg').textContent = `Coupon ${gone} removed: ${e.message}`; return preview(); }
    $('totals').innerHTML = `<p class="bad">${esc(e.message)}</p>`;
  }
}
function add(i, variantId, addonIds) {
  const v = i.variants.find(x => x.id === variantId), ads = i.addons.filter(a => addonIds.includes(a.id));
  const line = { id: i.id, name: i.name, variantId: v?.id || null, variantName: v?.name || '', addonIds: ads.map(a => a.id), addonNames: ads.map(a => a.name), qty: 1 };
  const same = cart.find(l => lineKey(l) === lineKey(line));
  if (same) same.qty = Math.min(50, same.qty + 1); else cart.push(line);
  drawCart();
}
function choose(i) {
  if (!i.variants.length && !i.addons.length) return add(i, null, []);
  $('dlg').innerHTML = `<h2>${esc(i.name)}</h2><form id="pick" class="form">${i.variants.length ? `<fieldset><legend>Size</legend>${i.variants.map((v, n) => `<label><input type="radio" name="v" value="${esc(v.id)}" ${n ? '' : 'checked'}> ${esc(v.name)} · ${money(v.price)}</label>`).join('')}</fieldset>` : ''}${i.addons.length ? `<fieldset><legend>Add-ons</legend>${i.addons.map(a => `<label><input type="checkbox" name="a" value="${esc(a.id)}"> ${esc(a.name)} · +${money(a.price)}</label>`).join('')}</fieldset>` : ''}<div class="row"><button class="btn primary">Add to order</button><button type="button" class="btn" id="x">Cancel</button></div></form>`;
  $('dlg').showModal(); $('x').onclick = () => $('dlg').close();
  $('pick').onsubmit = e => { e.preventDefault(); const f = new FormData(e.target); add(i, f.get('v'), f.getAll('a')); $('dlg').close(); };
}
function syncType() {
  const t = meta().type.value;
  $('tableBox').hidden = t !== 'dine_in'; $('addrBox').hidden = t !== 'delivery'; meta().address.required = t === 'delivery';
}
async function place() {
  if (busy || !cart.length) return;
  const m = meta(), t = m.type.value;
  if (t === 'delivery' && !m.address.value.trim()) return toast('Delivery needs an address');
  busy = true; $('place').disabled = true;
  attemptKey = attemptKey || crypto.randomUUID(); // a double tap or retry returns the same order instead of a second one
  try {
    const r = await api.placeOrder(me.id, { type: t, table: t === 'dine_in' ? m.table.value : '', cart: cart.map(l => ({ id: l.id, variantId: l.variantId, addonIds: l.addonIds, qty: l.qty })), note: m.note.value.trim(), customer: m.customer.value.trim(), phone: m.phone.value.trim(), address: m.address.value.trim(), discountPct: +m.pct.value || 0, coupon: applied, key: attemptKey, send: true });
    done(r);
  } catch (e) { toast(e.message); } finally { busy = false; $('place').disabled = !cart.length; }
}
function done(r) {
  const canPay = me.role === 'owner' || me.role === 'cashier';
  $('dlg').innerHTML = `<h2>Order ${esc(r.order_no)} sent</h2><p>Total <b>${money(r.total)}</b>. The kitchen has it.</p>${canPay ? `<form id="pay" class="form"><p class="note">Recording a payment here is a manual entry by staff. It is not an online payment check.</p><div class="two"><label>Method<select name="m">${Object.entries(LBL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label><label>Amount (₹)<input name="a" type="number" min="0.01" step="0.01" value="${esc(r.total)}"></label></div><button class="btn primary">Record payment (manual)</button></form>` : ''}<p id="payMsg"></p><div class="row"><button class="btn primary" id="again">New order</button><a class="btn" href="live-staff.html">Staff screen</a></div>`;
  $('dlg').showModal();
  $('again').onclick = () => { $('dlg').close(); cart = []; applied = ''; $('coupon').value = ''; $('couponMsg').textContent = ''; meta().pct.value = 0; meta().note.value = ''; drawCart(); };
  if (canPay) { const key = crypto.randomUUID(); $('pay').onsubmit = async e => { e.preventDefault(); const f = e.target.elements;
    try { const p = await api.recordPayment(r.order_id, f.m.value, +f.a.value, key); $('payMsg').textContent = p.invoice_no ? `Paid in full. Invoice ${p.invoice_no}.` : `Payment recorded. Balance ${money(p.due)}.`; } catch (err) { $('payMsg').textContent = err.message; } }; }
}
document.addEventListener('click', e => {
  const card = e.target.closest('#items button[data-id]'); if (card) return choose(items.find(i => i.id === card.dataset.id));
  const b = e.target.closest('button[data-q]'); if (!b) return;
  const l = cart[+b.dataset.n]; if (!l) return;
  if (b.dataset.q === 'x') cart.splice(+b.dataset.n, 1); else { l.qty += +b.dataset.q; if (l.qty < 1) cart.splice(+b.dataset.n, 1); l.qty = Math.min(l.qty, 50); }
  drawCart();
});
$('apply').onclick = async () => {
  const code = $('coupon').value.trim().toUpperCase();
  if (!code) { applied = ''; $('couponMsg').textContent = ''; return changed(); }
  if (!cart.length) return toast('Add dishes first');
  try { await rpc('preview_order', payload(code)); applied = code; changed(); } catch (e) { applied = ''; $('couponMsg').textContent = e.message; changed(); }
};
$('meta').addEventListener('input', e => { if (e.target.name === 'pct') changed(); if (e.target.name === 'type') syncType(); });
$('meta').onsubmit = e => e.preventDefault();
['search', 'cat', 'vegOnly'].forEach(id => $(id).addEventListener('input', drawMenu));
$('place').onclick = place;
$('out').onclick = signOut;
(async () => {
  me = await requireRole(['owner', 'cashier', 'waiter']);
  $('who').textContent = `${me.name} (${me.role})`;
  planBanner(me);
  if (me.role === 'waiter') $('pctBox').hidden = true;
  try {
    const [c, i, v, a, t] = await Promise.all([
      q(sb.from('menu_categories').select('id,name').eq('restaurant_id', me.id).order('sort').order('name')),
      q(sb.from('menu_items').select('id,category_id,name,price,offer_price,veg,available').eq('restaurant_id', me.id).order('name')),
      q(sb.from('menu_variants').select('id,item_id,name,price').eq('restaurant_id', me.id).order('price')),
      q(sb.from('menu_addons').select('id,item_id,name,price').eq('restaurant_id', me.id).order('name')),
      q(sb.from('restaurant_tables').select('code').eq('restaurant_id', me.id).order('code'))]);
    cats = c; items = i.map(x => ({ ...x, variants: v.filter(y => y.item_id === x.id), addons: a.filter(y => y.item_id === x.id) }));
    $('cat').innerHTML = '<option value="">All categories</option>' + cats.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
    $('table').innerHTML = '<option value="">No table</option>' + t.map(x => `<option value="${esc(x.code)}">${esc(x.code)}</option>`).join('');
    drawMenu(); syncType();
  } catch (e) { toast(e.message); }
})();
