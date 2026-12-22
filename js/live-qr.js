(async () => {
  const me = await requireRole(['owner']);
  const card = document.createElement('div'), qr = document.createElement('div');
  card.className = 'qrcard';
  card.innerHTML = `${me.logo_url ? `<img class="logo" src="${esc(me.logo_url)}" alt="">` : ''}<b>${esc(me.name)}</b><span>Scan to order. Choose your table.</span>`;
  card.append(qr);
  $('codes').append(card);
  new QRCode(qr, { text: new URL(`live-order.html?r=${me.slug}&s=${me.qr_key}`, location.href).href, width: 260, height: 260 });
  $('print').onclick = () => print();
})();
