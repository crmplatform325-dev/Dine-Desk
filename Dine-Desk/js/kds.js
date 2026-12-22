let showDone = false;
const limits = store.load('dd_prep', Object.fromEntries(STATIONS.map(s => [s, 15])));
$('station').innerHTML = '<option value="">All stations</option>' + STATIONS.map(s => `<option>${s}</option>`).join('');
const NEXT = { New: ['Accepted', 'Accept'], Accepted: ['Preparing', 'Start preparing'] };
function draw() {
  const s = $('station').value;
  $('mins').disabled = !s; $('mins').value = s ? limits[s] : '';
  const list = tickets().filter(t => t.status !== 'Cancelled' && (!s || t.station === s) && ['Ready', 'Served'].includes(t.status) === showDone);
  if (showDone) list.reverse();
  $('cards').innerHTML = list.map(t => {
    const age = Math.floor((Date.now() - t.at) / 60000), late = !showDone && age >= limits[t.station];
    return `<article class="card ${late ? 'late' : ''}"><b>${esc(t.ref)}</b> ${esc(t.type)} ${esc(t.table || '')}<br><small>${esc(t.station)}, received ${new Date(t.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' })}${showDone ? '' : `, ${age} min${late ? ', delayed' : ''}`}</small>${t.items.map((i, n) => `<div class="line"><span>${i.qty} × ${esc(i.name)}</span>${i.ready ? 'Ready' : t.status === 'Preparing' ? `<button class="btn" data-id="${t.id}" data-item="${n}">Item ready</button>` : ''}</div>`).join('')}<p>${esc(t.note || '')}</p>${showDone ? '' : `${NEXT[t.status] ? `<button class="btn primary" data-id="${t.id}" data-to="${NEXT[t.status][0]}">${NEXT[t.status][1]}</button> ` : ''}<button class="btn" data-id="${t.id}" data-to="Ready">All ready</button>`}</article>`;
  }).join('') || `<p>${showDone ? 'No completed tickets yet.' : 'No pending tickets.'}</p>`;
}
$('cards').onclick = e => {
  const { id, to, item } = e.target.dataset;
  if (!id) return;
  const all = tickets(), t = all.find(x => x.id === id);
  if (!t || t.status === 'Cancelled') return draw();
  if (item !== undefined) t.items[item].ready = true;
  const was = t.status;
  if (to) t.status = to;
  if (to === 'Ready') t.items.forEach(i => i.ready = true);
  if (t.items.every(i => i.ready)) t.status = 'Ready';
  if (t.status === 'Ready' && was !== 'Ready') notify('ready', `${t.ref} ${t.station} ready for ${t.table || t.type}`);
  putTickets(all); draw();
};
$('mins').onchange = () => { limits[$('station').value] = Math.max(1, +$('mins').value); store.set('dd_prep', JSON.stringify(limits)); draw(); };
$('done').onclick = () => { showDone = !showDone; $('done').textContent = showDone ? 'Show pending' : 'Show completed'; draw(); };
$('station').onchange = window.onstorage = draw;
draw(); setInterval(draw, 30000);
