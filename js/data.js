// Demo data only. Replaced by Supabase services in Phase 9.
const dayKey = (offset = 0) =>
  new Date(Date.now() + offset * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const DB = (() => {
  let s = 7;
  const rnd = n => (s = (s * 16807) % 2147483647) % n;
  const pick = a => a[rnd(a.length)];
  const menu = [['Chicken Biryani', 199], ['Paneer Tikka', 229], ['Butter Naan', 45], ['Masala Dosa', 110], ['Dal Makhani', 189], ['Sweet Lassi', 80], ['Gulab Jamun', 90]];
  const names = ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Sana', 'Vikram', 'Ananya', 'Imran', 'Guest'];
  const hourNow = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date()));
  const orders = [];
  let no = 1000;
  for (let d = -62; d <= 0; d++) {
    for (let i = 14 + rnd(12); i > 0; i--) {
      let hour = pick([9, 12, 13, 13, 14, 17, 19, 20, 20, 21, 22]);
      if (d === 0) hour = Math.min(hour, hourNow);
      const items = [0, 1, 2].slice(0, 1 + rnd(3)).map(() => { const [name, price] = pick(menu); return { name, price, qty: 1 + rnd(3) }; });
      orders.push({
        no: ++no, date: dayKey(d), hour, items, customer: pick(names),
        total: items.reduce((t, x) => t + x.price * x.qty, 0),
        type: pick(['Dine-in', 'Dine-in', 'Takeaway', 'Delivery']),
        pay: pick(['UPI', 'UPI', 'Cash', 'Debit card', 'Credit card', 'Mixed']),
        status: d === 0 && i <= 6 ? pick(['Pending', 'Preparing']) : rnd(20) ? 'Completed' : 'Cancelled',
        rating: rnd(3) ? 3 + rnd(3) : null
      });
    }
  }
  store.load('dd_bills', []).forEach(b => {
    const at = new Date(b.at), paid = b.pays.reduce((t, x) => t + x.amount, 0) >= b.t.total - 0.001;
    orders.push({ no: b.no, date: at.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), hour: Number(at.toLocaleString('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' })), items: b.cart, total: b.t.total - (b.refunds || []).reduce((t, x) => t + x.amount, 0), customer: b.customer || 'Guest', type: b.type, pay: b.pays.length > 1 ? 'Mixed' : b.pays[0]?.method || 'Unpaid', status: b.cancelled ? 'Cancelled' : paid ? 'Completed' : 'Pending', rating: Number(store.load('dd_feedback', []).find(f => b.cart.some(l => l.qr === f.order))?.Overall) || null });
  });
  const bookings = getRes().filter(r => r.date >= dayKey() && ['Pending', 'Confirmed'].includes(r.status)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const tables = { Available: 0, Occupied: 0, Reserved: 0 };
  getFloor().tables.forEach(t => { const st = tableState(t).status; if (st in tables) tables[st]++; });
  return { orders, bookings, tables };
})();
