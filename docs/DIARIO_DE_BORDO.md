# Diário de bordo — Tutor Socrático ENEM / IDE de Redação (PIBIC Jr)

> Registro cronológico de decisões, entregas e pendências do projeto.
> Este arquivo funciona como "caderno de laboratório": cada entrada aponta para a
> evidência (commits, arquivos, testes) e separa o que foi feito do que ficou
> apenas planejado.

- **Projeto:** Tutor Socrático ENEM — Estúdio/IDE de Redação ENEM
- **Repositório:** `PIBIC-JR-beta-02`
- **Período deste diário:** 09/12/2026 a 20/12/2026
- **Pesquisador(a):** [preencher nome]
- **Orientador(a):** [preencher nome]
- **Instituição / edital:** [preencher]
- **Fase do projeto:** desenvolvimento de protótipo funcional (beta) e consolidação de documentação

---

## 2026-12-09 — Início do projeto: MVP "Tutor Socrático — Redação ENEM Nota 1000"

**Commit:** `830f699` — *tutor socratico redacao enem nota 1000*

### O que foi feito
- Criada a estrutura inicial em **Node.js + Express**, com frontend estático em `public/` e backend em `src/`.
- Definida a base de conhecimento em `knowledge-base/`:
  - matriz de competências INEP (`matriz-inep.json`) com C1–C5, níveis, causas de nota zero e regra de direitos humanos;
  - conectivos de coesão (`conectivos-coesao.json`);
  - repertórios temáticos (`repertorios-tematicos.json`);
  - redações nota 1000 comentadas (`redacoes-nota-1000.json`);
  - guia de system prompt socrático (`system-prompt-socratico.md`).
- Implementada integração **multi-provedor** de IA: Groq, OpenAI, Gemini e IA local compatível com OpenAI (Ollama/LM Studio), com chaves somente no servidor.
- Criado o primeiro pipeline de avaliação: o modelo devolvia JSON com `feedback_aluno` + `metricas_sistema`, incluindo notas por competência e `erros_categorizados`.
- Criada a interface inicial de página única: editor da redação (`textarea`), seleção de tema/etapa/provedor, painel de feedback socrático, "Placar INEP Estimado", matriz C1–C5, repertórios/conectivos, redações nota 1000 e painel de métricas.
- Integração opcional com **Google Sheets via Google Apps Script** para tabulação de métricas (substituindo o Make, que tinha limite gratuito de operações).
- Criado `database/schema.sql` para MySQL e suporte a **SQLite nativo do Node.js** como padrão local.
- Primeiros testes com `node:test` (`ai-parser`, `api`, `knowledge`, `provider-factory`, `sqlite-repository`).
- Configurado `render.yaml` para deploy no Render.

### Decisão / motivação
- Começar por um MVP funcional de baixo custo, sem cartão de crédito, usando provedores gratuitos e banco local.
- A proposta inicial já era **socrática**: o prompt pedia perguntas e proibia escrever a redação pelo aluno.

### Problemas percebidos já nesta fase
- A nota ainda era produzida diretamente pelo modelo, o que abria espaço para notas incoerentes e críticas sem trecho real da redação.
- A interface era uma página única de correção/painel, com pouca sensação de ambiente de escrita.
- Não havia autenticação real nem persistência de contas.

### Evidências
- `git show 830f699 --stat` (39 arquivos, 4.767 linhas adicionadas).
- `knowledge-base/*`, `src/ai/*`, `public/index.html`, `public/app.js` dessa versão.

---

## 2026-12-10 — Ajustes no webhook do Google Sheets

**Commit:** `e782c25` — *Modificações em algumas coisas que faltavam.*

### O que foi feito
- Corrigida a leitura do webhook do Apps Script: o script responde HTTP 200 mesmo quando retorna `{ ok: false, error: ... }`; agora o backend interpreta o corpo e marca falha corretamente.
- Aumentado o timeout do disparo para o Sheets (12 s).
- Criado o endpoint `POST /api/metrics/test-webhook` para testar a integração a partir do painel.
- Adicionado `tests/webhook.test.js`.

### Decisão / motivação
- Métricas são importantes para a pesquisa, mas não podem parecer "enviadas" quando o script as rejeitou silenciosamente.

---

## 2026-12-18 (manhã) — Virada de produto: "Estúdio de Redação" + pipeline determinístico

**Commits:** `355a468` (*atualização no projeto no geral. mudanças para um studio de redação*), `1bab9ef` (*Atualização para um studio de Redação.*)

