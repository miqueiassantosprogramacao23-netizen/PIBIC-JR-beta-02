# Revisão técnica do PIBIC-JR-beta-02

## Estado verificado

- Projeto Node.js + Express com frontend estático servido pelo próprio backend.
- Base de conhecimento JSON para matriz C1–C5, conectivos, repertórios e exemplos de redações.
- Pipeline de avaliação valida evidências citadas pelo modelo e recalcula notas por regras determinísticas.
- Integrações de IA: Groq, Gemini, OpenAI compatível e endpoint local compatível com OpenAI.
- Persistência local SQLite e alternativa MySQL.
- Integração opcional com Google Apps Script/Sheets para registrar métricas sem enviar o texto integral da redação.

## Ajustes feitos nesta revisão

1. Fixado Node.js 22.16.0 (`.node-version`) e engine mínima 22.5.0, compatível com `node:sqlite`.
2. Atualizado o modelo Gemini de exemplo para `gemini-3.5-flash-lite`; `gemini-2.5-flash` foi aposentado na documentação atual.
3. Definido `openai/gpt-oss-20b` como modelo padrão Groq de referência, evitando usar por padrão um modelo marcado como Preview. O usuário ainda pode selecionar outro modelo suportado.
4. Corrigido envio da chave Gemini: agora usa o header `x-goog-api-key`, em vez de colocar a chave na URL.
5. Evitado repetir automaticamente chamadas que retornam HTTP 429 nos provedores Gemini e OpenAI-compatíveis, pois isso tende a consumir tentativas sem resolver a cota excedida.
6. Ajustado o visual da workbench para se aproximar mais do VS Code: activity bar escura, abas, painel inferior, barra de status, minimapa e proporções refinadas. O editor continua sendo um editor web próprio, não o Monaco/VS Code original.
7. Criado guia passo a passo para executar no Linux Mint e validar API/banco.
8. Adicionada validação explícita para impedir configuração inválida de `DB_ENGINE`.
6. A interface/API não apresenta mais Ollama em `localhost` como configurado quando o app está em produção no Render.
7. Renomeado `mysqlConnected` para `databaseConnected`, pois o projeto padrão usa SQLite.
8. Configurado `render.yaml` para Render Web Service gratuito e armazenamento SQLite temporário em `/tmp`.
9. Criado guia de implantação, limitações, segurança e privacidade.
10. ZIP de entrega deve excluir `.env`, banco de dados de desenvolvimento, `.git` e `node_modules`.

## Testes executados

- Suíte completa `npm test`: 44 testes aprovados, 0 falhas nesta revisão.
- `node --check` em todos os arquivos JavaScript: aprovado.
- As dependências foram recuperadas do pacote original apenas para executar a suíte neste ambiente; o ZIP de entrega continua sem `node_modules`. Faça `npm ci` no computador do usuário para uma instalação limpa.
- Smoke test após as alterações: servidor iniciado em porta isolada, `/api/health` respondeu com SQLite conectado, `/api/knowledge/temas` retornou o catálogo e `/` respondeu HTTP 200.

## Pendências que não devem ser mascaradas

1. Persistência durável no Render: SQLite em filesystem efêmero não é banco de produção.
2. Autenticação e autorização: ainda não há contas e separação segura de dados por estudante.
3. Teste real de ponta a ponta com chaves Groq/Gemini novas e válidas: depende das credenciais do proprietário.
4. Testes em navegador real (desktop/mobile), acessibilidade e avaliação de usabilidade com participantes.
5. Revisão pedagógica das notas estimadas por professores/corretores; algoritmo não é corretor oficial do INEP.
6. Verificação documental e licenças/fontes de todos os textos de exemplo antes de publicar.
7. O modelo local via Ollama não pode apontar para `localhost` do notebook quando o backend está no Render.

## Nota científica

A avaliação automática é uma estimativa formativa. Não se deve afirmar que o sistema está treinado ou certificado pelo INEP, nem apresentar notas como resultados oficiais. Os dados de pesquisa devem ser coletados com consentimento e sem fabricar resultados.
