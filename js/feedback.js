function draw() {
  const all = store.load('dd_feedback', []), r = $('rating').value;
  $('avg').textContent = all.length ? ['Overall', 'Food', 'Service', 'Ambience'].map(k => `${k}: ${(all.reduce((n, f) => n + +f[k], 0) / all.length).toFixed(1)}`).join(', ') : 'No feedback yet. Guests can rate an order after it is paid.';
  $('list').innerHTML = all.filter(f => !r || f.Overall === r).reverse().map(f => `<article class="card"><b>${esc(f.Overall)}/5</b> order ${esc(f.order)}<p>${esc(f.text || 'No comment')}</p><textarea data-reply="${esc(f.order)}" placeholder="Your reply">${esc(f.reply || '')}</textarea><button class="btn" data-a="reply" data-id="${esc(f.order)}">Save reply</button> <button class="btn" data-a="approve" data-id="${esc(f.order)}">${f.approved ? 'Remove from public display' : 'Approve for public display'}</button></article>`).join('');
}
$('list').onclick = e => {
  const { a, id } = e.target.dataset;
  if (!a) return;
  const all = store.load('dd_feedback', []), f = all.find(x => x.order === id);
  if (a === 'approve') f.approved = !f.approved;
  f.reply = e.target.closest('article').querySelector('textarea').value.trim();
  store.set('dd_feedback', JSON.stringify(all)); draw(); toast('Saved');
};
$('rating').onchange = draw;
draw();