### Contexto / mudança de ideia
Foi registrado o documento `plano_melhorias_tutor_socratico_enem.md` (críticas técnicas e backlog, incluindo uma auditoria externa e uma análise própria). A conclusão foi que o produto **não deveria ser apenas um corretor automático com IA**. A prioridade passou a ser:

1. confiabilidade da avaliação (P0);
2. experiência real de escrita (estúdio);
3. privacidade e segurança;
4. pedagogia socrática.

### O que foi feito
**Backend / confiabilidade**
- Criado o pipeline determinístico de avaliação:
  - `evidence-validator.js`: valida se cada citação/apontamento existe literalmente na redação (tolerando acentos, caixa e pontuação); descarta o que não tem evidência.
  - `zero-rules.js`: regras eliminatórias decididas pelo código (texto vazio ou ≤ 7 linhas, fuga total ao tema, cópia dos motivadores, proposta que viola direitos humanos).
  - `scoring.js`: converte níveis 0–5 em pontos oficiais por competência (0–200) e aplica travas de coerência (ex.: C5 incompleta, C4 sem operador interparágrafo, C1 com erro grave).
  - `text-utils.js`: contagem de palavras/linhas, coesão C4, cobertura de tema, detecção de cópia e de repertório de bolso.
  - `evaluation-pipeline.js`: pós-processamento central, coerência nota ↔ apontamentos, etapa parcial (`n/a` para competências não avaliáveis), auditoria e faixa de confiança.
- Prompt versionado (`2026-12-18.1`) e matriz `ENEM-2024+`.
- A IA passou a **classificar** competências e citar trechos; o **código** valida, aplica regras de zero e calcula a nota.
- Texto do aluno isolado em `<redacao_aluno>`; detecção de tentativas de injeção de prompt ("ignore as regras", "atribua 1000" etc.).
- Apenas o modo `verify` calcula nota; `chat`, `aula` e `live` não geram nota/apontamentos sintéticos.
- Criada autenticação real no backend: hash **scrypt + salt**, sessão em cookie `HttpOnly` assinado (HMAC), rotas de cadastro, verificação de e-mail, login, recuperação de senha, logout e `/api/auth/me`. Nesta versão o envio de e-mail ainda dependia de evolução posterior.
- Testes adicionados: `tests/evaluation.test.js` (20 casos), `tests/auth.test.js`, `tests/tutor-pipeline.test.js` etc.

**Frontend / estúdio**
- Frontend quebrado em módulos ES sem bundler: `api.js`, `app.js`, `dom.js`, `editor.js`, `icons.js`, `lint.js`, `store.js`.
- Workbench inspirado no VS Code: activity bar, explorador de redações, abas, editor com números de linha, minimapa em canvas, painel inferior (Problemas/Métricas/Saída), barra de status, paleta de comandos, configurações e perfil.
- Editor próprio em `textarea` + backdrop sincronizado.
- Linter local determinístico em tempo real (`lint.js`): parágrafos, conectivos, repetições, informalidade, primeira pessoa, períodos longos, repertório de bolso, texto curto/longo e suspeita de injeção.
- Layout redimensionável com persistência de larguras; painéis funcionam como gavetas em telas pequenas.
- Temas ENEM 2023/2024/2025, tema inédito e tema personalizado; etapas completa/introdução/desenvolvimento/conclusão; níveis de aluno e níveis de ajuda 1–4.
- Estado local (redações, rascunhos, configurações, larguras) em `localStorage`.
- Guia de revisão técnica em `docs/REVISAO_TECNICA.md`.

### Decisão / motivação
- "Nota bonita" não é confiável: a IA não pode inventar evidência nem decidir sozinha a pontuação.
- O aluno precisa de um ambiente de escrita, não apenas de um formulário de correção.
- O linter local dá feedback instantâneo sem gastar cota de IA.

### Pendências percebidas
- E-mail de verificação/recuperação ainda não chegava de verdade em produção.
- Em produção no Render Free, SQLite em disco efêmero apagava contas.
- Faltava login social e identidade real do aluno.

---

## 2026-12-18 (tarde) — Estabilidade do deploy e segurança de login/e-mail

**Commits:** `ecfeccb` (*Ajuste em alguns bugs*), `80b94be` (*Correção de Bugs no sistema de login.*)

