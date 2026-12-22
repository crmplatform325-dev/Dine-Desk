const f = $('form'), s = getSettings(), site = getSite(), rules = getRules(), prep = store.load('dd_prep', {});
const STATIONS = ['Main course', 'Starters', 'Beverages', 'Desserts', 'Tandoor'], TYPES = { order: 'New orders', reservation: 'Reservations', cancel: 'Cancellations', ready: 'Ready to serve', request: 'Assistance', bill: 'Bill requests', feedback: 'Feedback' };
const input = (n, label, v, extra = '') => `<label>${label}<input name="${n}" value="${esc(v)}" ${extra}></label>`;
const checks = (n, map, on) => Object.entries(map).map(([k, l]) => `<label><input type="checkbox" name="${n}" value="${esc(k)}" ${on.includes(k) ? 'checked' : ''}> ${esc(l)}</label>`).join('');
f.innerHTML = `<h2>Restaurant</h2>${input('name', 'Restaurant name', site.name, 'required')}${input('phone', 'Phone with country code', site.phone, 'pattern="[0-9]{10,15}" required')}${input('address', 'Address', site.address)}<p class="note">Logo, cover image and website colours are on the <a href="website.html">Website page</a>.</p>
<h2>Tax and invoices</h2>${input('gstin', 'GSTIN (optional)', s.gstin, 'pattern="[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][1-9A-Za-z]Z[0-9A-Za-z]" maxlength="15"')}<p class="note">Currency is Indian rupees (₹). GST rates are set per menu item.</p>${input('prefix', 'Invoice prefix', s.prefix, 'pattern="[A-Za-z0-9\\-]{1,8}" required')}${input('footer', 'Invoice footer', s.footer)}
<label>Receipt paper<select name="paper">${[['80', '80mm thermal'], ['58', '58mm thermal'], ['a4', 'A4']].map(([v, l]) => `<option value="${v}" ${v === s.paper ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
<h2>Payment methods</h2><div class="row">${checks('pay', Object.fromEntries(['Cash', 'UPI', 'Debit card', 'Credit card'].map(x => [x, x])), s.pay)}</div>
<h2>Hours and reservations</h2><div class="row"><label>Open <input name="open" type="time" value="${rules.open}" required></label><label>Close <input name="close" type="time" value="${rules.close}" required></label></div><div class="row"><label>Default reservation minutes <input name="dur" type="number" min="15" value="${rules.dur}" required></label><label>Cancel cutoff (hours) <input name="cutoff" type="number" min="0" value="${rules.cutoff}" required></label></div>
<h2>Orders and kitchen</h2><label><input type="checkbox" name="auto" ${s.auto ? 'checked' : ''}> Accept QR orders automatically when the table has an open ordering session</label><div class="row">${STATIONS.map(x => `<label>${x} prep minutes <input name="prep_${x}" type="number" min="1" value="${prep[x] || 15}"></label>`).join('')}</div>
<h2>Notifications</h2><label><input type="checkbox" name="sound" ${s.sound ? 'checked' : ''}> Sound alerts</label><div class="row">${checks('on', TYPES, Object.keys(TYPES).filter(k => !s.off.includes(k)))}</div>
<h2>Account</h2><p class="note">Sign-in and password changes arrive with Supabase Auth in Phase 9.</p><button class="btn primary">Save settings</button>`;
f.onsubmit = e => {
  e.preventDefault();
  const d = new FormData(f), v = k => String(d.get(k) ?? '').trim();
  const dur = +v('dur'), cutoff = +v('cutoff');
  if (v('open') >= v('close') || !(dur > 0) || !(cutoff >= 0)) return toast('Check opening hours and reservation values');
  if (!d.getAll('pay').length) return toast('Keep at least one payment method');
  const next = { gstin: v('gstin').toUpperCase(), prefix: v('prefix').toUpperCase(), footer: v('footer'), paper: v('paper'), pay: d.getAll('pay'), auto: d.has('auto'), sound: d.has('sound'), off: Object.keys(TYPES).filter(k => !d.getAll('on').includes(k)) };
  const ok = store.set('dd_settings', JSON.stringify(next))
    && store.set('dd_site', JSON.stringify({ ...store.load('dd_site', {}), name: v('name'), phone: v('phone'), address: v('address') }))
    && store.set('dd_rules', JSON.stringify({ ...rules, open: v('open'), close: v('close'), dur, cutoff }))
    && store.set('dd_prep', JSON.stringify(Object.fromEntries(STATIONS.map(x => [x, Math.max(1, +v('prep_' + x))]))));
  toast(ok ? 'Settings saved' : 'Could not save: storage is blocked');
};
