-- Rollback de migration_evansh_niveis.sql — SÓ AS POLÍTICAS (BANCO DO EVANSH).
-- Devolve o estado aberto de antes: qualquer usuário logado lê e grava (como estava). Os papéis convertidos
-- (leader -> mission_coordinator etc.) ficam como estão: o app aceita os dois nomes (normalizeRole).
-- Se precisar voltar mesmo os papéis antigos, me avise antes de rodar.
begin;
do $$ declare r record; begin
  for r in select schemaname, tablename, policyname from pg_policies
           where schemaname = 'public' and tablename in ('contacts','ministries','missions','notifications','regionals','users','user_profiles')
  loop execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename); end loop;
end $$;
create policy "Acesso total contacts" on public.contacts for all to authenticated using (true) with check (true);
create policy "Acesso total ministries" on public.ministries for all to authenticated using (true) with check (true);
create policy "Acesso total missions" on public.missions for all to authenticated using (true) with check (true);
create policy "Acesso total notifications" on public.notifications for all to authenticated using (true) with check (true);
create policy "Acesso total regionals" on public.regionals for all to authenticated using (true) with check (true);
create policy "Acesso total users" on public.users for all to authenticated using (true) with check (true);
do $$ begin
  if to_regclass('public.user_profiles') is not null then
    execute 'create policy "Acesso total user_profiles" on public.user_profiles for all to authenticated using (true) with check (true)';
  end if;
end $$;
drop trigger if exists ev_users_before_insert on public.users;
drop trigger if exists ev_users_before_update on public.users;
commit;
