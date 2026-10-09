import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { supabase } from './lib/supabase';

// Sincronização com o Wop (hub de usuários).
// 1) Para QUALQUER usuário logado: ao entrar (e ao voltar à aba depois de 5 min) chama a Function do Adoração Sh, que busca o feed do Wop
//    e atualiza nível, função, área e escopo. Se o PRÓPRIO nível/escopo mudou, recarrega a página uma vez (anti-laço de 2 min).
// 2) Só para admin do Adoração Sh: botão discreto "Wop" com Simular, Sincronizar agora, Ressincronizar tudo e o status.
// Nenhuma chave passa pelo navegador: a Function usa os Secrets do Cloudflare.

const SYNC_URL = '/api/integrations/wop/sync';
const LAST_KEY = 'adoracao_wop_sync_at';
const RELOAD_KEY = 'adoracao_wop_reload_at';
const OFF_KEY = 'adoracao_wop_sync_off';
const MIN_GAP_MS = 5 * 60 * 1000;
const RELOAD_GAP_MS = 2 * 60 * 1000;

const store = {
  get(k: string): string | null { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { sessionStorage.setItem(k, v); } catch { /* sem storage */ } }
};

async function callSync(query = ''): Promise<{ status: number; body: any } | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return null;
    const res = await fetch(SYNC_URL + query, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    let body: any = null;
    try { body = await res.json(); } catch { body = null; }
    return { status: res.status, body };
  } catch {
    return null;
  }
}

async function autoSync() {
  if (store.get(OFF_KEY) === '1') return;
  const last = Number(store.get(LAST_KEY) || 0);
  if (Date.now() - last < MIN_GAP_MS) return;
  store.set(LAST_KEY, String(Date.now()));
  const out = await callSync();
  if (!out) return;
  if (out.status === 503) { store.set(OFF_KEY, '1'); return; }   // não configurada/desligada: não insiste nesta sessão
  if (out.body?.me_changed && Date.now() - Number(store.get(RELOAD_KEY) || 0) > RELOAD_GAP_MS) {
    store.set(RELOAD_KEY, String(Date.now()));
    window.location.reload();
  }
}

const btn: CSSProperties = {
  fontSize: 12, padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer'
};

function summarize(b: any): string {
  if (!b) return 'Sem resposta.';
  if (b.error) return String(b.error);
  if (b.dry_run) {
    const u = b.users || {}; const a = b.applied || {}; const c = b.catalog || {};
    return `Simulação (nada foi gravado): mudariam ${u.changed ?? 0} usuário(s) — rebaixados ${u.demoted ?? 0}, promovidos ${u.promoted ?? 0}, só escopo ${u.scope_only ?? 0}, desativados ${u.deactivated ?? 0}. ` +
      `Ausentes do Wop: ${a.users_absent_in_wop ?? 0}. Catálogo: ${a.catalog_changed ?? 0} alteração(ões); regionais ${c.regional ?? 0}, missões vinculadas ${c.mission_mapeadas ?? 0}, sem vínculo ${c.mission_sem_vinculo ?? 0}. Erros: ${a.errors ?? 0}.`;
  }
  if (b.skipped) return b.skipped === 'recent' ? 'Sincronizado há menos de 1 minuto.' : 'Já há uma sincronização em andamento.';
  return `${b.ok ? 'Sincronizado' : 'Sincronizado com ressalvas'} (${b.mode}): ${b.users_changed ?? 0} usuário(s) e ${b.catalog_changed ?? 0} item(ns) de catálogo atualizados; erros ${b.errors ?? 0}.`;
}

export default function WopSyncAdminButton() {
  const [isAdmin, setIsAdmin] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');
  const [status, setStatus] = useState<any>(null);
  const started = useRef(false);

  const loadRole = useCallback(async (uid: string) => {
    try {
      const { data } = await supabase.from('users').select('role').eq('uid', uid).maybeSingle();
      setIsAdmin(data?.role === 'admin');
    } catch { setIsAdmin(false); }
  }, []);

  useEffect(() => {
    let unsub: (() => void) | null = null;
    let alive = true;
    const onVisible = () => { if (document.visibilityState === 'visible') autoSync(); };
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!alive) return;
        if (data?.session?.user && !started.current) {
          started.current = true;
          loadRole(data.session.user.id);
          autoSync();
        }
        const sub = supabase.auth.onAuthStateChange((event: string, session: any) => {
          if (session?.user) {
            if (event === 'SIGNED_IN') { loadRole(session.user.id); autoSync(); }
          } else {
            setIsAdmin(false); setOpen(false); started.current = false;
          }
        });
        unsub = () => sub?.data?.subscription?.unsubscribe?.();
      } catch { /* Supabase não configurado (modo demo): nada a fazer */ }
    })();
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; document.removeEventListener('visibilitychange', onVisible); if (unsub) unsub(); };
  }, [loadRole]);

  const loadStatus = async () => {
    try {
      const { data, error } = await supabase.rpc('ad_sync_status');
      setStatus(error ? null : data);
    } catch { setStatus(null); }
  };

  const run = async (query: string, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true); setInfo('');
    const out = await callSync(query);
    setBusy(false);
    setInfo(out ? summarize(out.body) : 'Não foi possível falar com o servidor.');
    loadStatus();
  };

  if (!isAdmin) return null;
  const st = status?.state;
  return (
    <div style={{ position: 'fixed', left: 8, bottom: 8, zIndex: 9999, fontFamily: 'system-ui, sans-serif' }}>
      {open && (
        <div style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: 12, padding: 12, width: 290, marginBottom: 6, boxShadow: '0 4px 16px rgba(0,0,0,.15)' }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Sincronizar com o Wop</div>
          <div style={{ fontSize: 11, color: '#475569', marginBottom: 8 }}>
            {st
              ? `Último: ${st.last_status || '—'}${st.last_ok_at ? ` · ok em ${new Date(st.last_ok_at).toLocaleString('pt-BR')}` : ''} · regionais ${status?.entidades?.regionais ?? 0}, missões vinculadas ${status?.entidades?.missoes_vinculadas ?? 0}, sem vínculo ${status?.entidades?.missoes_sem_vinculo ?? 0}`
              : 'Sem status ainda.'}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button style={btn} disabled={busy} onClick={() => run('?dry=1')}>Simular (não grava)</button>
            <button style={btn} disabled={busy} onClick={() => run('?force=1')}>Sincronizar agora</button>
            <button style={btn} disabled={busy} onClick={() => run('?full=1', 'Ressincronizar tudo pelo snapshot do Wop?')}>Ressincronizar tudo</button>
          </div>
          {busy && <div style={{ fontSize: 12, marginTop: 8 }}>Trabalhando…</div>}
          {info && <div style={{ fontSize: 12, marginTop: 8, color: '#0f172a' }}>{info}</div>}
          {(status?.log || []).slice(0, 4).map((l: any, i: number) => (
            <div key={i} style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>{new Date(l.at).toLocaleTimeString('pt-BR')} · {l.kind}</div>
          ))}
        </div>
      )}
      <button style={{ ...btn, background: '#f97316', color: '#fff', border: 'none' }} onClick={() => { setOpen(o => !o); if (!open) loadStatus(); }}>
        Wop
      </button>
    </div>
  );
}
