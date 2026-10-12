import { createClient, processLock } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn('Supabase: Faltam as variáveis VITE_SUPABASE_URL ou VITE_SUPABASE_ANON_KEY em Settings > Secrets.');
} else {
  if (!supabaseUrl.startsWith('https://')) {
    console.warn('Supabase: A URL deve começar com https://');
  }
  // Diagnostic log (safe)
  console.log(`Supabase: URL configurada (${supabaseUrl.substring(0, 15)}...), Key carregada (tamanho: ${supabaseAnonKey.length})`);
}

// Initialize only if keys are present to avoid immediate crash
export const supabase = (supabaseUrl && supabaseAnonKey && supabaseUrl.startsWith('https://')) 
  ? createClient(supabaseUrl, supabaseAnonKey, {
      // Evita o erro "Lock broken by another request with the 'steal' option" (Web Locks do navegador,
      // comum no PWA com várias consultas ao abrir): a fila de renovação do login passa a ser só dentro da aba.
      auth: { lock: processLock },
    })
  : null as any; 
