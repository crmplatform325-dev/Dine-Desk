// One menu shared by Menu and POS (demo storage)
const opts = t => t.split(',').map(x => x.split(':')).filter(x => x[0].trim() && x[1]?.trim() && +x[1] >= 0).map(([n, p]) => ({ name: n.trim(), price: +p }));
const getMenu = () => store.load('dd_menu', [
  ['Chicken Biryani', 'Mains', 199, 0, 'Regular:199, Large:299, Family Pack:599', 'Extra chicken:80, Extra sauce:20'],
  ['Paneer Tikka', 'Starters', 229, 1, '', 'Extra cheese:40'],
  ['Butter Naan', 'Breads', 45, 1, '', ''], ['Masala Dosa', 'Breakfast', 110, 1, '', 'Extra cheese:30'],
  ['Dal Makhani', 'Mains', 189, 1, '', ''], ['Sweet Lassi', 'Beverages', 80, 1, '', ''], ['Gulab Jamun', 'Desserts', 90, 1, '', '']
].map(([name, cat, price, veg, variants, addons], i) => ({ id: 'm' + i, name, cat, price, tax: 5, veg: !!veg, available: true, best: i === 0, variants, addons })));
const sellPrice = m => m.offer > 0 && m.offer < m.price ? m.offer : m.price;
function onNow(m) {
  const now = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' }).slice(0, 5), a = m.from || '00:00', b = m.to || '23:59';
  return m.available && (a <= b ? now >= a && now <= b : now >= a || now <= b);
}
