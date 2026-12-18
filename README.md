# Tutor Socrático — Redação ENEM Nota 1000 (Projeto IC Jr)

Aplicação Full-Stack em **Node.js + Express + MySQL** com arquitetura **Multi-Provedor de IA** (Groq, Gemini, OpenAI e IA Local via Ollama/LM Studio) e tabulação gratuita de métricas em **Google Sheets** via **Google Apps Script** (substituindo o Make sem limite de 1.000 operações/mês).

## Estrutura do Projeto
- `knowledge-base/`: Matriz oficial do INEP (C1–C5), conectivos C4, repertórios temáticos, redações reais Nota 1000 comentadas (2023, 2024 e 2025) e guia do System Prompt Socrático.
- `src/ai/`: Factory multi-provedor (`groq`, `openai`, `gemini`, `local`), seletor enxuto de contexto para caber nos **8.000 TPM do tier gratuito da Groq**, parser duplo JSON (`feedback_aluno` + `metricas_sistema`).
- `src/ai/evaluation-pipeline.js`: pós-processamento determinístico — valida citações, aplica regras de nota zero, converte níveis (0–5) em pontos oficiais (0–200), garante consistência entre nota e apontamentos e calcula faixa de confiança.
- `database/schema.sql`: Schema MySQL compatível com **MySQL Workbench** (local) e bancos MySQL em nuvem (Aiven/TiDB/Clever Cloud) para produção no Render.
- `integrations/google-apps-script/Code.gs`: Webhook receptor gratuito para gravar avaliações e erros por competência no Google Sheets.
- `public/`: Estúdio de Redação em estilo VS Code (editor com gutter/minimapa, explorador, abas, painel de problemas/métricas, chat socrático, paleta de comandos e configurações).

### Pipeline de avaliação (P0 de confiabilidade)
1. O modelo **classifica** cada competência em nível 0–5 e cita trechos literais.
2. O código valida cada citação por substring (tolerando acento/caixa/pontuação) e **descarta** apontamentos sem evidência real.
3. Regras eliminatórias são decididas no código: texto vazio/≤7 linhas, fuga ao tema, cópia dos motivadores e proposta que viola direitos humanos.
4. As notas são calculadas por uma função determinística com travas de coerência (C5 incompleta, C4 sem operador interparágrafo, C1 com erro grave).
5. Toda competência abaixo de 200 recebe um apontamento correspondente — o painel nunca mostra "nenhum erro" ao lado de uma nota menor.
6. A resposta inclui `auditoria` (versão do prompt/matriz, evidências aceitas/descartadas) e `faixa_nota` com nível de confiança. Em etapas parciais, competências não avaliáveis aparecem como `n/a` e a nota máxima é ajustada.

> A nota exibida é uma **estimativa formativa**, não uma correção oficial do INEP.


---

## 1. Setup Local Rápido (Zero Configuração de Banco — SQLite)

Por padrão (`DB_ENGINE=sqlite`), o sistema cria automaticamente o banco em `data/enem_tutor.db` usando o **SQLite nativo do Node.js 24** — você não precisa iniciar nem configurar o MySQL para rodar!

