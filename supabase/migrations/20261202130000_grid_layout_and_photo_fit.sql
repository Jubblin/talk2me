-- Per-board grid layout and per-symbol picture fit (app migration 3).
--
-- All new columns are optional or defaulted, so older app versions that do
-- not send them keep working: an upsert without these fields leaves them as
-- they are.

-- Rows of tiles to fit on one screen. NULL: the board scrolls with square tiles.
alter table public.boards
  add column grid_rows smallint check (grid_rows between 1 and 12);

-- Space between tiles. Wider gaps help people who find it hard to press accurately.
alter table public.boards
  add column spacing text not null default 'medium'
    check (spacing in ('small', 'medium', 'large'));

-- How a picture fills its tile. NULL: automatic (photos fill, symbols show whole).
alter table public.symbols
  add column image_fit text check (image_fit in ('contain', 'cover'));
