-- Push da Adoração Sh: inscrições dos aparelhos (rode uma vez no SQL Editor do Supabase).
create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id text not null references public.users(uid) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

-- Cada pessoa só enxerga e mexe nas inscrições dos próprios aparelhos.
drop policy if exists "push_subs_select_own" on public.push_subscriptions;
drop policy if exists "push_subs_insert_own" on public.push_subscriptions;
drop policy if exists "push_subs_update_own" on public.push_subscriptions;
drop policy if exists "push_subs_delete_own" on public.push_subscriptions;
create policy "push_subs_select_own" on public.push_subscriptions for select to authenticated using (user_id = auth.uid()::text);
create policy "push_subs_insert_own" on public.push_subscriptions for insert to authenticated with check (user_id = auth.uid()::text);
create policy "push_subs_update_own" on public.push_subscriptions for update to authenticated using (user_id = auth.uid()::text) with check (user_id = auth.uid()::text);
create policy "push_subs_delete_own" on public.push_subscriptions for delete to authenticated using (user_id = auth.uid()::text);
