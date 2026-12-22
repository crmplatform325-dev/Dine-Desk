// Navigation: later-phase modules are labelled, not faked
const NAV = [['Dashboard', 'layout-dashboard'], ['POS billing', 'receipt'], ['Menu', 'book-open'], ['Tables', 'grid-2x2'], ['Reservations', 'calendar'], ['Orders', 'clipboard-list'], ['Kitchen', 'chef-hat'], ['Website', 'globe'], ['Customers', 'users'], ['Offers', 'percent'], ['Feedback', 'star'], ['Reports', 'bar-chart-3'], ['Notifications', 'bell'], ['Settings', 'settings']];
$('nav').innerHTML = NAV.map(([n, i, p]) => `<button class="${n === 'Dashboard' ? 'on' : ''}" data-phase="${p || ''}" title="${n}"><i data-lucide="${i}"></i><span>${n}</span>${p ? `<small>Phase ${p}</small>` : ''}</button>`).join('');
$('nav').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  const page = { 'POS billing': 'pos.html', Menu: 'menu.html', Tables: 'tables.html', Reservations: 'reservations.html', Orders: 'orders.html', Kitchen: 'kitchen.html', Customers: 'customers.html', Offers: 'offers.html', Feedback: 'feedback.html', Website: 'website.html', Reports: 'reports.html', Notifications: 'notifications.html', Settings: 'settings.html' }[b.title];
  if (page) location.href = page;
  else if (b.dataset.phase) toast(`${b.title} arrives in Phase ${b.dataset.phase}`);
  else scrollTo(0, 0);
  document.body.classList.remove('open');
};
$('menuBtn').onclick = () => {
  if (innerWidth <= 800) document.body.classList.toggle('open');
  else store.set('mini', document.body.classList.toggle('mini') ? '1' : '');
  setTimeout(render, 50);
};
$('shade').onclick = () => document.body.classList.remove('open');

function setTheme(t) { document.documentElement.dataset.theme = t; store.set('theme', t); }
$('theme').onclick = () => { setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); render(); };

function range() {
  const today = dayKey(), monthStart = today.slice(0, 8) + '01';
  const prev = new Date(monthStart + 'T00:00:00Z'); prev.setUTCDate(0);
  const lastEnd = prev.toISOString().slice(0, 10);
  return {
    today: [today, today], yesterday: [dayKey(-1), dayKey(-1)], week: [dayKey(-6), today],
    month: [monthStart, today], last: [lastEnd.slice(0, 8) + '01', lastEnd],
    custom: [$('from').value, $('to').value]
  }[$('range').value];
}
const inRange = () => { const [a, b] = range(); return DB.orders.filter(o => o.date >= a && o.date <= b); };
const group = (list, key, val = () => 1) => list.reduce((m, x) => (m[key(x)] = (m[key(x)] || 0) + val(x), m), {});

const charts = {};
function draw(id, title, type, data) {
  if (!$(id)) $('charts').insertAdjacentHTML('beforeend', `<div class="card"><h2>${title}</h2><div class="chart"><canvas id="${id}" aria-label="${title}" role="img"></canvas><p class="note" hidden></p></div></div>`);
  const note = $(id).nextElementSibling, empty = !Object.keys(data).length;
  note.hidden = !empty && !!window.Chart;
  note.textContent = window.Chart ? 'No orders in this range. Choose another date filter.' : 'Charts could not load. Check your connection.';
  if (!window.Chart) return;
  charts[id]?.destroy();
  const css = getComputedStyle(document.documentElement);
  Chart.defaults.color = css.getPropertyValue('--mute');
  Chart.defaults.borderColor = css.getPropertyValue('--line');
  const round = type === 'doughnut';
  charts[id] = new Chart($(id), {
    type,
    data: { labels: Object.keys(data), datasets: [{ label: title, data: Object.values(data), backgroundColor: round ? ['#047857', '#2563eb', '#d97706', '#64748b', '#dc2626'] : '#059669', borderColor: round ? css.getPropertyValue('--card') : '#059669' }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: round, position: 'right' } } }
  });
}

function renderStats(list) {
  const valid = list.filter(o => o.status !== 'Cancelled'), done = list.filter(o => o.status === 'Completed');
  const todays = DB.orders.filter(o => o.date === dayKey() && o.status !== 'Cancelled');
  const rated = done.filter(o => o.rating);
  const avg = a => a.reduce((t, o) => t + o.total, 0) / (a.length || 1);
  const open = DB.orders.filter(o => ['Pending', 'Preparing'].includes(o.status));
  $('stats').innerHTML = [
    ["Today's sales", inr(todays.reduce((t, o) => t + o.total, 0))], ["Today's orders", todays.length],
    ['Average order value', inr(avg(valid))], ['Completed orders', done.length],
    ['Active orders', open.length], ['Pending orders', open.filter(o => o.status === 'Pending').length],
    ['Available tables', DB.tables.Available], ['Occupied tables', DB.tables.Occupied], ['Reserved tables', DB.tables.Reserved],
    ['Upcoming reservations', DB.bookings.filter(b => b.status !== 'Cancelled').length],
    ['Named customers', new Set(valid.map(o => o.customer).filter(n => n !== 'Guest')).size],
    ['Average rating', rated.length ? (rated.reduce((t, o) => t + o.rating, 0) / rated.length).toFixed(1) + ' / 5' : 'None yet']
  ].map(([l, v]) => `<div><span>${l}</span><b>${v}</b></div>`).join('');
}

