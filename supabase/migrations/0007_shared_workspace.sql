-- =====================================================================
-- 0007 · Shared team workspace
-- Every Studio team member sees and edits all posts, clients and research (not only their own).
-- Team members = Studio admins, anyone invited from Admin, and every @editsimple.in account.
-- People outside the team who sign up still only see their own work.
-- Run once in Supabase > SQL Editor (safe to run again). Needs 0005_app_admins.sql first.
-- =====================================================================

create table if not exists public.app_members (
  email      text primary key check (email = lower(email)),
  added_at   timestamptz not null default now(),
  added_by   text
);
alter table public.app_members enable row level security;

create or replace function public.is_studio_member() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    lower(auth.jwt() ->> 'email') like '%@editsimple.in'
    or exists (select 1 from public.app_admins  where email = lower(auth.jwt() ->> 'email'))
    or exists (select 1 from public.app_members where email = lower(auth.jwt() ->> 'email')),
    false);
$$;
grant execute on function public.is_studio_member() to authenticated;

drop policy if exists "admins read members" on public.app_members;
create policy "admins read members" on public.app_members for select to authenticated using (public.is_app_admin());

-- Posts, clients, research: owner OR any team member
do $$
declare t text;
begin
  foreach t in array array['brand_settings','projects','content_briefs','keyword_research','keyword_metrics',
                           'slides','generated_assets','captions','post_metrics'] loop
    execute format('drop policy if exists "owner all" on public.%I', t);
    execute format('drop policy if exists "team all" on public.%I', t);
    execute format('create policy "team all" on public.%I for all using (user_id = auth.uid() or public.is_studio_member()) with check (user_id = auth.uid() or public.is_studio_member())', t);
  end loop;
end $$;

-- Images: team members can read every file in the studio bucket (uploads still go to each person's own folder)
drop policy if exists "team read" on storage.objects;
create policy "team read" on storage.objects for select
  using (bucket_id = 'editsimple' and public.is_studio_member());

notify pgrst, 'reload schema';
