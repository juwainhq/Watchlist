-- Additive: retain existing records, grants, admin membership and RLS policies.
alter table public.shows drop constraint shows_type_check;
alter table public.shows add constraint shows_type_check
  check (type in ('TV Show', 'K-Drama', 'Movie', 'Anime'));

alter table public.shows
  add column mal_id integer unique check (mal_id > 0),
  add column mal_rating numeric check (mal_rating >= 0 and mal_rating <= 10),
  add column mal_score smallint check (mal_score >= 1 and mal_score <= 10),
  add column watch_status text check (watch_status in ('Watching', 'Completed', 'On Hold', 'Dropped', 'Plan to Watch'));

-- Never store MAL community/personal scores in the TMDB field.
alter table public.shows add constraint shows_anime_fields_check check (
  (type = 'Anime' and tmdb_rating is null)
  or (type <> 'Anime' and mal_id is null and mal_rating is null and mal_score is null and watch_status is null)
);

comment on column public.shows.mal_id is 'MyAnimeList anime ID; unique for idempotent XML imports.';
comment on column public.shows.mal_rating is 'MAL community score, supplied by Jikan; not the personal score.';
comment on column public.shows.mal_score is 'Personal MAL score, 1–10. Unscored MAL entries are not auto-imported.';
comment on column public.shows.watch_status is 'Personal MAL watch status, distinct from the anime airing status.';
