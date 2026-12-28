# Relatório de Acompanhamento — Tutor Socrático ENEM (IDE de Redação) — PIBIC Jr

> **Documento de trabalho para o relatório final e a apresentação do PIBIC Jr.**
> Consolidado a partir do histórico Git, do README, da revisão técnica, do plano de
> melhorias e dos registros de desenvolvimento das sessões. As anotações
> cronológicas detalhadas estão em [`DIARIO_DE_BORDO.md`](./DIARIO_DE_BORDO.md).

| Campo | Preencher |
| --- | --- |
| Título do projeto | Tutor Socrático ENEM — Estúdio/IDE de Redação ENEM |
| Área | Iniciação Científica Júnior (PIBIC Jr) — Educação, Linguagem e Tecnologia |
| Pesquisador(a) | [preencher] |
| Orientador(a) | [preencher] |
| Instituição / edital | [preencher] |
| Período coberto por este relatório | 09/12/2026 a 20/12/2026 |
| Status | Protótipo funcional (beta), em desenvolvimento |
| Repositório | `PIBIC-JR-beta-02` |

---

## Sumário

1. [Resumo executivo](#1-resumo-executivo)
2. [Contexto e problema](#2-contexto-e-problema)
3. [Objetivo e justificativa](#3-objetivo-e-justificativa)
4. [Metodologia de desenvolvimento](#4-metodologia-de-desenvolvimento)
5. [Linha do tempo](#5-linha-do-tempo)
6. [Evolução detalhada do projeto](#6-evolução-detalhada-do-projeto)
7. [Mudanças de ideia e decisões de projeto](#7-mudanças-de-ideia-e-decisões-de-projeto)
8. [Ideias novas surgidas no caminho](#8-ideias-novas-surgidas-no-caminho)
9. [Estado atual da solução](#9-estado-atual-da-solução)
10. [Verificação e resultados parciais](#10-verificação-e-resultados-parciais)
11. [Limitações, riscos e questões éticas](#11-limitações-riscos-e-questões-éticas)
12. [Próximos passos](#12-próximos-passos)
13. [Roteiro sugerido para a apresentação](#13-roteiro-sugerido-para-a-apresentação)
14. [Anexos](#14-anexos)

---

## 1. Resumo executivo

O projeto começou, em 09/12/2026, como um **corretor/tutor socrático de redação ENEM** em Node.js + Express, com múltiplos provedores gratuitos de IA e uma única página que exibia feedback, "Placar INEP" e biblioteca de repertórios. Ao longo de cerca de duas semanas, passou por três mudanças importantes de concepção:

1. **De corretor para estúdio de escrita:** a prioridade deixou de ser "dar uma nota" e passou a ser orientar o aluno durante a produção do texto. Junto com isso, a avaliação deixou de confiar na nota gerada pela IA e passou a usar um **pipeline determinístico** que valida citações, aplica regras de nota zero e calcula C1–C5 no código.
2. **De estúdio para IDE de redação:** o ambiente ganhou linguagem de editor de código, com **Monaco Editor** no desktop (e editor leve no celular), linter local em tempo real, diagnósticos C1–C5 ancorados no texto, outline ENEM, busca global, histórico de versões com diff, split view, modo foco, console de comandos e pacotes de repertório.
3. **De correção sob demanda para tutor ao vivo:** foi criado um tutor híbrido — a camada local determinística responde instantaneamente com perguntas, pistas e microtarefas; uma camada de IA (via `POST /api/tutor/coach`) complementa após pausas na digitação e em erros graves. Em nenhum momento o tutor escreve a redação pelo aluno.

Na infraestrutura, o projeto saiu de um SQLite efêmero no Render Free (que apagava contas) para **SQLite local + TiDB Cloud Starter em produção**, sem cartão de crédito. A autenticação passou por um formulário local, depois por uma fase restrita ao login com Google e, em 26/12/2026, foi ampliada: o aluno pode **criar conta com nome de usuário, e-mail e senha**, confirmando o e-mail com **código de 6 dígitos**, ou entrar com Google. O backend mantém os fluxos tradicionais e o suporte opcional a GitHub/Apple. A suíte de testes automatizados passou de 5 arquivos de teste no MVP inicial para **75 casos em 12 arquivos**, todos passando na última verificação.

O resultado é um protótipo funcional e documentado, cuja principal contribuição pedagógica é demonstrar uma alternativa ao "corretor que entrega a resposta": uma IDE em que o aluno escreve e recebe diagnósticos e perguntas socráticas, enquanto o código — não o modelo de IA — garante consistência e evidência das avaliações.

---

## 2. Contexto e problema

A redação é uma das partes mais decisivas do ENEM e uma das que geram mais insegurança no estudante. Ferramentas baseadas em IA generativa são atrativas para corrigir redações em escala, mas trazem riscos conhecidos:

- **Alucinação:** comentar um erro que não existe no texto ou elogiar algo que o aluno não escreveu.
- **Nota arbitrária:** o mesmo texto receber pontuações diferentes, ou o texto dizer "falta detalhamento" e a nota de C5 vir completa.
- **Substituição do aluno:** a IA reescreve o parágrafo e o estudante apenas copia, sem aprender.
- **Nota como produto:** o aluno busca "nota 1000" e não desenvolve as habilidades que a competência exige.

Somado a isso, o próprio desenvolvimento do projeto levantou problemas de engenharia: custo de APIs, limites de cota gratuita (Groq ~8.000 TPM), instabilidade do plano gratuito do Render (disco efêmero), necessidade de privacidade de dados de estudantes e - por ser um PIBIC Jr - a necessidade de registrar o processo de pesquisa, não só o código.

A pergunta que orientou o redesenho foi: **como construir um ambiente que ensine o aluno a escrever melhor, em tempo real, sem escrever por ele e com avaliações rastreáveis e consistentes?**

---

## 3. Objetivo e justificativa

### Objetivo geral
Desenvolver uma plataforma web de apoio à escrita da redação do ENEM que funcione como uma **IDE de desenvolvimento de redação**, com um **tutor socrático ao vivo** que acompanha o aluno durante a escrita, aponta problemas como diagnósticos de código e estimula a revisão por meio de perguntas, pistas e microtarefas — sem jamais produzir o texto pelo estudante.

### Objetivos específicos (estado atual)
- **Confiabilidade da avaliação:** separar a classificação feita pela IA do cálculo determinístico da nota, validando evidências textuais e regras eliminatórias.
- **Experiência de escrita:** oferecer editor moderno (Monaco no desktop, leve no celular), diagnósticos em tempo real, estrutura ENEM, busca, versões e modo foco.
- **Tutoria socrática:** transformar cada diagnóstico em pergunta/pista/microtarefa em camadas local (instantânea) e IA (em pausas/erros graves), respeitando nível do aluno e nível de ajuda.
- **Segurança e privacidade:** autenticação real com Google, sessões assinadas, proteção contra força bruta, isolamento do texto do aluno no prompt e envio opcional de apenas métricas (nunca o texto integral) ao Google Sheets.
- **Sustentabilidade:** operar em planos gratuitos sem cartão de crédito (Render Free + TiDB Cloud Starter + provedores gratuitos de IA) e com banco local de fácil execução (SQLite).
- **Registro científico:** documentar decisões, mudanças de rumo e limitações para o relatório e a apresentação do PIBIC Jr.

### Justificativa
A proposta se diferencia de corretores automáticos comuns por colocar a **aprendizagem** e a **rastreabilidade** no centro, e por ser um projeto de iniciação científica: cada decisão técnica precisa ser explicável, testável e registrada. O baixo custo (zero cartão) também aproxima a solução da realidade de escolas públicas e estudantes.

---

## 4. Metodologia de desenvolvimento

O trabalho foi conduzido de forma iterativa e incremental:

- **Commits como marcos:** cada etapa relevante foi registrada em um commit descritivo; as mudanças feitas pelo assistente ficaram no repositório até o pesquisador revisar e commitar.
- **Documentação contínua:** README com setup, API, atalhos e limitações; `docs/REVISAO_TECNICA.md`; plano de melhorias (`plano_melhorias_tutor_socratico_enem.md`); e agora este relatório e o diário de bordo.
- **Testes automatizados:** `node:test` cobrindo desde parser de IA e pipeline de avaliação até autenticação, OAuth, e-mail, SQLite, webhook e a nova IDE.
- **Smoke tests manuais/HTTP:** servidor local em porta isolada para verificar rotas, assets, CSP e validações.
- **Restrições reais como requisito de projeto:** custo zero, cotas gratuitas, celular como dispositivo provável, Render Free, segurança de menores e provedores externos.
- **Sem segredos no repositório:** `.env` e `.env.tidb` são ignorados pelo Git; apenas `.env.example` e `render.yaml` (com `sync: false`) são versionados.
- **Mudanças de rumo explícitas:** em vez de esconder correções de rota, elas foram registradas (seção 7).

---

## 5. Linha do tempo

| Data | Commit | Marco | Impacto |
| --- | --- | --- | --- |
| 09/12/2026 | `830f699` | MVP "Tutor Socrático — Redação ENEM Nota 1000" | Estrutura full-stack, base de conhecimento, multi-IA, primeira UI, Sheets, SQLite/MySQL, primeiros testes |
| 10/12/2026 | `e782c25` | Ajustes do webhook Sheets | Detecta `{ ok:false }` em HTTP 200, teste de conexão, timeout, testes |
| 18/12/2026 | `355a468` | Registro do plano de melhorias e início da refatoração | Documento de backlog/críticas; retirada do frontend antigo |
| 18/12/2026 | `1bab9ef` | **Virada para Estúdio de Redação + pipeline determinístico** | Frontend modular (linter, editor, store, workbench), 5 módulos de avaliação determinística, autenticação real, dezenas de testes |
| 18/12/2026 | `ecfeccb` | Correções de deploy | Bind em `0.0.0.0`, health check que nunca pendura, log de erro do servidor |
| 18/12/2026 | `80b94be` | Segurança de login e e-mail | Serviço de e-mail (Resend/Brevo/SMTP), bloqueio por tentativas, cooldown, rollback de cadastro, testes |
| 20/12/2026 (00:05) | `1270761` | **Login Google (OAuth) + TiDB Cloud Starter** | OAuth próprio, vínculo por e-mail verificado, script de setup TiDB, Render Free persistente, documentação ampliada |
| 20/12/2026 (15:31) | `9747153` | **Virada para IDE de redação + tutor ao vivo híbrido** | Monaco + editor leve, linguagem `redacao`, coach local e IA, outline, versões/diff, split/zen, console, extensões, login Google-only, 75 testes |
| 20/12/2026 | (documentação) | Consolidação do relatório e diário de bordo | `docs/RELATORIO_PIBIC_JR.md` e `docs/DIARIO_DE_BORDO.md` |
| 26/12/2026 | (alteração local) | **Reabertura do cadastro próprio com verificação de e-mail** | Tela com abas Entrar/Criar conta, usuário + e-mail + senha forte, código de 6 dígitos, reenvio com cooldown, recuperação de senha e Google |
| 27/12/2026 | (alteração local) | **Reorganização da interface: cada informação em um único lugar** | Sidebar única (redações/tema), cabeçalho central de uma linha, tutor à direita com composer fixo, painel inferior recolhível (Problemas/Nota), status bar enxuta, modais para as demais visões e sublinhado só no trecho real do diagnóstico |

---

## 6. Evolução detalhada do projeto

### 6.1 Fase 0 — MVP: corretor socrático com IA (09–10/12/2026)

**Ideia inicial:** uma aplicação Node.js + Express que recebe a redação, envia para uma IA (Groq por padrão, com opção de OpenAI, Gemini ou modelo local) e exibe feedback socrático, nota estimada por competência e biblioteca de apoio.

**O que existia:**
- Base de conhecimento com matriz INEP, conectivos, repertórios, redações nota 1000 e guia de prompt.
- Saída da IA em JSON duplo (`feedback_aluno` + `metricas_sistema`), com parser robusto para JSON em blocos Markdown.
- Integração com Google Sheets via Apps Script para registrar métricas de pesquisa (substituindo o Make).
- SQLite nativo como padrão local e MySQL opcional.
- Interface de página única (formulário + painéis de resultado).

**Limitações que motivaram a mudança:**
- A nota era calculada pelo próprio modelo, com risco de incoerência.
- Não havia validação de que as críticas citavam trechos reais.
- A interface não parecia um ambiente de escrita, e sim um formulário de correção.
- Sem autenticação real, sem histórico de versões, sem acompanhamento ao vivo.

### 6.2 Fase 1 — Estúdio de Redação e confiabilidade (18/12/2026, manhã)

**Ideia:** transformar a aplicação em um "estúdio" inspirado no VS Code e tornar a avaliação confiável por construção.

**Mudanças principais:**
- **Pipeline determinístico** (`evaluation-pipeline.js` + `evidence-validator.js` + `scoring.js` + `zero-rules.js` + `text-utils.js`):
  - a IA classifica níveis 0–5 e cita trechos;
  - o código valida cada citação por substring e descarta apontamentos sem evidência;
  - regras de nota zero são decididas no código;
  - níveis viram pontos oficiais (0/40/80/120/160/200) com travas de coerência;
  - toda competência abaixo de 200 tem apontamento correspondente;
  - etapas parciais mostram `n/a` e ajustam a nota máxima;
  - auditoria (versão do prompt/matriz, evidências aceitas/descartadas) e faixa de confiança acompanham a resposta.
- **Segurança do prompt:** texto do aluno isolado em `<redacao_aluno>`, detecção de injeção, modos `chat`/`aula`/`live` sem cálculo de nota.
- **Frontend modular:** `public/js/` com `api`, `app`, `dom`, `editor`, `icons`, `lint`, `store`; editor com números de linha, minimapa em canvas e backdrop; linter local em tempo real; abas, explorador, painel inferior, paleta de comandos, configurações e layout redimensionável persistido.
- **Autenticação real:** scrypt + salt, sessão em cookie `HttpOnly` assinado, verificação de e-mail, recuperação de senha, logout e `/api/auth/me`.
- **Acessibilidade e ergonomia iniciais:** níveis de aluno e de ajuda, etapas de redação, exportação, temas ENEM oficiais + tema livre.

**Por que foi uma mudança de ideia relevante:** o projeto deixou de vender uma "nota" e passou a oferecer um ambiente de aprendizagem com avaliação auditável. A nota passou a ser explicitamente uma **estimativa formativa**, nunca uma correção oficial do INEP.

### 6.3 Fase 2 — Deploy estável, e-mail e proteção de contas (18/12/2026, tarde)

**Problemas reais encontrados:** no Render Free, o servidor podia não responder ao health check (bind em IPv6), o health check podia pendurar se o banco falhasse, e o cadastro criava contas que nunca seriam verificadas quando o e-mail não estava configurado.

**Soluções:**
- bind explícito em `0.0.0.0` e tratamento de erro de inicialização;
- `/api/health` sempre responde, com `connected: false` em falha;
- serviço de e-mail com Resend, Brevo e SMTP, templates e detecção automática;
- bloqueio por tentativas (5 senhas erradas → 15 min), tempo de resposta equalizado, limite de 5 tentativas de código, cooldown de 60 s;
- rollback de cadastro em falha de envio em produção;
- recomendações documentadas (Render Free bloqueia SMTP; usar Brevo/Resend via HTTPS).

### 6.4 Fase 3 — Login social e persistência no TiDB (20/12/2026, 00:05)

**Problema:** SQLite no disco efêmero do Render Free apagava contas em redeploys/spin-down, fazendo o login responder "usuário ou senha inválidos" como se a conta nunca tivesse existido.

**Soluções e decisões:**
- OAuth 2.0/OpenID Connect implementado no servidor:
  - Google como provedor principal;
  - GitHub e Apple mantidos como suporte opcional de backend;
  - `state` assinado, vínculo por e-mail verificado e recusa de e-mail não verificado;
  - contas criadas por login social sem senha local utilizável.
- Migração de produção para **TiDB Cloud Starter** (MySQL compatível, porta 4000, SSL), mantendo SQLite como padrão de desenvolvimento local.
- Script `npm run db:setup` (`scripts/setup-tidb.js`) para criar banco e importar o schema.
- `/api/health` passou a informar `database.ephemeral` e provedores configurados sem expor segredos.

**Resultado:** persistência real de contas sem cartão de crédito, login social e documentação detalhada de deploy.

### 6.5 Fase 4 — IDE de redação e tutor ao vivo híbrido (20/12/2026, 15:31)

**Nova mudança de ideia:** o estúdio ainda era sentido como "corretor com aparência de VS Code". O pedido passou a ser uma **IDE de desenvolvimento de redação**, comparável ao VS Code em recursos adaptados à escrita, com um tutor muito mais inteligente e presente durante a digitação.

**O que foi entregue:**
- **Editor:** Monaco Editor no desktop (o mesmo motor do VS Code), com linguagem própria `redacao`, tema escuro, diagnósticos sublinhados, hover, code actions (lâmpada), folding de parágrafos, outline de símbolos e autocomplete de conectivos/repertórios. No celular ou em caso de falha de CDN, entra o editor leve próprio com minimapa, linha atual, problemas e find/replace.
- **Linter expandido + estrutura:** `structure.js` identifica parágrafos e papéis (introdução, D1, D2, conclusão), tese, repertório, lacunas e checklist ENEM; os problemas estruturais viram diagnósticos C1–C5 no painel e no editor. `lint.js` cobre língua, coesão, repetição, informalidade, primeira pessoa, períodos longos, repertório de bolso, texto curto/longo e suspeita de injeção.
- **Tutor ao vivo híbrido:**
  - local determinístico (`coach.js`): cada diagnóstico gera uma pergunta socrática ancorada, pista e microtarefa conforme nível do aluno e nível de ajuda (1–4), sem custo de IA;
  - IA (`POST /api/tutor/coach`): coach curto com prompt socrático próprio, após pausas na digitação e em erros graves; parser com sanitização e fallback para o coach local;
  - exibição no painel direito (tutor ao vivo), em nudge proativo e no ghost hint; ações rápidas (entender erro, pedir pista, revisar parágrafo do cursor, testar a tese).
  - **Regra de ferro:** o tutor nunca escreve a redação pelo aluno.
- **Ferramentas de IDE:** histórico de versões com diff e restauração (guardando o texto anterior), split view (`Ctrl+\`), modo foco/zen (`Ctrl+K Z`), console com comandos, busca global em todas as redações, quick open, paleta, outline/estrutura, extensões (pacotes de repertório), painel inferior recolhível (Problemas/Nota) e barra de status enxuta. Na reorganização visual posterior, a activity bar foi removida: a sidebar passou a mostrar só redações e tema, e as demais visões viraram modais acessíveis por menus, paleta e atalhos.
- **Tela de login Google-only:** a interface passou a exibir somente "Entrar com Google", com consentimento e privacidade; formulários tradicionais foram removidos da UI; o backend manteve os fluxos opcionais.
- **Correções de suporte:** CSP para jsDelivr/Monaco/workers, CSS responsivo e reabilitação de blocos de chat (`.chat-context`, `.help-row`, `.chat-suggestions`), guarda de atalhos em campos de formulário, limpeza de estado do coach ao trocar de redação/restaurar versão.

### 6.6 Fase 5 — Reabertura do cadastro com usuário, e-mail e senha (26/12/2026)

**Nova mudança de ideia:** a restrição "somente Google" foi considerada ruim para parte dos usuários. O aluno passou a poder criar uma conta própria com **nome de usuário, e-mail e senha** e confirmar que o e-mail existe por meio de um **código de 6 dígitos** enviado por e-mail — sem perder a opção de entrar com Google.

**O que foi feito:**
- Tela de acesso com abas **Entrar** e **Criar conta**.
- Cadastro com nome de usuário, e-mail, senha forte (8+ caracteres com maiúscula, minúscula, número e símbolo), nome/apelido opcional e nível do aluno.
- Envio de código de verificação de 6 dígitos (validade 15 min, uso único) e tela dedicada de confirmação, com reenvio e cooldown de 60 s. Em desenvolvimento sem provedor de e-mail, o código aparece na tela (`devCode`). Em produção, o envio usa Resend, Brevo ou SMTP.
- Login por usuário **ou** e-mail; se a conta ainda não tiver sido verificada, o formulário conduz à tela de código.
- Recuperação de senha por código de 6 dígitos e redefinição de senha forte.
- Botão **Entrar com Google** mantido como alternativa; consentimento/privacidade continuam obrigatórios.
- Validações no cliente alinhadas às regras do servidor (usuário, e-mail e força de senha).
- Backend já possuía as rotas e testes (`register`, `verify-email`, `resend-verification`, `login`, `forgot-password`, `reset-password`) e não precisou ser reescrito; a suíte permaneceu com **75 testes aprovados**.

**Motivação:** reduzir a barreira de entrada de estudantes que não têm conta Google ou não querem vincular a conta escolar, mantendo a verificação de que o e-mail realmente existe e pertence ao aluno.

### 6.7 Fase 6 — Reorganização da interface em torno de um único lugar para cada informação (27/12/2026)

**Pedido:** a IDE ainda repetia informações e desperdiçava espaço (activity bar sem função, painel de tema no centro, faixa de tutor acima do editor, abas de console/saída de desenvolvedor e sublinhados que podiam cobrir o parágrafo inteiro). O objetivo passou a ser caber tudo em 1366×768 sem texto cortado, com painéis redimensionáveis e sem remover funcionalidades.

**O que foi feito:**
- **Sidebar esquerda:** apenas lista de redações e tema (oficial, inédito e personalizado), com listas roláveis internamente para não cortar o tema personalizado na dobra.
- **Centro:** cabeçalho de uma única linha com abas, etapa e **Verificar com tutor**; editor com o máximo de espaço; removida a faixa “TUTOR” acima do editor.
- **Painel direito:** apenas a conversa com o tutor, com composer fixo embaixo, seletor compacto de nível de ajuda (Ajuda 1–4) e menu de ações/sugestões. O cartão “Tutor ao vivo” foi unificado dentro da conversa.
- **Painel inferior:** abas **Problemas** e **Nota** (5 competências), recolhível e redimensionável; começa recolhido. Console virou modal acessível por menu/paleta; Saída saiu da interface mantendo o log interno.
- **Barra de status:** apenas palavras, linhas, nota e estado do tutor; nome do modelo, provedor e latência deixaram de ser exibidos (continuam salvos no histórico).
- **Demais visões:** busca, estrutura, histórico, extensões, estatísticas, configurações, perfil e console passaram a modais abertos por menus, paleta de comandos e atalhos, sem activity bar.
- **Diagnósticos:** `markerRangeFor` (Monaco), editor leve e `renderLine` passaram a usar apenas o `trecho` localizável; problemas sem trecho aparecem no painel Problemas e no gutter, sem fallback para a linha/parágrafo inteiro. Trechos sobrepostos priorizam a severidade mais forte sem esconder o restante.
- **Ajustes de apoio:** `lint.js` ganhou `leadingConnectiveText` para sublinhar o conectivo repetido; `app.js` limpa citações truncadas de IA antes de localizar o trecho; `icons.js` recebeu o ícone `more`; o menu de comandos fica acessível no topo em telas pequenas.

**Evidências:**
- `npm test`: **75 testes aprovados, 0 falhas**.
- `node --check` em `app.js`, `editor.js`, `monaco.js`, `lint.js`, `structure.js`, `store.js` e `icons.js`: OK.
- Verificação estática: todos os IDs referenciados em `app.js` existem em `index.html`; todos os ícones usados existem em `icons.js`.
- Verificação visual em 1366×768: sidebar sem rolagem externa e tema personalizado visível; cabeçalho, tutor e status sem cortes; painel inferior recolhido com 36 px e alça oculta; modais de busca e console abrindo pelo menu/paleta; sublinhado preciso testado no editor leve e no Monaco.

---

## 7. Mudanças de ideia e decisões de projeto

| Tema | Antes | Depois | Por quê |
| --- | --- | --- | --- |
| Concepção do produto | Corretor online com painel de nota | Estúdio de escrita, depois IDE de redação | O objetivo é ensinar a escrever, não apenas pontuar |
| Papel da IA na nota | Modelo calculava a nota | Modelo classifica e cita; **código** valida e calcula | Eliminar contradição nota ↔ feedback e alucinação |
| Tutor | Chat reativo sob demanda | Tutor ao vivo híbrido: local instantâneo + IA em pausas/erros graves | Feedback durante a escrita, sem custo/latência de IA a cada tecla (limite ~8k TPM) |
| Escrita pelo tutor | Prompt genérico pedia "feedback" | Proibição explícita; só perguntas, pistas e microtarefas | Manter o aluno como autor (princípio socrático) |
| Editor | `textarea` simples | Editor próprio estilo VS Code → Monaco no desktop + leve no celular | Recursos de editor reais sem quebrar em celular/CDN |
| Interface | Página única de formulário e painéis | Workbench modular reorganizado: sidebar única (redações/tema), cabeçalho único, tutor à direita, painel inferior (Problemas/Nota), modais e paleta/atalhos | Aproximar dos ambientes que os alunos já conhecem sem repetir informação |
| Diagnósticos | Lista de erros à parte | Sublinhados precisos no trecho + painel Problemas + outline + cartão único do tutor ao vivo | "Erros como diagnósticos de código" sem escrever pelo aluno |
| Login | Usuário/e-mail/senha + botão Google | Interface somente Google (20/12) → reaberta em 26/12 para usuário/e-mail/senha com código de verificação **e** Google | Menos atrito inicial, mas sem excluir quem não usa ou não quer vincular conta Google |
| Banco em produção | SQLite no disco efêmero do Render | TiDB Cloud Starter (MySQL compatível, SSL) + SQLite local | Contas não podem sumir em redeploy; sem cartão de crédito |
| Custos/infra | Make/Sheets e possível MySQL pago | Apps Script gratuito + Render Free + TiDB Starter + IA gratuita | Sustentabilidade do projeto e realidade escolar |
| E-mail | Código exibido na tela (`devCode`) | Resend/Brevo/SMTP em produção, com bloqueios e rollback | Verificação real de contas com segurança |
| Repertório na IA | "Repertório de bolso" tratado como aceitável | Detecção de repertório de bolso; fontes precisam de vínculo produtivo com a tese; pacotes instalados habilitam fontes concretas no autocomplete | Qualidade pedagógica, não só coerência textual |
| Backlog | Ideia de corrigir tudo de uma vez | Implementação em fases, primeiro confiabilidade (P0), depois UX/IDE, depois pesquisa | Evitar construir recursos sobre uma base não confiável |

### Ideias descartadas ou adiadas
- **Reescrita automática da redação:** descartada por princípio pedagógico.
- **"Placar INEP" como se fosse oficial:** substituído por nota estimada/faixa de confiança com aviso permanente.
- **IA em tempo real a cada tecla:** inviável pelo custo/limite gratuito; adotado o linter local + coach IA em pausas.
- **Depender de MySQL local no Render:** impossível por `localhost`; adotado TiDB em nuvem.
- **Ollama local no servidor Render:** não funciona (localhost do notebook não é acessível pelo Render); mantido apenas como opção para uso local.
- **Manter cadastro/senha na UI:** chegaram a ser removidos na fase Google-only (20/12), mas a decisão foi revertida em 26/12/2026 para permitir conta própria com verificação de e-mail.
- **Dashboard de pesquisa misturado ao aluno:** reconhecido como problema no plano; separação de perfis/rotas ainda é pendência.

---

## 8. Ideias novas surgidas no caminho

### Já implementadas
- Diagnósticos de redação estruturados como erros de IDE (linha, trecho, competência, severidade, code actions).
- Tutor local determinístico com níveis de aluno e níveis de ajuda, pergunta + pista + microtarefa.
- Coach IA em pausas/erros graves sem calcular nota.
- Linguagem `redacao` no Monaco (conectivos, repertórios, citações, números) com autocomplete ligado a pacotes instalados.
- Estrutura ENEM em outline com checklist (introdução, D1, D2, conclusão, tese, repertório).
- Histórico de versões da redação como "controle de código-fonte", com diff e restauração.
- Split view para comparar versão/texto e modo zen.
- Console adaptado com comandos temáticos.
- Busca global entre redações e quick open.
- Cadastro/login com usuário, e-mail e senha + código de verificação de 6 dígitos, recuperação de senha e login com Google.
- Deploy persistente sem cartão (Render Free + TiDB Starter).
- Pipeline de avaliação com auditoria e faixa de confiança.
- Suíte de testes ampla (75 casos) e smoke test local.

### Planejadas / em avaliação (a partir do plano de melhorias e de lacunas percebidas)
- **Golden set:** 30+ redações com nota humana em todas as faixas, para medir erro médio absoluto e correlação por competência.
- **Avaliação em N passadas** (ex.: 3) com mediana/faixa e sinalização de baixa confiança; comparar motores de IA.
- **Avaliação humana cega** por professores e cálculo de concordância.
- **Grupo de controle** para medir se a tutoria socrática melhora a redação entre a 1ª e a 3ª versão.
- **Separação aluno x pesquisador:** rotas/painéis de pesquisa protegidos e visão limpa para o aluno.
- **Feedback útil/não útil** por apontamento, alimentando melhoria do prompt.
- **Consentimento/TCLE, retenção e exclusão de dados** (LGPD, especialmente menores), pseudonimização.
- **Acessibilidade e usabilidade:** testes com leitores de tela, contraste, celular real e alunos.
- **Estudo comparativo de corretores** e revisão pedagógica das notas estimadas.
- **Revisão de fontes/licenças** das redações e repertórios da base de conhecimento.
- **Métricas de pesquisa padronizadas** por taxonomia e versão de prompt/modelo.
- **Melhorias de IA:** resposta estruturada do coach, caching, retry/backoff, fallback de provedores.
- **Logs estruturados** e observabilidade para depurar casos (ex.: avaliações incoerentes).

---

## 9. Estado atual da solução

### 9.1 Frontend / interface
- `public/index.html` — shell da IDE e tela de login/cadastro (usuário/e-mail/senha com verificação de código + Google).
- `public/styles.css` — tema escuro estilo VS Code, layout responsivo, painéis redimensionáveis, split/diff, console, tutor ao vivo, zen.
- `public/js/`:
  - `app.js` — controlador principal (estado, login, editor, tutor, painéis, atalhos, comandos);
  - `monaco.js` — integração Monaco, linguagem `redacao`, provedores, diff;
  - `editor.js` — editor leve próprio e fábrica com fallback;
  - `structure.js`, `lint.js`, `coach.js` — análise estrutural, linter e tutor local;
  - `diff.js`, `terminal.js` — diff de versões e console;
  - `store.js`, `api.js`, `dom.js`, `icons.js` — persistência local, cliente HTTP e utilidades.

### 9.2 Backend
- **Rotas:** health, knowledge, tutor (`analyze`, `coach`, `providers`), auth (registro, verificação, login, recuperação, logout, me, providers), OAuth social, metrics (dashboard protegido, test-webhook).
- **Pipeline de IA:** `prompt-builder` (prompt versionado, modos, coach), `provider-factory`, provedores OpenAI-compatível e Gemini, `response-parser`, `evaluation-pipeline`, `evidence-validator`, `scoring`, `zero-rules`, `text-utils`, `knowledge-loader`.
- **Autenticação:** `src/auth/auth.js` (scrypt, HMAC, cookies), `login-guard.js`, `oauth.js`.
- **Persistência:** `src/db/` com SQLite nativo (`node:sqlite`) e MySQL/TiDB, factory; schema em `database/schema.sql`.
- **Integrações:** webhook Google Apps Script/Sheets (opcional, somente métricas).
- **Deploy:** `render.yaml`, `scripts/setup-tidb.js`, `.env.example`.

### 9.3 Base de conhecimento
- Matriz INEP `ENEM-2024+` com 5 competências, 6 níveis de pontuação e 6 causas de nota zero.
- 4 eixos de repertório temático, conectivos inter/intraparágrafos com alertas C4, 3 redações nota 1000 comentadas e guia de system prompt.

### 9.4 Modelo de avaliação (resumo)
1. IA classifica níveis e cita trechos.
2. Código valida citações e descarta o que não existe.
3. Código decide nota zero (texto vazio/≤ 7 linhas, fuga ao tema, cópia dos motivadores, direitos humanos) e sinaliza alerta auditável quando o modelo sugere zero sem confirmação.
4. Código converte níveis em pontos oficiais e aplica travas de coerência.
5. Pipeline garante apontamento para toda competência < 200, trata etapas parciais (`n/a`) e anexa auditoria + faixa de confiança.
6. A IA nunca é a fonte final da nota; a nota é **estimativa formativa**.

### 9.5 Segurança e privacidade
- Senhas/códigos com scrypt + salt; sessão em cookie `HttpOnly`, `SameSite=Lax`, `Secure` em produção, HMAC, 7 dias.
- OAuth com `state` assinado; vínculo apenas por e-mail verificado.
- Bloqueios por tentativas, cooldown, rate limits por IP, `helmet` + CSP.
- Chaves de API e segredos somente no servidor; `.env`/`.env.tidb` fora do Git.
- Texto do aluno isolado no prompt; detecção de injeção; Sheets recebe apenas métricas.
- Dados de redação/rascunhos no `localStorage` do aluno; conta e métricas no banco.

---

## 10. Verificação e resultados parciais

### 10.1 Testes automatizados (última execução: 20/12/2026)

Comando: `npm test` (`node --test tests/*.test.js`) — **75 testes, 75 aprovados, 0 falhas**.

| Arquivo | Testes | Foco |
| --- | --- | --- |
| `tests/ai-parser.test.js` | 8 | Parser de JSON/feedback/notas |
| `tests/api.test.js` | 2 | API e health |
| `tests/auth.test.js` | 8 | Cadastro, verificação, login, recuperação, logout, sessão, métricas protegidas |
| `tests/email-security.test.js` | 9 | Provedores de e-mail, rollback, bloqueios, cooldown |
| `tests/evaluation.test.js` | 20 | Evidências, zero, scoring, coesão, tema, etapas parciais, C5, modos, injeção |
| `tests/ide.test.js` | 8 | Estrutura, tutor local, diff, console, versões, prompt/parser e `/api/tutor/coach` |
| `tests/knowledge.test.js` | 3 | Base de conhecimento |
| `tests/oauth.test.js` | 8 | Provedores, state, vínculo por e-mail, perfis, id_token |
| `tests/provider-factory.test.js` | 3 | Seleção de provedores/modelos |
| `tests/sqlite-repository.test.js` | 1 | Schema e persistência |
| `tests/tutor-pipeline.test.js` | 2 | Fluxo completo de análise/verificação |
| `tests/webhook.test.js` | 3 | Webhook Sheets (sucesso, falha, `ok:false`) |

### 10.2 Outras verificações
- `node --check` em todos os arquivos JS (frontend, backend e testes): sem erros de sintaxe.
- Smoke test HTTP local em porta isolada:
  - `GET /` → 200, shell da IDE e botão "Entrar com Google";
  - CSP contém `cdn.jsdelivr.net`, `'unsafe-eval'` e `worker-src`;
  - todos os assets (`/styles.css`, `/js/*.js`) responderam 200;
  - `GET /api/health` → banco conectado (SQLite);
  - `POST /api/tutor/coach` sem texto → 400; texto acima de 12.000 caracteres → 413; com provedor simulado → 200 com coach sanitizado e linha limitada ao texto;
  - rota inexistente → 404.
- Verificação estática do HTML: sem IDs duplicados, sem ícones ausentes, sem referências aos antigos campos de login.

### 10.3 Resultados parciais (o que já se pode afirmar)
- O pipeline determinístico impede notas sem evidência textual nos casos testados e mantém coerência entre nota e apontamentos.
- O tutor local responde a diagnósticos reais sem chamada de IA e o coach IA retorna estrutura socrática validada.
- A IDE funciona com Monaco no desktop e fallback leve; a persistência local de versões permite comparar e restaurar textos.
- O fluxo de autenticação (tradicional e Google) e a proteção de contas estão cobertos por testes com mocks.
- A aplicação sobe e serve todos os recursos localmente.

---

## 11. Limitações, riscos e questões éticas

### 11.1 Limitações técnicas atuais
- **Sem validação real de ponta a ponta** com chaves reais de IA e credenciais Google OAuth (cobertos por mocks/testes); depende do proprietário configurar os segredos.
- **Sem testes em navegador real** (desktop/mobile), de acessibilidade e de usabilidade com alunos.
- **Monaco depende de CDN** (com fallback para o editor leve); ambientes sem internet/CDN usam o editor simples.
- **Coach local é baseado em regras:** cobre os diagnósticos mapeados, mas não compreende contextos semânticos complexos como um humano.
- **Avaliação por IA ainda não foi comparada com nota humana** (golden set e avaliação cega pendentes).
- **Dashboard de pesquisa e visão do aluno** ainda convivem na mesma aplicação; separação por perfil é pendência do plano.
- **Cold start do Render Free** (~1 minuto após 15 min sem tráfego).
- **SMTP bloqueado no Render Free**; necessário usar API (Resend/Brevo).
- Base de conhecimento precisa de revisão de fontes, licenças e atualizações.

### 11.2 Riscos
- **Alucinação residual:** validação por substring reduz, mas não elimina erros de interpretação da IA.
- **Injeção de prompt:** há isolamento e detecção, porém é um risco contínuo que exige testes adversariais frequentes.
- **Cota de IA gratuita:** limites como ~8.000 TPM no Groq podem gerar erros em picos; necessário fallback/retry.
- **Privacidade de menores:** redações e dados de alunos exigem consentimento (TCLE), política de retenção/exclusão e cuidado com provedores externos de IA.

### 11.3 Posicionamento ético/científico
- A nota exibida é **estimativa formativa**, não correção oficial do INEP; o sistema não é "treinado" nem "certificado" pelo INEP.
- O tutor **não escreve** a redação pelo aluno.
- Resultados de pesquisa só devem ser reportados com dados reais coletados com consentimento; não fabricar métricas.
- O projeto não usa cartão de crédito e prioriza ferramentas gratuitas.

---

## 12. Próximos passos

### Curto prazo (concluir e validar o protótipo)
1. Configurar credenciais reais (Google OAuth, provedor de IA, e-mail) em ambiente de teste e validar os fluxos de ponta a ponta.
2. Testar em navegador real (desktop e celular), incluindo Monaco, fallback leve, split, zen, console e versões.
3. Revisão de acessibilidade e ergonomia (contraste, teclado, leitores de tela, alvos de toque, textos).
4. Revisar fontes, licenças e conteúdo pedagógico da base de conhecimento.
5. Separar a visão do aluno da visão de pesquisa (rotas/painéis protegidos).

### Médio prazo (pesquisa e validação)
6. Construir o **golden set** de redações com notas humanas e medir erro/correlação por competência.
7. Rodar avaliações repetidas (N passadas) e comparar provedores/modelos.
8. Avaliação humana cega com professores e estudo de usabilidade com estudantes (com TCLE).
9. Definir pergunta de pesquisa, variáveis, grupo controle e protocolo de coleta (versões, tempo, notas por competência, motor, prompt).
10. Implementar feedback "útil/não útil" e métricas padronizadas para o painel de pesquisa.

### Longo prazo (evolução do produto)
11. Novos pacotes de repertório e recursos de estudo.
12. Melhorias de IA (respostas estruturadas, cache, fallback automático entre provedores).
13. Observabilidade/logs estruturados e versionamento de prompts/modelos nas avaliações gravadas.
14. Política de retenção/exclusão de dados e conformidade LGPD.

---

## 13. Roteiro sugerido para a apresentação

1. **Problema (1–2 min):** correção de redação com IA é escalável, mas erra evidências, dá notas contraditórias e pode escrever pelo aluno.
2. **Evolução da proposta (2 min):** mostrar a linha do tempo — MVP corretor → estúdio → IDE de redação com tutor ao vivo. Destacar que cada mudança nasceu de uma limitação observada.
3. **Demonstração ao vivo (5–7 min):**
   - abrir a IDE e mostrar sidebar de redações/tema, abas, painel Problemas/Nota, tutor e busca/outline pelos menus e paleta;
   - escrever um parágrafo e mostrar diagnósticos aparecendo no editor e no painel Problemas;
   - mostrar o tutor ao vivo local (pergunta + pista + microtarefa) e explicar que a IA só entra em pausas/erros graves;
   - criar uma versão (`Ctrl+S`), abrir o histórico e comparar com diff/split;
   - abrir o console pelo menu Ver/paleta e usar `tema`, `diagnostico`, `tutor ...`;
   - mostrar a tela de login/cadastro: criar conta com usuário/e-mail/senha, confirmar o código de 6 dígitos e explicar a opção Entrar com Google.
4. **Confiabilidade (2 min):** explicar o pipeline: IA classifica e cita → código valida evidência, aplica nota zero e calcula nota. Mostrar que o código não confia na nota do modelo.
5. **Infraestrutura e ética (1–2 min):** Render Free + TiDB Cloud Starter sem cartão; dados sensíveis; estimativa formativa (não oficial).
6. **Resultados e limitações (2 min):** 75 testes, smoke test; o que ainda falta (avaliação humana, golden set, testes com alunos).
7. **Próximos passos (1 min):** pesquisa com estudantes/professores, validação da nota estimada, acessibilidade.

**Dica:** levar o `plano_melhorias_tutor_socratico_enem.md` e este relatório como anexo; durante a demo, usar uma redação curta (2–3 parágrafos) para não depender de internet/IA.

---

## 14. Anexos

### Anexo A — Histórico de commits

| Ordem | Hash | Data | Mensagem |
| --- | --- | --- | --- |
| 1 | `830f699` | 09/12/2026 | tutor socratico redacao enem nota 1000 |
| 2 | `e782c25` | 10/12/2026 | Modificações em algumas coisas que faltavam. |
| 3 | `355a468` | 18/12/2026 | atualização no projeto no geral. mudanças para um studio de redação |
| 4 | `1bab9ef` | 18/12/2026 | Atualização para um studio de Redação. |
| 5 | `ecfeccb` | 18/12/2026 | Ajuste em alguns bugs |
| 6 | `80b94be` | 18/12/2026 | Correção de Bugs no sistema de login. |
| 7 | `1270761` | 20/12/2026 | Atualizações na tela de login, e no banco de dados. |
| 8 | `9747153` | 20/12/2026 | Atualização para uma IDE de redação. |

### Anexo B — Documentos do projeto

| Arquivo | Conteúdo |
| --- | --- |
| `README.md` | Visão geral, funcionalidades, setup, API, atalhos, deploy, segurança e testes |
| `docs/RELATORIO_PIBIC_JR.md` | Este relatório de acompanhamento |
| `docs/DIARIO_DE_BORDO.md` | Registro cronológico de decisões e entregas |
| `docs/REVISAO_TECNICA.md` | Estado verificado, ajustes, testes executados, pendências e nota científica |
| `plano_melhorias_tutor_socratico_enem.md` | Backlog original com críticas e plano de melhorias por prioridade |

### Anexo C — Endpoints principais

| Método | Rota | Função |
| --- | --- | --- |
| GET | `/api/health` | Saúde do serviço, banco, IA, e-mail, OAuth |
| POST | `/api/tutor/analyze` | Análise socrática (verify/chat/aula/live) |
| POST | `/api/tutor/coach` | Coach ao vivo (pergunta/pista/microtarefa, sem nota) |
| GET | `/api/tutor/providers` | Provedores de IA configurados |
| POST | `/api/auth/register` | Cria conta com usuário, e-mail e senha e envia código de verificação |
| POST | `/api/auth/verify-email` | Confirma o código de 6 dígitos e cria a sessão |
| POST | `/api/auth/login` | Login por usuário ou e-mail e senha |
| POST | `/api/auth/forgot-password` / `/reset-password` | Recuperação/redefinição de senha por código |
| GET | `/api/auth/oauth/:provider` | Inicia login social (Google na interface) |
| GET/POST | `/api/auth/oauth/:provider/callback` | Callback OAuth e criação de sessão |
| POST | `/api/auth/logout` | Encerra sessão e limpa cookie |
| GET | `/api/auth/me` | Usuário autenticado |
| GET | `/api/knowledge/*` | Temas, matriz, conectivos, repertórios, exemplos |
| GET | `/api/metrics/dashboard` | Métricas (requer sessão) |
| POST | `/api/metrics/test-webhook` | Teste do webhook Sheets (requer sessão) |

### Anexo D — Glossário

- **Socrático:** método de ensinar por perguntas, levando o aluno a descobrir a resposta, em vez de fornecê-la.
- **C1–C5:** competências avaliadas na redação do ENEM (norma culta; compreensão do tema; argumentação; coesão; proposta de intervenção).
- **Pipeline determinístico:** conjunto de regras em código que valida e calcula resultados independentemente da "opinião" do modelo de IA.
- **Linter:** ferramenta que analisa o texto em tempo real e aponta problemas (aqui, adaptada de editores de código para a redação).
- **Monaco:** editor de código do VS Code, reaproveitado para a escrita da redação com linguagem própria.
- **Coach híbrido:** tutor local (regras, instantâneo) combinado com IA (em pausas/erros graves).
- **Diff:** comparação entre duas versões de um texto mostrando o que foi adicionado/removido.
- **Golden set:** conjunto de redações com nota humana de referência para medir a qualidade das avaliações automáticas.
- **TCLE:** Termo de Consentimento Livre e Esclarecido, necessário para pesquisa com participantes (especialmente menores).
- **LGPD:** Lei Geral de Proteção de Dados.

### Anexo E — Como manter este relatório

- A cada etapa concluída, adicionar uma entrada datada em `docs/DIARIO_DE_BORDO.md` com commit, o que foi feito, motivação e evidências.
- Atualizar neste relatório: linha do tempo (seção 5), estado atual (seção 9), testes (seção 10), limitações (seção 11) e próximos passos (seção 12).
- Não registrar segredos, chaves de API, dados pessoais de participantes nem textos de alunos identificáveis na documentação do repositório.
- Ao final do período, revisar as seções 1–3 e o roteiro de apresentação com o(a) orientador(a) antes da entrega oficial.
