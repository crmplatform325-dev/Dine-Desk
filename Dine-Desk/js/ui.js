// Shared helpers
const $ = id => document.getElementById(id);
const esc = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const money = n => '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  load: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
};
const icons = () => window.lucide && lucide.createIcons();
let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').textContent = '', 3000);
}
if (store.get('theme')) document.documentElement.dataset.theme = store.get('theme');
const getSettings = () => ({ prefix: 'DD-', gstin: '', footer: 'Thank you for dining with us', paper: '80', pay: ['Cash', 'UPI', 'Debit card', 'Credit card'], auto: false, sound: true, off: [], ...store.load('dd_settings', {}) });
const shopName = () => store.load('dd_site', {}).name || 'Spice Courtyard';
function notify(type, text) {
  if (getSettings().off.includes(type)) return;
  store.set('dd_notes', JSON.stringify([...store.load('dd_notes', []), { id: Date.now() + Math.random(), type, text, at: Date.now(), read: false }].slice(-200)));
}
function beep() {
  try { const c = new AudioContext(), o = c.createOscillator(); o.connect(c.destination); o.frequency.value = 880; o.start(); o.stop(c.currentTime + 0.15); } catch {}
}