### O que foi feito
- Servidor passou a escutar explicitamente em `0.0.0.0` (evita health check falhar em IPv6/container no Render).
- Tratamento de erro de inicialização do servidor HTTP.
- `GET /api/health` nunca pendura: se a checagem do banco lançar exceção, responde com `connected: false` e a mensagem de erro.
- Criado `src/services/email.service.js` com provedores **Resend, Brevo e SMTP** (detecção automática / `EMAIL_PROVIDER`), templates de verificação e recuperação.
- Criado `src/auth/login-guard.js`:
  - bloqueio por conta após 5 senhas erradas (15 min);
  - tempo de resposta equalizado para usuário inexistente;
  - limite de 5 tentativas e cooldown de 60 s para códigos.
- Em produção, falha de envio de e-mail no cadastro **desfaz a conta** (não cria conta órfã que nunca poderia ser verificada).
- `tests/email-security.test.js` (9 casos) e mais casos em `tests/auth.test.js`.
- Documentado no README que o Render Free bloqueia SMTP (recomendado usar APIs HTTPS Resend/Brevo).

### Decisão / motivação
- Evitar conta "fantasma", vazamento de existência de usuários, força bruta e falhas de deploy por health check.
- Manter tudo em planos gratuitos sem cartão.

---

## 2026-12-20 (00:05) — Login social, persistência no TiDB Cloud Starter e documentação de deploy

**Commit:** `1270761` — *Atualizações na tela de login, e no banco de dados.*

### O que foi feito
- Implementado **OAuth 2.0 / OpenID Connect** no próprio servidor (`src/auth/oauth.js`, `src/routes/oauth.routes.js`), sem SDK externo:
  - Google (provedor usado na interface);
  - suporte opcional a GitHub e Apple no backend para uso futuro.
- `state` assinado por HMAC; vínculo de contas por `(provider, provider_user_id)` e por e-mail **verificado** do provedor; recusa de e-mail não verificado; contas criadas só por login social recebem senha local inutilizável.
- Adicionado botão "Entrar com Google" na tela de login (nesta etapa a tela ainda tinha também login por usuário/e-mail).
- Criado `tests/oauth.test.js` (8 casos, incluindo validação do `id_token` RS256 da Apple e rejeição de e-mail não verificado).
- Migração de persistência para produção:
  - `scripts/setup-tidb.js` (`npm run db:setup`) cria o banco e importa `database/schema.sql` no TiDB Cloud.
  - `render.yaml` configurado para Render Free + **TiDB Cloud Starter** (MySQL compatível, porta 4000, SSL), mantendo SQLite como padrão local.
  - Tabela `oauth_accounts` adicionada ao schema.
  - `/api/health` passou a distinguir banco persistente x efêmero (`database.ephemeral`).
- README ampliado com deploy, e-mail, Google OAuth, limitações do Render Free e privacidade.
- Criados `.env.example` atualizado e documentação de segredos (`.env` e `.env.tidb` ignorados pelo Git).

### Decisão / motivação
- O SQLite em `/tmp` do Render Free é apagado em redeploys/spin-down; contas "desapareciam".
- TiDB Cloud Starter resolve persistência sem cartão de crédito (spending limit 0).
- Login social reduz atrito e senhas fracas mantidas pelo aluno.

### O que ainda estava pendente
- A tela de login ainda não era exclusivamente Google (formulários tradicionais ainda apareciam).

---

## 2026-12-20 (15:31) — Virada de estúdio para IDE de redação + tutor ao vivo

**Commit:** `9747153` — *Atualização para uma IDE de redação.*

### Contexto / mudança de ideia
O usuário pediu que o estúdio se tornasse uma **IDE de desenvolvimento de redação** no estilo VS Code: não só corretor/nota, mas ambiente completo de escrita, com tutor socrático ao vivo que acompanha e aponta erros como diagnósticos de código, **sem nunca escrever pelo aluno**. Também foi decidido que o tutor atual era "meio burro" e precisava ensinar de verdade durante a escrita.

### Decisões tomadas
- **Editor:** Monaco Editor (o motor do VS Code) no desktop via CDN; editor leve próprio no celular/fallback. Configuração `Motor do editor` (`auto` / `monaco` / `light`).
- **Tutor híbrido:** linter local determinístico instantâneo (sem custo de IA) + IA socrática em pausas de digitação e erros graves, via novo endpoint `POST /api/tutor/coach`, sempre com pergunta/pista/microtarefa e proibição de reescrever.
- **Login Google-only na interface:** removidos os formulários de usuário/e-mail da tela; backend mantém fluxos opcionais. Consentimento/privacidade visíveis.
- **Implementação em fases, sem parar a cada detalhe:** entregar todos os recursos de IDE em blocos (diagnósticos/outline/busca, versões, split/zen, console, extensões).

