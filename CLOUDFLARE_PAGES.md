# Como Implantar no Cloudflare Pages 🚀

Esse erro ocorre porque o Cloudflare Pages possui **dois métodos de implantação** diferentes. Se você tentar enviar a pasta raiz completa do projeto (que contém arquivos `.ts`, `.tsx`, `package.json`, etc.) através do envio direto (drag-and-drop), o Cloudflare rejeitará informando:
> *"This uploader does not yet support projects that require a build process. TypeScript files were found..."*

Isso acontece porque o painel de upload direto do Cloudflare aceita **apenas arquivos estáticos já compilados** (HTML, CSS, JS prontos para produção). Ele não compila arquivos TypeScript automaticamente ao receber um upload direto.

Aqui estão as duas maneiras corretas e fáceis de adaptar e fazer a migração do Netlify para o **Cloudflare Pages** com sucesso:

---

## Método 1: Integração com o GitHub (Recomendado e Automático) 🔄

Este é o método moderno mais recomendado. Toda vez que você fizer um `git push` no seu repositório, o Cloudflare Pages compilará e atualizará o site automaticamente para você.

### Passo 1: Configurar o Projeto no Cloudflare Pages
1. Faça login no painel do [Cloudflare Dashboard](https://dash.cloudflare.com/).
2. Vá em **Workers & Pages** > **Pages** e clique em **Create a project**.
3. Selecione **Connect to Git** e conecte sua conta do GitHub.
4. Escolha o repositório do seu projeto de Adoração Shalom.
5. Em **Build settings** (Configurações de Build), configure exatamente assim:
   - **Framework preset**: Selecione `Vite` (se não constar, escolha `None`).
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
6. Clique em **Save and Deploy**.

### Passo 2: Configurar as Chaves do Supabase (Essencial)
O seu aplicativo precisa acessar o banco de dados. No painel do Cloudflare Pages:
1. Acesse o seu projeto recém-criado no Cloudflare Pages.
2. Vá na aba **Settings** > **Environment variables**.
3. Em **Production** e **Preview**, adicione as seguintes variáveis com os mesmos valores que você configurou no AI Studio:
   - `VITE_SUPABASE_URL` = *(Sua URL do Supabase, ex: https://xxxx.supabase.co)*
   - `VITE_SUPABASE_ANON_KEY` = *(Sua chave pública anon key)*
4. Clique em **Save** (Salvar) e faça um novo deploy para que as variáveis entrem em vigor.

---

## Método 2: Envio Direto (Drag-and-Drop) 📦

Se você prefere compilar o projeto localmente no seu computador e enviar a pasta manualmente pelo navegador (sem Git):

1. Abra o terminal no seu computador e no diretório do projeto execute o comando de compilação:
   ```bash
   npm run build
   ```
2. Após a conclusão, uma pasta chamada `dist` será gerada no seu projeto. Esta pasta contém apenas os arquivos compilados prontos (HTML, CSS, Javascript, imagens e fontes) e **não** possui arquivos TypeScript (`.ts`/`.tsx`).
3. No painel do Cloudflare Pages (Pages > **Create a project** > **Upload assets**):
   - **NÃO envie a pasta raiz do projeto.**
   - Arraste e solte **apenas a pasta `dist`** (ou entre na pasta `dist` e selecione todos os arquivos de dentro dela).
4. Como a pasta `dist` não possui códigos-fonte brutos em TypeScript, o Cloudflare aceitará e publicará o site instantaneamente!

---

## 📝 Variáveis de Ambiente Necessárias no Cloudflare Pages

Certifique-se de configurar estas duas chaves no painel do seu projeto do Cloudflare Pages (em **Settings > Environment variables**) para que o banco de dados e autenticação funcionem:

| Variável | Descrição | Onde encontrar no Supabase |
|---|---|---|
| `VITE_SUPABASE_URL` | URL de conexão da API | Settings > API > Project URL |
| `VITE_SUPABASE_ANON_KEY` | Chave pública anônima do cliente | Settings > API > `anon` `public` key |

## 🔗 Integração com o Wop (cadastro de usuários)

O Wop é dono do cadastro. O Adoração Sh só **consome** o feed de usuários (contrato v2) pela rota `functions/api/integrations/wop/sync.ts` (minúsculo). Configure em **Settings > Environment variables** (Production e Preview). As chaves são **Secrets** — nunca use o prefixo `VITE_`.

| Variável | Tipo | Descrição |
|---|---|---|
| `ADORACAO_SYNC_SOURCE` | Texto | `wop` liga a integração; qualquer outro valor desliga |
| `WOP_SUPABASE_URL` | Texto | URL do Supabase do Wop (`https://...supabase.co`) |
| `WOP_SUPABASE_ANON_KEY` | Secret | Chave anon do Supabase do Wop |
| `WOP_SYNC_KEY` | Secret | Chave do app `adoracao` (escopo `sync:read`) gerada no Wop |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret | Service role **deste** app (Adoração Sh); nunca a de outro app |

Regras: o admin local nunca é alterado pelo feed; nada é apagado por causa do feed; a rotina é idempotente e não cria usuário (só atualiza quem já tem perfil no Adoração Sh). Para testar sem gravar, use o dry-run da rota.

---
**Pronto!** Seguindo um desses dois métodos, sua transição do Netlify para o Cloudflare Pages estará completa e o aplicativo de escalas de adoração rodará de forma estável, segura e extremamente rápida globalmente.
