-- Rate limiting: only the server (service role) can consume, and limits hold.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

set local role service_role;
select ok(consume_rate_limit('test:a', 2, 60), 'first request in a window is allowed');
select ok(consume_rate_limit('test:a', 2, 60), 'second request within the limit is allowed');
select ok(not consume_rate_limit('test:a', 2, 60), 'third request over the limit is refused');
select ok(consume_rate_limit('test:b', 2, 60), 'limits are counted per key');
reset role;

update rate_limits set window_start = now() - interval '2 minutes' where key = 'test:a';
set local role service_role;
select ok(consume_rate_limit('test:a', 2, 60), 'a new window starts after the old one expires');
reset role;

set local role authenticated;
select throws_ok($$ select consume_rate_limit('test:c', 5, 60) $$, '42501', null, 'signed-in users cannot touch rate limits');
reset role;

select * from finish();
rollback;
