const STATUS = [['new', 'New'], ['confirmed', 'Confirmed'], ['preparing', 'Preparing'], ['ready', 'Ready'], ['served', 'Served'], ['completed', 'Completed']];
const kpi = (label, value, sub, cls = '') => `<div class="card kpi"><small>${label}</small><b class="${cls}">${value}</b><span>${sub}</span></div>`;
const ago = d => { const m = Math.round((Date.now() - new Date(d)) / 6e4); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : new Date(d).toLocaleDateString('en-IN'); };
const q = async p => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
(async () => {
  const me = await requireRole(['owner', 'cashier', 'waiter']), money$ = me.role !== 'waiter';
  $('who').textContent = me.role;
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  const [orders, reqs] = await Promise.all([
    q(sb.from('orders').select('id,order_no,status,type,total,created_at,restaurant_tables(code),payments(amount)').eq('restaurant_id', me.id).neq('status', 'cancelled').gte('created_at', midnight.toISOString()).order('created_at', { ascending: false }).limit(500)),
    q(sb.from('customer_requests').select('id,type,created_at,restaurant_tables(code)').eq('restaurant_id', me.id).eq('status', 'open').order('created_at'))
  ]).catch(e => (toast(e.message), [[], []]));
  const sales = orders.reduce((n, o) => n + +o.total, 0), got = orders.reduce((n, o) => n + o.payments.reduce((a, p) => a + +p.amount, 0), 0);
  const open = orders.filter(o => ['new', 'confirmed', 'preparing', 'ready'].includes(o.status)).length;
  const count = s => orders.filter(o => o.status === s).length, top = Math.max(1, ...STATUS.map(([s]) => count(s)));
  $('dash').innerHTML = `
  <div class="stats4">${kpi("Today's orders", orders.length, 'Since midnight', 'blue')}${money$ ? kpi("Today's sales", money(sales), 'Excluding cancelled orders', 'green') : ''}${kpi('Open orders', open, 'New, preparing or ready', 'orange')}${kpi('Guest requests', reqs.length, 'Waiting for staff')}</div>
  <div><div class="sect"><h2>Order pipeline (today)</h2></div><div class="pipe">${STATUS.map(([s, l]) => `<div class="card"><small>${l}</small><b>${count(s)}</b><div class="bar"><i style="width:${count(s) / top * 100}%"></i></div></div>`).join('')}</div></div>
  <div class="two-col">
    <div><div class="sect"><h2>Recent orders</h2><a href="live-staff.html">View all →</a></div><div class="card">${orders.slice(0, 5).map(o => `<div class="rowline"><div><b>${esc(o.order_no)}</b><br><small>${esc(o.restaurant_tables?.code ? 'Table ' + o.restaurant_tables.code : o.type)} · ${ago(o.created_at)}</small></div><span class="pill ${esc(o.status)}">${esc(o.status)}</span>${money$ ? `<b>${money(o.total)}</b>` : ''}</div>`).join('') || '<p class="note" style="padding:16px">No orders yet today.</p>'}</div></div>
    <div><div class="sect"><h2>Guest requests</h2><a href="live-staff.html">View all →</a></div><div class="card">${reqs.slice(0, 5).map(r => `<div class="rowline"><div><b>${esc(r.restaurant_tables?.code || '')}</b><br><small>${esc(r.type)}</small></div><small>${ago(r.created_at)}</small></div>`).join('') || '<p class="note" style="padding:16px">No requests.</p>'}</div></div>
  </div>
  ${money$ ? `<div><div class="sect"><h2>Sales &amp; operations (today)</h2></div><div class="stats4">${kpi('Collected', money(got), 'Payments received', 'green')}${kpi('Still to collect', money(Math.max(0, sales - got)), 'Unpaid on today\'s orders', 'orange')}${kpi('Bills', orders.length, 'Orders billed today')}${kpi('Average order', money(orders.length ? sales / orders.length : 0), 'Sales per order')}</div></div>` : ''}`;
})();
