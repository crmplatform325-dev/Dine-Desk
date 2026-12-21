const dateOf = b => new Date(b.at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const hourOf = b => new Date(b.at).toLocaleString('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }) + ':00';
const sum = (a, f) => a.reduce((n, x) => n + f(x), 0);
const r2 = n => Math.round(n * 100) / 100;
let sections = [];
function period() {
  const v = $('range').value, t = ist();
  return v === 'day' ? [t, t] : v === 'week' ? [ist(-6), t] : v === 'month' ? [t.slice(0, 8) + '01', t] : [$('from').value, $('to').value];
}
const count = (list, key) => Object.entries(list.reduce((m, x) => (m[key(x)] = (m[key(x)] || 0) + 1, m), {}));
function build() {
  const [a, b] = period();
  if (!a || !b || a > b) { toast('Choose a start date on or before the end date'); return false; }
  const all = read('dd_bills', []).filter(x => dateOf(x) >= a && dateOf(x) <= b), bills = all.filter(x => !x.cancelled);
  const gross = sum(bills, x => x.t.sub), disc = sum(bills, x => x.t.discount), tax = sum(bills, x => x.t.tax), round = sum(bills, x => x.t.round), billed = sum(bills, x => x.t.total);
  const refunds = sum(bills, x => sum(x.refunds || [], y => y.amount)), menu = [...getMenu()].sort((p, q) => q.name.length - p.name.length);
  const items = {}, cats = {}, pay = {};
  bills.forEach(x => {
    x.cart.forEach(l => {
      const i = items[l.name] ||= { qty: 0, amt: 0 }, c = menu.find(m => l.name.startsWith(m.name))?.cat || 'Other';
      i.qty += l.qty; i.amt += l.price * l.qty; cats[c] = (cats[c] || 0) + l.price * l.qty;
    });
    x.pays.forEach(p => pay[p.method] = (pay[p.method] || 0) + p.amount);
  });
  const ranked = Object.entries(items).sort((p, q) => q[1].qty - p[1].qty), money2 = n => r2(n).toFixed(2);
  const res = getRes().filter(r => r.date >= a && r.date <= b);
  sections = [
    { title: `Sales summary, ${a} to ${b}`, head: ['Measure', 'Amount (Rs.)'], rows: [['Gross sales (items before discount)', money2(gross)], ['Discounts', money2(-disc)], ['GST on bills (included in total when prices include GST)', money2(tax)], ['Round-off', money2(round)], ['Billed total', money2(billed)], ['Refunds', money2(-refunds)], ['Net sales (billed total minus refunds)', money2(billed - refunds)]] },
    { title: 'Orders', head: ['Measure', 'Value'], rows: [['Total orders', bills.length], ['Cancelled orders', all.length - bills.length], ['Average order value (Rs.)', money2(billed / (bills.length || 1))]] },
    { title: 'Item-wise sales', head: ['Item', 'Quantity', 'Sales (Rs.)'], rows: ranked.map(([n, v]) => [n, v.qty, money2(v.amt)]) },
    { title: 'Category-wise sales', head: ['Category', 'Sales (Rs.)'], rows: Object.entries(cats).map(([c, v]) => [c, money2(v)]) },
    { title: 'Best-selling items', head: ['Item', 'Quantity'], rows: ranked.slice(0, 5).map(([n, v]) => [n, v.qty]) },
    { title: 'Least-selling items', head: ['Item', 'Quantity'], rows: ranked.slice(-5).reverse().map(([n, v]) => [n, v.qty]) },
    { title: 'Payments received by method', head: ['Method', 'Amount (Rs.)'], rows: Object.entries(pay).map(([m, v]) => [m, money2(v)]) },
    { title: 'GST summary', head: ['Component', 'Amount (Rs.)'], rows: [['CGST and SGST', money2(sum(bills.filter(x => !x.t.igst), x => x.t.tax))], ['IGST', money2(sum(bills.filter(x => x.t.igst), x => x.t.tax))]] },
    { title: 'Peak ordering hours', head: ['Hour', 'Orders'], rows: count(bills, hourOf).sort() },
    { title: 'Table occupancy (orders per table)', head: ['Table', 'Orders'], rows: count(bills, x => x.table || 'No table').sort() },
    { title: 'Reservation statistics', head: ['Status', 'Reservations'], rows: count(res, r => r.status) }
  ];
  return true;
}
function draw() {
  if (!build()) return;
  $('out').innerHTML = sections.map(s => `<section class="card scroll"><h2>${esc(s.title)}</h2><table><thead><tr>${s.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${s.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${s.head.length}">No data in this period.</td></tr>`}</tbody></table></section>`).join('');
}
$('csv').onclick = () => { if (build()) download('report.csv', sections.flatMap(s => [[s.title], s.head, ...s.rows, []])); };
$('pdf').onclick = () => {
  if (!window.jspdf) return toast('PDF library did not load. Check your connection.');
  if (!build()) return;
  const doc = new jspdf.jsPDF(); let y = 15;
  doc.setFontSize(9);
  const line = (t, bold) => { if (y > 280) { doc.addPage(); y = 15; } doc.setFont(undefined, bold ? 'bold' : 'normal'); doc.text(doc.splitTextToSize(t, 180), 15, y); y += 6; };
  sections.forEach(s => { line(s.title, true); line(s.head.join('  |  ')); s.rows.forEach(r => line(r.join('  |  '))); y += 3; });
  doc.save('report.pdf');
};
$('range').onchange = () => { $('custom').hidden = $('range').value !== 'custom'; if (!$('from').value) { $('from').value = ist(-6); $('to').value = ist(); } draw(); };
$('from').onchange = $('to').onchange = draw;
draw();
