const ROLES = { cashier: 'Cashier (orders and payments)', waiter: 'Waiter (orders)', kitchen: 'Kitchen (kitchen screen)' };
const options = sel => Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v}</option>`).join('');
let me, team = [];
const call = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) throw new Error(error.message); return data; };
const run = async fn => { try { await fn(); } catch (e) { toast(e.message); } };
async function load() {
  team = await call('list_team');
  $('team').innerHTML = `<table>${team.map(m => `<tr><td>${esc(m.name || '')}<br><small>${esc(m.email)}</small></td>${m.role === 'owner' ? '<td>Owner</td><td></td>' : `<td><select data-id="${m.id}" aria-label="Role" ${m.active ? '' : 'disabled'}>${options(m.role)}</select></td><td><button class="btn" data-pw="${m.id}">New password</button> <button class="btn" data-id="${m.id}">${m.active ? 'Remove access' : 'Restore access'}</button></td>`}</tr>`).join('')}</table>`;
}
const save = (id, change) => run(async () => {
  const m = { ...team.find(x => x.id === id), ...change };
  try { await call('update_member', { p_id: id, p_role: m.role, p_active: m.active }); toast('Saved'); }
  finally { await load(); }
});
$('team').onchange = e => save(e.target.dataset.id, { role: e.target.value });
const staff = async body => {
  const { data, error } = await sb.functions.invoke('create-staff', { body });
  if (error) { let msg = error.message; try { const r = error.context, j = await r.json(); msg = `${j.error || j.message || j.msg || msg} (${r.status})`; } catch {} throw new Error(msg); }
  return data;
};
$('team').onclick = e => {
  const b = e.target.closest('button');
  if (b?.dataset.pw) {
    const pw = prompt('New password for this person (8+ characters)');
    if (pw) run(async () => { await staff({ action: 'password', member_id: b.dataset.pw, password: pw }); toast('Password changed'); });
    return;
  }
  if (b) save(b.dataset.id, { active: !team.find(x => x.id === b.dataset.id).active }); };
$('add').onsubmit = e => {
  e.preventDefault();
  run(async () => { const v = Object.fromEntries(new FormData(e.target)); await staff({ action: 'create', ...v }); e.target.reset(); toast('Login created. Share the email and password with them.'); await load(); });
};
$('logo').onchange = e => run(async () => {
  const f = e.target.files[0];
  if (!f) return;
  if (f.size > 2e6 || !/^image\/(png|jpeg|webp)$/.test(f.type)) throw new Error('Logo must be a PNG, JPEG or WebP under 2 MB');
  const path = `${me.id}/logo-${Date.now()}.${f.type.split('/')[1]}`, store = sb.storage.from('restaurant-images');
  const up = await store.upload(path, f);
  if (up.error) throw new Error(up.error.message);
  const url = store.getPublicUrl(path).data.publicUrl;
  const { error } = await sb.from('restaurants').update({ logo_url: url }).eq('id', me.id);
  if (error) throw new Error(error.message);
  brandHeader(me.name, url); toast('Logo saved');
});
(async () => { me = await requireRole(['owner']); $('add').role.innerHTML = options('waiter'); await run(load); })();
