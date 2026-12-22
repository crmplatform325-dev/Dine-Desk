const forms = ['login', 'register', 'forgot', 'reset'];
const show = id => forms.forEach(f => $(f).hidden = f !== id);
const fields = f => Object.fromEntries(new FormData(f));
const busy = (f, on) => f.querySelectorAll('button').forEach(b => b.disabled = on);
function nav() { const id = location.hash.slice(1); if (forms.includes(id) && id !== 'reset') show(id); }
window.onhashchange = nav; nav();
if (!sb) { $('setup').hidden = false; forms.forEach(f => $(f).querySelector('button').disabled = true); }
else {
  sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') show('reset'); });
  async function route() {
    const { data: { session } } = await sb.auth.getSession();
    const user = session?.user;
    if (!user) return;
    if (!user.email_confirmed_at) { await sb.auth.signOut(); return toast('Verify your email first. Check your inbox.'); }
    if (user.app_metadata?.platform_admin) { location.href = 'admin.html'; return; }
    const m = await myRole();
    location.href = m ? HOME[m.role] : 'onboarding.html';
  }
  const run = (id, fn) => $(id).onsubmit = async e => {
    e.preventDefault(); busy(e.target, true);
    try { await fn(fields(e.target)); } catch (err) { toast(err.message || 'Something went wrong. Try again.'); }
    busy(e.target, false);
  };
  run('login', async v => { const { error } = await sb.auth.signInWithPassword(v); if (error) throw error; await route(); });
  run('register', async v => {
    const { error } = await sb.auth.signUp({ email: v.email, password: v.password, options: { data: { name: v.name }, emailRedirectTo: new URL('auth.html', location.href).href } });
    if (error) throw error; toast('Check your email to verify your account, then sign in.'); show('login');
  });
  run('forgot', async v => { const { error } = await sb.auth.resetPasswordForEmail(v.email, { redirectTo: new URL('auth.html', location.href).href }); if (error) throw error; toast('If that email has an account, a reset link is on its way.'); });
  run('reset', async v => { const { error } = await sb.auth.updateUser({ password: v.password }); if (error) throw error; toast('Password updated'); await route(); });
  if (!location.hash.includes('type=recovery')) route();
}
