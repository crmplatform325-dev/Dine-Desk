let menu = getMenu(), editing = null;
const f = $('form'), COLS = ['name', 'cat', 'price', 'tax', 'veg', 'best', 'available', 'variants', 'addons', 'combo', 'rec', 'from', 'to', 'desc', 'allergens', 'spicy', 'special', 'offer', 'station'];
const save = () => { if (!store.set('dd_menu', JSON.stringify(menu))) toast('Browser storage is blocked. Changes will not be kept.'); draw(); };
const cats = () => { const r = store.load('dd_cats', []); return [...new Set(menu.map(m => m.cat))].sort((a, b) => r.indexOf(a) - r.indexOf(b)); };
function draw() {
  $('cats').innerHTML = cats().map((c, i) => `<button class="btn" data-up="${i}" title="Move earlier">${i ? '← ' : ''}${esc(c)}</button>`).join('');
  $('list').innerHTML = menu.map(m => `<tr><td>${esc(m.name)}</td><td>${esc(m.cat)}</td><td>${money(m.price)}</td><td>GST ${m.tax}%</td><td>${m.available ? 'Available' : 'Unavailable'}</td><td><button class="btn" data-a="edit" data-id="${m.id}">Edit</button> <button class="btn" data-a="del" data-id="${m.id}">Delete</button></td></tr>`).join('') || '<tr><td>No items yet. Add one with the form.</td></tr>';
}
let photo = '';
f.elements.photo.onchange = async e => {
  if (!e.target.files[0]) return;
  try {
    const img = await createImageBitmap(e.target.files[0]), c = document.createElement('canvas');
    c.width = 240; c.height = Math.round(240 * img.height / img.width);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    photo = c.toDataURL('image/jpeg', 0.7);
  } catch { toast('That file is not a readable image'); }
};
f.onsubmit = e => {
  e.preventDefault();
  const item = { id: editing || 'm' + Date.now() };
  COLS.forEach(k => { const el = f.elements[k]; item[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value.trim(); });
  const i = menu.findIndex(m => m.id === item.id);
  item.img = photo || menu[i]?.img || '';
  i < 0 ? menu.push(item) : menu[i] = item;
  f.reset(); save(); toast('Item saved');
};
f.onreset = () => { editing = null; photo = ''; };
$('list').onclick = e => {
  const { a, id } = e.target.dataset, m = menu.find(x => x.id === id);
  if (a === 'edit') {
    editing = id;
    COLS.forEach(k => { const el = f.elements[k]; el.type === 'checkbox' ? el.checked = m[k] : el.value = m[k] ?? ''; });
    scrollTo(0, 0);
  }
  if (a === 'del' && confirm(`Delete ${m.name}?`)) { menu = menu.filter(x => x !== m); if (editing === id) f.reset(); save(); }
};
$('export').onclick = () => {
  const cell = v => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([[COLS, ...menu.map(m => COLS.map(k => m[k]))].map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
  a.download = 'menu.csv'; a.click();
};
$('import').onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  const rows = (await file.text()).trim().split(/\r?\n/).map(line => [...line.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g)].map(x => x[1].replace(/^"|"$/g, '').replace(/""/g, '"')));
  const head = rows.shift();
  const items = rows.map((r, i) => {
    const o = Object.fromEntries(head.map((h, j) => [h, r[j] ?? '']));
    return { ...o, id: 'm' + Date.now() + i, price: Number(o.price), tax: Number(o.tax), veg: o.veg === 'true', best: o.best === 'true', available: o.available !== 'false', rec: o.rec === 'true', spicy: o.spicy === 'true', special: o.special === 'true', offer: Number(o.offer) || 0 };
  });
  if (!COLS.slice(0, 9).every(c => head.includes(c)) || items.some(m => !m.name || !(m.price >= 0) || !(m.tax >= 0))) toast('Import failed. Use the columns from Export CSV with valid prices.');
  else { menu.push(...items); save(); toast(`${items.length} items added`); }
  e.target.value = '';
};
draw();
$('cats').onclick = e => {
  const i = +e.target.dataset.up, c = cats();
  if (!i) return;
  [c[i - 1], c[i]] = [c[i], c[i - 1]];
  store.set('dd_cats', JSON.stringify(c)); draw();
};
