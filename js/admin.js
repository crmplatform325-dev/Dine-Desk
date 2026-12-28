// Platform Super Admin. The server checks the platform_admin claim in every function and policy used here,
// so hiding this page would not matter: a non-admin gets errors, never data. Everything from the database is escaped.
let user, tab = 'overview', charts = [], plans = [], restaurantRows = [], names = {};
const q = async p => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
const TABS = { overview: 'Overview', restaurants: 'Restaurants', plans: 'Plans', tickets: 'Support', announcements: 'Announcements', audit: 'Audit log' };
const STATUS = { trial: 'warn', active: 'good', past_due: 'warn', expired: 'bad', cancelled: 'bad', suspended: 'bad' };
const SOURCE = { trial: 'Trial', complimentary: 'Complimentary', offline_paid: 'Paid offline', razorpay: 'Razorpay' };
const FEATURES = { qr_ordering: 'QR ordering', reservations: 'Reservations', offers: 'Offers and coupons' };
const LIMITS = { max_tables: 'Tables', max_menu_items: 'Menu items', max_members: 'Team members' };
const when = d => d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const ymd = d => d ? new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : '';
const endOfDay = v => v ? new Date(v + 'T23:59:59+05:30').toISOString() : null;
const lim = n => n == null ? 'Unlimited' : n;
const opt = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');
const act = async (fn, after) => { try { await fn(); } catch (e) { toast(e.message); return; } if (after) after(); };
const stopCharts = () => { charts.forEach(c => c.destroy()); charts = []; };

