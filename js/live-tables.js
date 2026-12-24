let me, tables = [], cap = null, plan = '';
const CODE = /^[A-Z0-9][A-Z0-9 _-]{0,11}$/;
const q = async p => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
const act = async fn => { try { await fn(); } catch (e) { toast(friendly(e.message)); } await load(); };
const friendly = m => /duplicate key|unique/i.test(m) ? 'A table with this name already exists' : /foreign key|violates/i.test(m) ? "This table has orders or bookings, so it can't be deleted. Turn it off instead." : m;
async function load() {
  const [list, sub] = await Promise.all([
    q(sb.from('restaurant_tables').select('id,code,seats,status').eq('restaurant_id', me.id)),
    sb.rpc('my_subscription').then(r => r.data).catch(() => null)]);
  tables = list.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  cap = sub?.limits?.max_tables ?? null; plan = sub?.plan_name || '';
  const full = cap !== null && tables.length >= cap;
  $('usage').textContent = cap === null ? `${tables.length} tables${plan ? ` · ${plan} plan (no table limit)` : ''}` : `${tables.length} of ${cap} tables used${plan ? ` on the ${plan} plan` : ''}`;
  $('usageBar').style.width = cap ? `${Math.min(100, tables.length / cap * 100)}%` : '0';
  $('addBtn').disabled = full; $('limit').hidden = !full;
  $('list').innerHTML = `<table><tr><th>Table</th><th>Seats</th><th>Status</th><th></th></tr>${tables.map(t => `<tr data-id="${t.id}"><td><input class="code" value="${esc(t.code)}" maxlength="12" aria-label="Table name"></td><td><input class="seats" type="number" min="1" max="50" value="${t.seats}" aria-label="Seats" style="width:80px"></td><td>${t.status === 'unavailable' ? 'Off' : 'On'}</td><td><button class="btn" data-a="save">Save</button> <button class="btn" data-a="toggle">${t.status === 'unavailable' ? 'Turn on' : 'Turn off'}</button> <button class="btn" data-a="del">Delete</button></td></tr>`).join('')}</table>${tables.length ? '' : '<p class="note">No tables yet. Add your first one above.</p>'}`;
}
const check = (code, seats) => {
  if (!CODE.test(code)) throw new Error('Use letters, numbers, dash or underscore, up to 12 characters');
  if (!(seats >= 1 && seats <= 50)) throw new Error('Seats must be between 1 and 50');
};
$('add').onsubmit = e => {
  e.preventDefault();
  const code = e.target.code.value.trim().toUpperCase(), seats = +e.target.seats.value;
  act(async () => { check(code, seats); await q(sb.from('restaurant_tables').insert({ restaurant_id: me.id, code, seats })); e.target.code.value = ''; toast(`Table ${code} added`); });
};
$('list').onclick = e => {
  const b = e.target.closest('button[data-a]'), tr = b?.closest('tr');
  if (!b) return;
  const t = tables.find(x => x.id === tr.dataset.id);
  if (b.dataset.a === 'save') act(async () => {
    const code = tr.querySelector('.code').value.trim().toUpperCase(), seats = +tr.querySelector('.seats').value;
    check(code, seats);
    await q(sb.from('restaurant_tables').update({ code, seats }).eq('id', t.id));
    toast('Saved');
  });
  if (b.dataset.a === 'toggle') act(() => q(sb.from('restaurant_tables').update({ status: t.status === 'unavailable' ? 'available' : 'unavailable' }).eq('id', t.id)));
  if (b.dataset.a === 'del' && confirm(`Delete table ${t.code}? Printed QR codes keep working for your other tables.`)) act(() => q(sb.from('restaurant_tables').delete().eq('id', t.id)));
};
$('out').onclick = signOut;
(async () => { me = await requireRole(['owner']); $('who').textContent = me.role; await load(); })();
