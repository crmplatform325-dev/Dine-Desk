const LABEL = { order: 'New order', reservation: 'Reservation', cancel: 'Cancellation', ready: 'Ready to serve', request: 'Assistance', bill: 'Bill request', feedback: 'Feedback' };
let known = store.load('dd_notes', []).length;
function draw() {
  const all = store.load('dd_notes', []), t = $('type').value;
  $('unread').textContent = `${all.filter(n => !n.read).length} unread`;
  $('list').innerHTML = all.filter(n => !t || n.type === t).reverse().map(n => `<p ${n.read ? '' : 'style="font-weight:700"'}>${esc(LABEL[n.type] || n.type)}: ${esc(n.text)} <small>${new Date(n.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</small> ${n.read ? '' : `<button class="btn" data-id="${n.id}">Mark read</button>`}</p>`).join('') || '<p class="note">No notifications yet.</p>';
  const now = mins(clock());
  $('soon').innerHTML = getRes().filter(r => r.date === ist() && r.status === 'Confirmed' && mins(r.time) >= now && mins(r.time) <= now + 60).map(r => `<p>${esc(r.name)}, ${r.guests} guests at ${r.time}</p>`).join('') || '<p class="note">None in the next hour.</p>';
}
$('list').onclick = e => {
  const all = store.load('dd_notes', []), n = all.find(x => String(x.id) === e.target.dataset.id);
  if (n) { n.read = true; store.set('dd_notes', JSON.stringify(all)); draw(); }
};
$('all').onclick = () => { store.set('dd_notes', JSON.stringify(store.load('dd_notes', []).map(n => ({ ...n, read: true })))); draw(); };
$('type').onchange = draw;
window.onstorage = () => { const n = store.load('dd_notes', []).length; if (n > known && getSettings().sound) beep(); known = n; draw(); };
draw(); setInterval(draw, 60000);
