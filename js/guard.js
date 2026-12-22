// Redirects to sign-in or the right screen. Returns { id, slug, name, role } for the signed-in team member.
async function requireRole(allowed) {
  const stop = (to, why) => { if (to) location.href = to; else document.body.textContent = why; throw new Error(why); };
  if (!sb) stop(null, 'Supabase is not configured. See js/config.js.');
  const { data: { user } } = await sb.auth.getUser();
  if (!user) stop('auth.html', 'Sign in');
  const m = await myRole();
  if (!m) stop('onboarding.html', 'Onboarding');
  if (!allowed.includes(m.role)) stop(HOME[m.role], 'Wrong role');
  brandHeader(m.name, m.logo_url);
  return m;
}
function brandHeader(name, logo) {
  const h = document.querySelector('header .grow');
  if (h) h.innerHTML = (logo ? `<img class="logo" src="${esc(logo)}" alt="">` : '') + esc(name);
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
