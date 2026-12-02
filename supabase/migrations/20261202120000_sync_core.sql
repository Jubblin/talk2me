-- Talk2Me core schema: people (communicators), who cares for them, their
-- boards and symbols, the tap log, push tokens and invites.
--
-- Access model
--   * An account is anyone who signs in (a carer, a family member, or the
--     account a communicator's own tablet is signed in with).
--   * A person is someone who communicates with Talk2Me. People do not need
--     their own account.
--   * person_members links accounts to people: one carer can look after many
--     people and one person can have many carers. 'admin' members can invite
--     and remove carers; 'carer' members can edit boards, see activity and get
--     alerts.
--   * Row level security limits every table to people you are a member of.
--
-- Sync model (see src/sync/ in the app)
--   * Ids are UUIDs made on the device, so rows created offline never clash.
--   * Timestamps from the device (created_at, updated_at, deleted_at,
--     occurred_at) are ms since epoch, matching the local SQLite schema.
--   * Every write gets a new `version` and `server_updated_at`. Devices pull
--     rows changed since their last cursor, with a small overlap so that
--     slow concurrent transactions are not missed (applying a row twice is
--     harmless).
--   * Conflicts are last-writer-wins on the device's updated_at: an older
--     write is skipped, and the device picks up the newer row on its next pull.
--   * Deletes are soft (deleted_at), so they sync like any other change.

create sequence public.sync_version_seq;

-- Accounts

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  created_at timestamptz not null default now()
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(left(new.raw_user_meta_data ->> 'display_name', 80), ''));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- People and their carers

create table public.people (
  id uuid primary key,
  display_name text not null check (char_length(display_name) between 1 and 80),
  home_board_id uuid,
  settings jsonb not null default '{}',
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint,
  version bigint not null default 0,
  server_updated_at timestamptz not null default now()
);

create table public.person_members (
  person_id uuid not null references public.people (id) on delete cascade,
  account_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'carer' check (role in ('admin', 'carer')),
  -- Push alerts on this carer's devices when the person presses a symbol.
  notify boolean not null default true,
  -- Show the words in the push notification (lock screens can be seen by others).
  notify_preview boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (person_id, account_id)
);
create index person_members_account on public.person_members (account_id);

-- Membership checks used by policies. SECURITY DEFINER so policies on
-- person_members itself do not recurse.
create function public.is_member(p_person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.person_members
    where person_id = p_person and account_id = auth.uid()
  )
$$;

create function public.is_admin(p_person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.person_members
    where person_id = p_person and account_id = auth.uid() and role = 'admin'
  )
$$;

-- Whoever first uploads a person becomes their admin.
create function public.people_add_creator() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.person_members (person_id, account_id, role)
  values (new.id, new.created_by, 'admin')
  on conflict do nothing;
  return new;
end $$;

-- Boards and symbols

