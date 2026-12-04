create table public.watchlist_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table public.shows (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 200),
  type text not null check (type in ('TV Show', 'K-Drama', 'Movie')),
  category text not null check (category in ('Favorite', 'Liked', 'Decent', 'Disliked')),
  poster_url text not null default '' check (length(poster_url) <= 1000 and (poster_url = '' or poster_url ~* '^https?://')),
  description text not null default '' check (length(description) <= 5000),
  genre text not null default '' check (length(genre) <= 1000),
  tmdb_rating numeric check (tmdb_rating is null or (tmdb_rating >= 0 and tmdb_rating <= 10)),
  release_year text not null default '' check (length(release_year) <= 20),
  note text not null default '' check (length(note) <= 1000),
  created_at timestamptz not null default now()
);
alter table public.watchlist_admins enable row level security;
alter table public.shows enable row level security;
revoke all on public.watchlist_admins from anon, authenticated;
revoke all on public.shows from anon, authenticated;
grant select on public.shows to anon, authenticated;
grant insert, update, delete on public.shows to authenticated;
grant select on public.watchlist_admins to authenticated;
create policy watchlist_admins_read_own on public.watchlist_admins for select to authenticated using ((select auth.uid()) = user_id);
create policy shows_public_read on public.shows for select to anon, authenticated using (true);
create policy shows_admin_insert on public.shows for insert to authenticated with check (exists (select 1 from public.watchlist_admins where user_id = (select auth.uid())));
create policy shows_admin_update on public.shows for update to authenticated using (exists (select 1 from public.watchlist_admins where user_id = (select auth.uid()))) with check (exists (select 1 from public.watchlist_admins where user_id = (select auth.uid())));
create policy shows_admin_delete on public.shows for delete to authenticated using (exists (select 1 from public.watchlist_admins where user_id = (select auth.uid())));