function drawTabs() { $('tabs').innerHTML = Object.entries(TABS).map(([k, v]) => `<button class="btn ${k === tab ? 'on' : ''}" data-tab="${k}">${v}</button>`).join(''); }
async function show(t) {
  tab = t; drawTabs(); stopCharts(); $('view').innerHTML = '<p class="note">Loading…</p>';
  try { await VIEWS[t](); } catch (e) { $('view').innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
}

const VIEWS = {
  async overview() {
    const o = await rpc('admin_overview');
    const cards = [['Registered restaurants', o.total], ['Active accounts', o.active_accounts], ['On free trial', o.trial], ['Paid subscribers', o.paid], ['Complimentary', o.complimentary], ['Expired or cancelled', o.expired], ['Suspended', o.suspended], ['Monthly recurring revenue', money(o.mrr)], ['New in 30 days', o.new_30d], ['Open tickets', o.open_tickets]];
    $('view').innerHTML = `${o.signups_open ? '' : '<p class="card bad"><b>New sign-ups are paused.</b> No active plan is marked as the default trial plan. Set one under Plans.</p>'}
      <div class="stats">${cards.map(([l, v]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>
      <p class="note">Revenue counts only plans marked paid (recorded offline or by the payment gateway). Complimentary plans and trials add nothing. Annual plans count as one twelfth per month, at today's plan price.</p>
      <div class="charts"><section class="card"><h2>Restaurants by plan</h2><div class="chart"><canvas id="c1"></canvas></div></section><section class="card"><h2>Sign-ups per week</h2><div class="chart"><canvas id="c2"></canvas></div></section></div>`;
    if (!window.Chart) return;
    const base = { responsive: true, maintainAspectRatio: false };
    charts.push(new Chart($('c1'), { type: 'doughnut', data: { labels: o.by_plan.map(p => p.name), datasets: [{ data: o.by_plan.map(p => p.count), backgroundColor: ['#047857', '#34d399', '#6ee7b7', '#a7f3d0', '#94a3b8'] }] }, options: base }));
    charts.push(new Chart($('c2'), { type: 'bar', data: { labels: o.signups_by_week.map(w => w.week), datasets: [{ label: 'New restaurants', data: o.signups_by_week.map(w => w.count), backgroundColor: '#047857' }] }, options: { ...base, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } } }));
  },

  async restaurants() {
    plans = await q(sb.from('subscription_plans').select('*').order('sort'));
    $('view').innerHTML = `<section class="card"><div class="row"><h2>Restaurants</h2><input id="search" type="search" placeholder="Search name, link or email" aria-label="Search"><select id="statusF" aria-label="Status">${opt([['all', 'All statuses'], ['trial', 'Trial'], ['active', 'Active'], ['past_due', 'Overdue'], ['expired', 'Expired'], ['cancelled', 'Cancelled'], ['suspended', 'Suspended']], 'all')}</select></div><div class="scroll" id="list"></div></section>`;
    $('search').oninput = () => { clearTimeout(VIEWS.t); VIEWS.t = setTimeout(VIEWS.fill, 250); };
    $('statusF').onchange = VIEWS.fill;
    await VIEWS.fill();
  },
  async fill() {
    const r = await rpc('admin_restaurants', { p_search: $('search').value, p_status: $('statusF').value, p_limit: 100, p_offset: 0 });
    restaurantRows = r.rows;
    const use = (n, max) => `${esc(n)}/${esc(lim(max))}`;
    $('list').innerHTML = `<p class="note">${esc(r.total)} found${r.total > r.rows.length ? ', showing the newest ' + esc(r.rows.length) : ''}</p><table><tr><th>Restaurant</th><th>Plan</th><th>Status</th><th>Ends</th><th>Tables</th><th>Menu</th><th>Team</th><th>Orders 30d</th><th>Joined</th><th></th></tr>${r.rows.map(x => { const s = x.state || {}, l = s.limits || {};
      return `<tr><td><b>${esc(x.name)}</b><br><small>${esc(x.slug)} · ${esc(x.email || '')}</small></td><td>${esc(s.plan_name || '')}<br><small>${esc(SOURCE[s.billing_source] || '')}</small></td><td><span class="tag ${STATUS[s.status] || 'mute'}">${esc(s.status || 'none')}</span></td><td>${esc(when(s.status === 'trial' ? s.trial_ends_at : s.current_period_end))}</td><td>${use(x.usage.tables, l.max_tables)}</td><td>${use(x.usage.menu_items, l.max_menu_items)}</td><td>${use(x.usage.members, l.max_members)}</td><td>${esc(x.usage.orders_30d)}</td><td>${esc(when(x.created_at))}</td><td><button class="btn" data-a="manage" data-id="${esc(x.id)}">Manage</button></td></tr>`; }).join('') || '<tr><td colspan="10" class="note">No restaurants match.</td></tr>'}</table>`;
  },

  async plans() {
    plans = await q(sb.from('subscription_plans').select('*').order('sort'));
    $('view').innerHTML = `<section class="card"><div class="row"><h2>Subscription plans</h2><button class="btn primary" data-a="plan" data-code="">New plan</button></div><p class="note">Changing a plan changes it for every restaurant on it. Limits apply to adding new things: nothing is deleted when a limit is lowered. Payments are not processed in this panel.</p><div class="scroll"><table><tr><th>Plan</th><th>Monthly</th><th>Annual</th><th>Trial</th><th>Tables</th><th>Menu</th><th>Team</th><th>Features</th><th>Status</th><th></th></tr>${plans.map(p => `<tr><td><b>${esc(p.name)}</b><br><small>${esc(p.code)}</small></td><td>${money(p.price_monthly)}</td><td>${money(p.price_annual)}</td><td>${esc(p.trial_days)} days${p.is_trial_default ? '<br><small>default for sign-ups</small>' : ''}</td><td>${esc(lim(p.max_tables))}</td><td>${esc(lim(p.max_menu_items))}</td><td>${esc(lim(p.max_members))}</td><td>${Object.entries(FEATURES).filter(([k]) => p.features[k]).map(([, v]) => esc(v)).join(', ')}</td><td><span class="tag ${p.active ? 'good' : 'mute'}">${p.active ? 'active' : 'hidden'}</span></td><td><button class="btn" data-a="plan" data-code="${esc(p.code)}">Edit</button></td></tr>`).join('')}</table></div></section>`;
  },

  async tickets() {
    $('view').innerHTML = `<section class="card"><div class="row"><h2>Support tickets</h2><select id="tf" aria-label="Filter">${opt([['live', 'Open and waiting'], ['open', 'Needs reply'], ['pending', 'Answered'], ['closed', 'Closed']], 'live')}</select></div><div class="scroll" id="tl"></div></section>`;
    $('tf').onchange = VIEWS.ticketList; await VIEWS.ticketList();
  },
  async ticketList() {
    const f = $('tf').value;
    let req = sb.from('support_tickets').select('id,subject,status,priority,updated_at,restaurants(name)').order('updated_at', { ascending: false }).limit(100);
    req = f === 'live' ? req.neq('status', 'closed') : req.eq('status', f);
    const rows = await q(req);
    $('tl').innerHTML = `<table><tr><th>Restaurant</th><th>Subject</th><th>Priority</th><th>Status</th><th>Updated</th><th></th></tr>${rows.map(t => `<tr><td>${esc(t.restaurants?.name || '')}</td><td>${esc(t.subject)}</td><td>${esc(t.priority)}</td><td><span class="tag ${t.status === 'open' ? 'warn' : t.status === 'pending' ? 'good' : 'mute'}">${esc(t.status)}</span></td><td>${esc(when(t.updated_at))}</td><td><button class="btn" data-a="ticket" data-id="${esc(t.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="6" class="note">Nothing here.</td></tr>'}</table>`;
  },

  async announcements() {
    const rows = await q(sb.from('announcements').select('*').order('created_at', { ascending: false }).limit(50));
    $('view').innerHTML = `<section class="card"><h2>New announcement</h2><p class="note">Shown at the top of every matching restaurant's staff screen until it ends or is switched off.</p><form id="annForm" class="form"><div class="two"><label>Title<input name="title" required minlength="3" maxlength="120"></label><label>Audience<select name="audience"><option value="all">All restaurants</option><option value="trial">Trial accounts</option><option value="paid">Paid subscribers</option></select></label><label>Style<select name="level"><option value="info">Information</option><option value="warning">Warning</option></select></label><label>Ends on (optional)<input name="ends" type="date"></label></div><label>Message<textarea name="body" rows="3" required maxlength="1000"></textarea></label><button class="btn primary">Publish</button></form></section>
      <section class="card"><h2>Announcements</h2><div class="scroll"><table><tr><th>Title</th><th>Audience</th><th>Starts</th><th>Ends</th><th>Status</th><th></th></tr>${rows.map(a => `<tr><td><b>${esc(a.title)}</b><br><small>${esc(a.body)}</small></td><td>${esc(a.audience)}</td><td>${esc(when(a.starts_at))}</td><td>${esc(when(a.ends_at) || 'none')}</td><td><span class="tag ${a.active ? 'good' : 'mute'}">${a.active ? 'on' : 'off'}</span></td><td><button class="btn" data-a="annToggle" data-id="${esc(a.id)}" data-on="${a.active}">${a.active ? 'Switch off' : 'Switch on'}</button> <button class="btn" data-a="annDel" data-id="${esc(a.id)}">Delete</button></td></tr>`).join('') || '<tr><td colspan="6" class="note">None yet.</td></tr>'}</table></div></section>`;
    $('annForm').onsubmit = e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target));
      act(() => q(sb.from('announcements').insert({ title: v.title.trim(), body: v.body.trim(), audience: v.audience, level: v.level, ends_at: endOfDay(v.ends), created_by: user.id })), () => { toast('Published'); show('announcements'); }); };
  },

  async audit() {
    const [rows, rs] = await Promise.all([q(sb.from('audit_logs').select('id,created_at,action,restaurant_id,details').like('action', 'ADMIN_%').order('id', { ascending: false }).limit(100)), q(sb.from('restaurants').select('id,name'))]);
    names = Object.fromEntries(rs.map(r => [r.id, r.name]));
    $('view').innerHTML = `<section class="card"><h2>Platform actions</h2><p class="note">Every plan, suspension, override and announcement change made from this panel.</p><div class="scroll"><table><tr><th>When</th><th>Action</th><th>Restaurant</th><th>Details</th></tr>${rows.map(r => `<tr><td>${esc(new Date(r.created_at).toLocaleString('en-IN'))}</td><td>${esc(r.action.replace('ADMIN_', '').replace(/_/g, ' ').toLowerCase())}</td><td>${esc(names[r.restaurant_id] || '')}</td><td><small>${esc(JSON.stringify(r.details || {}).slice(0, 220))}</small></td></tr>`).join('') || '<tr><td colspan="4" class="note">Nothing yet.</td></tr>'}</table></div></section>`;
  }
};

