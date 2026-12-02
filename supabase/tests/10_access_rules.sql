-- Access rule and sync trigger tests. Run with supabase/tests/run.sh.
-- Each block acts as a signed-in user by setting the role and JWT claims the
-- way Supabase does for a request. Any failed ASSERT stops the run.

\set ON_ERROR_STOP 1
set client_min_messages = warning;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'ann@example.test', '{"display_name":"Ann"}'),
  ('00000000-0000-0000-0000-00000000000b', 'ben@example.test', '{"display_name":"Ben"}'),
  ('00000000-0000-0000-0000-00000000000c', 'cat@example.test', '{}');

create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p)::text, false);
  select set_config('role', 'authenticated', false);
$$;
create function pg_temp.as_admin() returns void language sql as $$
  select set_config('role', 'postgres', false);
  select set_config('request.jwt.claims', '', false);
$$;

-- Ann creates a person, a board and a symbol, as the app's first sync would.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into people (id, display_name, created_at, updated_at)
  values ('10000000-0000-0000-0000-000000000001', 'Sam', 1, 1);
insert into boards (id, person_id, name, created_at, updated_at)
  values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Home', 1, 1);
insert into symbols (id, board_id, person_id, label, created_at, updated_at)
  values ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
          '10000000-0000-0000-0000-000000000001', 'Drink', 1, 1);
insert into tap_events (id, person_id, symbol_id, board_id, spoken_text, action, occurred_at, device_id)
  values ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
          '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
          'I want a drink', 'speak', 5, '50000000-0000-0000-0000-000000000001');

do $$ begin
  assert (select role from person_members where account_id = auth.uid()) = 'admin',
    'creator becomes admin';
  assert (select count(*) from people) = 1, 'ann sees her person';
  assert (select display_name from profiles where id = auth.uid()) = 'Ann', 'profile created on sign up';
end $$;

-- Ben is not a carer for Sam yet: he sees nothing and cannot write.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin
  assert (select count(*) from people) = 0, 'ben cannot see sam';
  assert (select count(*) from boards) = 0, 'ben cannot see boards';
  assert (select count(*) from symbols) = 0, 'ben cannot see symbols';
  assert (select count(*) from tap_events) = 0, 'ben cannot see taps';
  assert (select count(*) from profiles) = 1, 'ben only sees his own profile';
  begin
    insert into boards (id, person_id, name, created_at, updated_at)
      values (gen_random_uuid(), '10000000-0000-0000-0000-000000000001', 'Sneaky', 1, 1);
    assert false, 'ben inserted a board for someone else';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into tap_events (id, person_id, symbol_id, board_id, spoken_text, action, occurred_at, device_id)
      values (gen_random_uuid(), '10000000-0000-0000-0000-000000000001', gen_random_uuid(),
              gen_random_uuid(), 'x', 'speak', 1, gen_random_uuid());
    assert false, 'ben logged a tap for someone else';
  exception when insufficient_privilege then null;
  end;
  begin
    perform create_invite('10000000-0000-0000-0000-000000000001');
    assert false, 'ben made an invite';
  exception when insufficient_privilege then null;
  end;
  -- Upserting over Sam's id must not take him over: the update is invisible to Ben.
  begin
    insert into people (id, display_name, created_at, updated_at)
      values ('10000000-0000-0000-0000-000000000001', 'Taken', 9, 9)
      on conflict (id) do update set display_name = excluded.display_name;
    assert false, 'ben upserted over sam';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into person_members (person_id, account_id, role)
      values ('10000000-0000-0000-0000-000000000001', auth.uid(), 'admin');
    assert false, 'ben added himself as a member';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Ann invites Ben; Ben joins with the code (spaces and lower case are fine).
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_config('test.code', create_invite('10000000-0000-0000-0000-000000000001'), false);
do $$ begin
  assert current_setting('test.code') ~ '^[A-HJKMNP-Z2-9]{8}$', 'invite code format';