1. Confira o arquivo `.env` (já criado na raiz) e cole sua chave gratuita da Groq em `GROQ_API_KEY=` (obtida em [console.groq.com](https://console.groq.com)).
2. Rode o projeto:
   ```bash
   npm install
   npm run dev
   ```
3. Acesse `http://localhost:3000`.

*(Opcional) Se quiser usar MySQL / MySQL Workbench no futuro, altere `DB_ENGINE=mysql` no `.env`, execute `database/schema.sql` e preencha `DB_HOST`, `DB_USER`, `DB_PASSWORD`.*

---

## 2. Substituto Gratuito do Make (Google Apps Script + Sheets)

1. Crie uma nova planilha no **Google Sheets**.
2. Acesse **Extensões > Apps Script**.
3. Cole o conteúdo de `integrations/google-apps-script/Code.gs`.
4. Ajuste `WEBHOOK_SECRET` para o mesmo valor de `SHEETS_WEBHOOK_SECRET` no seu `.env`.
5. Clique em **Implantar > Nova implantação > App da Web** (*Executar como: Eu*; *Quem tem acesso: Qualquer pessoa*).
6. Copie a URL gerada para `SHEETS_WEBHOOK_URL` no `.env`.

---

## 3. Como Trocar de API de IA a Qualquer Momento

Basta alterar `AI_PROVIDER` no `.env` (ou escolher na interface):
- **Groq (padrão gratuito):** `AI_PROVIDER=groq`, `AI_MODEL=qwen/qwen3.8-27b`, `GROQ_API_KEY=...`
- **Google Gemini:** `AI_PROVIDER=gemini`, `GEMINI_MODEL=gemini-2.5-flash`, `GEMINI_API_KEY=...`
- **OpenAI:** `AI_PROVIDER=openai`, `AI_MODEL=gpt-4o-mini`, `OPENAI_API_KEY=...`
- **IA Local (Ollama):** `AI_PROVIDER=local`, `LOCAL_AI_BASE_URL=http://localhost:11434/v1`, `LOCAL_AI_MODEL=qwen2.5:7b`

---

## 4. Deploy no Render

1. Suba o repositório no GitHub.
2. No [dashboard.render.com](https://dashboard.render.com/), crie um **Blueprint** ou **Web Service** usando `render.yaml` (`npm ci --omit=dev` e `npm start`).
3. O servidor escuta explicitamente em `0.0.0.0` na porta definida por `PORT` (o Render injeta `PORT=10000`), e o health check usa `GET /api/health`.
   - Se o deploy ficar em **Timed out** mesmo com o app nos logs, confira se o serviço está usando o `PORT` do ambiente e o caminho de health check `/api/health`.
4. **Importante sobre o MySQL no Render:** o Render não consegue acessar o MySQL rodando no seu PC (`localhost`). Para produção online, conecte `DATABASE_URL` a um MySQL gratuito na nuvem (como Aiven ou TiDB Cloud) e conecte seu **MySQL Workbench** nesse mesmo host remoto.

---

## 5. E-mail de verificação e segurança de login

O cadastro exige confirmação de e-mail por código de 6 dígitos. Para o código **chegar de verdade** em produção, configure um provedor de e-mail no Render (Environment) ou no `.env` local. O sistema detecta automaticamente nesta ordem: **Resend → Brevo → SMTP** (ou force com `EMAIL_PROVIDER`).

| Opção | Variáveis | Observação |
| --- | --- | --- |
| Resend | `RESEND_API_KEY`, `EMAIL_FROM` | Verifique um domínio no Resend; para testes, `onboarding@resend.dev` só envia para o e-mail da conta. |
| Brevo | `BREVO_API_KEY`, `EMAIL_FROM` | Verifique o remetente em Senders & IP. |
| SMTP | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Ex.: Gmail `smtp.gmail.com:587` com **senha de app** (não use a senha normal). |

- Em **produção**, sem provedor configurado o cadastro retorna erro claro (`EMAIL_NOT_CONFIGURED`) em vez de criar uma conta que nunca poderá ser verificada. O endpoint `GET /api/health` mostra `email.configured` e `email.provider`.
- Em **desenvolvimento**, o código aparece na tela (`devCode`) quando não há provedor configurado.

Proteções de login implementadas:

- Hash de senha/códigos com **scrypt** + salt e comparação em tempo constante.
- Bloqueio temporário por conta após **5 tentativas de senha erradas** (15 min), com resposta genérica e tempo de resposta equalizado para usuários inexistentes.
- Limite de **5 tentativas** para códigos de verificação/recuperação; reenvio com cooldown de 60 s.
- Rate limiting por IP em login, cadastro, verificação e recuperação de senha.
- Sessão em cookie **HttpOnly**, `SameSite=Lax`, `Secure` em produção, com expiração de 7 dias e `Cache-Control: no-store` nas rotas de autenticação.
- Códigos de verificação e recuperação são de uso único (limpos após o sucesso) e expiram em 15 minutos.
