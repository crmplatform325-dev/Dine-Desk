// Thin client for the server functions (needs supabase-client.js). Prices and totals always come from the server.
async function rpc(name, args) {
  if (!sb) throw new Error('Supabase is not configured. See js/config.js.');
  const { data, error } = await sb.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}
const lines = cart => cart.map(l => ({ menu_item_id: l.id, variant_id: l.variantId || null, addon_ids: l.addonIds || [], qty: l.qty }));
const api = {
  // Staff
  placeOrder: (rid, o) => rpc('place_order', { p_restaurant: rid, p_type: o.type, p_table: o.table || null, p_items: lines(o.cart), p_note: o.note || null, p_customer: o.customer || null, p_phone: o.phone || null, p_address: o.address || null, p_discount_pct: o.discountPct || 0, p_coupon: o.coupon || null, p_key: o.key || crypto.randomUUID(), p_send: !!o.send }),
  acceptOrder: id => rpc('accept_order', { p_order: id }),
  recordPayment: (id, method, amount, key = crypto.randomUUID()) => rpc('record_payment', { p_order: id, p_method: method, p_amount: amount, p_key: key }),
  refund: (paymentId, amount, reason) => rpc('refund_payment', { p_payment: paymentId, p_amount: amount, p_reason: reason }),
  cancelOrder: (id, reason) => rpc('cancel_order', { p_order: id, p_reason: reason }),
  openSession: tableId => rpc('open_table_session', { p_table: tableId }), // returns the token once
  invite: (email, role) => rpc('invite_member', { p_email: email, p_role: role }),
  // Guests (no account)
  menu: slug => rpc('get_public_menu', { p_slug: slug }),
  guestOrder: (slug, table, token, cart, note, name, phone) => rpc('place_public_order', { p_slug: slug, p_table: table, p_token: token, p_items: lines(cart), p_note: note || null, p_key: crypto.randomUUID(), p_name: name || null, p_phone: phone || null }),
  guestRequest: (slug, table, token, type) => rpc('create_customer_request', { p_slug: slug, p_table: table, p_token: token, p_type: type }),
  slots: (slug, date, guests) => rpc('reservation_slots', { p_slug: slug, p_date: date, p_guests: guests }),
  book: (slug, b) => rpc('request_reservation', { p_slug: slug, p_name: b.name, p_phone: b.phone, p_email: b.email || null, p_guests: b.guests, p_occasion: b.occasion || null, p_notes: b.notes || null, p_start: b.start }),
  feedback: (orderId, f) => rpc('submit_feedback', { p_order: orderId, p_overall: f.overall, p_food: f.food, p_service: f.service, p_ambience: f.ambience, p_comment: f.comment || null })
};
// Live updates for staff screens, filtered to one restaurant and protected by the same RLS rules
function listen(rid, tables, onChange) {
  const ch = sb.channel('rt-' + rid);
  tables.forEach(table => ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: `restaurant_id=eq.${rid}` }, e => onChange(table, e)));
  return ch.subscribe();
}
