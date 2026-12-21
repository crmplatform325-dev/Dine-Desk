// Tables and reservations (demo storage)
const ist = (offset = 0) => new Date(Date.now() + offset * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const clock = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' }).slice(0, 5);
const mins = t => +t.slice(0, 2) * 60 + +t.slice(3);
const hhmm = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const getFloor = () => read('dd_floor', { sections: ['Indoor', 'Terrace'], tables: Array.from({ length: 10 }, (_, i) => ({ code: 'T' + String(i + 1).padStart(2, '0'), seats: [2, 4, 6][i % 3], section: i < 6 ? 'Indoor' : 'Terrace', x: (i < 6 ? i % 3 : i - 6) * 24 + 3, y: i < 6 && i > 2 ? 55 : 10 })) });
const getRules = () => read('dd_rules', { open: '11:00', close: '23:00', dur: 90, cutoff: 2, blocked: [] });
const getRes = () => read('dd_res', [['Meera', 0, '20:00', 4, 'Pending', 'T02'], ['Kabir', 0, '21:00', 2, 'Confirmed', 'T01'], ['Sana', 1, '13:00', 6, 'Pending', 'T03'], ['Rohan', 2, '19:30', 3, 'Confirmed', 'T05']]
  .map(([name, d, time, guests, status, table], i) => ({ code: 'R100' + i, name, phone: '', date: ist(d), time, guests, status, table, dur: 90 })));
const ACTIVE = ['Pending', 'Confirmed', 'Arrived'];
const isBlocked = (date, time) => getRules().blocked.some(b => b === date || b === `${date} ${time}`);
function clashes(r, list) {
  return list.some(o => o.code !== r.code && o.table === r.table && o.date === r.date && ACTIVE.includes(o.status) && mins(o.time) < mins(r.time) + r.dur && mins(r.time) < mins(o.time) + o.dur);
}
function freeTable(r, list = getRes()) {
  return getFloor().tables.filter(t => !t.off && !t.into && seatsOf(t) >= r.guests).sort((a, b) => seatsOf(a) - seatsOf(b)).find(t => !clashes({ ...r, table: t.code }, list))?.code;
}
const seatsOf = t => t.seats + getFloor().tables.filter(x => x.into === t.code).reduce((n, x) => n + x.seats, 0);
const slots = (date, guests, code) => {
  const { open, close, dur } = getRules(), out = [];
  for (let m = mins(open); m + dur <= mins(close); m += 30) {
    const time = hhmm(m);
    if (!isBlocked(date, time) && (date > ist() || date === ist() && time > clock()) && freeTable({ date, time, guests, dur, code })) out.push(time);
  }
  return out;
};
const same = (a, b) => String(a || '').trim().toUpperCase() === b;
function tableState(t) {
  const bills = read('dd_bills', []).filter(b => same(b.table, t.code) && !b.cancelled);
  const orders = [...read('dd_held', []).filter(h => same(h.table, t.code)), ...bills.filter(b => b.pays.reduce((n, p) => n + p.amount, 0) < b.t.total - 0.001)];
  const now = mins(clock()), today = getRes().filter(r => r.table === t.code && r.date === ist() && ACTIVE.includes(r.status)).sort((a, b) => a.time.localeCompare(b.time));
  const arrived = today.find(r => r.status === 'Arrived');
  const due = today.find(r => r.status === 'Confirmed' && now >= mins(r.time) - 60 && now < mins(r.time) + r.dur);
  const dirty = bills.some(b => b.at > (t.cleaned || 0) && new Date(b.at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === ist());
  const status = t.off ? 'Unavailable' : orders.length || arrived ? 'Occupied' : dirty ? 'Cleaning' : due ? 'Reserved' : 'Available';
  return { status, orders, arrived, next: today.find(r => r !== arrived) };
}
