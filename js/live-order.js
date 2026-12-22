const P = new URLSearchParams(location.search), slug = P.get('r') || '', key = P.get('s') || '';
let menu, cart = [], table = (P.get('table') || '').toUpperCase(), tableNames = [];
const shared = !!key && !table, device = (() => { try { let d = localStorage.getItem('dd_dev'); if (!d) { d = crypto.randomUUID().replace(/-/g, ''); localStorage.setItem('dd_dev', d); } return d; } catch { return Math.random().toString(16).slice(2) + Date.now().toString(16) + Math.random().toString(16).slice(2); } })();
const token = shared ? `${key}:${device}` : key, can = () => !!(table && token);
const price = i => i.offer_price > 0 && +i.offer_price < +i.price ? +i.offer_price : +i.price;
function gate() {
  $('where').innerHTML = shared ? `<label>Your table <select id="tbl"><option value="">Choose your table to order</option>${tableNames.map(c => `<option ${c === table ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>` : can() ? `Table ${esc(table)}` : 'Browsing only. Scan the QR code on your table to order.';
  $('help').innerHTML = can() ? ['waiter:Call waiter', 'water:Water', 'bill:Request bill'].map(x => `<button class="btn" data-r="${x.split(':')[0]}">${x.split(':')[1]}</button>`).join('') : '';
  $('place').hidden = !can();
  if (menu) drawMenu();
  track();
}
$('where').onchange = e => { table = e.target.value; gate(); };
const run = async fn => { try { await fn(); } catch (e) { toast(e.message); } };
function drawMenu() {
  $('menu').innerHTML = menu.categories.map(c => {
    const items = menu.items.filter(i => i.category_id === c.id);
    return items.length ? `<h2>${esc(c.name)}</h2>${items.map(i => `<article class="card dish">${i.image_url ? `<img src="${esc(i.image_url)}" alt="" loading="lazy" decoding="async">` : ''}<div><b>${i.veg ? '🟢' : '🔴'} ${esc(i.name)}</b> ${i.spicy ? '🌶️' : ''}<br><small>${[i.bestseller && 'Bestseller', i.recommended && 'Recommended', i.special && 'Today’s special'].filter(Boolean).join(', ')}</small><p>${esc(i.description || '')}${i.combo ? ` Includes ${esc(i.combo)}.` : ''}</p>${i.allergens ? `<small>Allergens: ${esc(i.allergens)}</small><br>` : ''}${price(i) < +i.price ? `<s>${money(i.price)}</s> ` : ''}<b>${money(price(i))}</b></div><button class="btn" data-id="${i.id}" ${can() ? '' : 'disabled'}>Add</button></article>`).join('')}` : '';
  }).join('');
}
function drawCart() {
  $('cart').innerHTML = cart.map((l, n) => `<div class="line"><span>${l.qty} × ${esc(l.name)}</span><span>${money(l.price * l.qty)} <button class="btn" data-n="${n}">Remove one</button></span></div>`).join('') + (cart.length ? `<p>About ${money(cart.reduce((s, l) => s + l.price * l.qty, 0))} before GST. The bill is confirmed by the restaurant.</p>` : '<p class="note">Add dishes from the menu.</p>');
}
function add(i, v, ids, label, unit) {
  const key = i.id + (v?.id || '') + ids.join();
  const l = cart.find(x => x.key === key);
  l ? l.qty++ : cart.push({ key, id: i.id, variantId: v?.id, addonIds: ids, qty: 1, name: label, price: unit });
  drawCart();
}
$('menu').onclick = e => {
  const i = menu.items.find(x => x.id === e.target.dataset.id);
  if (!i) return;
  if (!i.variants.length && !i.addons.length) return add(i, null, [], i.name, price(i));
  $('dlg').innerHTML = `<form method="dialog"><h2>${esc(i.name)}</h2>${i.variants.map((v, n) => `<p><label><input type="radio" name="v" value="${n}" ${n ? '' : 'checked'}> ${esc(v.name)} ${money(v.price)}</label></p>`).join('')}${i.addons.map((a, n) => `<p><label><input type="checkbox" name="a" value="${n}"> ${esc(a.name)} +${money(a.price)}</label></p>`).join('')}<button class="btn" value="no">Go back</button> <button class="btn primary" value="add">Add</button></form>`;
  $('dlg').returnValue = '';
  $('dlg').onclose = () => {
    if ($('dlg').returnValue !== 'add') return;
    const v = i.variants[$('dlg').querySelector('[name=v]:checked')?.value], ex = [...$('dlg').querySelectorAll('[name=a]:checked')].map(x => i.addons[x.value]);
    add(i, v, ex.map(x => x.id), [i.name, v?.name, ...ex.map(x => x.name)].filter(Boolean).join(', '), +(v?.price ?? price(i)) + ex.reduce((s, x) => s + +x.price, 0));
  };
  $('dlg').showModal();
};
$('cart').onclick = e => { const n = e.target.dataset.n; if (n === undefined) return; if (--cart[n].qty < 1) cart.splice(n, 1); drawCart(); };
$('place').onclick = () => run(async () => {
  if (!cart.length) return toast('Add a dish first');
  const r = await api.guestOrder(slug, table, token, cart, $('note').value);
  cart = []; $('note').value = ''; drawCart(); toast(`Order ${r.order_no} sent`); track();
});
$('help').onclick = e => { const t = e.target.dataset.r; if (t) run(async () => { await api.guestRequest(slug, table, token, t); toast('Staff have been told'); }); };
async function track() {
  if (!can()) return;
  const list = await rpc('session_orders', { p_slug: slug, p_table: table, p_token: token }).catch(() => []);
  $('track').innerHTML = list.map(o => `<p>${esc(o.order_no)}: ${o.paid ? 'Paid' : esc(o.status)} ${o.paid && !o.reviewed ? `<button class="btn" data-fb="${o.id}">Give feedback</button>` : ''}</p>`).join('') || '<p class="note">No orders yet.</p>';
}
$('track').onclick = e => {
  const id = e.target.dataset.fb;
  if (!id) return;
  $('dlg').innerHTML = `<form method="dialog"><h2>Your feedback</h2>${['overall', 'food', 'service', 'ambience'].map(k => `<p><label>${k} <select name="${k}">${[5, 4, 3, 2, 1].map(n => `<option>${n}</option>`).join('')}</select></label></p>`).join('')}<textarea name="comment" maxlength="500" placeholder="Comments"></textarea><button class="btn" value="no">Go back</button> <button class="btn primary" value="send">Send</button></form>`;
  $('dlg').returnValue = '';
  $('dlg').onclose = () => { if ($('dlg').returnValue === 'send') run(async () => { const f = Object.fromEntries(new FormData($('dlg').querySelector('form'))); await api.feedback(id, { ...f, overall: +f.overall, food: +f.food, service: +f.service, ambience: +f.ambience }); toast('Thank you'); track(); }); };
  $('dlg').showModal();
};
run(async () => {
  const tablesReq = shared ? rpc('public_tables', { p_slug: slug }).catch(() => []) : null; // loads alongside the menu
  menu = await api.menu(slug);
  if (!menu) return $('where').textContent = 'Restaurant not found.';
  document.title = menu.restaurant.name;
  brandHeader(menu.restaurant.name, menu.restaurant.logo_url);
  if (shared) tableNames = await tablesReq;
  drawMenu(); drawCart(); gate(); setInterval(track, 10000);
});
