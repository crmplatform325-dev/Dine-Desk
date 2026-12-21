let floor = getFloor(), drag = null;
const f = $('form'), find = c => floor.tables.find(t => t.code === c);
const COLOR = { Available: '#047857', Occupied: '#dc2626', Reserved: '#2563eb', Cleaning: '#d97706', Unavailable: '#64748b' };
const save = () => { if (!write('dd_floor', floor)) toast('Storage is blocked. Changes will not be kept.'); draw(); };
function draw() {
  $('floor').innerHTML = floor.sections.map(s => `<h2>${esc(s)}</h2><div class="area">${floor.tables.filter(t => t.section === s).map(t => { const st = tableState(t).status; return `<button class="tbl" data-c="${esc(t.code)}" style="left:${t.x}%;top:${t.y}%;background:${COLOR[st]}">${esc(t.code)}<small>${t.into ? 'with ' + esc(t.into) : seatsOf(t) + ' seats, ' + st}</small></button>`; }).join('')}</div>`).join('');
}
f.onsubmit = e => {
  e.preventDefault();
  const code = f.code.value.trim().toUpperCase(), section = f.section.value.trim();
  if (!floor.sections.includes(section)) floor.sections.push(section);
  const t = find(code);
  t ? Object.assign(t, { seats: +f.seats.value, section }) : floor.tables.push({ code, seats: +f.seats.value, section, x: 3, y: 10 });
  f.reset(); save();
};
$('floor').onpointerdown = e => {
  const el = e.target.closest('.tbl');
  if (!el) return;
  drag = { el, x: e.clientX, y: e.clientY, moved: false };
  el.setPointerCapture(e.pointerId);
};
$('floor').onpointermove = e => {
  if (!drag || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6 && !drag.moved) return;
  const box = drag.el.parentElement.getBoundingClientRect(), t = find(drag.el.dataset.c);
  drag.moved = true;
  t.x = Math.min(80, Math.max(0, (e.clientX - box.left) / box.width * 100 - 10));
  t.y = Math.min(70, Math.max(0, (e.clientY - box.top) / box.height * 100 - 12));
  drag.el.style.left = t.x + '%'; drag.el.style.top = t.y + '%';
};
$('floor').onpointerup = () => { if (drag?.moved) save(); else if (drag) details(drag.el.dataset.c); drag = null; };
$('floor').onclick = e => { if (e.detail === 0 && e.target.closest('.tbl')) details(e.target.closest('.tbl').dataset.c); };
function details(code) {
  const t = find(code), s = tableState(t), o = s.orders[0];
  const total = s.orders.reduce((n, x) => n + (x.t ? x.t.total : x.cart.reduce((m, l) => m + l.price * l.qty, 0)), 0);
  const others = floor.tables.filter(x => x !== t && !x.into && !x.off);
  $('dlg').innerHTML = `<h2>${esc(code)}: ${s.status}</h2><p>${seatsOf(t)} seats<br>Guest: ${esc(o?.customer || s.arrived?.name || 'None')}<br>Orders: ${s.orders.map(x => x.cart.map(l => `${l.qty} × ${esc(l.name)}`).join(', ')).join('; ') || 'None'}<br>Bill: ${money(total)}<br>Occupied for: ${o?.at ? Math.round((Date.now() - o.at) / 60000) + ' min' : 'Not tracked'}<br>Next booking: ${s.next ? `${esc(s.next.name)} at ${s.next.time}` : 'None today'}</p>
  <p><a class="btn" href="pos.html?table=${encodeURIComponent(code)}">Order or bill in POS</a></p>
  <p><select id="other">${others.map(x => `<option>${esc(x.code)}</option>`).join('')}</select> <button class="btn" data-a="move">Transfer orders there</button> <button class="btn" data-a="merge">Merge into it</button></p>
  <p><button class="btn" data-a="off">${t.off ? 'Make available' : 'Mark unavailable'}</button> <button class="btn" data-a="clean">Mark cleaned</button> ${t.into ? '<button class="btn" data-a="split">Unmerge</button>' : ''} <button class="btn" data-a="edit">Edit</button> <button class="btn" data-a="qr">Print QR</button> <button class="btn" data-a="session">Open ordering session</button></p><form method="dialog"><button class="btn">Close</button></form>`;
  $('dlg').onclick = e => {
    const a = e.target.dataset.a, to = $('other').value;
    if (!a) return;
    if (a === 'move') {
      if (!s.orders.length || !to || tableState(find(to)).status !== 'Available') return toast('Transfer needs an open order and an available table');
      ['dd_held', 'dd_bills'].forEach(k => write(k, read(k, []).map(x => s.orders.some(y => JSON.stringify(y) === JSON.stringify(x)) ? { ...x, table: to } : x)));
    }
    if (a === 'move') putTickets(tickets().map(k => s.orders.some(y => y.oid === k.ref) ? { ...k, table: to } : k));
    if (a === 'merge') {
      if (!to || s.status !== 'Available' || floor.tables.some(x => x.into === code) || getRes().some(r => r.table === code && r.date >= ist() && ACTIVE.includes(r.status))) return toast('Only a free table with no bookings can be merged');
      t.into = to;
    }
    if (a === 'split') {
      if (getRes().some(r => r.table === t.into && r.date >= ist() && ACTIVE.includes(r.status))) return toast('Move that table’s bookings before unmerging');
      delete t.into;
    }
    if (a === 'off') t.off = !t.off;
    if (a === 'clean') { t.cleaned = Date.now(); delete t.session; }
    if (a === 'session') {
      t.session = { key: crypto.randomUUID(), until: Date.now() + 3 * 36e5 };
      write('dd_floor', floor); $('dlg').close();
      $('dlg').innerHTML = `<p>Session open for 3 hours. <a href="order.html?table=${encodeURIComponent(code)}&s=${t.session.key}" target="_blank">Open the guest’s ordering page</a></p><form method="dialog"><button class="btn">Close</button></form>`;
      return $('dlg').showModal();
    }
    if (a === 'edit') { f.code.value = t.code; f.seats.value = t.seats; f.section.value = t.section; }
    $('dlg').close();
    if (a === 'qr') return qr(code);
    save();
  };
  $('dlg').showModal();
}
function qr(code) {
  if (!window.QRCode) return toast('QR library did not load. Check your connection.');
  $('print').innerHTML = `<h2>${esc(shopName())}</h2><h1>Table ${esc(code)}</h1><div id="qr"></div><p>Scan to view the menu and order</p>`;
  new QRCode($('qr'), { text: new URL(`order.html?table=${encodeURIComponent(code)}`, location.href).href, width: 220, height: 220 });
  setTimeout(() => print(), 200);
}
draw(); setInterval(() => { if (!drag) draw(); }, 30000);
