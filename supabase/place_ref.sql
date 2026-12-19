-- Yumcha: link Community posts to real places found on the Nearby page.
--
-- Run this once in Supabase, AFTER schema.sql and community.sql: open SQL Editor, paste this
-- whole file and press Run. It is safe to run again.
--
-- What it does: adds one optional column to posts, place_ref, which holds the OpenStreetMap
-- address of a place, for example osm:node/123456789. The Nearby page uses it to show the
-- community's ratings, photos and a short review under each cafe. Nothing else changes, and
-- existing posts keep working.

alter table public.posts add column if not exists place_ref text;

-- Only the exact OpenStreetMap shape is allowed, so nothing else can be stored here.
alter table public.posts drop constraint if exists posts_place_ref_format;
alter table public.posts add constraint posts_place_ref_format
  check (place_ref is null or place_ref ~ '^osm:(node|way|relation)/[0-9]{1,12}$');

-- Only recommendations point at a place.
alter table public.posts drop constraint if exists posts_place_ref_recommendation;
alter table public.posts add constraint posts_place_ref_recommendation
  check (place_ref is null or kind = 'recommendation');

create index if not exists posts_place_ref_idx
  on public.posts (place_ref, created_at desc)
  where place_ref is not null;