function renderCharts(list) {
  const valid = list.filter(o => o.status !== 'Cancelled');
  const byDate = [...valid].sort((a, b) => a.date.localeCompare(b.date));
  draw('daily', 'Daily sales (₹)', 'line', group(byDate, o => o.date.slice(5), o => o.total));
  draw('monthly', 'Monthly sales, recent months (₹)', 'bar', group(DB.orders.filter(o => o.status !== 'Cancelled'), o => o.date.slice(0, 7), o => o.total));
  draw('volume', 'Order volume', 'bar', group(byDate, o => o.date.slice(5)));
  const qty = group(valid.flatMap(o => o.items), x => x.name, x => x.qty);
  draw('best', 'Best-selling items', 'bar', Object.fromEntries(Object.entries(qty).sort((a, b) => b[1] - a[1]).slice(0, 5)));
  draw('peak', 'Orders by hour', 'bar', group([...valid].sort((a, b) => a.hour - b.hour), o => o.hour + ':00'));
  draw('pay', 'Payment methods', 'doughnut', group(valid, o => o.pay));
  draw('type', 'Order types', 'doughnut', group(valid, o => o.type));
}

function renderOrders() {
  const q = $('search').value.trim().toLowerCase(), st = $('status').value;
  const rows = inRange().filter(o => (!st || o.status === st) && `#${o.no} ${o.customer}`.toLowerCase().includes(q)).reverse().slice(0, 10);
  $('orders').innerHTML = rows.map(o => `<tr><td>#${o.no}</td><td>${o.date}</td><td>${esc(o.customer)}</td><td>${o.type}</td><td>${o.pay}</td><td><span class="tag ${o.status}">${o.status}</span></td><td>${inr(o.total)}</td></tr>`).join('') || '<tr><td colspan="7">No matching orders. Change the search, status or date range.</td></tr>';
}

function renderBookings() {
  $('bookings').innerHTML = DB.bookings.map((b, i) => `<tr><td>${esc(b.name)}</td><td>${b.date}, ${b.time}</td><td>${b.guests} guests</td><td><span class="tag ${b.status}">${b.status}</span></td><td>${b.status === 'Pending' ? `<button class="btn" data-i="${i}" data-to="Confirmed">Confirm</button> ` : ''}${b.status !== 'Cancelled' ? `<button class="btn" data-i="${i}" data-to="Cancelled">Cancel</button>` : ''}</td></tr>`).join('');
  $('count').textContent = store.load('dd_notes', []).filter(n => !n.read).length || '';
}
$('bookings').onclick = e => {
  const { i, to } = e.target.dataset;
  if (!to) return;
  const b = DB.bookings[i], verb = to === 'Confirmed' ? 'Confirm' : 'Cancel';
  $('dlgText').textContent = `${verb} ${b.name}'s reservation at ${b.time}?`;
  $('dlgYes').textContent = `${verb} reservation`;
  $('dlg').returnValue = '';
  $('dlg').onclose = () => {
    if ($('dlg').returnValue !== 'yes') return;
    const all = getRes(), r = all.find(x => x.code === b.code);
    if (to === 'Confirmed' && (!r.table || clashes(r, all))) r.table = freeTable(r, all);
    if (to === 'Confirmed' && !r.table) return toast('No free table. Open Reservations.');
    b.status = r.status = to;
    write('dd_res', all);
    render();
    toast(`Reservation ${to.toLowerCase()}`);
  };
  $('dlg').showModal();
};
$('bell').onclick = () => location.href = 'notifications.html';

function render() {
  const list = inRange();
  renderStats(list); renderCharts(list); renderOrders(); renderBookings(); icons();
}
$('range').onchange = () => {
  const custom = $('range').value === 'custom';
  $('custom').hidden = !custom;
  if (custom) { $('from').value ||= dayKey(-13); $('to').value ||= dayKey(); }
  render();
};
$('apply').onclick = () => {
  const [a, b] = range();
  if (!a || !b || a > b) return toast('Choose a start date on or before the end date');
  render();
};
$('search').oninput = $('status').onchange = renderOrders;

setTheme(store.get('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
if (store.get('mini')) document.body.classList.add('mini');
$('stats').innerHTML = '<div class="skel"></div>'.repeat(6);
icons();
setTimeout(render, 300);
document.querySelector('header .grow b').textContent = shopName();
let seen = store.load('dd_notes', []).length;
window.addEventListener('storage', e => {
  if (e.key !== 'dd_notes') return;
  const all = store.load('dd_notes', []);
  $('count').textContent = all.filter(n => !n.read).length || '';
  if (all.length > seen) { toast(all[all.length - 1].text); if (getSettings().sound) beep(); }
  seen = all.length;
});
