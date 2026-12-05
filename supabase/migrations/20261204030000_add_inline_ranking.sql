-- Original titles stay bundled; persist only their admin-edited categories.
-- No existing show, personal score, note, Auth user or policy is modified.
create table public.bundled_title_categories (
  type text not null check (type in ('TV Show', 'K-Drama', 'Movie', 'Anime')),
  title text not null check (length(btrim(title)) between 1 and 200),
  category text not null check (category in ('Favorite', 'Liked', 'Decent', 'Disliked')),
  primary key (type, title)
);

alter table public.bundled_title_categories enable row level security;
revoke all on public.bundled_title_categories from anon, authenticated;
grant select on public.bundled_title_categories to anon, authenticated;
grant insert, update on public.bundled_title_categories to authenticated;

create policy bundled_categories_public_read on public.bundled_title_categories
  for select to anon, authenticated using (true);
create policy bundled_categories_admin_insert on public.bundled_title_categories
  for insert to authenticated with check (
    exists (select 1 from public.watchlist_admins where user_id = (select auth.uid()))
  );
create policy bundled_categories_admin_update on public.bundled_title_categories
  for update to authenticated using (
    exists (select 1 from public.watchlist_admins where user_id = (select auth.uid()))
  ) with check (
    exists (select 1 from public.watchlist_admins where user_id = (select auth.uid()))
  );

-- Public readers already have SELECT access to shows. Publish changes under the
-- same RLS so open home/detail pages can reflect a re-rank without a reload.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shows') then
      alter publication supabase_realtime add table public.shows;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bundled_title_categories') then
      alter publication supabase_realtime add table public.bundled_title_categories;
    end if;
  end if;
end $$;
