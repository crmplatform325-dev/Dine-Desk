// Vercel build step: copies the public site into dist/ and writes js/config.js from environment variables.
// Only the browser files are published. supabase/, docs/ and scripts/ never leave the repository.
//   SUPABASE_URL, SUPABASE_ANON_KEY  required (Project Settings > API in Supabase)
//   EXCLUDE_DEMO=1                   leave out the old browser-storage demo screens
//   ALLOW_EMPTY_CONFIG=1             build without Supabase keys (the screens will say "not configured")
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'dist');
const fail = msg => { console.error('\nBuild stopped: ' + msg + '\n'); process.exit(1); };

const url = (process.env.SUPABASE_URL || '').trim(), key = (process.env.SUPABASE_ANON_KEY || '').trim();
if (!process.env.ALLOW_EMPTY_CONFIG) {
  if (!url || !key) fail('set SUPABASE_URL and SUPABASE_ANON_KEY in the Vercel project settings (Environment Variables).');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/.test(url)) fail('SUPABASE_URL should look like https://your-project-ref.supabase.co (no trailing slash or path).');
}
// Refuse a secret key: anything in config.js is public.
if (key.startsWith('sb_secret_')) fail('SUPABASE_ANON_KEY holds a secret key. Use the anon / publishable key. Never publish a secret key.');
if (key.split('.').length === 3) {
  try { if (JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'service_role') fail('SUPABASE_ANON_KEY is a service_role key. That key bypasses all security. Use the anon key instead, and rotate the service_role key because it has now been pasted into a build setting.'); } catch (e) { if (e.message === 'process.exit') throw e; }
}

const DEMO = ['index', 'pos', 'menu', 'tables', 'reservations', 'orders', 'kitchen', 'customers', 'offers', 'feedback', 'reports', 'notifications', 'settings', 'site', 'website', 'book', 'order'].map(n => n + '.html');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
let pages = 0;
for (const f of fs.readdirSync(root)) {
  if (!f.endsWith('.html')) continue;
  if (process.env.EXCLUDE_DEMO === '1' && DEMO.includes(f)) continue;
  // Open the database connection early on pages that use it
  let html = fs.readFileSync(path.join(root, f), 'utf8');
  if (url && html.includes('js/config.js')) html = html.replace('<head>', `<head>\n<link rel="preconnect" href="${url}" crossorigin>`);
  fs.writeFileSync(path.join(out, f), html); pages++;
}
for (const d of ['css', 'js']) fs.cpSync(path.join(root, d), path.join(out, d), { recursive: true });
fs.writeFileSync(path.join(out, 'js', 'config.js'), `// Generated at build time from environment variables. Public values only.\nconst SUPABASE_URL = ${JSON.stringify(url)};\nconst SUPABASE_ANON_KEY = ${JSON.stringify(key)};\n`);
console.log(`DineDesk build: ${pages} pages copied to dist/` + (process.env.EXCLUDE_DEMO === '1' ? ' (demo screens left out)' : '') + (url ? '' : ' (WARNING: no Supabase config)'));
