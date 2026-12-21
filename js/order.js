// Customer menu (demo: same-browser storage, no server validation)
const params = new URLSearchParams(location.search), code = (params.get('table') || '').toUpperCase();
const table = getFloor().tables.find(t => t.code === code && !t.off);
let cart = [];
const valid = () => { const s = getFloor().tables.find(t => t.code === code)?.session; return !!s && s.key === params.get('s') && s.until > Date.now(); };
const { open, close } = getRules(), site = getSite();
document.querySelector('.cover h1').textContent = document.title = site.name;
document.querySelector('.cover').style.background = site.cover ? `linear-gradient(#0009,#0009), url('${site.cover}') center/cover` : site.colour;
if (site.logo) document.querySelector('.logo').innerHTML = `<img src="${esc(site.logo)}" alt="" width="56" height="56">`;
else document.querySelector('.logo').textContent = site.name.slice(0, 2).toUpperCase();
$('info').textContent = `Open ${open} to ${close}. Contact: +${site.phone}`;
$('where').textContent = table ? `Table ${code}. ${valid() ? 'You can order now.' : 'Staff will confirm your order before it goes to the kitchen.'}` : 'Browsing only. Scan the QR code on your table to order.';
$('offers').innerHTML = getOffers().filter(isLive).map(o => `<p class="card">${esc(o.name)}${o.min ? ` on orders of ₹${+o.min} or more` : ''}${o.code ? `. Code ${esc(o.code)}, tell staff when billing` : ''}</p>`).join('');
$('help').hidden = $('place').hidden = !table;

