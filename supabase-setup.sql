-- Supabase Dashboard > SQL Editor에서 한 번 실행하세요.
create table if not exists public.study_progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.study_progress enable row level security;

drop policy if exists "study_progress_select_own" on public.study_progress;
create policy "study_progress_select_own"
on public.study_progress for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "study_progress_insert_own" on public.study_progress;
create policy "study_progress_insert_own"
on public.study_progress for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "study_progress_update_own" on public.study_progress;
create policy "study_progress_update_own"
on public.study_progress for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "study_progress_delete_own" on public.study_progress;
create policy "study_progress_delete_own"
on public.study_progress for delete
to authenticated
using ((select auth.uid()) = user_id);

revoke all on table public.study_progress from anon, authenticated;
grant select, insert, update, delete on table public.study_progress to authenticated;
