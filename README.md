# Estúdio de Redação ENEM — Tutor Socrático (Projeto IC Jr)

Aplicação Full-Stack em **Node.js + Express** com frontend modular (ES Modules, sem bundler) inspirado no **VS Code** e um **tutor socrático de redação ENEM** que guia o aluno com perguntas, pistas e explicações — **sem nunca escrever a redação por ele**.

- **Banco:** SQLite nativo do Node.js por padrão (zero configuração) ou MySQL opcional.
- **IA multi-provedor:** Groq, OpenAI, Gemini ou IA local (Ollama/LM Studio), trocável por variável de ambiente ou pela interface.
- **Correção confiável:** a IA classifica competências e cita trechos; o **código** valida as evidências, aplica regras de nota zero e calcula a nota C1–C5 (0–1000) de forma determinística.
- **Autenticação real:** a interface oferece **cadastro e login com nome de usuário, e-mail e senha**, com **código de verificação de 6 dígitos enviado por e-mail**, além do **login com Google** (OAuth 2.0/OpenID Connect). Também há recuperação de senha por código; o backend mantém suporte opcional a GitHub/Apple para uso futuro. Sessão em cookie `HttpOnly` assinado, restaurada via `/api/auth/me`.
- **Tabulação opcional:** métricas enviadas a uma planilha Google Sheets via Google Apps Script (webhook gratuito).

> A nota exibida é uma **estimativa formativa**, não uma correção oficial do INEP.

---

## Índice

