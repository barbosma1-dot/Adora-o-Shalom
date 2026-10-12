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

-- Dispara a função de push a cada aviso novo (equivale ao "Database Webhook" do painel).
-- TROQUE SEU_PROJETO pelo código do projeto (a parte antes de .supabase.co na URL do projeto).
drop trigger if exists push_on_notification on public.notifications;
create trigger push_on_notification
  after insert on public.notifications
  for each row
  execute function supabase_functions.http_request(
    'https://SEU_PROJETO.supabase.co/functions/v1/send-push',
    'POST',
    '{"Content-Type":"application/json","x-webhook-secret":"b8ea2488f4476be7674ac94e24372834f9576ef30428df02"}',
    '{}',
    '5000'
  );

-- TESTE (depois de ativar as notificações no celular): troque o e-mail e rode.
-- insert into public.notifications (id, user_id, title, body, type, is_read, link)
-- select 'teste_' || extract(epoch from now())::bigint, uid, 'Teste de push', 'Se você viu isto no aparelho, funcionou.', 'system', false, ''
-- from public.users where email = 'SEU_EMAIL@gmail.com';