function manage(id) {
  const x = restaurantRows.find(r => r.id === id), s = x.state || {}, fo = x.feature_overrides || {}, lo = x.limit_overrides || {};
  const val = k => !(k in lo) ? '' : lo[k] === null ? 'unlimited' : lo[k];
  $('dlg').innerHTML = `<h2>${esc(x.name)}</h2><p class="note">${esc(x.slug)} · ${esc(x.email || '')} · ${esc(x.phone || '')}</p>
  <form id="subForm" class="form"><h3>Plan and status</h3><p class="note">Use "Paid offline" only after money has actually reached you (bank or UPI). This does not charge anyone.</p>
    <div class="two"><label>Plan<select name="plan">${opt(plans.filter(p => p.active || p.code === s.plan_code).map(p => [p.code, p.name]), s.plan_code)}</select></label>
    <label>Status<select name="status">${opt([['trial', 'Trial'], ['active', 'Active'], ['expired', 'Expired'], ['cancelled', 'Cancelled']], s.stored_status)}</select></label>
    <label>Billing<select name="interval">${opt([['monthly', 'Monthly'], ['annual', 'Annual']], s.interval)}</select></label>
    <label>If active, source<select name="source">${opt([['offline_paid', 'Paid offline'], ['complimentary', 'Complimentary']], s.billing_source === 'complimentary' ? 'complimentary' : 'offline_paid')}</select></label>
    <label>Trial ends<input name="trial" type="date" value="${esc(ymd(s.trial_ends_at))}"></label><label>Renews or ends<input name="period" type="date" value="${esc(ymd(s.current_period_end))}"></label></div>
    <label>Note (required: reason or payment reference)<input name="note" required minlength="3" maxlength="300"></label><button class="btn primary">Save plan and status</button></form>
  <form id="ovForm" class="form"><h3>Exceptions for this restaurant</h3><p class="note">Leave blank to follow the plan. Type a number, or "unlimited".</p>
    <div class="two">${Object.entries(LIMITS).map(([k, l]) => `<label>${l} (plan: ${esc(lim(s.limits?.[k]))})<input name="${k}" value="${esc(val(k))}" placeholder="plan default"></label>`).join('')}
    ${Object.entries(FEATURES).map(([k, l]) => `<label>${l}<select name="f_${k}">${opt([['', 'Follow plan'], ['true', 'Force on'], ['false', 'Force off']], k in fo ? String(fo[k]) : '')}</select></label>`).join('')}</div><button class="btn primary">Save exceptions</button></form>
  <form id="susForm" class="form"><h3>${x.active ? 'Suspend account' : 'Account suspended'}</h3>${x.active ? '<label>Reason<input name="reason" required minlength="3" maxlength="300"></label><button class="btn">Suspend</button><p class="note">Blocks new orders, bookings and changes. Guests see a neutral message. Data is kept.</p>' : `<p class="bad">${esc(s.suspended_reason || '')}</p><button class="btn primary">Reactivate</button>`}</form>
  <form id="payForm" class="form" autocomplete="off"><h3>Online bill payment (optional)</h3><p class="note">Loading…</p></form>
  <p><button class="btn" id="x">Close</button></p>`;
  payment(id);
  $('dlg').showModal(); $('x').onclick = () => $('dlg').close();
  const done = () => { $('dlg').close(); toast('Saved'); VIEWS.fill(); };
  $('subForm').onsubmit = e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target));
    act(() => rpc('admin_set_subscription', { p_restaurant: id, p_plan: v.plan, p_status: v.status, p_interval: v.interval, p_period_end: endOfDay(v.period), p_trial_end: endOfDay(v.trial), p_source: v.source, p_note: v.note }), done); };
  $('ovForm').onsubmit = e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)), limits = {}, features = {};
    for (const k of Object.keys(LIMITS)) { const t = v[k].trim().toLowerCase(); if (!t) continue; if (t === 'unlimited') limits[k] = null; else if (/^\d{1,6}$/.test(t)) limits[k] = +t; else return toast(`${LIMITS[k]}: enter a whole number or "unlimited"`); }
    for (const k of Object.keys(FEATURES)) if (v['f_' + k]) features[k] = v['f_' + k] === 'true';
    act(() => rpc('admin_set_overrides', { p_restaurant: id, p_features: features, p_limits: limits }), done); };
  $('susForm').onsubmit = e => { e.preventDefault(); const reason = e.target.elements.reason?.value || null;
    if (x.active && !confirm(`Suspend ${x.name}? Staff and guests will be blocked immediately.`)) return;
    act(() => rpc('admin_set_restaurant_active', { p_restaurant: id, p_active: !x.active, p_reason: reason }), done); };
}

