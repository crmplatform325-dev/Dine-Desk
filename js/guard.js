// Redirects to sign-in or the right screen. Returns { id, slug, name, role } for the signed-in team member.
async function requireRole(allowed) {
  const stop = (to, why) => { if (to) location.href = to; else document.body.textContent = why; throw new Error(why); };
  if (!sb) stop(null, 'Supabase is not configured. See js/config.js.');
  const { data: { user } } = await sb.auth.getUser();
  if (!user) stop('auth.html', 'Sign in');
  const m = await myRole();
  if (!m) stop('onboarding.html', 'Onboarding');
  if (!allowed.includes(m.role)) stop(HOME[m.role], 'Wrong role');
  brandHeader(m.name, m.logo_url, m.role === 'owner' ? 'live-profile.html' : null);
  staffNav(m.role);
  return m;
}
function brandHeader(name, logo, href) {
  const h = document.querySelector('header .grow');
  if (!h) return;
  if (href) h.dataset.href = href;
  const inner = (logo ? `<img class="logo" src="${esc(logo)}" alt="">` : '') + esc(name);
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

// Page links for the team, shown under the header on every staff screen.
function staffNav(role) {
  const h = document.querySelector('header');
  if (!h || document.getElementById('nav') || role === 'kitchen') return;
  const owner = role === 'owner', pay = owner || role === 'cashier';
  const links = [['live-staff.html', 'Orders', 1], ['live-pos.html', 'New order', 1], ['live-bills.html', 'Bills', pay], ['live-profile.html', 'Profile', owner], ['live-menu.html', 'Menu', owner], ['live-qr.html', 'QR code', owner], ['live-offers.html', 'Offers', owner], ['live-team.html', 'Team and logo', owner], ['billing.html', 'Plan and billing', owner]];
  const here = location.pathname.split('/').pop() || 'live-staff.html';
  h.insertAdjacentHTML('afterend', `<nav id="nav" class="tabs" aria-label="Pages">${links.filter(l => l[2]).map(([href, t]) => `<a href="${href}" ${href === here ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`);
}
