-- Rollback do receptor do Wop no EvanSh (BANCO DO EVANSH). Remove só o que migration_evansh_wop_consumer.sql criou.
-- Usuários, regionais e missões NÃO são tocados (ficam como estão). Antes: apague EVANSH_SYNC_SOURCE no Cloudflare e publique.
begin;
drop function if exists public.ev_sync_status();
drop function if exists public.ev_sync_finish(text, text, text);
drop function if exists public.ev_sync_claim(boolean);
drop function if exists public.ev_wop_dry_run(jsonb);
drop function if exists public.ev_wop_apply_snapshot(jsonb);
drop function if exists public.ev_wop_apply_events(jsonb, bigint);
drop function if exists public.ev_wop_apply_user(jsonb);
drop function if exists public.ev_wop_apply_catalog(jsonb);
drop function if exists public.ev_wop_ev_id(text, uuid);
drop function if exists public.ev_norm_area(text);
drop function if exists public.ev_uuid(text);
drop function if exists public.ev_log(text, text, text, text);
drop table if exists public.evansh_wop_funcao_map;
drop table if exists public.evansh_sync_log;
drop table if exists public.evansh_wop_entity_map;
drop table if exists public.evansh_sync_state;
commit;