async function payment(id) {
  const f = $('payForm');
  let a;
  try { a = await rpc('admin_payment_status', { p_restaurant: id }); } catch (e) { f.querySelector('.note').textContent = e.message; return; }
  const keep = a ? 'leave blank to keep' : '';
  f.innerHTML = `<h3>Online bill payment (optional)</h3><p class="note">Adds "Pay now" to this restaurant's bills. Money goes to the restaurant's own Razorpay account. ${a ? `Saved key: ${esc(a.key_id)}` : 'Not set up.'}</p>
    <label><input type="checkbox" name="enabled" ${a?.enabled ? 'checked' : ''}> Allow online payment</label>
    <div class="two"><label>Razorpay Key ID<input name="key_id" placeholder="${keep || 'rzp_test_…'}"></label><label>Key Secret<input name="key_secret" type="password" autocomplete="new-password" placeholder="${keep}"></label>
    <label>Webhook secret<input name="webhook_secret" type="password" autocomplete="new-password" placeholder="${keep}"></label></div>
    <p class="note" style="overflow-wrap:anywhere">Webhook URL for payment_link.paid:<br>${esc(SUPABASE_URL)}/functions/v1/bill-payment-webhook?r=${esc(id)}</p>
    <button class="btn primary">Save payment settings</button>`;
  f.onsubmit = e => { e.preventDefault(); const v = Object.fromEntries(new FormData(f));
    act(() => rpc('admin_set_payment', { p_restaurant: id, p_enabled: f.elements.enabled.checked, p_key_id: v.key_id, p_key_secret: v.key_secret, p_webhook_secret: v.webhook_secret }), () => { toast('Saved'); payment(id); }); };
}