end $$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ declare pid uuid; begin
  pid := accept_invite(lower(substr(current_setting('test.code'), 1, 4) || ' ' || substr(current_setting('test.code'), 5)));
  assert pid = '10000000-0000-0000-0000-000000000001', 'accept returns person';
  assert (select count(*) from people) = 1, 'ben now sees sam';
  assert (select count(*) from tap_events) = 1, 'ben now sees taps';
  assert (select count(*) from profiles) = 2, 'ben sees ann''s profile';
  assert (select role from person_members where account_id = auth.uid()) = 'carer', 'ben is a carer';
  begin
    perform create_invite('10000000-0000-0000-0000-000000000001');
    assert false, 'a carer made an invite';
  exception when insufficient_privilege then null;
  end;
  -- Ben can change his own alert settings but not his role.
  update person_members set notify_preview = false where account_id = auth.uid();
  assert (select notify_preview from person_members where account_id = auth.uid()) = false;
  begin
    update person_members set role = 'admin' where account_id = auth.uid();
    assert false, 'ben promoted himself';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Cat cannot reuse the code.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin
  begin
    perform accept_invite(current_setting('test.code'));
    assert false, 'invite reused';
  exception when no_data_found then null;
  end;
  assert (select count(*) from people) = 0, 'cat sees nothing';
end $$;

-- Sync: last writer wins on the device's updated_at, and each write bumps version.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ declare v1 bigint; v2 bigint; n int; begin
  select version into v1 from boards where id = '20000000-0000-0000-0000-000000000001';
  insert into boards (id, person_id, name, created_at, updated_at)
    values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Home 2', 1, 10)
    on conflict (id) do update set name = excluded.name, updated_at = excluded.updated_at;
  select version into v2 from boards where id = '20000000-0000-0000-0000-000000000001';
  assert v2 > v1, 'newer write accepted and versioned';

  -- An older write (offline device) is skipped and nothing is returned for it.
  with up as (
    insert into boards (id, person_id, name, created_at, updated_at)
      values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Stale', 1, 5)
      on conflict (id) do update set name = excluded.name, updated_at = excluded.updated_at
      returning id
  ) select count(*) into n from up;
  assert n = 0, 'stale write returns no row';
  assert (select name from boards where id = '20000000-0000-0000-0000-000000000001') = 'Home 2',
    'stale write skipped';

  -- A symbol cannot point at another person's board.
  begin
    insert into symbols (id, board_id, person_id, label, created_at, updated_at)
      values (gen_random_uuid(), '20000000-0000-0000-0000-000000000001', gen_random_uuid(), 'x', 1, 1);
    assert false, 'symbol with mismatched person';
  exception when check_violation or insufficient_privilege then null;
  end;

  -- Taps are append-only.
  update tap_events set spoken_text = 'changed';
  assert (select spoken_text from tap_events limit 1) = 'I want a drink', 'taps cannot be edited';
exception when insufficient_privilege then
  null; -- update on tap_events is refused outright, which is also fine
end $$;

do $$ begin
  begin
    delete from boards;
    assert false, 'hard delete allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Photos: only members can read or add files in a person's folder.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into storage.objects (bucket_id, name) values ('symbol-images', '10000000-0000-0000-0000-000000000001/p.jpg');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin
  assert (select count(*) from storage.objects) = 0, 'cat cannot see sam''s photos';
  begin
    insert into storage.objects (bucket_id, name) values ('symbol-images', '10000000-0000-0000-0000-000000000001/x.jpg');
    assert false, 'cat uploaded into sam''s folder';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('symbol-images', 'not-a-uuid/x.jpg');
    assert false, 'upload outside a person folder';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Members: the last admin cannot leave; a carer can leave.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
do $$ begin
  begin
    perform remove_member('10000000-0000-0000-0000-000000000001', auth.uid());
    assert false, 'last admin left';
  exception when insufficient_privilege then null;
  end;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select remove_member('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b');
do $$ begin
  assert (select count(*) from people) = 0, 'ben left and lost access';
end $$;

-- Push tokens are private to their account.
insert into push_tokens (token, device_id, platform) values ('ExponentPushToken[ben]', gen_random_uuid(), 'ios');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
do $$ begin
  assert (select count(*) from push_tokens) = 0, 'ann cannot see ben''s tokens';
end $$;

-- Anonymous requests see nothing.
select pg_temp.as_admin();
set role anon;
do $$ begin
  begin
    perform count(*) from people;
    assert false, 'anon read people';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

\echo 'access rule tests passed'