create table public.boards (
  id uuid primary key,
  person_id uuid not null references public.people (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  columns smallint not null default 4 check (columns between 1 and 12),
  sort_order integer not null default 0,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint,
  version bigint not null default 0,
  server_updated_at timestamptz not null default now()
);
create index boards_person_changes on public.boards (person_id, server_updated_at);

create table public.symbols (
  id uuid primary key,
  board_id uuid not null references public.boards (id) on delete cascade,
  -- Copied from the board so access checks and per-person pulls are one lookup.
  person_id uuid not null references public.people (id) on delete cascade,
  label text not null check (char_length(label) <= 120),
  speech_text text check (char_length(speech_text) <= 500),
  image_source text not null default 'none'
    check (image_source in ('none', 'arasaac', 'camera', 'library')),
  -- ARASAAC pictogram id, or 'storage:<path>' in the symbol-images bucket.
  image_ref text check (char_length(image_ref) <= 300),
  action text not null default 'speak' check (action in ('speak', 'navigate', 'open_url')),
  target_board_id uuid,
  target_url text check (char_length(target_url) <= 2000),
  position integer not null default 0,
  background_color text check (char_length(background_color) <= 20),
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint,
  version bigint not null default 0,
  server_updated_at timestamptz not null default now()
);
create index symbols_person_changes on public.symbols (person_id, server_updated_at);

-- A symbol must sit on a board of the same person.
create function public.symbols_check_person() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (
    select 1 from public.boards where id = new.board_id and person_id = new.person_id
  ) then
    raise exception 'symbol % is not on a board of person %', new.id, new.person_id
      using errcode = '23514';
  end if;
  return new;
end $$;

-- Stamp each accepted write, and skip writes older than the stored row
-- (last writer wins on the device's updated_at). A row's owner never moves.
-- SECURITY DEFINER only so it can draw from the version sequence.
create function public.sync_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.updated_at < old.updated_at then
      return null;
    end if;
    if tg_table_name = 'people' then
      new.created_by := old.created_by;
    else
      new.person_id := old.person_id;
    end if;
    new.created_at := old.created_at;
  end if;
  new.version := nextval('public.sync_version_seq');
  new.server_updated_at := now();
  return new;
end $$;

create trigger people_stamp before insert or update on public.people
  for each row execute function public.sync_stamp();
create trigger people_creator after insert on public.people
  for each row execute function public.people_add_creator();
create trigger boards_stamp before insert or update on public.boards
  for each row execute function public.sync_stamp();
create trigger symbols_stamp before insert or update on public.symbols
  for each row execute function public.sync_stamp();
create trigger symbols_person before insert or update of board_id, person_id on public.symbols
  for each row execute function public.symbols_check_person();

-- Tap log: append-only, one row per press, for alerts and analytics.

create table public.tap_events (
  id uuid primary key,
  person_id uuid not null references public.people (id) on delete cascade,
  symbol_id uuid not null,
  board_id uuid not null,
  spoken_text text not null check (char_length(spoken_text) <= 500),
  action text not null check (action in ('speak', 'navigate', 'open_url')),
  occurred_at bigint not null,
  device_id uuid not null,
  account_id uuid not null default auth.uid() references auth.users (id),
  received_at timestamptz not null default now(),
  -- Set by the notify-carers function once alerts went out, so they are sent once.
  notified_at timestamptz
);
create index tap_events_person_time on public.tap_events (person_id, occurred_at desc);
create index tap_events_person_received on public.tap_events (person_id, received_at);

-- Push tokens for carers' devices.

create table public.push_tokens (
  token text primary key check (char_length(token) <= 300),
  account_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id uuid not null,
  platform text not null check (platform in ('ios', 'android', 'web')),
  updated_at timestamptz not null default now()
);
create index push_tokens_account on public.push_tokens (account_id);

-- Invites: an admin makes a short code; another account redeems it to become
-- a carer (or admin) for that person.

create table public.invites (
  code text primary key,
  person_id uuid not null references public.people (id) on delete cascade,
  role text not null default 'carer' check (role in ('admin', 'carer')),
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_by uuid references auth.users (id) on delete set null,
  used_at timestamptz
);

-- Row level security

alter table public.profiles enable row level security;
alter table public.people enable row level security;
alter table public.person_members enable row level security;
alter table public.boards enable row level security;
alter table public.symbols enable row level security;
alter table public.tap_events enable row level security;
alter table public.push_tokens enable row level security;
alter table public.invites enable row level security;

-- Nothing is readable without signing in.
revoke all on all tables in schema public from anon;
revoke all on sequence public.sync_version_seq from anon, authenticated;

-- Profiles: yourself, and the carers of people you care for.
create policy profiles_select on public.profiles for select to authenticated
  using (
    id = auth.uid() or exists (
      select 1 from public.person_members mine
      join public.person_members theirs on theirs.person_id = mine.person_id
      where mine.account_id = auth.uid() and theirs.account_id = profiles.id
    )
  );
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- People: members read and edit; anyone signed in can add a new person
-- (they become its admin). No hard deletes from the app.
create policy people_select on public.people for select to authenticated
  using (public.is_member(id));
create policy people_insert on public.people for insert to authenticated
  with check (created_by = auth.uid());
create policy people_update on public.people for update to authenticated
  using (public.is_member(id)) with check (public.is_member(id));

-- Members: see everyone caring for the same people; change only your own
-- alert settings. Joining is via accept_invite, leaving via remove_member.
create policy members_select on public.person_members for select to authenticated
  using (public.is_member(person_id));
create policy members_update_self on public.person_members for update to authenticated
  using (account_id = auth.uid()) with check (account_id = auth.uid());
revoke insert, update, delete on public.person_members from authenticated;
grant update (notify, notify_preview) on public.person_members to authenticated;

create policy boards_select on public.boards for select to authenticated
  using (public.is_member(person_id));
create policy boards_insert on public.boards for insert to authenticated
  with check (public.is_member(person_id));
create policy boards_update on public.boards for update to authenticated
  using (public.is_member(person_id)) with check (public.is_member(person_id));

create policy symbols_select on public.symbols for select to authenticated
  using (public.is_member(person_id));
create policy symbols_insert on public.symbols for insert to authenticated
  with check (public.is_member(person_id));
create policy symbols_update on public.symbols for update to authenticated
  using (public.is_member(person_id)) with check (public.is_member(person_id));

create policy taps_select on public.tap_events for select to authenticated
  using (public.is_member(person_id));
create policy taps_insert on public.tap_events for insert to authenticated
  with check (public.is_member(person_id) and account_id = auth.uid());
revoke update, delete on public.tap_events from authenticated;

create policy push_tokens_own on public.push_tokens for all to authenticated
  using (account_id = auth.uid()) with check (account_id = auth.uid());

-- Invites are only reached through the functions below.
revoke all on public.invites from authenticated;

-- No hard deletes from the app on synced tables.
revoke delete on public.people, public.boards, public.symbols from authenticated;

-- Functions

-- Make an invite code for a person. Admins only. Codes avoid look-alike
-- characters (0/O, 1/I/L) so they can be read out over the phone.
create function public.create_invite(p_person uuid, p_role text default 'carer')
returns text language plpgsql security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  new_code text;
begin
  if not public.is_admin(p_person) then
    raise exception 'Only an admin for this person can invite carers' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'carer') then
    raise exception 'Unknown role %', p_role using errcode = '22023';
  end if;
  loop
    -- gen_random_uuid() is a v4 UUID: its bytes come from a secure random source.
    select string_agg(substr(alphabet, 1 + (get_byte(b, i) % length(alphabet)), 1), '')
      into new_code
      from (select uuid_send(gen_random_uuid()) as b) r, generate_series(0, 7) i;
    exit when not exists (select 1 from public.invites where code = new_code);
  end loop;
  insert into public.invites (code, person_id, role, created_by)
  values (new_code, p_person, p_role, auth.uid());
  return new_code;
end $$;

-- Redeem an invite. Returns the person's id.
create function public.accept_invite(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  inv public.invites;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  select * into inv from public.invites
    where code = upper(replace(trim(p_code), ' ', ''))
    for update;
  if not found or inv.used_at is not null or inv.expires_at < now() then
    raise exception 'That code is not valid or has expired' using errcode = 'P0002';
  end if;
  update public.invites set used_by = auth.uid(), used_at = now() where code = inv.code;
  insert into public.person_members (person_id, account_id, role)
  values (inv.person_id, auth.uid(), inv.role)
  on conflict (person_id, account_id) do update
    set role = case when excluded.role = 'admin' then 'admin' else public.person_members.role end;
  return inv.person_id;
end $$;

-- Remove a carer from a person: admins can remove anyone, anyone can leave.
-- The last admin cannot leave, so a person is never orphaned.
create function public.remove_member(p_person uuid, p_account uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (public.is_admin(p_person) or p_account = auth.uid()) then
    raise exception 'Only an admin can remove other carers' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.person_members
    where person_id = p_person and account_id = p_account and role = 'admin'
  ) and (
    select count(*) from public.person_members where person_id = p_person and role = 'admin'
  ) = 1 then
    raise exception 'Add another admin before removing the last one' using errcode = '42501';
  end if;
  delete from public.person_members where person_id = p_person and account_id = p_account;
end $$;

revoke execute on function public.create_invite(uuid, text) from public, anon;
revoke execute on function public.accept_invite(text) from public, anon;
revoke execute on function public.remove_member(uuid, uuid) from public, anon;
revoke execute on function public.is_member(uuid) from public, anon;
revoke execute on function public.is_admin(uuid) from public, anon;
grant execute on function public.create_invite(uuid, text) to authenticated;
grant execute on function public.accept_invite(text) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.is_admin(uuid) to authenticated;

-- Live updates: carers' devices subscribe to new taps and board edits.
-- Realtime applies the same row level security.
alter publication supabase_realtime add table public.tap_events, public.boards, public.symbols, public.people;

-- Symbol photos: private bucket, one folder per person.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('symbol-images', 'symbol-images', false, 1048576, array['image/jpeg', 'image/png']);

create function public.try_uuid(p text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return p::uuid;
exception when invalid_text_representation then
  return null;
end $$;

create policy symbol_images_select on storage.objects for select to authenticated
  using (bucket_id = 'symbol-images'
         and public.is_member(public.try_uuid((storage.foldername(name))[1])));
create policy symbol_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'symbol-images'
              and public.is_member(public.try_uuid((storage.foldername(name))[1])));
create policy symbol_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'symbol-images'
         and public.is_member(public.try_uuid((storage.foldername(name))[1])));