function drawMenu() {
  const q = $('q').value.toLowerCase(), menu = getMenu().filter(m => `${m.name} ${m.desc || ''}`.toLowerCase().includes(q) && (!$('veg').checked || m.veg));
  const card = m => `<article class="card dish">${m.img ? `<img src="${esc(m.img)}" alt="">` : ''}<div><b>${m.veg ? '🟢' : '🔴'} ${esc(m.name)}</b> ${m.spicy ? '🌶️' : ''}<br><small>${[m.best && 'Bestseller', m.rec && 'Recommended'].filter(Boolean).join(', ')}</small><p>${esc(m.desc || '')}${m.combo ? ` Includes ${esc(m.combo)}.` : ''}</p>${m.allergens ? `<small>Allergens: ${esc(m.allergens)}</small><br>` : ''}${sellPrice(m) < m.price ? `<s>${money(m.price)}</s> ` : ''}<b>${money(sellPrice(m))}</b></div><button class="btn" data-id="${m.id}" ${onNow(m) && table ? '' : 'disabled'}>${onNow(m) ? 'Add' : 'Unavailable'}</button></article>`;
  const order = store.load('dd_cats', []);
  const cats = [...new Set(menu.map(m => m.cat))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const groups = [["Today's specials", menu.filter(m => m.special)], ...cats.map(c => [c, menu.filter(m => m.cat === c)])].filter(g => g[1].length);
  $('cats').innerHTML = groups.map(([c], i) => `<a class="btn" href="#c${i}">${esc(c)}</a>`).join('');
  $('menu').innerHTML = groups.map(([c, items], i) => `<h2 id="c${i}">${esc(c)}</h2>${items.map(card).join('')}`).join('') || '<p>No dishes match your search.</p>';
}
function drawCart() {
  const total = cart.reduce((n, l) => n + l.price * l.qty, 0);
  $('cart').innerHTML = cart.map((l, i) => `<div class="line"><span>${l.qty} × ${esc(l.name)}</span><span>${money(l.price * l.qty)} <button class="btn" data-i="${i}">Remove one</button></span></div>`).join('') + (cart.length ? `<p><b>${money(total)}</b> before GST</p>` : '<p class="note">Add dishes from the menu.</p>');
}
function add(name, price, tax) {
  const l = cart.find(x => x.name === name && x.price === price);
  l ? l.qty++ : cart.push({ name, price, tax, qty: 1 });
  drawCart(); toast('Added to your order');
}
$('menu').onclick = e => {
  const m = getMenu().find(x => x.id === e.target.dataset.id);
  if (!m) return;
  const v = opts(m.variants), a = opts(m.addons), title = m.combo ? `${m.name} [${m.combo}]` : m.name;
  if (!v.length && !a.length) return add(title, sellPrice(m), m.tax);
  $('dlg').innerHTML = `<form method="dialog"><h2>${esc(m.name)}</h2>${v.map((x, i) => `<p><label><input type="radio" name="v" value="${i}" ${i ? '' : 'checked'}> ${esc(x.name)} ${money(x.price)}</label></p>`).join('')}${a.map((x, i) => `<p><label><input type="checkbox" name="a" value="${i}"> ${esc(x.name)} +${money(x.price)}</label></p>`).join('')}<button class="btn" value="no">Go back</button> <button class="btn primary" value="add">Add</button></form>`;
  $('dlg').returnValue = '';
  $('dlg').onclose = () => {
    if ($('dlg').returnValue !== 'add') return;
    const pick = v[$('dlg').querySelector('[name=v]:checked')?.value], extra = [...$('dlg').querySelectorAll('[name=a]:checked')].map(x => a[x.value]);
    const label = [pick?.name, ...extra.map(x => x.name)].filter(Boolean).join(', ');
    add(label ? `${title} (${label})` : title, extra.reduce((n, x) => n + x.price, pick?.price ?? sellPrice(m)), m.tax);
  };
  $('dlg').showModal();
};
$('cart').onclick = e => {
  const i = e.target.dataset.i;
  if (i === undefined) return;
  if (--cart[i].qty < 1) cart.splice(i, 1);
  drawCart();
};
$('place').onclick = () => {
  if (!cart.length) return toast('Add a dish first');
  const id = 'Q' + Date.now().toString(36).toUpperCase();
  const order = { id, table: code, items: cart.map(l => ({ ...l, qr: id })), note: $('note').value.trim(), verified: valid(), status: 'Waiting for staff', at: Date.now() };
  if (!write('dd_qr', [...read('dd_qr', []), order])) return toast('Could not place the order. Please call a waiter.');
  write('dd_mine', [...read('dd_mine', []), id]);
  notify('order', `New order ${id} from table ${code}`);
  if (getSettings().auto && order.verified) { const all = read('dd_qr', []), q = all.find(x => x.id === id); if (acceptOrder(q)) { q.status = 'Accepted'; write('dd_qr', all); } }
  cart = []; $('note').value = ''; drawCart(); drawTrack(); toast('Order sent');
};
$('help').onclick = e => {
  const type = e.target.dataset.r;
  if (!type) return;
  const all = read('dd_req', []);
  if (all.some(r => r.table === code && r.type === type && Date.now() - r.at < 60000)) return toast('Already requested. Staff have it.');
  write('dd_req', [...all, { table: code, type, at: Date.now() }]); notify(type === 'Bill' ? 'bill' : 'request', `${type} requested at table ${code}`); toast(`${type} requested`);
};
function drawTrack() {
  const mine = read('dd_mine', []), bills = read('dd_bills', []), given = read('dd_feedback', []);
  $('track').innerHTML = read('dd_qr', []).filter(o => mine.includes(o.id) && o.table === code).reverse().map(o => {
    const paid = bills.some(b => !b.cancelled && b.cart.some(l => l.qr === o.id) && b.pays.reduce((n, p) => n + p.amount, 0) >= b.t.total - 0.001);
    const mine2 = tickets().filter(t => t.status !== 'Cancelled' && t.items.some(i => i.qr === o.id));
    const live = mine2.length ? progress(mine2) : tickets().some(t => t.items.some(i => i.qr === o.id)) ? 'Cancelled' : o.status;
    return `<p>${o.id}: ${paid ? 'Completed' : live} ${paid && !given.some(f => f.order === o.id) ? `<button class="btn" data-fb="${o.id}">Give feedback</button>` : ''} ${esc(given.find(f => f.order === o.id)?.reply || '')}</p>`;
  }).join('') || '<p class="note">No orders yet.</p>';
}
$('track').onclick = e => {
  const id = e.target.dataset.fb;
  if (!id) return;
  $('dlg').innerHTML = `<form method="dialog"><h2>Your feedback</h2>${['Overall', 'Food', 'Service', 'Ambience'].map(k => `<p><label>${k} <select name="${k}">${[5, 4, 3, 2, 1].map(n => `<option>${n}</option>`).join('')}</select></label></p>`).join('')}<textarea name="text" maxlength="500" placeholder="Comments"></textarea><button class="btn" value="no">Go back</button> <button class="btn primary" value="send">Send feedback</button></form>`;
  $('dlg').returnValue = '';
  $('dlg').onclose = () => {
    if ($('dlg').returnValue !== 'send') return;
    write('dd_feedback', [...read('dd_feedback', []), { order: id, ...Object.fromEntries(new FormData($('dlg').querySelector('form'))), at: Date.now() }]);
    notify('feedback', `New feedback for order ${id}`); drawTrack(); toast('Thank you for your feedback');
  };
  $('dlg').showModal();
};
$('q').oninput = $('veg').onchange = drawMenu;
window.onstorage = () => { drawMenu(); drawTrack(); };
drawMenu(); drawCart(); drawTrack();
