// Redirects to sign-in or the right screen. Returns { id, slug, name, role } for the signed-in team member.
async function requireRole(allowed) {
  const stop = (to, why) => { if (to) location.href = to; else document.body.textContent = why; throw new Error(why); };
  if (!sb) stop(null, 'Supabase is not configured. See js/config.js.');
  // getSession reads the stored login without a server call. Row Level Security still checks every query.
  const { data: { session } } = await sb.auth.getSession();
  if (!session) stop('auth.html', 'Sign in');
  const m = await cachedRole(session.user.id);
  if (!m) stop('onboarding.html', 'Onboarding');
  if (!allowed.includes(m.role)) stop(HOME[m.role], 'Wrong role');
  brandHeader(m.name, m.logo_url);
  return m;
}
// Remembers the role for this tab so each screen starts at once, then refreshes it in the background.
async function cachedRole(uid) {
  const key = 'dd_role_' + uid;
  const fresh = async () => {
    const m = await myRole();
    try { m ? sessionStorage.setItem(key, JSON.stringify(m)) : sessionStorage.removeItem(key); } catch { /* storage blocked */ }
    return m;
  };
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(key)); } catch { /* ignore */ }
  if (!saved) return fresh();
  fresh().catch(() => {});
  return saved;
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
const signOut = async () => { await sb.auth.signOut(); try { sessionStorage.clear(); } catch {} location.href = 'auth.html'; };
