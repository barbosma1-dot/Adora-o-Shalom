import { supabase } from './supabase';

/** Chave pública VAPID (a privada fica só no Supabase). */
const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim();

function urlBase64ToUint8Array(base64: string) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function pushSupported() {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** Inscreve este aparelho para receber push e guarda a inscrição no Supabase. */
export async function subscribeToPush(userId: string) {
  if (!pushSupported() || !VAPID_PUBLIC_KEY || !supabase) return;
  if (Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;
  const { error } = await supabase.from('push_subscriptions').upsert(
    { user_id: userId, endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth },
    { onConflict: 'endpoint' }
  );
  if (error) console.warn('Push: não foi possível salvar a inscrição', error.message);
}

/** Remove a inscrição deste aparelho (ao sair da conta). */
export async function unsubscribeFromPush() {
  if (!pushSupported() || !supabase) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return;
    await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  } catch (e) {
    console.warn('Push: erro ao cancelar inscrição', e);
  }
}

/**
 * Mostra a notificação no aparelho. Usa o service worker (funciona no Android e no PWA do iPhone);
 * se não houver, cai no construtor antigo. Mesmo `tag` = substitui em vez de duplicar com o push.
 */
export async function showDeviceNotification(title: string, options: NotificationOptions = {}) {
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return;
  const opts: NotificationOptions = { icon: '/icon-192.png', badge: '/icon-192.png', ...options };
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, opts);
        return;
      }
    }
    new Notification(title, opts);
  } catch (e) {
    console.warn('Notificação local recusada pelo navegador:', e);
  }
}
