const menu = getMenu();
let cart = [], pays = [], editNo = null, oid = null;
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const FIELDS = ['type', 'table', 'customer', 'phone', 'address', 'note', 'disc', 'dtype', 'coupon', 'taxkind', 'consent', 'redeem'];
const sum = a => r2(a.reduce((t, x) => t + x.amount, 0));

function calc() {
  const sub = r2(cart.reduce((t, l) => t + l.price * l.qty, 0)), d = Math.max(0, +$('disc').value || 0);
  const phone = $('phone').value.trim(), cust = getCustomers()[phone];
  const offer = bestOffer(cart, $('coupon').value, phone, editNo), worth = getLoyalty().value;
  const before = ($('dtype').value === 'pct' ? sub * d / 100 : d) + (offer?.off || 0) + sub * (cust?.discount || 0) / 100;
  const redeemed = cust && worth ? Math.max(0, Math.floor(Math.min(+$('redeem').value || 0, points(phone, editNo), Math.max(0, sub - before) / worth))) : 0;
  const discount = r2(Math.min(sub, before + redeemed * worth));
  const incl = $('incl').checked, factor = sub ? (sub - discount) / sub : 0;
  const tax = r2(cart.reduce((t, l) => t + l.price * l.qty * factor * l.tax / (incl ? 100 + l.tax : 100), 0));
  const raw = r2(sub - discount + (incl ? 0 : tax)), total = Math.round(raw);
  return { offerId: offer?.id, offerName: offer?.name, redeemed, igst: $('taxkind').value === 'igst', sub, discount, tax, incl, round: r2(total - raw), total };
}
const totalRows = t => [['Subtotal', t.sub], ['Discount', -t.discount], ...(t.igst ? [['IGST', t.tax]] : [['CGST', r2(t.tax / 2)], ['SGST', r2(t.tax - r2(t.tax / 2))]]).map(([k, v]) => [t.incl ? k + ' (included)' : k, v]), ['Round-off', t.round], ['Grand total', t.total]].map(([k, v]) => `<div class="line"><span>${k}</span><b>${money(v)}</b></div>`).join('');

function drawItems() {
  const q = $('q').value.toLowerCase(), c = $('cat').value, d = $('diet').value;
  const rank = store.load('dd_cats', []);
  $('items').innerHTML = menu.filter(m => m.name.toLowerCase().includes(q) && (!c || m.cat === c) && (!d || m.veg === (d === 'veg'))).sort((a, b) => rank.indexOf(a.cat) - rank.indexOf(b.cat)).map(m => `<button class="card" data-id="${m.id}" ${onNow(m) ? '' : 'disabled'}>${m.img ? `<img src="${esc(m.img)}" alt="">` : ''}<b>${esc(m.name)}</b><span>${money(sellPrice(m))}</span><small>${m.veg ? '🟢 Veg' : '🔴 Non-veg'}${m.rec ? ', recommended' : ''}${m.combo ? ', combo' : ''}${onNow(m) ? '' : ' (unavailable now)'}</small></button>`).join('') || '<p>No items match.</p>';
}
function drawCart() {
  if (sum(pays) > calc().total) { pays = []; toast('Total changed. Add the payments again.'); }
  $('cart').innerHTML = cart.map((l, i) => `<div class="line"><span>${esc(l.name)}<br><small>${money(l.price)}</small></span><span class="row"><button class="btn" data-i="${i}" data-d="-1">−</button>${l.qty}<button class="btn" data-i="${i}" data-d="1">+</button><button class="btn" data-i="${i}" data-d="0">Remove</button></span></div>`).join('') || '<p class="note">Tap a food item to start an order.</p>';
  const t = calc(), ph = $('phone').value.trim();
  $('totals').innerHTML = totalRows(t) + `<p class="note">${t.offerName ? `Offer applied: ${esc(t.offerName)}. ` : ''}${getCustomers()[ph] ? `${points(ph, editNo)} points available, ${t.redeemed} redeemed.` : ''}</p>`;
  $('pays').textContent = pays.map(p => `${p.method} ${money(p.amount)}`).join(', ');
}
function addLine(name, price, tax) {
  const l = cart.find(x => x.name === name && x.price === price);
  l ? l.qty++ : cart.push({ name, price, tax, qty: 1 });
  drawCart();
}
$('items').onclick = e => {
  const m = menu.find(x => x.id === e.target.closest('button')?.dataset.id);
  if (!m) return;
  const v = opts(m.variants), a = opts(m.addons);
  const title = m.combo ? `${m.name} [${m.combo}]` : m.name;
  if (!v.length && !a.length) return addLine(title, sellPrice(m), m.tax);
  $('dlg').innerHTML = `<form method="dialog"><h2>${esc(m.name)}</h2>${v.map((x, i) => `<p><label><input type="radio" name="v" value="${i}" ${i ? '' : 'checked'}> ${esc(x.name)} ${money(x.price)}</label></p>`).join('')}${a.map((x, i) => `<p><label><input type="checkbox" name="a" value="${i}"> ${esc(x.name)} +${money(x.price)}</label></p>`).join('')}<button class="btn" value="no">Go back</button> <button class="btn primary" value="add">Add item</button></form>`;
  $('dlg').returnValue = '';
  $('dlg').onclose = () => {
    if ($('dlg').returnValue !== 'add') return;
    const pickV = v[$('dlg').querySelector('[name=v]:checked')?.value], extra = [...$('dlg').querySelectorAll('[name=a]:checked')].map(x => a[x.value]);
    const label = [pickV?.name, ...extra.map(x => x.name)].filter(Boolean).join(', ');
    addLine(label ? `${title} (${label})` : title, r2((pickV?.price ?? sellPrice(m)) + extra.reduce((t, x) => t + x.price, 0)), m.tax);
  };
  $('dlg').showModal();
};
$('cart').onclick = e => {
  const { i, d } = e.target.dataset;
  if (d === undefined) return;
  cart[i].qty += +d;
  if (d === '0' || cart[i].qty < 1) cart.splice(i, 1);
  drawCart();
};
$('addPay').onclick = () => {
  const amount = r2(+$('paid').value || calc().total - sum(pays));
  if (amount <= 0 || r2(sum(pays) + amount) > calc().total) return toast('Enter an amount no higher than the balance');
  pays.push({ method: $('method').value, amount });
  $('paid').value = ''; drawCart();
};
const snapshot = () => ({ cart, pays, editNo, oid, incl: $('incl').checked, ...Object.fromEntries(FIELDS.map(k => [k, $(k).value])) });
function clearOrder() {
  cart = []; pays = []; editNo = null; oid = null;
  ['table', 'customer', 'phone', 'address', 'note', 'disc', 'coupon', 'consent', 'redeem'].forEach(k => $(k).value = '');
  drawCart();
}
function printSlip(html) {
  $('print').innerHTML = html;
  window.print();
}
const slip = b => `<h3>${esc(shopName())}</h3><p>${esc(getSettings().gstin ? 'GSTIN ' + getSettings().gstin : '')}<br>${b.no}<br>${new Date(b.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}<br>${esc(b.type)} ${esc(b.table)} ${esc(b.customer)}<br>${esc(b.address)}</p>${b.cart.map(l => `<div class="line"><span>${l.qty} × ${esc(l.name)}</span><span>${money(l.price * l.qty)}</span></div>`).join('')}<hr>${totalRows(b.t)}<p>Paid ${money(sum(b.pays))}. Balance ${money(r2(b.t.total - sum(b.pays)))}</p><p>${esc(getSettings().footer)}</p>`;