1. [Funcionalidades do estúdio](#1-funcionalidades-do-estúdio)
2. [Estrutura do projeto](#2-estrutura-do-projeto)
3. [Pipeline de avaliação determinística](#3-pipeline-de-avaliação-determinística)
4. [Segurança e autenticação](#4-segurança-e-autenticação)
5. [Setup local rápido](#5-setup-local-rápido)
6. [Provedores de IA](#6-provedores-de-ia)
7. [Variáveis de ambiente](#7-variáveis-de-ambiente)
8. [E-mail transacional (verificação e recuperação)](#8-e-mail-transacional-verificação-e-recuperação)
9. [Login com Google](#9-login-com-google)
10. [Deploy no Render](#10-deploy-no-render)
11. [Webhook gratuito do Google Sheets](#11-webhook-gratuito-do-google-sheets)
12. [API HTTP](#12-api-http)
13. [Atalhos de teclado](#13-atalhos-de-teclado)
14. [Testes](#14-testes)

---

## 1. Funcionalidades do estúdio

### Editor e interface (IDE de redação estilo VS Code)
- **Motor de edição:** Monaco Editor (o mesmo motor do VS Code) no desktop, carregado via CDN com fallback automático para o editor leve próprio (`textarea` + backdrop sincronizado + minimapa em canvas) no celular, em telas pequenas ou se a CDN falhar. A escolha do motor fica em Configurações → **Motor do editor** (`auto`, `monaco` ou `light`). No editor leve, minimapa, números de linha, destaque de problemas e busca/substituição continuam disponíveis.
- **Linguagem `redacao` no Monaco:** destaque para conectivos, repertórios, citações e números; diagnósticos em tempo real (sublinhados com linha e trecho); hover; ações de código com lâmpada; dobramento de parágrafos; outline de símbolos; autocomplete de conectivos e de repertórios dos pacotes instalados.
- **Linter determinístico em tempo real** (`public/js/lint.js` + `public/js/structure.js`): estrutura em parágrafos (introdução, D1, D2, conclusão), tese, repertório, conectivos, repetições, informalidade, primeira pessoa, períodos longos, repertório de bolso, texto insuficiente/longo e sinais de conteúdo suspeito/injeção. Os diagnósticos estruturais aparecem como problemas C1–C5 no painel e no editor.
- **Tutor ao vivo híbrido** (`public/js/coach.js` + `POST /api/tutor/coach`): a camada local determinística transforma cada diagnóstico em uma pergunta socrática, pista e microtarefa sem custo de IA; o coach com IA complementa após pausas na digitação e em erros graves. O tutor aparece no painel direito (em um único cartão “Tutor ao vivo” dentro da conversa), em um aviso proativo em pausas longas e nos diagnósticos do editor — sempre sem escrever a redação pelo aluno.
- **Ações rápidas do tutor:** entender o erro principal, pedir apenas uma pista, revisar o parágrafo do cursor e testar a tese.
- **Sidebar única (cada informação em um único lugar):** a barra lateral esquerda mostra apenas **Redações** e **Tema** (oficial, inédito e personalizado). As demais visões continuam disponíveis como modais pela paleta de comandos, menus e atalhos: Pesquisar em todas as redações (destaque de ocorrências), Estrutura/outline (parágrafos + checklist ENEM), Histórico de versões, Extensões (pacotes de repertório), Estatísticas, Configurações, Perfil e Console.
- **Histórico de versões (source control da redação):** cada `Ctrl+S`/salvamento manual cria um ponto de restauração; a lista permite comparar com o texto atual, ver o diff e restaurar (guardando o texto anterior antes de substituir).
- **Split view e modo foco (zen):** `Ctrl+\` abre a comparação lado a lado (diff do Monaco ou diff unificado com números de linha) e escolhe a versão-base; `Ctrl+K Z` esconde barras e painéis para escrita focada; `Esc` sai do zen.
- **Console adaptado:** modal **Console de comandos** (menu Ver, paleta ou comando) com comandos como `ajuda`, `tema`, `estrutura`, `diagnostico`, `competencia C5`, `conectivos`, `repertorio`, `meta`, `tutor <pergunta>`, `versoes`, `extensoes`, `salvar`, `verificar`, `buscar <termo>`, `split`, `zen`, `limpar` e `sobre`, com histórico de comandos (↑/↓).
- **Navegação e busca:** abas de redações em um cabeçalho central de uma única linha (abas, etapa e **Verificar com tutor**); contagem de palavras/linhas, nota e estado do tutor na barra de status; abertura rápida de arquivos (`Ctrl+P`), busca no editor (`Ctrl+F`/`Ctrl+H`) e substituição no editor leve.
- **Painel inferior recolhível:** abas **Problemas** e **Nota** (nota estimada + 5 competências), começa recolhido e abre com `Ctrl+J` ou pelos cliques na barra de status; contadores e navegação para a linha do diagnóstico. **Sublinhado preciso:** o editor sublinha apenas o trecho localizado do problema (nunca o parágrafo inteiro); diagnósticos sem trecho localizável aparecem no painel Problemas e no gutter.
- **Layout ajustável:** botões no topo para split, zen, explorador e tutor; barra lateral, painel do tutor e painel inferior redimensionáveis arrastando as alças (duplo clique restaura; setas com a alça focada; `Shift` = passo maior), com dimensões persistidas no `localStorage`. Em telas ≤ 980 px os painéis funcionam como gavetas sobrepostas e o menu de comandos fica disponível no topo.
- **Temas ENEM** oficiais (2023, 2024, 2025), tema inédito e tema personalizado; **etapas** completa, introdução, desenvolvimento ou conclusão. O tema “Tema livre ENEM” é apenas rascunho e não é tema verificável oficial.
- **Nível do aluno** (iniciante, intermediário, avançado) adapta a linguagem do tutor; **nível de ajuda** no chat (1–4): 1) só perguntas; 2) perguntas + pistas; 3) explicação; 4) exemplo de outro texto — nunca reescrita da redação.
- **Começar do zero:** aula socrática sobre estrutura, regras e primeiro passo da etapa escolhida.
- **Verificar com o tutor:** calcula C1–C5, mostra onde perdeu pontos, prioridades, seção de coesão (C4), proposta de intervenção (C5), evolução em relação à última versão, deltas por competência, “o que mudou desde a última versão”, métricas de confiança e diagnóstico por linha. A nota exibida é uma estimativa formativa.
- **Estatísticas:** médias por competência, maior dificuldade, erros recorrentes e painel completo.
- **Configurações:** provedor/modelo de IA, motor do editor, tutor local ao vivo, intervenções proativas, coach ao vivo com IA, autosave, minimapa, quebra de linhas, tamanho da fonte, textos motivadores (usados apenas para detectar cópia, nunca enviados ao Sheets), webhook e redefinição de dados locais.
- **Perfil:** edição de nome/nível, exportação de dados (`.json`), exportação da redação (`.txt`) e logout.
- **Login e cadastro na interface:** a tela inicial tem abas **Entrar** e **Criar conta**. No cadastro, o aluno informa nome de usuário, e-mail, senha forte e nível; o servidor envia um **código de 6 dígitos** para confirmar que o e-mail existe e é dele antes de liberar o acesso. Também há **Esqueci minha senha** (código por e-mail) e o botão **Entrar com Google**. O frontend valida a sessão real no servidor (`/api/auth/me`) ao carregar e o **Sair** chama `/api/auth/logout` para limpar o cookie de sessão.
- **Extensões/pacotes de repertório:** instale pacotes por eixo para habilitar fontes no autocomplete do Monaco e nas sugestões/console do tutor.

---

## 2. Estrutura do projeto

```
knowledge-base/            Matriz INEP, conectivos C4, repertórios, redações nota 1000 e guia socrático
database/schema.sql        Schema MySQL opcional (SQLite é criado automaticamente)
docs/                      Revisão técnica
integrations/              Código.gs do webhook Google Apps Script
public/
  index.html               Shell da aplicação (login, estúdio, painéis)
  styles.css               Tema e layout (variáveis de largura, alças, responsivo)
  js/
    api.js                 Cliente HTTP da API
    app.js                 Controlador da UI (login, editor, chat, métricas, layout, atalhos)
    dom.js                 Utilidades de DOM/ícones
    editor.js              Editor leve (textarea + backdrop + minimapa) e fábrica Monaco/leve
    monaco.js              Integração Monaco: linguagem redacao, provedores, editor e diff
    structure.js           Análise estrutural ENEM (parágrafos, tese, repertório, lacunas)
    coach.js               Tutor local determinístico (perguntas, pistas, microtarefas)
    lint.js                Linter local determinístico integrado à estrutura
    diff.js                Diff de linhas (LCS) e diff unificado
    terminal.js            Comandos puros do console adaptado
    icons.js               Ícones SVG
    store.js               Estado local (redações, configurações, versões, larguras) em localStorage
src/
  server.js                Bootstrap HTTP em 0.0.0.0:$PORT + logs de banco/provedor
  app.js                   Express, helmet/CSP, CORS, rate limits, montagem de rotas
  config/env.js            Leitura e validação das variáveis de ambiente
  auth/auth.js             scrypt, tokens HMAC, cookies, middlewares de sessão
  auth/login-guard.js      Bloqueio por tentativas e cooldown de reenvio
  auth/oauth.js            OAuth Google (state assinado e e-mail verificado; suporte opcional a GitHub/Apple no backend)
  services/email.service.js Provedores de e-mail (Resend, Brevo, SMTP) e templates
  routes/                  health, auth, oauth, knowledge, tutor, metrics
  ai/
    prompt-builder.js      Prompt versionado + guias de nível/modo/ajuda
    provider-factory.js    Seleção de provedor/modelo + status
    providers/             Clientes OpenAI-compatible e Gemini
    response-parser.js     Extração robusta de JSON da resposta
    evidence-validator.js  Validação de citações literais
    scoring.js             Níveis 0–5 → pontos INEP 0–200 e travas de coerência
    zero-rules.js          Regras eliminatórias de nota zero
    text-utils.js          Coesão C4, cobertura de tema, cópia, palavras/linhas
    evaluation-pipeline.js Pós-processamento central e auditoria
    knowledge-loader.js    Carregamento da base de conhecimento
  db/                      Repositórios SQLite nativo e MySQL + factory
  integrations/            Cliente do webhook Sheets
tests/                     Testes unitários e de integração (node:test)
scripts/setup-tidb.js       Cria o banco e importa database/schema.sql no TiDB Cloud (npm run db:setup)
render.yaml                Blueprint de deploy no Render
.env.example               Modelo de variáveis de ambiente
```

---

## 3. Pipeline de avaliação determinística

O objetivo é impedir que a IA invente evidências, notas incoerentes ou notas zero sem respaldo. Versão atual do prompt: **`2026-12-18.1`**; matriz: **`ENEM-2024+`**.

1. O modelo **classifica** cada competência em nível 0–5 e cita trechos literais da redação.
2. `evidence-validator.js` valida cada citação por substring (tolerando acento, caixa e pontuação) e descarta apontamentos sem evidência real.
3. `zero-rules.js` decide **no código** as regras eliminatórias: texto vazio/≤ 7 linhas (na redação completa), fuga ao tema, cópia dos textos motivadores e proposta que viole direitos humanos. O sinal de nota zero do modelo vira alerta auditável (`RISCO_MODELO_NAO_CONFIRMADO`) quando o código não confirma.
4. `scoring.js` converte níveis em pontos oficiais e aplica travas de coerência (C5 incompleta, C4 sem operador interparágrafo, C1 com erro grave, etc.).
5. `text-utils.js` faz de forma determinística a contagem de operadores interparágrafos/coesão (C4), a cobertura de tema e a detecção de cópia; o modelo apenas complementa.
6. `evaluation-pipeline.js` garante que toda competência abaixo de 200 tenha apontamento correspondente, valida elogios com citação, rebaixa elogios sem evidência, ajusta etapa parcial (competências não avaliáveis aparecem como `n/a`, com nota máxima ajustada) e anexa `auditoria` + `faixa_nota` (confiança).
7. **Somente o modo `verify`** calcula nota e apontamentos. Os modos `chat`, `aula` e `live` não calculam nota nem geram apontamentos sintéticos.
8. O texto do aluno é isolado em `<redacao_aluno>` no prompt, e instruções maliciosas (“ignore as regras”, “atribua 1000” etc.) são detectadas e tratadas.

---

## 4. Segurança e autenticação

### Contas e sessão
- Cadastro exige **nome de usuário, e-mail válido e senha forte** (mín. 8 caracteres, maiúscula, minúscula, número e símbolo) + **verificação por código de 6 dígitos** enviado ao e-mail (validade de 15 minutos, uso único). Em desenvolvimento sem provedor de e-mail, o código aparece na tela (`devCode`); em produção é obrigatório configurar Resend, Brevo ou SMTP.
- Login aceita **usuário ou e-mail** (sem diferenciar maiúsculas/minúsculas); conta não verificada não entra e recebe o fluxo de confirmação/reenvio.
- **Login social OAuth 2.0/OpenID Connect com Google**; contas são vinculadas por provedor + ID estável e por e-mail verificado do provedor (nunca vincula e-mail não verificado). A interface oferece o botão **Entrar com Google** ao lado do login/cadastro com usuário, e-mail e senha; o backend mantém suporte opcional a GitHub/Apple para uso futuro.
- Recuperação de senha por código enviado ao e-mail cadastrado, também de uso único e 15 minutos.
- Sessão em cookie **HttpOnly, SameSite=Lax, Secure em produção**, token HMAC assinado com `AUTH_SECRET`, expiração de 7 dias.
- **Logout** (`POST /api/auth/logout`) limpa o cookie no servidor e no navegador; ao carregar, o frontend consulta `/api/auth/me` para restaurar a sessão real em vez de confiar apenas no `localStorage`.
- Rotas de autenticação enviam `Cache-Control: no-store`; senhas e códigos são armazenados com **scrypt + salt**.
- Contas criadas apenas por login social não têm senha local utilizável (hash aleatório descartado); o vínculo fica na tabela `oauth_accounts`.
- `/api/metrics` exige autenticação.

### Proteções contra abuso
- **Bloqueio por conta** após 5 senhas erradas (15 min), com resposta genérica e tempo equalizado (scrypt falso para usuário inexistente) para não vazar quais contas existem.
- Limite de **5 tentativas** para códigos de verificação/recuperação.
- **Cooldown de 60 s** para reenvio de código.
- Rate limiting por IP em cadastro, login, verificação, recuperação e API de IA; `helmet` com CSP restritiva; `trust proxy` para IP real atrás do Render.
- Em produção, falha de envio de e-mail no cadastro **desfaz a conta** (não cria conta órfã) e retorna erro claro (`EMAIL_SEND_FAILED`).

### Dados locais
- Redações, rascunhos, preferências e larguras de painel ficam no `localStorage` do navegador; o perfil autenticado é validado pelo servidor nas rotas protegidas.
- O `.env` real está no `.gitignore`. Use `.env.example` como modelo.

---

## 5. Setup local rápido

**Requisitos:** Node.js **≥ 22.5** (recomendado Node 24; testado em 22.16 e 24.11). O SQLite nativo usa `node:sqlite` e emite apenas um `ExperimentalWarning`.

```bash
cp .env.example .env    # preencha GROQ_API_KEY (ou outro provedor)
npm install
npm run dev             # ou: npm start
```

Acesse `http://localhost:3000`.

- Em **desenvolvimento**, se nenhum provedor de e-mail estiver configurado, o código de verificação/recuperação aparece na tela (`devCode`), permitindo testar o fluxo completo sem enviar e-mail.
- O banco SQLite é criado automaticamente em `data/enem_tutor.db` (ou no caminho de `SQLITE_PATH`).
- Para usar **MySQL/TiDB Cloud** (opcional): defina `DB_ENGINE=mysql`, preencha `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME/DB_SSL` (ou `DATABASE_URL`) e rode `npm run db:setup` com os dados no `.env.tidb` para importar `database/schema.sql`.
- Para ativar o **login com Google**, preencha `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no `.env` (seção 9) e cadastre o callback `http://localhost:3000/api/auth/oauth/google/callback` no Google Cloud. Sem credenciais, o botão aparece mas avisa que o provedor não está configurado.

---

## 6. Provedores de IA

Defina `AI_PROVIDER` no `.env`/Render ou escolha na interface (Configurações → Motor de IA). As chaves ficam somente no servidor.

| Provedor | `AI_PROVIDER` | Chave | Modelo padrão (sobrescreva com `AI_MODEL`) |
| --- | --- | --- | --- |
| Groq (gratuito, 8k TPM) | `groq` | `GROQ_API_KEY` | `openai/gpt-oss-20b` |
| OpenAI | `openai` | `OPENAI_API_KEY` | `gpt-4o-mini` |
| Google Gemini | `gemini` | `GEMINI_API_KEY` | `gemini-3.5-flash-lite` |
| IA local (Ollama/LM Studio) | `local` | opcional (`LOCAL_AI_API_KEY`) | `qwen2.5:7b` |

- `AI_TEMPERATURE` padrão `0.1` e `AI_SEED` opcional para maior reprodutibilidade.
- O prompt é mantido compacto para caber no limite de 8.000 TPM do tier gratuito da Groq.
- `GET /api/tutor/providers` e `GET /api/health` mostram os provedores configurados sem expor chaves.

---

## 7. Variáveis de ambiente

| Variável | Descrição | Padrão |
| --- | --- | --- |
| `PORT` | Porta HTTP (o Render injeta `10000`) | `3000` |
| `HOST` | Interface de escuta | `0.0.0.0` |
| `NODE_ENV` | `development` ou `production` | `development` |
| `CORS_ORIGIN` | Origem permitida no CORS | `*` |
| `AUTH_SECRET` | Segredo HMAC da sessão (gere um valor longo e aleatório; Render gera no Blueprint) | aleatório em memória |
| `AI_PROVIDER` | `groq`, `openai`, `gemini` ou `local` | `groq` |
| `AI_MODEL` | Sobrescreve o modelo padrão do provedor | — |
| `AI_TEMPERATURE` / `AI_MAX_TOKENS` / `AI_SEED` | Ajuste de geração | `0.1` / `1200` / — |
| `GROQ_API_KEY` / `GROQ_BASE_URL` | Credencial e endpoint Groq | — / `https://api.groq.com/openai/v1` |
| `OPENAI_API_KEY` / `OPENAI_BASE_URL` | Credencial e endpoint OpenAI | — / `https://api.openai.com/v1` |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Credencial e modelo Gemini | — / `gemini-3.5-flash-lite` |
| `LOCAL_AI_BASE_URL` / `LOCAL_AI_MODEL` / `LOCAL_AI_API_KEY` | Endpoint e modelo locais | `http://localhost:11434/v1` / `qwen2.5:7b` / `ollama` |
| `DB_ENGINE` | `sqlite` ou `mysql` | `sqlite` |
| `SQLITE_PATH` | Caminho do arquivo SQLite | `./data/enem_tutor.db` |
| `DATABASE_URL` | URL MySQL completa (opcional) | — |
| `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` / `DB_SSL` | Conexão MySQL | `127.0.0.1` / `3306` / `root` / — / `enem_tutor_ic` / `false` |
| `SHEETS_WEBHOOK_URL` / `SHEETS_WEBHOOK_SECRET` | Webhook opcional do Apps Script | — |
| `EMAIL_PROVIDER` | `auto`, `resend`, `brevo` ou `smtp` | `auto` |
| `EMAIL_FROM` | Remetente (ex.: `Tutor ENEM <no-reply@dominio.com>`) | — |
| `EMAIL_APP_NAME` | Nome exibido nos e-mails | `Tutor Socrático ENEM` |
| `RESEND_API_KEY` | Chave da API Resend | — |
| `BREVO_API_KEY` | Chave da API Brevo | — |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | Servidor SMTP (para local ou Render pago) | — / `587` / `false` (porta 465 → `true`) |
| `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | Credenciais SMTP e remetente alternativo | — |
| `APP_URL` | URL pública do app para montar o `redirect_uri` OAuth (no Render, usa `RENDER_EXTERNAL_URL` se ausente) | — |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Credenciais OAuth do Google | — |

> O backend ainda reconhece `GITHUB_*` e `APPLE_*` como suporte opcional. Na interface, o aluno pode criar conta com usuário/e-mail/senha (com verificação por código) ou usar o botão **Entrar com Google**.

---

## 8. E-mail transacional (verificação e recuperação)

O cadastro e a recuperação de senha enviam códigos por e-mail. O sistema escolhe o provedor na ordem **Resend → Brevo → SMTP** (ou conforme `EMAIL_PROVIDER`). Sem provedor configurado:

- Em **produção**, cadastro/reenvio/recuperação retornam `503` com `code: "EMAIL_NOT_CONFIGURED"` (e o cadastro não cria conta).
- Em **desenvolvimento**, o código aparece na tela como `devCode`.

| Provedor | Variáveis | Quando usar |
| --- | --- | --- |
| **Brevo (API)** | `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY`, `EMAIL_FROM` | **Recomendado no Render gratuito.** Crie a conta grátis, verifique um remetente em *Senders* e gere a API key em *SMTP & API → API Keys*. |
| **Resend (API)** | `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` | Necessário ter domínio verificado no Resend para enviar a qualquer destinatário (`onboarding@resend.dev` só envia para o e-mail da própria conta). |
| **SMTP** | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | Funciona **localmente** ou em plano pago do Render. Ex.: Gmail `smtp.gmail.com:587` com **senha de app** (exige 2FA ativa). |

> **Importante — Render Free bloqueia SMTP:** o plano gratuito do Render bloqueia as portas de saída **25, 465 e 587**. Gmail/SMTP não funciona no Render Free mesmo com credenciais corretas; use **Brevo** (ou Resend com domínio) pela API HTTPS. A documentação do Render recomenda explicitamente a API REST para serviços gratuitos.

- `GET /api/health` informa `email.configured`, `email.provider` e `email.label` (sem expor chaves).
- O remetente do Brevo precisa estar com o e-mail verificado; caso contrário a API recusa o envio e o cadastro retorna `502 EMAIL_SEND_FAILED`.

---

## 9. Login com Google

O login com Google usa OAuth 2.0/OpenID Connect implementado no próprio servidor (sem SDK externo): `state` assinado por HMAC (`AUTH_SECRET`), troca do código por token e leitura do perfil com e-mail verificado (`email_verified: true`). A interface oferece o botão **Entrar com Google** ao lado das abas **Entrar** e **Criar conta** (usuário/e-mail/senha com verificação por código); o backend ainda mantém suporte opcional a GitHub/Apple para uso futuro.

| Provedor | Variáveis necessárias | Callback a cadastrar no Google Cloud |
| --- | --- | --- |
| **Google** | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_URL` | `{APP_URL}/api/auth/oauth/google/callback` |

`GET /api/auth/providers` e `GET /api/health` mostram `oauth.providers.google.configured` **sem expor segredos**.

### Como criar as credenciais do Google (grátis, sem cartão)

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/) e crie um projeto (ex.: `tutor-enem`).
2. Em **Google Auth Platform** (ou **APIs & Services → OAuth consent screen**), configure:
   - nome do app, e-mail de suporte e contato do desenvolvedor;
   - público **External**;
   - em **Testing/Test users**, adicione seu próprio Gmail enquanto estiver em testes.
3. Em **Clients → Create client**, escolha **Web application** e cadastre:
   - **Authorized JavaScript origins:** `https://seu-servico.onrender.com` (e `http://localhost:3000` para testes locais);
   - **Authorized redirect URIs:** `https://seu-servico.onrender.com/api/auth/oauth/google/callback` (e `http://localhost:3000/api/auth/oauth/google/callback` para testes locais).
4. Copie o **Client ID** e o **Client Secret** e configure no Render (**Environment**) ou no `.env` local:
   ```env
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   APP_URL=https://seu-servico.onrender.com
   ```
5. Faça o deploy e confira em `/api/health` se `oauth.providers.google.configured` é `true`. Depois abra o site, aceite os termos e clique em **Entrar com Google**.

### Regras de vínculo e segurança
- **Vínculo de contas:** primeiro procura `(provider, provider_user_id)` em `oauth_accounts`; se não existir, procura usuário com o mesmo **e-mail verificado** do provedor e vincula (marcando o e-mail como verificado). E-mail não verificado é recusado com `?auth_error=email_unverified`.
- **Contas criadas apenas pelo Google:** recebem um hash de senha aleatório inutilizável, então não entram por senha até usar **Esqueci minha senha** (o e-mail está presente).
- Em caso de falha/cancelamento, o redirecionamento volta para `/?auth_error=...` e a tela de login exibe uma mensagem clara (ex.: `provider_not_configured`, `access_denied`, `invalid_state`).
- Em MySQL/TiDB, rode `npm run db:setup` (ou importe `database/schema.sql`) para criar `oauth_accounts`; no SQLite a tabela é criada automaticamente.
- O `redirect_uri` precisa bater exatamente com o cadastrado no Google Cloud (esquema, domínio e caminho, sem barra no final).

---

## 10. Deploy no Render

O projeto inclui `render.yaml` (Blueprint) configurado para:

- Runtime `node`, plano `free`, `buildCommand: npm ci --omit=dev`, `startCommand: npm start`, `healthCheckPath: /api/health`.
- Servidor escutando explicitamente em `0.0.0.0` na porta `PORT` (o Render injeta `10000`), com log de inicialização, tratamento de `error` e health check que nunca pendura (responde mesmo se o banco falhar).
- `AUTH_SECRET` gerado automaticamente; banco MySQL no **TiDB Cloud Starter** configurado por `DB_ENGINE=mysql`, `DB_PORT=4000`, `DB_NAME=enem_tutor_ic` e `DB_SSL=true`; `DB_HOST`, `DB_USER` e `DB_PASSWORD` ficam como segredos (`sync: false`).

Passos:
1. Suba o repositório no GitHub.
2. No [dashboard.render.com](https://dashboard.render.com/), crie o serviço via Blueprint (`render.yaml`) ou Web Service.
3. Em **Environment**, configure os segredos (`sync: false`): `DB_HOST`, `DB_USER` e `DB_PASSWORD` do TiDB Cloud; `GROQ_API_KEY` (ou outro provedor de IA); credenciais de e-mail (recomendado `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY`, `EMAIL_FROM`); `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `APP_URL` para o login com Google; opcionalmente `SHEETS_WEBHOOK_URL`/`SHEETS_WEBHOOK_SECRET`.
4. Faça o deploy e confira `GET /api/health`: `database.engine: "mysql"`, `database.connected: true`, `database.ephemeral: false`, provedor de IA ativo, `email.configured: true` e `oauth.providers.google.configured: true`.
5. Teste o cadastro com um e-mail real (confira também o spam), o login com Google, logout e login novamente.

**Muito importante — persistência de contas no Render Free:**
- O disco do Render Free é **efêmero**: o SQLite em `/tmp/enem_tutor.db` **é apagado** em redeploys, reinícios e spin-down por inatividade. Por isso uma conta criada pode “desaparecer” e o login passa a responder **“Usuário ou senha inválidos”**, como se o usuário nunca tivesse existido. O `/api/health` marca `database.ephemeral: true` e o servidor registra um aviso no log quando isso acontece.
- Para contas persistirem em produção **sem cartão de crédito**, use o **TiDB Cloud Starter** (MySQL compatível, plano gratuito mantendo o *spending limit* em 0):
  1. No console do TiDB Cloud, crie uma instância **Starter → MySQL Compatible**, região mais próxima e *spending limit* = 0.
  2. Copie host, porta (`4000`), usuário e crie/defina a senha. Baixe o certificado se solicitado.
  3. Na sua máquina, crie `.env.tidb` (ignorado pelo Git) com `DB_HOST`, `DB_PORT=4000`, `DB_USER`, `DB_PASSWORD`, `DB_NAME=enem_tutor_ic` e `DB_SSL=true`.
  4. Rode `npm run db:setup` para criar o banco e importar `database/schema.sql`.
  5. No Render, configure `DB_ENGINE=mysql`, `DB_HOST`, `DB_PORT=4000`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` e `DB_SSL=true`; remova/ignore `SQLITE_PATH`.
  6. Faça o deploy e confira `GET /api/health`: `database.engine` deve ser `mysql`, `database.connected: true` e `database.ephemeral: false`.
- Outros MySQL gerenciados (Aiven, Clever Cloud) também funcionam com `DB_ENGINE=mysql`; o MySQL local da sua máquina não é acessível pelo Render.
- Alternativa paga: anexar um **disco persistente** no Render (`plan: starter` ou superior) e apontar `SQLITE_PATH` para o ponto de montagem do disco (ex.: `/var/data/enem_tutor.db`).
- Enquanto estiver em SQLite efêmero, reinícios podem invalidar/remover contas e sessões — isso não é falha do formulário de login.

**Limitações do plano gratuito do Render:**
- SMTP é bloqueado (use API de e-mail Resend/Brevo).
- O serviço hiberna após 15 minutos sem tráfego; a primeira requisição pode demorar cerca de 1 minuto, mas os dados permanecem no TiDB.
- Se o deploy ficar em **Timed out**, verifique se o serviço está usando `PORT` do ambiente e se o Health Check Path é `/api/health`.
- Para o login com Google, `APP_URL` deve ser a URL pública HTTPS do serviço (no Render, `RENDER_EXTERNAL_URL` é detectado automaticamente se `APP_URL` não for definido) e o callback `https://seu-servico.onrender.com/api/auth/oauth/google/callback` precisa estar cadastrado no Google Cloud.

---

## 11. Webhook gratuito do Google Sheets

1. Crie uma planilha no Google Sheets → **Extensões > Apps Script**.
2. Cole o conteúdo de `integrations/google-apps-script/Code.gs`.
3. Ajuste `WEBHOOK_SECRET` para o mesmo valor de `SHEETS_WEBHOOK_SECRET`.
4. **Implantar > Nova implantação > App da Web** (*Executar como: Eu*; *Quem tem acesso: Qualquer pessoa*).
5. Copie a URL para `SHEETS_WEBHOOK_URL`.
6. Ative “Registrar métricas no Google Sheets” nas configurações do estúdio (o botão “Testar webhook” valida a conexão).

Sem `SHEETS_WEBHOOK_URL`, o webhook é ignorado (`skipped`) e a avaliação continua normal. O texto integral da redação não é enviado ao Sheets.

---

## 12. API HTTP

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/api/health` | Saúde do serviço, banco, provedores de IA, webhook e status do e-mail |
| `POST` | `/api/auth/register` | Cria conta e envia código de verificação |
| `POST` | `/api/auth/verify-email` | Confirma código, verifica e-mail e cria sessão |
| `POST` | `/api/auth/resend-verification` | Reenvia código (cooldown de 60 s) |
| `POST` | `/api/auth/login` | Login por usuário ou e-mail |
| `POST` | `/api/auth/forgot-password` | Solicita código de recuperação |
| `POST` | `/api/auth/reset-password` | Redefine a senha com o código |
| `POST` | `/api/auth/logout` | Encerra a sessão e limpa o cookie `tutor_session` |
| `GET` | `/api/auth/me` | Usuário autenticado (requer sessão) |
| `GET` | `/api/auth/providers` | Provedores OAuth configurados (sem segredos; o Google é o botão social exibido na interface) |
| `GET` | `/api/auth/oauth/:provider` | Inicia o login social (`google`; suporte opcional a `github`/`apple` no backend) redirecionando ao provedor |
| `GET`/`POST` | `/api/auth/oauth/:provider/callback` | Callback OAuth: valida `state`, troca código, vincula/cria conta e define a sessão |
| `GET` | `/api/knowledge/temas` | Temas (banco ou fallback da base local) |
| `GET` | `/api/knowledge/matriz` | Matriz de competências INEP |
| `GET` | `/api/knowledge/conectivos` | Conectivos de coesão |
| `GET` | `/api/knowledge/repertorios` | Repertórios temáticos |
| `GET` | `/api/knowledge/exemplos` | Redações nota 1000 comentadas |
| `GET` | `/api/tutor/providers` | Provedores de IA configurados |
| `POST` | `/api/tutor/analyze` | Análise socrática. Corpo: `mode` (`verify`, `chat`, `aula`, `live`), `essayText`, `theme`, `etapa`, `level`, `nivelAjuda`, `question`, `provider`, `model`, `motivators` etc. |
| `POST` | `/api/tutor/coach` | Coach ao vivo: recebe `essayText`, `tema`, `etapa`, `nivelAluno`, `nivelAjuda`, `currentLine`, `selection`, `diagnostics`, `localCoach` e retorna `coach` socrático curto (pergunta, pista, microtarefa) sem calcular nota |
| `GET` | `/api/metrics/dashboard` | Resumo, médias, erros recorrentes e recentes (**requer sessão**) |
| `POST` | `/api/metrics/test-webhook` | Dispara evento de teste ao Sheets (**requer sessão**) |

Rate limits: `/api` global (120/min), `/api/tutor` (20/min), `/api/auth` (30/15 min) + limites específicos por rota de autenticação.

---

## 13. Atalhos de teclado

| Atalho | Ação |
| --- | --- |
| `Ctrl+Enter` | Verificar redação com o tutor |
| `Ctrl+Shift+P` | Abrir paleta de comandos |
| `Ctrl+P` | Abrir arquivo rapidamente (quick open) |
| `Ctrl+B` | Alternar explorador |
| `Ctrl+Shift+E` | Abrir explorador de redações |
| `Ctrl+Shift+F` | Pesquisar em todas as redações |
| `Ctrl+Shift+O` | Abrir estrutura/outline da redação |
| `Ctrl+Shift+I` | Alternar painel do tutor/chat |
| `Ctrl+J` | Recolher/expandir painel inferior (Problemas/Nota) |
| `Ctrl+N` | Nova redação |
| `Ctrl+,` | Abrir configurações |
| `Ctrl+S` | Criar ponto de restauração no histórico (e salvar estado local) |
| `Ctrl+F` / `Ctrl+H` | Localizar / localizar e substituir no editor (no Monaco usa a busca nativa) |
| `Ctrl+\` | Alternar visualização dividida (comparação de versões) |
| `Ctrl+K Z` | Alternar modo foco (zen) |
| `Esc` | Fechar menus/modais/busca ou sair do modo foco |
| Setas nas alças de redimensionar | Ajustar largura; `Shift` = passo maior; duplo clique restaura |

---

## 14. Testes

```bash
npm test
```

Suíte atual: **75 testes** em `tests/` usando `node:test`, cobrindo:

- estrutura da redação, tutor local, diff de versões, histórico/restauração, console adaptado e prompt/parser/rota do coach ao vivo;
- parser de resposta da IA (JSON duplo, blocos markdown, notas e alertas);
- validação de evidências/citações e consistência nota ↔ apontamentos;
- scoring determinístico, regras de nota zero, coesão C4, fuga ao tema, etapas parciais e C5;
- modos não-verify sem nota, níveis de ajuda, isolamento do texto do aluno e injeção de prompt;
- autenticação: cadastro → verificação → login (usuário/e-mail) → recuperação → logout (cookie limpo) → novo login → métricas protegidas;
- login com Google: status dos provedores, `state` assinado e vínculo por e-mail verificado (além do suporte opcional a GitHub/Apple no backend, incluindo validação do `id_token` RS256 da Apple e rejeição de e-mail não verificado);
- seguro de tentativas (lockout, cooldown), envio de e-mail com Resend/Brevo (fetch simulado) e rollback em falha;
- provedores de IA, base de conhecimento, SQLite (schema, avaliação, dashboard), API e webhook.

Documentação complementar: `docs/RELATORIO_PIBIC_JR.md` (relatório de acompanhamento do PIBIC Jr), `docs/DIARIO_DE_BORDO.md` (registro cronológico de decisões e entregas), `docs/REVISAO_TECNICA.md` e `plano_melhorias_tutor_socratico_enem.md`.
