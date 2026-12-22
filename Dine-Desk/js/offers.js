let offers = getOffers(), editing = null;
const f = $('form'), l = $('loyalty');
const save = () => { if (!store.set('dd_offers', JSON.stringify(offers))) toast('Storage is blocked. Changes will not be kept.'); draw(); };
function draw() {
  $('list').innerHTML = offers.map(o => `<tr><td>${esc(o.name)}</td><td>${esc(o.code || 'Automatic')}</td><td>${o.type === 'bogo' ? 'Buy one get one' : o.type === 'percent' ? o.value + '%' : money(o.value)}</td><td>${isLive(o) ? 'Live now' : 'Not live'}</td><td><button class="btn" data-a="edit" data-id="${o.id}">Edit</button> <button class="btn" data-a="del" data-id="${o.id}">Delete</button></td></tr>`).join('') || '<tr><td>No offers. Create one with the form.</td></tr>';
}
f.onsubmit = e => {
  e.preventDefault();
  const o = { id: editing || 'o' + Date.now() };
  [...f.elements].filter(x => x.name).forEach(x => o[x.name] = x.type === 'checkbox' ? x.checked : x.type === 'number' ? +x.value : x.value.trim());
  o.code = o.code.toUpperCase();
  if (o.type === 'percent' && o.value > 100 || o.start && o.end && o.start > o.end) return toast('Check the percentage and dates');
  offers = [...offers.filter(x => x.id !== o.id), o]; f.reset(); save(); toast('Offer saved');
};
f.onreset = () => editing = null;
$('list').onclick = e => {
  const { a, id } = e.target.dataset, o = offers.find(x => x.id === id);
  if (a === 'edit') { editing = id; [...f.elements].filter(x => x.name).forEach(x => x.type === 'checkbox' ? x.checked = o[x.name] : x.value = o[x.name]); scrollTo(0, 0); }
  if (a === 'del' && confirm(`Delete ${o.name}?`)) { offers = offers.filter(x => x !== o); save(); }
};
Object.entries(getLoyalty()).forEach(([k, v]) => l.elements[k].value = v);
l.onsubmit = e => { e.preventDefault(); store.set('dd_loyalty', JSON.stringify({ per: +l.elements.per.value, value: +l.elements.value.value })); toast('Rewards saved'); };
draw();
