// Offers, loyalty and customer figures (demo; server validation in Phase 9)
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const getOffers = () => store.load('dd_offers', [{ id: 'w10', name: 'Welcome offer', type: 'percent', value: 10, code: 'WELCOME10', min: 300, max: 100, start: '', end: '2027-12-31', from: '', to: '', items: '', all: false, first: false, limit: 0, active: true }]);
const getLoyalty = () => store.load('dd_loyalty', { per: 100, value: 1 });
const getCustomers = () => store.load('dd_cust', {});
const liveBills = phone => store.load('dd_bills', []).filter(b => !b.cancelled && phone && b.phone === phone);
const netPaid = b => b.pays.reduce((n, p) => n + p.amount, 0) - (b.refunds || []).reduce((n, p) => n + p.amount, 0);
function points(phone, skip) {
  const bills = liveBills(phone).filter(b => b.no !== skip);
  const earned = bills.filter(b => netPaid(b) >= b.t.total - 0.001 || b.refunds?.length).reduce((n, b) => n + Math.floor(Math.max(0, netPaid(b)) / getLoyalty().per), 0);
  return Math.max(0, earned - bills.reduce((n, b) => n + (b.t.redeemed || 0), 0));
}
function isLive(o) {
  const d = today(), t = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' }).slice(0, 5), a = o.from || '00:00', b = o.to || '23:59';
  return o.active && (!o.start || d >= o.start) && (!o.end || d <= o.end) && (a <= b ? t >= a && t <= b : t >= a || t <= b);
}
// Best single offer for this cart
function bestOffer(cart, code, phone, skip) {
  const sub = cart.reduce((n, l) => n + l.price * l.qty, 0), bills = store.load('dd_bills', []).filter(b => !b.cancelled && b.no !== skip);
  return getOffers().filter(o => isLive(o) && (!o.code || o.code === code.trim().toUpperCase())).map(o => {
    const names = o.items.split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
    const lines = cart.filter(l => !names.length || names.some(n => l.name.toLowerCase().startsWith(n)));
    const ok = sub >= o.min && !(o.limit && bills.filter(b => b.t.offerId === o.id).length >= o.limit) && !(o.first && (!phone || liveBills(phone).some(b => b.no !== skip))) && !(o.all && !names.every(n => cart.some(l => l.name.toLowerCase().startsWith(n))));
    const base = lines.reduce((n, l) => n + l.price * l.qty, 0);
    let off = !ok ? 0 : o.type === 'percent' ? base * o.value / 100 : o.type === 'flat' ? (base ? o.value : 0) : lines.reduce((n, l) => n + Math.floor(l.qty / 2) * l.price, 0);
    if (o.max) off = Math.min(off, o.max);
    return { id: o.id, name: o.name, off: Math.min(off, base) };
  }).sort((a, b) => b.off - a.off).find(o => o.off > 0);
}
function download(name, rows) {
  const cell = v => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([rows.map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
  a.download = name; a.click();
}
