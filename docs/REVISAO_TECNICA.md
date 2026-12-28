# Revisão técnica do PIBIC-JR-beta-02

## Estado verificado

- Projeto Node.js + Express com frontend estático servido pelo próprio backend.
- Base de conhecimento JSON para matriz C1–C5, conectivos, repertórios e exemplos de redações.
- Pipeline de avaliação valida evidências citadas pelo modelo e recalcula notas por regras determinísticas.
- Integrações de IA: Groq, Gemini, OpenAI compatível e endpoint local compatível com OpenAI.
- Persistência SQLite local e MySQL; em produção no Render Free, o `render.yaml` usa **TiDB Cloud Starter** (MySQL compatível, sem disco efêmero).
- Autenticação real com scrypt, sessão em cookie `HttpOnly` assinado, cadastro/login com usuário, e-mail e senha + verificação por código de 6 dígitos, recuperação de senha, logout no servidor e **login com Google** via OAuth 2.0/OpenID Connect (o backend mantém suporte opcional a GitHub/Apple).
- Integração opcional com Google Apps Script/Sheets para registrar métricas sem enviar o texto integral da redação.

## Ajustes feitos nesta revisão

1. Fixado Node.js 22.16.0 (`.node-version`) e engine mínima 22.5.0, compatível com `node:sqlite`.
2. Atualizado o modelo Gemini de exemplo para `gemini-3.5-flash-lite`; `gemini-2.5-flash` foi aposentado na documentação atual.
3. Definido `openai/gpt-oss-20b` como modelo padrão Groq de referência, evitando usar por padrão um modelo marcado como Preview. O usuário ainda pode selecionar outro modelo suportado.
4. Corrigido envio da chave Gemini: agora usa o header `x-goog-api-key`, em vez de colocar a chave na URL.
5. Evitado repetir automaticamente chamadas que retornam HTTP 429 nos provedores Gemini e OpenAI-compatíveis, pois isso tende a consumir tentativas sem resolver a cota excedida.
6. Workbench evoluída para uma IDE de redação estilo VS Code: Monaco Editor no desktop (com linguagem `redacao`, diagnósticos, hover, code actions, folding, outline e autocomplete) e editor leve próprio no celular/fallback; layout reorganizado para que cada informação apareça em um único lugar — sidebar única (redações e tema), cabeçalho central de uma linha (abas, etapa e verificar), tutor à direita com composer fixo e um único cartão “Tutor ao vivo”, painel inferior recolhível (Problemas e Nota com 5 competências), barra de status enxuta e demais visões (busca global, estrutura, histórico, extensões, estatísticas, configurações, perfil e console) como modais via paleta, menus e atalhos; sublinhado apenas no trecho real do diagnóstico; split view com diff, modo foco/zen, pacotes de repertório e layout redimensionável.
7. Criado guia passo a passo para executar no Linux Mint e validar API/banco.
8. Adicionada validação explícita para impedir configuração inválida de `DB_ENGINE`.
9. A interface/API não apresenta mais Ollama em `localhost` como configurado quando o app está em produção no Render.
10. Renomeado `mysqlConnected` para `databaseConnected`, pois o projeto padrão local usa SQLite.
11. Configurado `render.yaml` para Render Web Service gratuito com banco MySQL no TiDB Cloud Starter (porta `4000`, `DB_SSL=true`); o SQLite continua sendo o padrão local.
12. Implementada autenticação real, logout no servidor, restauração de sessão via `/api/auth/me`, verificação/recuperação por e-mail e login com Google.
13. Criado `scripts/setup-tidb.js` (`npm run db:setup`) para criar o banco e importar `database/schema.sql` no TiDB Cloud usando `.env.tidb` local (ignorado pelo Git).
14. Criado guia de implantação, limitações, segurança e privacidade.
15. ZIP de entrega deve excluir `.env`, `.env.tidb`, banco de dados de desenvolvimento, `.git` e `node_modules`.
16. Adicionados módulos de IDE (`structure.js`, `coach.js`, `diff.js`, `terminal.js`, `monaco.js`), endpoint `POST /api/tutor/coach` (prompt/parser próprios) e testes em `tests/ide.test.js`.
17. Tela de login com consentimento, aviso de privacidade e restauração de sessão via `/api/auth/me`, oferecendo **cadastro/login com usuário, e-mail e senha + código de verificação por e-mail** e **Entrar com Google**. A restrição Google-only da etapa anterior foi revertida em 26/12/2026 para ampliar o acesso dos estudantes.

## Testes executados

- Suíte completa `npm test`: **75 testes aprovados, 0 falhas** (inclui estrutura, coach local, diff, histórico, console, prompt/parser e rota `/api/tutor/coach`).
- `node --check` nos arquivos JavaScript alterados: aprovado.
- Testes de OAuth com mocks (sem credenciais reais): status dos provedores, `state` assinado, perfis Google/GitHub, validação do `id_token` RS256 da Apple, vínculo por e-mail verificado e rejeição de e-mail não verificado.
- Smoke test local: servidor iniciado em porta isolada, `/api/health` respondeu com banco conectado, `/api/knowledge/temas` retornou o catálogo, `/` respondeu HTTP 200 com o shell da IDE e o botão **Entrar com Google**, e `POST /api/tutor/coach` foi validado ponta a ponta com provedor simulado.
- As dependências são instaladas com `npm ci`; o ZIP de entrega continua sem `node_modules`.

## Pendências que não devem ser mascaradas

1. Contas antigas perdidas no Render Free (SQLite em `/tmp`) não são recuperáveis sem uma cópia local do banco; novas contas ficam persistentes no TiDB Cloud Starter.
2. Teste real de ponta a ponta com chaves Groq/Gemini e credenciais Google OAuth válidas depende das credenciais do proprietário (os fluxos estão cobertos por mocks/testes).
3. Testes em navegador real (desktop/mobile), acessibilidade e avaliação de usabilidade com participantes.
4. Revisão pedagógica das notas estimadas por professores/corretores; algoritmo não é corretor oficial do INEP.
5. Verificação documental e licenças/fontes de todos os textos de exemplo antes de publicar.
6. O modelo local via Ollama não pode apontar para `localhost` do notebook quando o backend está no Render.

## Nota científica

A avaliação automática é uma estimativa formativa. Não se deve afirmar que o sistema está treinado ou certificado pelo INEP, nem apresentar notas como resultados oficiais. Os dados de pesquisa devem ser coletados com consentimento e sem fabricar resultados.
