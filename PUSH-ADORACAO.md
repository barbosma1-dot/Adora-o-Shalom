# Notificações no aparelho (push) — Adoração Sh

## Como funciona
Hoje o app grava cada aviso na tabela `notifications`. Agora, quando uma linha nova entra nessa tabela, o Supabase chama a função `send-push`. Ela manda o aviso para os aparelhos inscritos da pessoa, mesmo com o app fechado.

No app:
- Quando a pessoa aceita as notificações, o aparelho se inscreve (tabela `push_subscriptions`).
- Ao sair da conta, a inscrição é removida.
- Se o app estiver aberto, o aviso local e o push usam o mesmo `tag`, então não duplicam.
- Tocar na notificação abre o app na missão certa (`?missionId=…`).

## Arquivos
- `src/lib/push.ts` (novo)
- `public/push-sw.js` (novo)
- `public/sw.js`
- `vite.config.ts`
- `src/App.tsx`
- `supabase/functions/send-push/index.ts` (novo)
- `PUSH_NOTIFICACOES.sql` (novo)

## O que você precisa fazer (uma vez)
1. **Gerar as chaves VAPID** em qualquer computador: `npx web-push generate-vapid-keys`. Vai dar uma chave pública e uma privada.
2. **Supabase → SQL Editor:** rode o `PUSH_NOTIFICACOES.sql`.
3. **Supabase → Edge Functions → Secrets:** crie estes 4 segredos:
   - `VAPID_PUBLIC_KEY` (chave pública)
   - `VAPID_PRIVATE_KEY` (chave privada)
   - `VAPID_SUBJECT` (ex.: `mailto:seu-email@exemplo.com`)
   - `PUSH_WEBHOOK_SECRET` (invente uma senha longa)
4. **Publicar a função** `send-push` com o código de `supabase/functions/send-push/index.ts`. **Desligue "Verify JWT"** nela (ou use `supabase functions deploy send-push --no-verify-jwt`).
5. **Supabase → Database → Webhooks → Create:**
   - Tabela: `notifications`
   - Evento: `Insert`
   - Tipo: Supabase Edge Functions → `send-push`
   - Em HTTP Headers, adicione `x-webhook-secret` com a mesma senha do passo 3.
6. **Cloudflare Pages → variáveis:** crie `VITE_VAPID_PUBLIC_KEY` com a chave pública e faça um novo deploy.

## O que testar
1. Abra o app no celular, aceite as notificações e confira se aparece uma linha em `push_subscriptions`.
2. Feche o app. No Supabase, insira uma linha em `notifications` para o seu usuário (com `id` único, `title`, `body`, `is_read=false`). A notificação deve aparecer no aparelho.
3. Toque nela: o app abre (e vai para a missão, se o `link` for `?missionId=…`).
4. Sair da conta deve apagar a inscrição do aparelho.

## Limites
- **iPhone:** só funciona com o app instalado na tela inicial (iOS 16.4 ou mais novo).
- **Lembretes automáticos:** "Horário vago" e "Adoração hoje" são criados pelo próprio app, só quando alguém está com ele aberto. O push entrega o que já foi gravado, mas não cria esses avisos sozinho. Para eles saírem com todos os apps fechados, falta um agendamento no servidor (pg_cron). Posso fazer isso no próximo lote.
- Se uma pessoa trocar de conta sem sair, a inscrição antiga fica no nome da conta anterior. Sair pelo botão "Sair" resolve.

## Atualização: caminho mais curto (as chaves já estão prontas)
Os valores estão em `PUSH-CHAVES-NAO-COMPARTILHAR.txt`. Faça só isto:
1. **Supabase → SQL Editor:** abra o `PUSH_NOTIFICACOES.sql`, troque `SEU_PROJETO` e rode. Ele cria a tabela e o gatilho que chama a função, então o passo 5 do painel de webhooks não é mais necessário.
2. **Edge Functions → Secrets:** cadastre os 4 segredos do arquivo de chaves.
3. **Edge Functions:** publique `send-push` com o código de `supabase/functions/send-push/index.ts` e "Verify JWT" **desligado**.
4. **Cloudflare Pages:** crie `VITE_VAPID_PUBLIC_KEY` e faça um novo deploy com os arquivos deste zip.
5. No celular: abra o app, toque em "Ativar no Dispositivo" e rode o teste que está no fim do SQL.

## Por que "nada acontece" sem isso
- Os avisos "Horário vago" e "Adoração hoje" só são criados com o app aberto e só para horários dentro das próximas 6 horas (ou do dia). Horários de amanhã não geram nada ainda.
- Sem os passos acima, o servidor não envia push para o aparelho.