function editPlan(code) {
  const p = plans.find(x => x.code === code) || { features: {}, trial_days: 14, active: true, sort: plans.length + 1, price_monthly: 0, price_annual: 0 };
  $('dlg').innerHTML = `<h2>${code ? 'Edit ' + esc(p.name) : 'New plan'}</h2><form id="planForm" class="form"><div class="two">
    <label>Code<input name="code" value="${esc(p.code || '')}" ${code ? 'readonly' : ''} required pattern="[a-z0-9_]{2,30}"></label><label>Name<input name="name" value="${esc(p.name || '')}" required minlength="2"></label>
    <label>Monthly price (₹)<input name="price_monthly" type="number" min="0" step="0.01" value="${esc(p.price_monthly)}" required></label><label>Annual price (₹)<input name="price_annual" type="number" min="0" step="0.01" value="${esc(p.price_annual)}" required></label>
    <label>Free trial days (0 to 90)<input name="trial_days" type="number" min="0" max="90" value="${esc(p.trial_days)}" required></label><label>Display order<input name="sort" type="number" value="${esc(p.sort)}"></label>
    ${Object.entries(LIMITS).map(([k, l]) => `<label>${l} (blank = unlimited)<input name="${k}" type="number" min="0" value="${esc(p[k] ?? '')}"></label>`).join('')}
    <label>Razorpay plan id, monthly<input name="razorpay_plan_monthly" value="${esc(p.razorpay_plan_monthly || '')}" placeholder="later"></label><label>Razorpay plan id, annual<input name="razorpay_plan_annual" value="${esc(p.razorpay_plan_annual || '')}" placeholder="later"></label></div>
    <div class="row">${Object.entries(FEATURES).map(([k, l]) => `<label><input type="checkbox" name="f_${k}" ${p.features[k] ? 'checked' : ''}> ${l}</label>`).join('')}</div>
    <div class="row"><label><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> Available to assign</label><label><input type="checkbox" name="is_trial_default" ${p.is_trial_default ? 'checked' : ''}> Default plan for new sign-ups</label></div>
    <div class="row"><button class="btn primary">Save plan</button><button type="button" class="btn" id="x">Cancel</button></div></form>`;
  $('dlg').showModal(); $('x').onclick = () => $('dlg').close();
  $('planForm').onsubmit = e => { e.preventDefault(); const f = e.target, v = Object.fromEntries(new FormData(f));
    const body = { code: v.code, name: v.name, price_monthly: +v.price_monthly, price_annual: +v.price_annual, trial_days: +v.trial_days, sort: +v.sort || 0, active: f.elements.active.checked, is_trial_default: f.elements.is_trial_default.checked,
      razorpay_plan_monthly: v.razorpay_plan_monthly, razorpay_plan_annual: v.razorpay_plan_annual, features: Object.fromEntries(Object.keys(FEATURES).map(k => [k, f.elements['f_' + k].checked])) };
    for (const k of Object.keys(LIMITS)) body[k] = v[k] === '' ? null : +v[k];
    act(() => rpc('admin_save_plan', { p: body }), () => { $('dlg').close(); toast('Plan saved'); show('plans'); }); };
}

