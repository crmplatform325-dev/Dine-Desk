const f = $('book');
let editing = null;
function fill() {
  const s = f.date.value ? slots(f.date.value, +f.guests.value, editing) : [];
  f.time.innerHTML = `<option value="">${s.length ? 'Choose a time' : 'No slots for this date'}</option>` + s.map(t => `<option>${t}</option>`).join('');
}
f.date.min = ist(); f.date.value = ist();
f.date.onchange = f.guests.onchange = fill;
const show = r => {
  const { cutoff } = getRules(), open = ['Pending', 'Confirmed'].includes(r.status) && new Date(`${r.date}T${r.time}:00+05:30`) - Date.now() > cutoff * 36e5;
  $('result').hidden = false;
  $('result').innerHTML = `<h2>Booking ${r.code}: ${r.status}</h2><p>${esc(r.name)}, ${r.guests} guests, ${r.date} at ${r.time}</p>${open ? '<button class="btn" id="mod">Change date or time</button> <button class="btn" id="cancel">Cancel booking</button>' : `<p class="note">Changes close ${cutoff} hours before the booking. Call the restaurant.</p>`}`;
  if (!open) return;
  $('mod').onclick = () => {
    editing = r.code;
    ['date', 'guests', 'name', 'phone', 'email', 'occasion', 'notes'].forEach(k => f[k].value = r[k] ?? '');
    fill(); toast('Choose a new time, then request the booking');
  };
  $('cancel').onclick = () => {
    if (!confirm('Cancel this booking?')) return;
    const list = getRes(), x = list.find(y => y.code === r.code);
    x.status = 'Cancelled'; notify('cancel', `Reservation ${x.code} cancelled by guest`); write('dd_res', list); show(x);
  };
};
f.onsubmit = e => {
  e.preventDefault();
  const list = getRes(), v = Object.fromEntries(new FormData(f));
  const r = { ...v, code: editing || 'R' + crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase(), guests: +v.guests, dur: getRules().dur, status: 'Pending' };
  r.table = freeTable(r, list);
  if (!r.table || !slots(r.date, r.guests, r.code).includes(r.time)) { fill(); return toast('That slot was just taken. Choose another.'); }
  if (!write('dd_res', [...list.filter(x => x.code !== r.code), r])) return toast('Could not save the booking');
  notify('reservation', `${r.name}, ${r.guests} guests, ${r.date} ${r.time}`);
  editing = null; f.reset(); f.date.value = ist(); fill(); show(r);
};
$('find').onsubmit = e => {
  e.preventDefault();
  const { code, phone } = Object.fromEntries(new FormData(e.target));
  const r = getRes().find(x => x.code === code.trim().toUpperCase() && x.phone === phone.trim());
  r ? show(r) : toast('No booking matches that code and phone');
};
fill();
