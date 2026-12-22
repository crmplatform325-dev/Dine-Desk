-- Run in the Supabase SQL editor after two test users have each created a restaurant.
-- Replace the two UUIDs with the users' ids (Authentication > Users). Expected results are in comments.
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"USER_A_UUID"}', true);
select count(*) from restaurants;        -- 1 (only A's)
select count(*) from restaurant_tables;  -- only A's tables
update restaurants set name = 'x' where id = 'RESTAURANT_B_UUID';  -- UPDATE 0
insert into payments (restaurant_id, order_id, method, amount) values (gen_random_uuid(), gen_random_uuid(), 'cash', 1);  -- error: row-level security
rollback;
