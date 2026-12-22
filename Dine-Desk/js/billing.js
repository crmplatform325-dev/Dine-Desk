// Plan, usage and support for the restaurant owner. Reads go through RLS; changes go through server functions.
let me;
const q = async p => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
const when = d => d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const STATUS = { trial: ['Free trial', 'warn'], active: ['Active', 'good'], past_due: ['Renewal overdue', 'warn'], expired: ['Expired', 'bad'], cancelled: ['Cancelled', 'bad'], suspended: ['Suspended', 'bad'] };
const FEATURES = { qr_ordering: 'QR ordering', reservations: 'Table reservations', offers: 'Offers and coupons' };
const lim = n => n == null ? 'Unlimited' : n;
async function load() {
  const [sub, plans, notes, tickets] = await Promise.all([
    rpc('my_subscription'), q(sb.from('subscription_plans').select('code,name,price_monthly,price_annual,trial_days,max_tables,max_menu_items,max_members,features').eq('active', true).order('sort')),
    rpc('my_announcements'),
    q(sb.from('support_tickets').select('id,subject,status,priority,updated_at').order('updated_at', { ascending: false }).limit(30))]);
  const [label, tone] = STATUS[sub.status] || [sub.status, 'mute'];
  const dateLine = sub.status === 'trial' ? `Trial ends ${when(sub.trial_ends_at)}` : sub.current_period_end ? `${sub.status === 'active' ? 'Renews or ends' : 'Period ended'} ${when(sub.current_period_end)}` : sub.billing_source === 'complimentary' ? 'Complimentary, no end date' : '';
  const source = { trial: '', complimentary: 'Complimentary plan', offline_paid: 'Paid outside the app, recorded by DineDesk', razorpay: 'Paid online' }[sub.billing_source];
  $('plan').innerHTML = `<p><b>${esc(sub.plan_name)}</b> (${esc(sub.interval)}) <span class="tag ${tone}">${esc(label)}</span></p><p class="note">${esc([dateLine, source].filter(Boolean).join(' · '))}</p>
    ${sub.status === 'suspended' && sub.suspended_reason ? `<p class="bad">Reason: ${esc(sub.suspended_reason)}</p>` : ''}
    <p>Included: ${Object.entries(FEATURES).map(([k, v]) => `<span class="tag ${sub.features[k] ? 'good' : 'mute'}">${esc(v)}${sub.features[k] ? '' : ' (not included)'}</span>`).join(' ')}</p>`;
  const rows = [['Tables', sub.usage.tables, sub.limits.max_tables], ['Menu items', sub.usage.menu_items, sub.limits.max_menu_items], ['Team members', sub.usage.members, sub.limits.max_members]];
  $('usage').innerHTML = rows.map(([n, used, max]) => `<p class="line"><span>${n}</span><span>${esc(used)} of ${esc(lim(max))}</span></p>${max == null ? '' : `<progress class="bar ${used >= max ? 'full' : ''}" max="${esc(max || 1)}" value="${esc(used)}"></progress>`}`).join('') +
    '<p class="note">If you move to a smaller plan, nothing is deleted. You just cannot add more until you are under the limit.</p>';
  $('plans').innerHTML = `<table><tr><th>Plan</th><th>Monthly</th><th>Annual</th><th>Tables</th><th>Menu items</th><th>Team</th><th>Features</th><th></th></tr>${plans.map(p => `<tr><td><b>${esc(p.name)}</b>${p.code === sub.plan_code ? ' (current)' : ''}</td><td>${money(p.price_monthly)}</td><td>${money(p.price_annual)}</td><td>${esc(lim(p.max_tables))}</td><td>${esc(lim(p.max_menu_items))}</td><td>${esc(lim(p.max_members))}</td><td>${Object.entries(FEATURES).filter(([k]) => p.features[k]).map(([, v]) => esc(v)).join(', ')}</td><td>${p.code === sub.plan_code ? '' : `<button class="btn" data-a="request" data-name="${esc(p.name)}">Request</button>`}</td></tr>`).join('')}</table>`;
  $('notes').innerHTML = (notes || []).map(n => `<div class="msg"><b>${esc(n.title)}</b><br>${esc(n.body)}<small>${esc(when(n.starts_at))}</small></div>`).join('') || '<p class="note">No notices.</p>';
  $('tickets').innerHTML = tickets.length ? `<table><tr><th>Subject</th><th>Status</th><th>Updated</th><th></th></tr>${tickets.map(t => `<tr><td>${esc(t.subject)}</td><td><span class="tag ${t.status === 'closed' ? 'mute' : t.status === 'pending' ? 'good' : 'warn'}">${esc(t.status === 'pending' ? 'answered' : t.status)}</span></td><td>${esc(when(t.updated_at))}</td><td><button class="btn" data-a="open" data-id="${esc(t.id)}">Open</button></td></tr>`).join('')}</table>` : '<p class="note">No tickets yet.</p>';
}
async function openTicket(id) {
  const [t] = await q(sb.from('support_tickets').select('id,subject,status').eq('id', id));
  const msgs = await q(sb.from('ticket_messages').select('author_kind,body,created_at').eq('ticket_id', id).order('created_at'));
  $('dlg').innerHTML = `<h2>${esc(t.subject)}</h2>${msgs.map(m => `<div class="msg ${m.author_kind}"><small>${m.author_kind === 'platform' ? 'DineDesk support' : 'You'} · ${esc(new Date(m.created_at).toLocaleString('en-IN'))}</small>${esc(m.body).replace(/\n/g, '<br>')}</div>`).join('')}
    <form id="reply" class="form"><label>Reply<textarea name="body" rows="3" required maxlength="2000"></textarea></label><div class="row"><button class="btn primary">Send reply</button>${t.status !== 'closed' ? '<button type="button" class="btn" id="close">Close ticket</button>' : ''}<button type="button" class="btn" id="x">Back</button></div></form>`;
  $('dlg').showModal();
  $('x').onclick = () => $('dlg').close();
  if ($('close')) $('close').onclick = () => act(async () => { await rpc('set_ticket_status', { p_ticket: id, p_status: 'closed' }); $('dlg').close(); });
  $('reply').onsubmit = e => { e.preventDefault(); act(async () => { await rpc('reply_ticket', { p_ticket: id, p_body: e.target.elements.body.value }); await openTicket(id); }); };
}
const act = async fn => { try { await fn(); } catch (e) { toast(e.message); } load().catch(e => toast(e.message)); };
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-a]');
  if (!b) return;
  if (b.dataset.a === 'open') act(() => openTicket(b.dataset.id));
  if (b.dataset.a === 'request') { const f = $('ticket'); f.elements.subject.value = `Plan change: ${b.dataset.name}`; f.elements.body.value = `Please move our restaurant to the ${b.dataset.name} plan. Tell us how to pay.`; f.scrollIntoView({ behavior: 'smooth' }); f.elements.body.focus(); }
});
$('ticket').onsubmit = e => {
  e.preventDefault(); const f = e.target;
  act(async () => { await rpc('create_ticket', { p_subject: f.elements.subject.value, p_body: f.elements.body.value, p_priority: f.elements.priority.value }); f.reset(); toast('Sent. We will reply here.'); });
};
$('out').onclick = signOut;
(async () => {
  me = await requireRole(['owner']);
  $('who').textContent = `${me.name} (${me.role})`;
  await load().catch(e => toast(e.message));
})();
