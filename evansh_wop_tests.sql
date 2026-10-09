-- EvanSh — testes do receptor do Wop. BANCO DO EVANSH (SQL Editor). Rodar DEPOIS de migration_evansh_wop_consumer.sql.
-- Tudo roda em transação e termina em ROLLBACK (nada fica gravado). Deve imprimir TESTES_OK.
-- Se aparecer erro de chave estrangeira em users.id, me avise (o teste tenta criar o usuário em auth.users antes).
begin;
do $$
declare
  v_try_auth boolean := true;
  w_reg uuid := gen_random_uuid(); w_mis uuid := gen_random_uuid(); w_reg2 uuid := gen_random_uuid();
  r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); m1 uuid := gen_random_uuid(); m2 uuid := gen_random_uuid();
  adm uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
  res jsonb; usr public.users; snap jsonb; v_c bigint; v_before jsonb; v_after jsonb; v_claim jsonb;

begin
  -- cria os usuários de teste (tenta auth.users antes; se não existir FK, o users basta)
  for i in 1..4 loop
    declare v_id uuid := (array[adm, u1, u2, u3])[i]; v_mail text := (array['t-adm@x.test','t-u1@x.test','t-u2@x.test','t-u3@x.test'])[i];
    begin
      if v_try_auth then
        begin
          insert into auth.users (id, aud, role, email, created_at, updated_at) values (v_id, 'authenticated', 'authenticated', v_mail, now(), now());
        exception when others then null;
        end;
      end if;
      insert into public.users (id, email, role) values (v_id, v_mail, case when i = 1 then 'admin' else 'user' end);
    end;
  end loop;
  insert into public.regionals (id, name) values (r1, 'T Regional Local 1'), (r2, 'T Regional Local 2');
  insert into public.missions (id, name, regional_id) values (m1, 'T Missao Local 1', r1), (m2, 'T Missao Local 2', r2);

  -- 1) catálogo: regional mapeada por app_ref e renomeada; missão alinhada à regional do Wop
  assert public.ev_wop_apply_catalog(jsonb_build_object('type','catalog','op','upsert','entity','regional','id',w_reg,'name','T Regional Wop','app_ref',r1)), 'regional deveria mudar (renomear)';
  assert (select name from public.regionals where id = r1) = 'T Regional Wop', 'regional nao renomeada';
  perform public.ev_wop_apply_catalog(jsonb_build_object('type','catalog','op','upsert','entity','regional','id',w_reg2,'name','T Regional Wop 2','app_ref',r2));
  assert public.ev_wop_apply_catalog(jsonb_build_object('type','catalog','op','upsert','entity','mission','id',w_mis,'name','T Missao Wop','parent_id',w_reg2,'app_ref',m1)), 'missao deveria mudar';
  assert (select regional_id from public.missions where id = m1) = r2, 'missao deveria ir para a regional mapeada';
  assert public.ev_wop_apply_catalog(jsonb_build_object('type','catalog','op','upsert','entity','sector','id',gen_random_uuid(),'name','S')) is false, 'setor do Wop e ignorado';
  assert public.ev_wop_apply_catalog(jsonb_build_object('type','catalog','op','upsert','entity','mission','id',gen_random_uuid(),'name','Sem vinculo','app_ref',null)) is false, 'sem app_ref nao altera';
  assert (select count(*) from public.evansh_wop_entity_map where ev_id is null and active) >= 1, 'entidade sem vinculo deveria ficar no mapa';

  -- 2) usuário: coordenador de missão com missão mapeada + função + área
  res := public.ev_wop_apply_user(jsonb_build_object('type','user','op','upsert','email','T-U1@x.test','nivel','mission_coordinator','funcao','responsavel-local','area','apostolico','regional_id',w_reg2,'mission_id',w_mis));
  assert (res->>'changed')::boolean, 'u1 deveria mudar';
  select * into usr from public.users where id = u1;
  assert usr.role = 'mission_coordinator' and usr.mission_id = m1 and usr.regional_id = r2 and usr.area = 'apostolico', 'escopo/nivel/area do u1 incorretos';
  assert usr.funcao = (select nome from public.evansh_funcoes where ordem = 5), 'funcao nao traduzida (esperado Responsavel Local)';
  -- idempotente
  assert not (public.ev_wop_apply_user(jsonb_build_object('type','user','op','upsert','email','t-u1@x.test','nivel','mission_coordinator','funcao','responsavel-local','area','apostolico','regional_id',w_reg2,'mission_id',w_mis))->>'changed')::boolean, 'repetir nao deveria mudar';
  -- casa por id (external_user_id)
  assert (public.ev_wop_apply_user(jsonb_build_object('type','user','op','upsert','external_user_id',u1::text,'nivel','sector_coordinator','regional_id',w_reg2,'mission_id',w_mis,'area',null))->>'changed')::boolean, 'nivel setor deveria mudar';
  assert (select role from public.users where id = u1) = 'sector_coordinator', 'u1 deveria virar coordenador de setor (escopo de missao)';
  assert (select funcao from public.users where id = u1) is not null, 'funcao nunca apaga';
  assert (select area from public.users where id = u1) is null, 'area vem do Wop (nula)';

  -- 3) admin local nunca muda
  res := public.ev_wop_apply_user(jsonb_build_object('type','user','op','upsert','email','t-adm@x.test','nivel','user','regional_id',null,'mission_id',null));
  assert (select role from public.users where id = adm) = 'admin' and not (res->>'changed')::boolean, 'admin local deveria ficar intocado';

  -- 4) nivel maior/igual sem escopo mapeado = nada muda; menor cai para user
  assert not (public.ev_wop_apply_user(jsonb_build_object('type','user','op','upsert','email','t-u1@x.test','nivel','regional_coordinator','regional_id',gen_random_uuid(),'mission_id',null))->>'changed')::boolean, 'promocao sem escopo mapeado nao deveria mudar';
  assert (select role from public.users where id = u1) = 'sector_coordinator', 'u1 deveria continuar setor';
  update public.users set role = 'regional_coordinator', regional_id = r1, mission_id = null where id = u2;
  res := public.ev_wop_apply_user(jsonb_build_object('type','user','op','upsert','email','t-u2@x.test','nivel','mission_coordinator','regional_id',gen_random_uuid(),'mission_id',gen_random_uuid()));
  assert (select role from public.users where id = u2) = 'user', 'queda sem escopo mapeado deveria virar user';

  -- 5) desativação: user sem escopo e sem área; função preservada
  update public.users set role = 'mission_coordinator', mission_id = m1, regional_id = r1, area = 'formativo', funcao = (select nome from public.evansh_funcoes where ordem = 5) where id = u3;
  assert (public.ev_wop_apply_user(jsonb_build_object('type','user','op','deactivate','email','t-u3@x.test','ativo',false))->>'changed')::boolean, 'desativar deveria mudar';
  select * into usr from public.users where id = u3;
  assert usr.role = 'user' and usr.mission_id is null and usr.regional_id is null and usr.area is null and usr.funcao is not null, 'inativo: user sem escopo/area e com funcao';

  -- 6) usuário sem perfil no EvanSh: nada é criado
  res := public.ev_wop_apply_user(jsonb_build_object('type','user','op','upsert','email','nao-existe@x.test','nivel','user'));
  assert (res->>'matched') is null and not exists (select 1 from public.users where lower(email) = 'nao-existe@x.test'), 'nao deve criar usuario';

  -- 7) snapshot: ausente não perde acesso; cursor avança; catálogo vazio é recusado
  update public.users set role = 'sector_coordinator', mission_id = m1, regional_id = r2 where id = u3;
  snap := jsonb_build_object('cursor', 42, 'catalog', jsonb_build_object(
            'regionals', jsonb_build_array(jsonb_build_object('id', w_reg2, 'name', 'T Regional Wop 2', 'app_ref', r2)),
            'missions', jsonb_build_array(jsonb_build_object('id', w_mis, 'name', 'T Missao Wop', 'parent_id', w_reg2, 'app_ref', m1)), 'sectors', '[]'::jsonb),
          'users', jsonb_build_array(jsonb_build_object('email','t-u1@x.test','nivel','mission_coordinator','funcao','coord-liturgia','area','apostolico','regional_id',w_reg2,'mission_id',w_mis,'ativo',true)));
  res := public.ev_wop_apply_snapshot(snap);
  assert (res->>'errors')::int = 0, 'snapshot sem erros';
  assert (select role from public.users where id = u3) = 'sector_coordinator', 'ausente do snapshot nao perde acesso';
  assert (res->>'users_absent_in_wop')::int >= 1, 'deve informar ausentes';
  assert (select wop_cursor from public.evansh_sync_state where id = 1) = 42 and (select wop_has_snapshot from public.evansh_sync_state where id = 1), 'cursor do snapshot';
  assert (select funcao from public.users where id = u1) = (select nome from public.evansh_funcoes where ordem = 17), 'funcao coord-liturgia = ordem 17';
  begin
    perform public.ev_wop_apply_snapshot(jsonb_build_object('cursor', 50, 'catalog', jsonb_build_object('regionals','[]'::jsonb,'missions','[]'::jsonb), 'users','[]'::jsonb));
    assert false, 'snapshot com catalogo vazio deveria ser recusado';
  exception when sqlstate '22023' then null; end;
  assert (select wop_cursor from public.evansh_sync_state where id = 1) = 42, 'cursor nao muda quando recusado';

  -- 8) eventos: cursor só avança sem erro
  res := public.ev_wop_apply_events(jsonb_build_array(jsonb_build_object('type','user','op','upsert','seq',43,'email','t-u1@x.test','nivel','mission_coordinator','funcao','coord-liturgia','area','formativo','regional_id',w_reg2,'mission_id',w_mis)), 43);
  assert (res->>'errors')::int = 0 and (select area from public.users where id = u1) = 'formativo', 'evento deveria aplicar a area';
  assert (select wop_cursor from public.evansh_sync_state where id = 1) = 43, 'cursor deveria ir a 43';

  -- 9) simulação não grava nada
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into v_before from (select id, role, regional_id, mission_id, area, funcao from public.users) x;
  res := public.ev_wop_dry_run(jsonb_set(snap, '{users,0,area}', '"financeiro"'));
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into v_after from (select id, role, regional_id, mission_id, area, funcao from public.users) x;
  assert (res->>'dry_run')::boolean and v_before = v_after, 'dry_run nao deve gravar';
  assert (select wop_cursor from public.evansh_sync_state where id = 1) = 43, 'dry_run nao mexe no cursor';

  -- 10) claim/finish
  update public.evansh_sync_state set running_since = null, last_sync_at = null where id = 1;
  v_claim := public.ev_sync_claim(false);
  assert (v_claim->>'run')::boolean and (v_claim->>'cursor')::bigint = 43, 'primeiro claim deve rodar';
  assert (public.ev_sync_claim(false)->>'reason') = 'running', 'segundo claim: running';
  perform public.ev_sync_finish('ok', null, 'changes');
  assert (public.ev_sync_claim(false)->>'reason') = 'recent', 'logo depois: recent';
  assert (public.ev_sync_claim(true)->>'run')::boolean, 'force ignora o limite';
  perform public.ev_sync_finish('ok', null, 'snapshot');

  -- 11) permissões: só service_role executa o motor
  assert not has_function_privilege('anon', 'public.ev_wop_apply_user(jsonb)', 'execute') and not has_function_privilege('authenticated', 'public.ev_wop_apply_user(jsonb)', 'execute'), 'anon/authenticated nao podem executar o motor';
  assert has_function_privilege('service_role', 'public.ev_wop_apply_snapshot(jsonb)', 'execute'), 'service_role deve executar';
  assert not has_table_privilege('authenticated', 'public.evansh_sync_state', 'select'), 'estado fechado para o navegador';

  raise notice 'TESTES_OK';
end $$;
rollback;
