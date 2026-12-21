// Shows the plan status and platform announcements at the top of staff screens (needs ui.js, supabase-client.js, api.js).
// The database enforces the real limits; this only explains them. All text from the server is escaped before display.
async function planBanner(me) {
  try {
    const [sub, notes] = await Promise.all([rpc('my_subscription'), rpc('my_announcements')]);
    const owner = me.role === 'owner', billing = owner ? ' <a href="billing.html">Plan and billing</a>' : ' Ask the owner to renew.';
    const rows = [];
    if (sub) {
      const d = sub.days_left, s = sub.status;
      if (s === 'suspended') rows.push(`<p class="bad"><b>Account suspended.</b> New orders and bookings are blocked. Contact DineDesk support.${owner ? ' <a href="billing.html">Open a ticket</a>' : ''}</p>`);
      else if (s === 'expired' || s === 'cancelled') rows.push(`<p class="bad"><b>Your subscription is not active.</b> New orders, bookings and menu changes are blocked. Existing bills can still be settled.${billing}</p>`);
      else if (s === 'past_due') rows.push(`<p class="warn"><b>Your plan period has ended.</b> Orders keep working for a short grace period.${billing}</p>`);
      else if (s === 'trial' && d <= 7) rows.push(`<p class="warn"><b>Your free trial ends in ${esc(Math.max(d, 0))} day${d === 1 ? '' : 's'}.</b>${billing}</p>`);
      else if (s === 'active' && d <= 5 && sub.current_period_end) rows.push(`<p class="warn"><b>Your plan renews or ends in ${esc(Math.max(d, 0))} day${d === 1 ? '' : 's'}.</b>${billing}</p>`);
    }
    const seen = new Set(store.load('dd_seen_notes', []));
    (notes || []).filter(n => !seen.has(n.id)).forEach(n => rows.push(`<p class="${n.level === 'warning' ? 'warn' : 'good'}"><b>${esc(n.title)}</b> ${esc(n.body)} <button class="btn" data-seen="${esc(n.id)}">Dismiss</button></p>`));
    const html = rows.filter(Boolean).join('');
    if (!html) return;
    const box = document.createElement('div');
    box.className = 'banner'; box.setAttribute('role', 'status'); box.innerHTML = html;
    box.addEventListener('click', e => {
      const b = e.target.closest('button[data-seen]');
      if (!b) return;
      store.set('dd_seen_notes', JSON.stringify([...seen, b.dataset.seen].slice(-100)));
      b.closest('p').remove(); if (!box.querySelector('p')) box.remove();
    });
    (document.querySelector('header') || document.body).after(box);
  } catch (e) { /* the banner is a courtesy: never block the screen */ }
}