$('hold').onclick = () => {
  if (!cart.length) return toast('Add an item first');
  if (!store.set('dd_held', JSON.stringify([...store.load('dd_held', []), { ...snapshot(), at: Date.now() }]))) return toast('Could not hold: storage is blocked');
  clearOrder(); toast('Order held');
};
const toKitchen = () => sendToKitchen(cart, { ref: oid ||= newId(), table: $('table').value.trim().toUpperCase(), type: $('type').value, note: $('note').value });
$('kot').onclick = () => {
  if (!cart.length) return toast('Add an item first');
  const made = toKitchen();
  if (!made.length) return toast('Nothing new to send to the kitchen');
  const html = made.map(t => `<h3>Kitchen ticket: ${esc(t.station)}</h3><p>${esc(t.type)} ${esc(t.table)}</p>${t.items.map(i => `<p>${i.qty} × ${esc(i.name)}</p>`).join('')}<p>${esc(t.note)}</p>`).join('<hr>');
  $('hold').onclick();
  printSlip(html);
};
$('bill').onclick = () => {
  const t = calc();
  if (!cart.length) return toast('Add an item first');
  if (sum(pays) > t.total) return toast('Payments exceed the total. Add them again.');
  const bills = store.load('dd_bills', []);
  toKitchen();
  const i = bills.findIndex(x => x.no === editNo), old = bills[i];
  if (old && (old.pays.length || old.cancelled)) return toast(`${old.no} was paid or cancelled after you opened it`);
  const b = { ...snapshot(), t, at: old?.at ?? Date.now(), no: old?.no ?? getSettings().prefix + String(bills.length + 1).padStart(5, '0') };
  if (!store.set('dd_bills', JSON.stringify(old ? bills.map((x, j) => j === i ? b : x) : [...bills, b]))) return toast('Could not save: storage is blocked');
  if (b.consent && /^\d{10}$/.test(b.phone)) { const all = getCustomers(); all[b.phone] = { ...all[b.phone], name: b.customer || all[b.phone]?.name, consentAt: all[b.phone]?.consentAt || Date.now() }; store.set('dd_cust', JSON.stringify(all)); }
  clearOrder(); showBills(); toast(`${b.no} saved`);
};
$('cat').innerHTML = '<option value="">All categories</option>' + [...new Set(menu.map(m => m.cat))].sort((a, b) => store.load('dd_cats', []).indexOf(a) - store.load('dd_cats', []).indexOf(b)).map(c => `<option>${esc(c)}</option>`).join('');
$('q').oninput = $('cat').onchange = $('diet').onchange = drawItems;
$('phone').oninput = $('redeem').oninput = $('disc').oninput = $('coupon').oninput = $('taxkind').onchange = $('dtype').onchange = $('incl').onchange = drawCart;
drawItems(); drawCart();
[...$('method').options].forEach(o => { if (!getSettings().pay.includes(o.value)) o.remove(); });
$('paper').value = getSettings().paper;
