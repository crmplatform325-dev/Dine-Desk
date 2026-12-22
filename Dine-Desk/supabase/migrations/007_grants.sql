-- Explicit privileges. Newer Supabase projects no longer hand out table and function access automatically,
-- so every role gets exactly what it needs here. Row Level Security and the function bodies still decide who may do what.
grant usage on schema public to anon, authenticated, service_role;

-- Signed-in users: table access is limited by the Row Level Security policies. Anonymous visitors get no table access.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;

-- Staff functions: signed-in users only (each function also checks the caller's role)
grant execute on function place_order, accept_order, open_table_session, close_table_session, record_payment, refund_payment, cancel_order, invite_member, resolve_request, create_restaurant to authenticated;

-- Guest functions: anyone, protected by table-session tokens, validation and rate limits inside the functions
grant execute on function get_public_menu, place_public_order, create_customer_request, reservation_slots, request_reservation, get_reservation, cancel_reservation, submit_feedback, session_orders to anon, authenticated;
