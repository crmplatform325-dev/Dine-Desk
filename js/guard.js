// Redirects to sign-in or the right screen. Returns { id, slug, name, role } for the signed-in team member.
async function requireRole(allowed) {
  const stop = (to, why) => { if (to) location.href = to; else document.body.textContent = why; throw new Error(why); };
  if (!sb) stop(null, 'Supabase is not configured. See js/config.js.');
  const { data: { user } } = await sb.auth.getUser();
  if (!user) stop('auth.html', 'Sign in');
  const m = await myRole();
  if (!m) stop('onboarding.html', 'Onboarding');
  if (!allowed.includes(m.role)) stop(HOME[m.role], 'Wrong role');
  buildShell(m);
  brandHeader(m.name, m.logo_url, m.role === 'owner' ? 'live-profile.html' : null);
  return m;
}
function brandHeader(name, logo, href) {
  const h = document.getElementById('sbBrand') || document.querySelector('header .grow');
  if (!h) return;
  if (href) h.dataset.href = href;
  const inner = (logo ? `<img class="logo" src="${esc(logo)}" alt="">` : '') + `<span class="sb-name">${esc(name)}</span>`;
  h.innerHTML = h.dataset.href ? `<a class="brand" href="${esc(h.dataset.href)}" title="Restaurant profile">${inner}</a>` : inner;
}
// Platform admins are marked on the server (app_metadata). getUser() asks the server, so a stale token cannot fake it.
async function requirePlatformAdmin() {
  const stop = (to, why) => { if (to) location.href = to; else document.body.textContent = why; throw new Error(why); };
  if (!sb) stop(null, 'Supabase is not configured. See js/config.js.');
  const { data: { user } } = await sb.auth.getUser();
  if (!user) stop('auth.html', 'Sign in');
  if (!user.app_metadata?.platform_admin) stop(null, 'Platform admins only');
  return user;
}
const signOut = async () => { await sb.auth.signOut(); location.href = 'auth.html'; };

// App shell for staff screens: sidebar with grouped pages, page title bar, new-order button and user card.
const ICON = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  list: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  table: '<rect x="3" y="5" width="18" height="6" rx="1"/><path d="M6 11v8M18 11v8M10 11v4M14 11v4"/>',
  pot: '<path d="M4 11h16v2a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6zM8 11V8a4 4 0 0 1 8 0v3"/>',
  plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>',
  book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1"/>',
  store: '<path d="M4 9l1-5h14l1 5M4 9v11h16V9M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9M10 20v-5h4v5"/>',
  qr: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3M21 14v7h-4M14 21h.01"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M21 20a6 6 0 0 0-4-5.6"/>'
};
const svg = n => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;
function buildShell(m) {
  const header = document.querySelector('header');
  if (!header || document.getElementById('sidebar')) return;
  const role = m.role, O = ['owner'], OC = ['owner', 'cashier'], FRONT = ['owner', 'cashier', 'waiter'];
  const groups = [
    ['Main', [['live-dashboard.html', 'Dashboard', 'grid', FRONT], ['live-staff.html', 'Orders', 'list', FRONT], ['live-tables.html', 'Tables', 'table', O], ['live-kitchen.html', 'Kitchen', 'pot', ['owner', 'kitchen']]]],
    ['Sales & operations', [['live-pos.html', 'New order', 'plus', FRONT], ['live-bills.html', 'Bills & payments', 'card', OC], ['live-menu.html', 'Menu', 'book', O], ['live-offers.html', 'Offers', 'tag', O]]],
    ['Restaurant', [['live-profile.html', 'Profile', 'store', O], ['live-qr.html', 'QR code', 'qr', O], ['billing.html', 'Plan and billing', 'layers', O]]],
    ['People', [['live-team.html', 'Team and logo', 'users', O]]]
  ];
  const here = location.pathname.split('/').pop() || 'live-staff.html';
  const nav = groups.map(([g, items]) => {
    const vis = items.filter(i => i[3].includes(role));
    return vis.length ? `<p class="sb-group">${g}</p>${vis.map(([href, t, ic]) => `<a class="sb-link" href="${href}" ${href === here ? 'aria-current="page"' : ''}>${svg(ic)}<span>${t}</span></a>`).join('')}` : '';
  }).join('');
  const side = document.createElement('aside');
  side.id = 'sidebar'; side.className = 'sb';
  side.innerHTML = `<div id="sbBrand" class="sb-top"></div><nav class="sb-nav" aria-label="Pages">${nav}</nav>
    <div class="sb-foot">${FRONT.includes(role) ? `<a class="btn primary sb-add" href="live-pos.html">+ New order</a>` : ''}
    <div class="sb-user"><span class="sb-av" id="sbAv">?</span><div><b id="sbWho"></b><small>${role[0].toUpperCase() + role.slice(1)}</small></div></div></div>`;
  const content = document.createElement('div');
  content.className = 'content';
  const root = document.createElement('div');
  root.className = 'shell';
  root.append(side, content);
  document.body.prepend(root);
  // page title bar: keep the page's own title, else take it from the tab title
  const grow = header.querySelector('.grow');
  const title = (grow?.textContent.trim()) || document.title.split(' · ')[0];
  const out = header.querySelector('#out'), who = header.querySelector('#who');
  header.className = 'topbar';
  header.innerHTML = `<h1 class="ptitle">${esc(title)}</h1>`;
  if (who) { who.hidden = true; side.append(who); }
  const foot = side.querySelector('.sb-user');
  const btn = out || Object.assign(document.createElement('button'), { id: 'out', onclick: signOut });
  btn.className = 'sb-out'; btn.textContent = 'Sign out';
  foot.append(btn);
  content.append(header, ...document.querySelectorAll('body > main'));
  document.body.classList.add('has-shell');
  sb.auth.getUser().then(async ({ data: { user } }) => {
    const { data } = await sb.from('users').select('name').maybeSingle();
    const name = data?.name || user?.email?.split('@')[0] || 'You';
    $('sbWho').textContent = name; $('sbAv').textContent = name.trim().slice(0, 2).toUpperCase();
  }).catch(() => {});
}
