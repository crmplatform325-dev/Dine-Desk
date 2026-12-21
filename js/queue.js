// Staff queue for QR orders and table requests
function drawQueue() {
  const orders = read('dd_qr', []).filter(o => o.status === 'Waiting for staff');
  $('queue').innerHTML = '<h2>QR orders and requests</h2>' + (orders.map(o => `<p><b>${esc(o.table)}</b>${o.verified ? '' : ' (no table session, check the guest is seated)'}: ${o.items.map(l => `${l.qty} × ${esc(l.name)}`).join(', ')} ${esc(o.note)} <button class="btn primary" data-ok="${esc(o.id)}">Accept</button> <button class="btn" data-no="${esc(o.id)}">Reject</button></p>`).join('') + read('dd_req', []).map((r, i) => `<p><b>${esc(r.table)}</b>: ${esc(r.type)} requested <button class="btn" data-done="${i}">Done</button></p>`).join('') || '<p class="note">Nothing waiting.</p>');
}
$('queue').onclick = e => {
  const { ok, no, done } = e.target.dataset;
  if (done !== undefined) { const r = read('dd_req', []); r.splice(done, 1); write('dd_req', r); }
  const orders = read('dd_qr', []), o = orders.find(x => x.id === (ok || no));
  if (o) {
    o.status = ok ? 'Accepted' : 'Rejected';
    if (ok) {
      if (!acceptOrder(o)) return toast('Could not accept: storage is blocked');
    }
    write('dd_qr', orders);
  }
  drawQueue(); draw();
};
window.onstorage = () => { floor = getFloor(); drawQueue(); draw(); };
drawQueue();
