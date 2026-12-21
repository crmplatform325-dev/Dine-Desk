let list = getRes(), day = '';
const f = $('add'), rf = $('rules');
const save = () => { if (!write('dd_res', list)) toast('Storage is blocked. Changes will not be kept.'); draw(); };
const NEXT = { Pending: ['Confirmed', 'Cancelled'], Confirmed: ['Arrived', 'No-show', 'Cancelled'], Arrived: ['Completed'], Waiting: ['Confirmed', 'Arrived', 'Cancelled'] };
const LABEL = { Confirmed: 'Confirm', Cancelled: 'Cancel', Arrived: 'Arrived', 'No-show': 'No-show', Completed: 'Complete' };
function draw() {
  const m = $('month').value, [y, mo] = m.split('-').map(Number);
  $('cal').innerHTML = Array.from({ length: new Date(y, mo, 0).getDate() }, (_, i) => { const d = `${m}-${String(i + 1).padStart(2, '0')}`, n = list.filter(r => r.date === d && ACTIVE.includes(r.status)).length; return `<button class="btn ${d === day ? 'primary' : ''}" data-d="${d}">${i + 1}${n ? ` (${n})` : ''}</button>`; }).join('');
  $('list').innerHTML = list.filter(r => !day || r.date === day).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).map(r => `<tr><td>${esc(r.name)}<br><small>${esc(r.phone)} ${esc(r.notes || '')}</small></td><td>${r.date} ${r.time}</td><td>${r.guests} guests</td><td><select data-table="${r.code}" aria-label="Table">${['', ...getFloor().tables.filter(t => !t.into).map(t => t.code)].map(c => `<option value="${esc(c)}" ${c === (r.table || '') ? 'selected' : ''}>${esc(c) || 'No table'}</option>`).join('')}</select></td><td>${r.status}</td><td>${(NEXT[r.status] || []).map(s => `<button class="btn" data-code="${r.code}" data-to="${s}">${LABEL[s]}</button>`).join(' ')}</td></tr>`).join('') || '<tr><td>No reservations for this view.</td></tr>';
}
function seat(r) {
  if (r.table && !clashes(r, list)) return true;
  r.table = freeTable(r, list);
  if (!r.table) toast('No free table for that time and party size');
  return !!r.table;
}
f.onsubmit = e => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(f));
  const r = { ...v, code: 'R' + Date.now().toString(36).toUpperCase(), guests: +v.guests, dur: getRules().dur, status: v.kind };
  if (r.status !== 'Waiting' && (isBlocked(r.date, r.time) || !seat(r))) return toast('That slot is blocked or full. Use the waiting list.');
  list.push(r); f.reset(); save();
};
$('list').onclick = e => {
  const { code, to } = e.target.dataset, r = list.find(x => x.code === code);
  if (!r || !confirm(`${LABEL[to]}: ${r.name}, ${r.date} ${r.time}?`)) return;
  if (ACTIVE.includes(to) && !seat(r)) return;
  r.status = to; save();
};
$('list').onchange = e => {
  const r = list.find(x => x.code === e.target.dataset.table), table = e.target.value, t = getFloor().tables.find(x => x.code === table);
  if (t && (t.off || seatsOf(t) < r.guests || clashes({ ...r, table }, list))) toast('That table is too small, unavailable or already booked');
  else r.table = table;
  save();
};
rf.onsubmit = e => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(rf));
  write('dd_rules', { ...v, dur: +v.dur, cutoff: +v.cutoff, blocked: v.blocked.split(',').map(x => x.trim()).filter(Boolean) });
  toast('Booking rules saved');
};
Object.entries(getRules()).forEach(([k, v]) => rf.elements[k].value = v);
$('cal').onclick = e => { if (e.target.dataset.d) { day = e.target.dataset.d; draw(); } };
$('all').onclick = () => { day = ''; draw(); };
$('month').value = ist().slice(0, 7);
$('month').onchange = draw;
draw();