async function openTicket(id) {
  const [t] = await q(sb.from('support_tickets').select('id,subject,status,restaurants(name)').eq('id', id));
  const msgs = await q(sb.from('ticket_messages').select('author_kind,body,created_at').eq('ticket_id', id).order('created_at'));
  $('dlg').innerHTML = `<h2>${esc(t.subject)}</h2><p class="note">${esc(t.restaurants?.name || '')} · ${esc(t.status)}</p>${msgs.map(m => `<div class="msg ${esc(m.author_kind)}"><small>${m.author_kind === 'platform' ? 'DineDesk support' : 'Restaurant'} · ${esc(new Date(m.created_at).toLocaleString('en-IN'))}</small>${esc(m.body).replace(/\n/g, '<br>')}</div>`).join('')}
    <form id="reply" class="form"><label>Reply<textarea name="body" rows="3" required maxlength="2000"></textarea></label><div class="row"><button class="btn primary">Send reply</button>${['open', 'pending', 'closed'].filter(s => s !== t.status).map(s => `<button type="button" class="btn" data-set="${s}">Mark ${s}</button>`).join('')}<button type="button" class="btn" id="x">Back</button></div></form>`;
  $('dlg').showModal(); $('x').onclick = () => $('dlg').close();
  $('reply').onsubmit = e => { e.preventDefault(); act(() => rpc('reply_ticket', { p_ticket: id, p_body: e.target.elements.body.value }), () => { openTicket(id); VIEWS.ticketList(); }); };
  $('reply').onclick = e => { const b = e.target.closest('button[data-set]'); if (b) act(() => rpc('set_ticket_status', { p_ticket: id, p_status: b.dataset.set }), () => { $('dlg').close(); VIEWS.ticketList(); }); };
}

document.addEventListener('click', e => {
  const t = e.target.closest('[data-tab]'); if (t) return show(t.dataset.tab);
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const { a, id, code } = b.dataset;
  if (a === 'manage') manage(id);
  if (a === 'plan') editPlan(code);
  if (a === 'ticket') act(() => openTicket(id));
  if (a === 'annToggle') act(() => q(sb.from('announcements').update({ active: b.dataset.on !== 'true' }).eq('id', id)), () => show('announcements'));
  if (a === 'annDel' && confirm('Delete this announcement?')) act(() => q(sb.from('announcements').delete().eq('id', id)), () => show('announcements'));
});
$('out').onclick = signOut;
(async () => {
  user = await requirePlatformAdmin();
  $('who').textContent = user.email;
  show('overview');
})();
