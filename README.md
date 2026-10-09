# Adoração Shalom

Escalas de adoração da Comunidade Católica Shalom. React + TypeScript (Vite), Supabase e Cloudflare Pages.

## Rodar localmente

**Pré-requisito:** Node.js

1. Instale as dependências: `npm install`
2. Copie `.env.example` para `.env.local` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`
3. Rode: `npm run dev`

Verificações antes de publicar: `npx tsc --noEmit` e `npm run build`.

## Implantação

Veja `CLOUDFLARE_PAGES.md` (build, variáveis do Supabase e variáveis da integração com o Wop).

## Usuários

O cadastro é do Wop: o Adoração Sh recebe o feed de usuários pela rota `functions/api/integrations/wop/sync.ts`. O admin local nunca é alterado pelo feed e nada é apagado por causa dele. A regra das escalas (séries e horários) continua local.