### O que foi feito
**Novos módulos frontend**
- `public/js/monaco.js` (811 linhas): carregamento do Monaco 0.52.2 via CDN, linguagem `redacao` (conectivos, repertórios, citações, números), diagnósticos, hover, code actions, folding, outline, autocomplete de conectivos e repertórios. Também cria editor de diff do Monaco. Desativado para `pointer: coarse` ou largura < 900 px. CSP ajustada em `src/app.js` para jsDelivr, `unsafe-eval` e workers.
- `public/js/structure.js` (234 linhas): detecta parágrafos e papéis (introdução, desenvolvimento 1, desenvolvimento 2, conclusão), tese, repertório, lacunas e checklist ENEM; gera diagnósticos estruturais C1–C5.
- `public/js/coach.js` (520 linhas): tutor local determinístico com base de diagnósticos, pergunta socrática, pista, microtarefa, foco por competência e níveis de ajuda; `coachToText`, `pickFocusProblem`.
- `public/js/diff.js` (122 linhas): diff de linhas por LCS, estatísticas e diff unificado.
- `public/js/terminal.js` (291 linhas): comandos puros do console adaptado (`ajuda`, `tema`, `estrutura`, `diagnostico`, `competencia C5`, `conectivos`, `repertorio`, `meta`, `tutor <pergunta>`, `versoes`, `extensoes`, `salvar`, `verificar`, `buscar <termo>`, `split`, `zen`, `limpar`, `sobre`).
- `public/js/editor.js` expandido: API completa (seleção, linha atual, inserção, problemas, fonte, minimapa, wordWrap, undo/redo, find/replace), fábrica `createEssayEditor` com fallback.
- `public/js/store.js`: versões de redação (`snapshotEssay`, `restoreEssayVersion`, `findVersion`, `ensureVersions`), novas configurações e contadores.

