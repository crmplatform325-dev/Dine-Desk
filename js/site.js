function render() {
  const s = getSite(), { open, close } = getRules(), menu = getMenu().filter(m => m.available);
  document.title = s.name;
  document.documentElement.style.setProperty('--brand', s.colour);
  const sold = {};
  read('dd_bills', []).filter(b => !b.cancelled).forEach(b => b.cart.forEach(l => { const m = menu.find(x => l.name.startsWith(x.name)); if (m) sold[m.id] = (sold[m.id] || 0) + l.qty; }));
  const popular = menu.filter(m => sold[m.id] || m.best).sort((a, b) => (sold[b.id] || 0) - (sold[a.id] || 0)).slice(0, 6);
  const dishes = list => `<ul class="dishes">${list.map(m => `<li><span>${esc(m.name)}<small>${esc(m.desc || '')}</small></span><b>${money(sellPrice(m))}</b></li>`).join('')}</ul>`;
  const block = (title, html, id = '') => html ? `<section id="${id}"><h2>${title}</h2>${html}</section>` : '';
  const reviews = read('dd_feedback', []).filter(f => f.approved).slice(-6).reverse().map(f => `<blockquote>${'★'.repeat(+f.Overall || 0)}<p>${esc(f.text || '')}</p>${f.reply ? `<small>Reply: ${esc(f.reply)}</small>` : ''}</blockquote>`).join('');
  const wa = text => `https://wa.me/${s.phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
  const link = (u, label) => safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${label}</a> ` : '';
  $('page').innerHTML = `<header class="hero" ${s.cover ? `style="background-image:linear-gradient(#0009,#0009),url('${esc(s.cover)}')"` : ''}>${s.logo ? `<img src="${esc(s.logo)}" alt="">` : ''}<h1>${esc(s.name)}</h1><p>${esc(s.tagline)}</p><nav class="row"><a class="btn" href="order.html">View menu</a><a class="btn" href="book.html">Book a table</a><a class="btn" href="${wa('Hello, I would like to order food.')}" target="_blank" rel="noopener">Order food on WhatsApp</a><a class="btn" href="#contact">Contact us</a></nav></header><main>
  ${block('About us', `<p>${esc(s.about)}</p>`)}
  ${block('Popular dishes', popular.length ? dishes(popular) : '')}
  ${block('Today’s specials', menu.some(m => m.special) ? dishes(menu.filter(m => m.special)) : '')}
  ${block('Offers', getOffers().filter(isLive).map(o => `<p>${esc(o.name)}${o.code ? `, code <b>${esc(o.code)}</b>` : ''}${o.min ? `, on orders of ₹${+o.min} or more` : ''}</p>`).join(''))}
  ${block('Gallery', s.gallery.length ? `<div class="grid">${s.gallery.map(g => `<img src="${esc(g)}" alt="Photo from ${esc(s.name)}" loading="lazy">`).join('')}</div>` : '')}
  ${block('Guest reviews', reviews)}
  ${block('Reserve a table', '<p><a class="btn primary" href="book.html">Choose a date and time</a></p>')}
  ${block('Visit us', `<p>${esc(s.address)}<br>Open ${open} to ${close}<br><a href="tel:+${esc(s.phone.replace(/\D/g, ''))}">+${esc(s.phone)}</a></p><p>${link(s.maps, 'Open in Google Maps')}${link(wa('Hello'), 'WhatsApp')}${link(s.instagram, 'Instagram')}${link(s.facebook, 'Facebook')}</p>`, 'contact')}</main>`;
}
window.onstorage = render;
render();
