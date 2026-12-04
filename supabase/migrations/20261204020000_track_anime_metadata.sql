-- Existing records stay unchanged. Public reads/admin-only writes still use
-- the existing table grants and RLS policies; no credentials or jobs are added.
alter table public.shows add column mal_metadata_state text
  check (mal_metadata_state in ('pending', 'ready', 'failed'));
alter table public.shows add constraint shows_mal_metadata_anime_check
  check (mal_metadata_state is null or type = 'Anime');
comment on column public.shows.mal_metadata_state is
  'NULL for legacy/manual records; pending after XML save, ready after Jikan lookup, failed for retry. No personal fields are changed by enrichment.';
comment on column public.shows.mal_score is
  'Personal MAL score, 1–10 or NULL when unscored. Unscored imports use watch-status category defaults.';