**Tutor ao vivo e recursos de IDE**
- Tutor local ao vivo no painel direito + ghost hint + ações rápidas (entender erro, pedir pista, revisar parágrafo, testar tese) + nudge proativo.
- Coach com IA após pausas/erros graves via `POST /api/tutor/coach`; prompt e parser próprios (`buildCoachSystemPrompt`, `buildCoachUserMessages`, `parseCoachResponse`), com sanitização, limites e fallback para o coach local.
- Histórico de versões (source control da redação): `Ctrl+S` cria ponto de restauração; lista mostra data, diff e permite restaurar guardando o texto anterior.
- Split view (`Ctrl+\`) com comparação lado a lado (diff do Monaco ou diff unificado) e escolha da versão base.
- Modo zen/foco (`Ctrl+K Z`) que esconde barras e painéis.
- Console adaptado no painel inferior, com histórico de comandos (↑/↓).
- Activity bar com: Explorador, Pesquisa global em todas as redações (`Ctrl+Shift+F`), Estrutura/outline (`Ctrl+Shift+O`), Histórico de versões, Extensões/pacotes de repertório, Temas, Estatísticas, Perfil e Configurações.
- Breadcrumbs com tema/etapa/parágrafo/linha, contagem de palavras/linhas, quick open (`Ctrl+P`), paleta (`Ctrl+Shift+P`), find/replace (`Ctrl+F`/`Ctrl+H`), painel inferior (Problemas/Console/Métricas/Saída).
- Extensões/pacotes de repertório: instalação por eixo habilita fontes no autocomplete do Monaco e no console/tutor.
- Atalhos globais protegidos para não sequestrar digitação em campos de formulário.
- CSS novo (≈1.100 linhas) com estilos de shell da IDE, login Google, split/diff, tutor ao vivo, nudge, console, extensões e responsividade; corrigidos blocos CSS antigos que ocultavam `.chat-context`, `.help-row` e `.chat-suggestions`.

**Tela de login**
- Removidos os formulários de usuário/senha/cadastro antigos da interface; tela mostra somente **Entrar com Google**, consentimento, aviso de privacidade e validação de sessão via `/api/auth/me`.
- `initWelcome()` limpo para não referenciar elementos removidos.

**Testes e documentação**
- Criado `tests/ide.test.js` (8 casos) cobrindo estrutura ENEM, coach local, diff, console, histórico/restauração de versões, prompt/parser do coach e rota `/api/tutor/coach` (validação 400/413 e resposta com provedor simulado).
- **Suíte total: 75/75 testes passando** (`npm test`).
- `node --check` em todos os arquivos JS.
- Smoke test local: `/`, assets, `/api/health`, CSP, validações do coach, rota 404.
- README e `docs/REVISAO_TECNICA.md` atualizados com a IDE, atalhos, endpoints, testes e limitações.

### Decisão / motivação
- O pedido do projeto evoluiu de "corretor/tutor" para "IDE de redação". O tutor passa a agir como um professor ao lado do aluno, com diagnósticos no texto e intervenções curtas.
- Monaco traz autocomplete, code actions e diff prontos; o editor leve garante que o celular continue funcionando.
- IA a cada tecla seria caro/lento (limite de ~8.000 TPM no Groq Free); por isso o híbrido local + IA em pausas.

### O que ficou fora / pendente
- Validação com credenciais reais de Google OAuth e IA em produção.
- Testes em navegador real (desktop/mobile), acessibilidade e usabilidade com alunos.
- Golden set, avaliação humana cega, grupo controle, métricas de pesquisa padronizadas (itens do plano de melhorias ainda não executados).
- Revisão pedagógica e de licenças/fontes da base de conhecimento.
- Documentação de acompanhamento do PIBIC Jr (este diário e o relatório).

---

## 2026-12-20 (fim do dia) — Consolidação das anotações do projeto

### O que foi feito
- Criado `docs/RELATORIO_PIBIC_JR.md` consolidando origem, evolução, decisões, estado atual, verificação, limitações e próximos passos.
- Criado este `docs/DIARIO_DE_BORDO.md` com o registro cronológico.
- README atualizado para apontar para os novos documentos.

### Por que registrar
- Projeto de iniciação científica exige registro contínuo para o relatório final e a apresentação.
- O histórico do Git mostra *o que* mudou, mas não *por que* mudou; este diário preserva as justificativas e as ideias descartadas.

### Pendências para as próximas entradas (modelo)
Preencher a cada nova etapa:

```
## AAAA-MM-DD — Título curto
**Commits / arquivos:**
### O que foi feito
### Decisão / motivação
### Evidências (testes, prints, medições)
### Problemas encontrados
### Próximos passos
```

---

## 2026-12-26 — Reabertura do cadastro com usuário, e-mail e senha + código de verificação

### Contexto / mudança de ideia
A restrição de acesso **somente com Google** foi reavaliada: parte dos estudantes pode não ter conta Google ou não querer vinculá-la à escola. O usuário pediu que fosse possível **criar uma conta com e-mail, nome de usuário e senha**, com **código para verificar se o e-mail existe**.

### O que foi feito
- `public/index.html`: tela de acesso com abas **Entrar** e **Criar conta**; campos de usuário, e-mail, nome/apelido, nível e senha; botão de envio; link **Esqueci minha senha**; caixa de verificação por código de 6 dígitos (com reenvio e botão "Usar outra conta"); caixa de recuperação de senha; botão **Entrar com Google** mantido.
- `public/js/app.js`: `initWelcome()` reescrito para:
  - alternar entre login e cadastro;
  - validar usuário (`3+` caracteres), e-mail e força da senha no cliente com as mesmas regras do servidor;
  - cadastrar via `POST /api/auth/register` e abrir a tela de código;
  - confirmar o e-mail via `POST /api/auth/verify-email` (cria sessão e entra no estúdio);
  - reenviar código via `POST /api/auth/resend-verification` com cooldown de 60 s;
  - conduzir para a verificação quando o login retorna `EMAIL_NOT_VERIFIED`;
  - recuperar senha via `POST /api/auth/forgot-password` e `POST /api/auth/reset-password`;
  - manter o login com Google, consentimento e restauração de sessão via `/api/auth/me`.
- `public/styles.css`: estilos das abas, caixas de etapa, linha de botões, mensagens informativas e formulário de cadastro/recuperação.
- Backend: **não foi necessário alterar** — as rotas e regras já existiam e já eram cobertas por testes (`tests/auth.test.js`, `tests/email-security.test.js`).
- Documentação atualizada (`README.md`, `docs/REVISAO_TECNICA.md`, `docs/RELATORIO_PIBIC_JR.md`) para refletir a nova decisão.

### Evidências
- `node --check public/js/app.js`: OK.
- Verificação estática do HTML: nenhum ID duplicado, todos os ícones usados existem e todos os novos IDs referenciados no JS existem.
- `npm test`: **75 testes aprovados, 0 falhas** (os testes de cadastro, verificação, login e recuperação continuam passando).
- Smoke test local: `/` contém os campos de cadastro/verificação e o botão Google.

### Observações / pendências
- Em produção, o código de verificação só é enviado de verdade se `RESEND_API_KEY`, `BREVO_API_KEY` ou SMTP estiverem configurados; sem provedor, o cadastro retorna `EMAIL_NOT_CONFIGURED` (comportamento intencional para não criar conta órfã).
- Em desenvolvimento sem provedor de e-mail, o código aparece na tela (`devCode`) para permitir testes.
- Contas criadas apenas com Google continuam podendo usar "Esqueci minha senha" com o mesmo e-mail para definir uma senha local, se desejarem.
- Alterações ainda não commitadas (o commit será feito pelo pesquisador).

---

## 2026-12-27 — Reorganização da interface: cada informação em um único lugar

### Contexto
A IDE de redação acumulava elementos de versões anteriores (activity bar sem função, tema no centro, faixa de tutor acima do editor, abas de console/saída e informações duplicadas). O usuário pediu uma interface mais próxima do VS Code, com tudo visível em 1366×768, painéis redimensionáveis e cada informação em um único lugar, sem perder funcionalidades.

### O que foi feito
- **Sidebar esquerda:** apenas “Redações” e “Tema” (lista rolável internamente; tema personalizado sempre visível). Activity bar removida.
- **Centro:** cabeçalho de uma linha com abas, etapa e **Verificar com tutor**; removida a faixa “TUTOR” e o cartão duplicado acima do editor.
- **Painel direito:** apenas conversa com tutor, composer fixo, seletor compacto **Ajuda 1–4** e menu de ações/sugestões; cartão “Tutor ao vivo” unificado dentro da conversa.
- **Painel inferior:** abas **Problemas** e **Nota** (5 competências), recolhível e redimensionável, começando recolhido. Console continua acessível como modal pelo menu Ver, paleta e comandos; Saída saiu da interface mantendo o log interno.
- **Barra de status:** palavras, linhas, nota e estado do tutor apenas; provedor/modelo/latência continuam no histórico, mas não são exibidos.
- **Modais:** busca global, estrutura, histórico, extensões, estatísticas, configurações, perfil e console passaram a abrir em modais pela paleta, menus e atalhos (`#viewDock` guarda as seções).
- **Diagnósticos precisos:** `markerRangeFor` e o editor leve sublinham apenas o `trecho` localizável; sem fallback para a linha/parágrafo inteiro. No editor leve, trechos sobrepostos preservam a severidade mais forte e o restante do intervalo. Monaco busca o trecho no texto completo (suporta quebra de linha). `lint.js` ganhou `leadingConnectiveText`; `app.js` limpa citações truncadas de IA; `icons.js` ganhou o ícone `more`.
- **Responsividade:** menu de comandos no topo em telas ≤ 980 px; painéis viram gavetas; sem overflow de texto em 1366×768.

### Evidências
- `npm test`: **75/75 testes passando**.
- `node --check` nos JS alterados e verificação estática de IDs e ícones: OK.
- Verificação visual em iframe 1366×768: criação/edição de redação, painel Problemas/Nota, modais de busca e console, menu do tutor, paleta, redimensionamento de painéis e sublinhado preciso no editor leve e no Monaco.
- Arquivo temporário `public/__preview.html` removido e servidor/proxy de teste encerrados.

### Observações
- Alterações do assistente permanecem não commitadas; o commit é feito pelo pesquisador.
- A validação com credenciais reais de Google/IA/e-mail continua dependendo da configuração dos segredos no ambiente.

---

## Itens a preencher pelo(a) pesquisador(a)
- [ ] Nome completo, curso/série e instituição.
- [ ] Nome do(a) orientador(a) e linha de pesquisa.
- [ ] Edital/processo e período oficial de vigência da bolsa.
- [ ] Perguntas de pesquisa e metodologia de avaliação com participantes (quantos alunos, escola, TCLE).
- [ ] Datas de apresentações/entregas parciais exigidas pelo programa.
- [ ] Referências bibliográficas formais (INEP, Cartilha do Participante, artigos sobre feedback socrático e escrita).
- [ ] Registro de reuniões com orientação e decisões tomadas em conjunto.
