// Kitchen tickets and order status (demo storage; Supabase Realtime in Phase 9)
const STATIONS = ['Main course', 'Starters', 'Beverages', 'Desserts', 'Tandoor'];
const newId = () => 'O' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 90 + 10);
const tickets = () => store.load('dd_kot', []);
const putTickets = t => store.set('dd_kot', JSON.stringify(t));
// Tickets only quantities not yet sent, one ticket per station
function sendToKitchen(lines, o) {
  const menu = [...getMenu()].sort((a, b) => b.name.length - a.name.length), by = {};
  lines.forEach((l, i) => {
    const qty = l.qty - (l.sent || 0);
    if (qty <= 0) return;
    const item = menu.find(m => l.name.startsWith(m.name));
    const station = item?.station || { Starters: 'Starters', Beverages: 'Beverages', Desserts: 'Desserts', Breads: 'Tandoor' }[item?.cat] || 'Main course';
    (by[station] ||= []).push({ name: l.name, qty, qr: l.qr, ready: false });
    l.sent = l.qty;
  });
  const made = Object.entries(by).map(([station, items]) => ({ id: newId(), ref: o.ref, table: o.table, type: o.type, note: o.note, station, items, status: 'New', at: Date.now() }));
  if (made.length) putTickets([...tickets(), ...made]);
  return made;
}
const cancelTickets = ref => putTickets(tickets().map(t => t.ref === ref ? { ...t, status: 'Cancelled' } : t));
function progress(list) {
  if (!list.length) return 'New';
  if (list.every(t => t.status === 'Served')) return 'Served';
  if (list.every(t => ['Ready', 'Served'].includes(t.status))) return 'Ready';
  return list.some(t => t.status !== 'New' && t.status !== 'Accepted') ? 'Preparing' : 'Confirmed';
}
// Moves a QR order into the table's open order and sends new items to the kitchen
function acceptOrder(o) {
  const held = store.load('dd_held', []), h = held.find(x => x.table.trim().toUpperCase() === o.table);
  const ref = h ? (h.oid ||= o.id) : o.id;
  sendToKitchen(o.items, { ref, table: o.table, type: 'Dine-in', note: o.note });
  if (h) { h.cart.push(...o.items); h.note = [h.note, o.note].filter(Boolean).join('; '); }
  else held.push({ oid: ref, type: 'Dine-in', table: o.table, cart: o.items, pays: [], incl: false, note: o.note, dtype: 'pct', taxkind: 'cgst', customer: '', phone: '', address: '', disc: '', coupon: '', at: Date.now() });
  return store.set('dd_held', JSON.stringify(held));
}
