-- Grid layout and photo fit columns. Runs on a fresh database after the
-- access rule tests have created Ann's board and symbol.

\set ON_ERROR_STOP 1
set client_min_messages = warning;

do $$ begin
  assert (select grid_rows from boards where id = '20000000-0000-0000-0000-000000000001') is null,
    'an older client that never sends grid_rows gets a scrolling board';
  assert (select spacing from boards where id = '20000000-0000-0000-0000-000000000001') = 'medium',
    'spacing defaults to medium';
end $$;

-- A newer client sets a layout; an older client's upsert without the new
-- columns leaves it alone.
update boards set grid_rows = 3, spacing = 'large', updated_at = updated_at + 1
  where id = '20000000-0000-0000-0000-000000000001';
insert into boards (id, person_id, name, columns, created_at, updated_at)
  values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
          'Home', 3, 1, 1000)
  on conflict (id) do update set name = excluded.name, columns = excluded.columns,
    updated_at = excluded.updated_at;
do $$ begin
  assert (select grid_rows from boards where id = '20000000-0000-0000-0000-000000000001') = 3,
    'older upsert keeps grid_rows';
end $$;

do $$ begin
  begin
    update boards set spacing = 'huge', updated_at = updated_at + 1;
    assert false, 'bad spacing rejected';
  exception when check_violation then null;
  end;
  begin
    update boards set grid_rows = 13, updated_at = updated_at + 1;
    assert false, 'too many rows rejected';
  exception when check_violation then null;
  end;
  begin
    update symbols set image_fit = 'stretch', updated_at = updated_at + 1;
    assert false, 'bad image_fit rejected';
  exception when check_violation then null;
  end;
end $$;

\echo 'grid layout tests passed'
