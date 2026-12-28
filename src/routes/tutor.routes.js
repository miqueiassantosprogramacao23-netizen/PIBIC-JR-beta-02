import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { createAIProvider, listProvidersStatus } from '../ai/provider-factory.js';
import {
  buildSystemPrompt,
  buildUserMessages,
  buildCoachSystemPrompt,
  buildCoachUserMessages,
  normalizeHelpLevel,
  normalizeStudentLevel,
  normalizeTutorMode,
  PROMPT_VERSION,
  MATRIZ_VERSION
} from '../ai/prompt-builder.js';
import { parseDualTutorResponse, parseCoachResponse } from '../ai/response-parser.js';
import { runEvaluationPipeline, isGenericFeedback } from '../ai/evaluation-pipeline.js';
import { filterAnsweredQuestions, resolveEvaluationScope } from '../ai/text-scope.js';
import { dispatchSheetsWebhook } from '../integrations/sheets-webhook.js';

const VALID_STAGES = new Set(['introducao', 'desenvolvimento', 'conclusao', 'completa']);
const CHAT_MODES = new Set(['chat', 'aula']);
const MAX_ESSAY_CHARS = 12000;
const MAX_QUESTION_CHARS = 1200;
const MAX_PASSES = 3;

function countWordsAndLines(text) {
  const clean = String(text || '').trim();
  if (!clean) return { wordCount: 0, estimatedLines: 0 };
  const wordCount = clean.split(/\s+/).length;
  // Estimativa conservadora de folha ENEM (~10 palavras/linha ou quebras explícitas)
  const explicitLines = clean.split(/\r?\n/).length;
  const estimatedLines = Math.max(explicitLines, Math.ceil(wordCount / 10));
  return { wordCount, estimatedLines };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isRetryable(error) {
  if (!error) return false;
  if (error.statusCode === 429) return false;
  if (error.retryable) return true;
  return Number(error.statusCode) >= 500;
}

async function generateWithRetry(provider, payload, { attempts = 3, baseDelay = 700 } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await provider.generate(payload);
    } catch (error) {
      lastError = error;
      if (!isRetryable(error) || attempt === attempts) throw error;
      await sleep(baseDelay * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

export function createTutorRouter({ config, repository }) {
  const router = Router();

  router.get('/providers', (_req, res) => {
    res.json({
      activeProvider: config.ai.provider,
      providers: listProvidersStatus(config),
      promptVersion: PROMPT_VERSION,
      matrizVersion: MATRIZ_VERSION
    });
  });

  router.post('/coach', async (req, res, next) => {
    try {
      const {
        tema = '',
        etapa = 'completa',
        essayText = '',
        nivelAluno = 'intermediario',
        nivelAjuda = 2,
        provider: overrideProvider,
        model: overrideModel,
        currentLine = '',
        selection = '',
        diagnostics = [],
        localCoach = null
      } = req.body || {};

      const essay = String(essayText || '');
      if (!essay.trim()) {
        return res.status(400).json({ error: 'Envie o texto da redação para o coach ao vivo.' });
      }
      if (essay.length > MAX_ESSAY_CHARS) {
        return res.status(413).json({
          error: `O texto excede o limite de ${MAX_ESSAY_CHARS} caracteres.`
        });
      }

      const normalizedStage = VALID_STAGES.has(etapa) ? etapa : 'completa';
      const normalizedLevel = normalizeStudentLevel(nivelAluno);
      const normalizedHelp = normalizeHelpLevel(nivelAjuda);
      const coachScope = resolveEvaluationScope({ essayText: essay, etapa: normalizedStage });
      const aiProvider = createAIProvider(config, overrideProvider, overrideModel);

      const localDiagnosis = localCoach && typeof localCoach === 'object'
        ? {
            headline: String(localCoach.headline || '').slice(0, 100),
            message: String(localCoach.message || '').slice(0, 220),
            trecho: String(localCoach.trecho || '').slice(0, 120),
            focus: String(localCoach.focus || 'GERAL').slice(0, 8),
            code: String(localCoach.code || '').slice(0, 60),
            line: Number(localCoach.line) || null
          }
        : null;

      const systemPrompt = buildCoachSystemPrompt({
        etapa: coachScope.effectiveStage,
        tema,
        nivelAluno: normalizedLevel,
        nivelAjuda: normalizedHelp,
        localDiagnosis
      });
      const messages = buildCoachUserMessages({
        essayText: essay,
        etapa: coachScope.effectiveStage,
        currentLine,
        selection,
        diagnostics
      });

      const aiResult = await generateWithRetry(aiProvider, {
        systemPrompt,
        messages,
        temperature: Math.min(0.4, Number(config.ai.temperature) + 0.1),
        maxTokens: Math.min(Number(config.ai.maxTokens) || 600, 520),
        seed: config.ai.seed
      });

      const fallback = localCoach && typeof localCoach === 'object' ? localCoach : {};
      const coach = parseCoachResponse(aiResult.content, fallback);
      if (coach.line != null) {
        const maxLine = Math.max(1, essay.split(/\r?\n/).length);
        coach.line = Math.min(Math.max(1, coach.line), maxLine);
      }
      if (isGenericFeedback(coach.message) && fallback.message) {
        coach.message = String(fallback.message);
      }
      coach.questions = filterAnsweredQuestions(coach.questions, essay, {
        limit: 2,
        scope: coachScope
      });

      return res.json({
        mode: 'coach',
        coach,
        provider: aiResult.provider,
        model: aiResult.model,
        latencyMs: aiResult.latencyMs,
        usage: aiResult.usage || null
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/analyze', async (req, res, next) => {
    try {
      const {
        sessionId: incomingSessionId,
        studentName = 'Estudante',
        themeId = null,
        tema = '',
        etapa = 'completa',
        essayText = '',
        question = '',
        currentLine = '',
        selection = '',
        activeTrecho = '',
        activeLine = null,
        provider: overrideProvider,
        model: overrideModel,
        recordToSheets = true,
        history: clientHistory = [],
        nivelAluno = 'intermediario',
        nivelAjuda = 1,
        mode = 'verify',
        motivators = [],
        passes = 1
      } = req.body || {};

      const normalizedStage = VALID_STAGES.has(etapa) ? etapa : 'completa';
      const normalizedMode = normalizeTutorMode(mode);
      const normalizedLevel = normalizeStudentLevel(nivelAluno);
      const normalizedHelp = normalizeHelpLevel(nivelAjuda);
      const essay = String(essayText || '');
      const hasEssay = Boolean(essay.trim());
      const hasQuestion = Boolean(String(question || '').trim());

      if (essay.length > MAX_ESSAY_CHARS) {
        return res.status(413).json({
          error: `O texto excede o limite de ${MAX_ESSAY_CHARS} caracteres.`
        });
      }

      const scope = resolveEvaluationScope({ essayText: essay, etapa: normalizedStage });

      if (String(question || '').length > MAX_QUESTION_CHARS) {
        return res.status(413).json({
          error: `A dúvida excede o limite de ${MAX_QUESTION_CHARS} caracteres.`
        });
      }

      if (!hasEssay && !hasQuestion) {
        return res.status(400).json({
          error: 'Envie o texto da redação ou uma dúvida para iniciar a tutoria.'
        });
      }

      if (CHAT_MODES.has(normalizedMode) && !hasQuestion) {
        return res.status(400).json({
          error: 'Envie uma pergunta para conversar com o tutor.'
        });
      }

      if ((normalizedMode === 'verify' || normalizedMode === 'live') && !hasEssay) {
        return res.status(400).json({
          error: 'Envie o texto da redação para esta verificação.'
        });
      }

      const aiProvider = createAIProvider(config, overrideProvider, overrideModel);

      let sessionId = incomingSessionId || randomUUID();
      let dbConnected = false;
      let dbWarning = null;
      let history = Array.isArray(clientHistory) ? clientHistory : [];

      // Modo tempo real não grava nada, para não poluir o banco a cada pausa de digitação.
      const shouldPersist = normalizedMode !== 'live';

      if (shouldPersist) {
        try {
          sessionId = await repository.ensureSession({
            sessionId,
            userId: req.user?.userId || null,
            studentName: String(req.user?.username || studentName).slice(0, 120),
            themeId: themeId ? Number(themeId) : null,
            customTheme: tema ? String(tema).slice(0, 255) : null,
            aiProvider: aiProvider.name,
            aiModel: aiProvider.model
          });
          dbConnected = true;

          if (CHAT_MODES.has(normalizedMode)) {
            const dbHistory = await repository.getSessionHistory(sessionId, 6);
            if (dbHistory.length > 0) {
              history = dbHistory;
            }
          } else {
            // Verificação não deve ser contaminada pelo histórico do chat.
            history = [];
          }
        } catch (err) {
          dbWarning = `Banco indisponível no momento (${err.message}). Operando em modo sessão em memória.`;
        }
      } else {
        history = [];
      }

      const systemPrompt = buildSystemPrompt({
        etapa: scope.effectiveStage,
        tema,
        nivelAluno: normalizedLevel,
        nivelAjuda: normalizedHelp,
        mode: normalizedMode
      });
      const messages = buildUserMessages({
        history,
        essayText: essay,
        question,
        etapa: scope.effectiveStage,
        currentLine,
        selection,
        activeTrecho,
        activeLine
      });

      // Múltiplas passadas só fazem sentido quando existe nota para comparar.
      const passCount =
        normalizedMode === 'verify'
          ? Math.max(1, Math.min(MAX_PASSES, Number.parseInt(passes, 10) || 1))
          : 1;
      const avaliacoes = [];
      let totalLatency = 0;
      let totalUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

      for (let index = 0; index < passCount; index += 1) {
        const aiResult = await generateWithRetry(aiProvider, {
          systemPrompt,
          messages,
          temperature: config.ai.temperature,
          maxTokens: config.ai.maxTokens,
          seed: config.ai.seed
        });
        totalLatency += Number(aiResult.latencyMs) || 0;
        const usage = aiResult.usage || {};
        totalUsage = {
          promptTokens: totalUsage.promptTokens + (Number(usage.promptTokens) || 0),
          completionTokens: totalUsage.completionTokens + (Number(usage.completionTokens) || 0),
          totalTokens: totalUsage.totalTokens + (Number(usage.totalTokens) || 0)
        };
        avaliacoes.push({
          aiResult,
          parsed: parseDualTutorResponse(aiResult.content)
        });
      }

      // Cada passada passa pelo mesmo pipeline determinístico; a mediana é
      // calculada sobre as notas do código, nunca sobre o palpite do modelo.
      for (const avaliacao of avaliacoes) {
        avaliacao.pipeline = runEvaluationPipeline({
          parsed: avaliacao.parsed,
          essayText: essay,
          tema,
          etapa: normalizedStage,
          motivators,
          mode: normalizedMode,
          promptVersion: PROMPT_VERSION,
          matrizVersion: MATRIZ_VERSION,
          provider: avaliacao.aiResult.provider,
          model: avaliacao.aiResult.model,
          scope
        });
      }

      const totais = avaliacoes
        .map((item) => item.pipeline?.metricas_sistema?.nota_total)
        .filter((value) => value != null && Number.isFinite(Number(value)))
        .map((value) => Number(value));
      const ordenados = [...totais].sort((a, b) => a - b);
      const mediana = ordenados.length > 0 ? ordenados[Math.floor(ordenados.length / 2)] : null;
      const escolhida =
        (mediana != null
          ? avaliacoes.find(
              (item) => Number(item.pipeline?.metricas_sistema?.nota_total) === mediana
            )
          : null) || avaliacoes[0];

      const aiResult = escolhida.aiResult;
      const pipeline = escolhida.pipeline;
      const parsed = {
        mensagem_tutor: pipeline.mensagem_tutor,
        feedback_aluno: pipeline.feedback_aluno,
        metricas_sistema: pipeline.metricas_sistema
      };

      const { wordCount, estimatedLines } = countWordsAndLines(essay);

      // Webhook do Google Sheets apenas em verificações completas com texto.
      let webhookResult = { status: 'skipped' };
      if (normalizedMode === 'verify' && recordToSheets && hasEssay && scope.complete) {
        webhookResult = await dispatchSheetsWebhook(config.webhook, {
          timestamp: new Date().toISOString(),
          sessionId,
          studentName,
          tema: tema || 'Tema livre ENEM',
          etapa: normalizedStage,
          provider: aiResult.provider,
          model: aiResult.model,
          promptVersion: PROMPT_VERSION,
          matrizVersion: MATRIZ_VERSION,
          latencyMs: aiResult.latencyMs,
          // Envia apenas métricas — nunca o texto completo da redação.
          metricas: parsed.metricas_sistema
        });
      }

      let submissionId = null;
      let evaluationId = null;

      if (dbConnected) {
        try {
          const userLog = hasQuestion
            ? `${String(question).trim()}${hasEssay ? `\n[Trecho enviado: ${wordCount} palavras]` : ''}`
            : `[Submissão de redação - ${normalizedStage} - ${wordCount} palavras]`;

          await repository.saveMessage({
            sessionId,
            role: 'user',
            content: userLog
          });

          await repository.saveMessage({
            sessionId,
            role: 'assistant',
            content: parsed.mensagem_tutor || parsed.feedback_aluno.diagnostico_resumido,
            aiProvider: aiResult.provider,
            latencyMs: aiResult.latencyMs
          });

          // Submissão e avaliação só fazem sentido na verificação de uma redação.
          if (normalizedMode === 'verify' && hasEssay) {
            submissionId = await repository.saveSubmission({
              sessionId,
              etapa: normalizedStage,
              essayText: essay,
              wordCount,
              estimatedLines
            });

            // Avaliações parciais não têm nota total e as colunas históricas são
            // NOT NULL: persistimos só a submissão, sem inventar zero no banco.
            if (scope.complete) {
              evaluationId = await repository.saveEvaluation({
                sessionId,
                submissionId,
                aiProvider: aiResult.provider,
                aiModel: aiResult.model,
                metricas: parsed.metricas_sistema,
                latencyMs: totalLatency,
                usage: totalUsage,
                webhookStatus: webhookResult.status
              });

              if (webhookResult.status === 'failed' && evaluationId) {
                await repository.updateWebhookStatus(evaluationId, 'failed', webhookResult.error);
              }
            }
          }
        } catch (err) {
          dbWarning = `Falha ao gravar no banco: ${err.message}`;
        }
      }

      return res.json({
        sessionId,
        mode: normalizedMode,
        etapa: normalizedStage,
        etapa_efetiva: scope.effectiveStage,
        avaliacao_completa: scope.complete,
        partes_nao_avaliadas: scope.missingParts,
        nivelAluno: normalizedLevel,
        nivelAjuda: normalizedHelp,
        provider: aiResult.provider,
        model: aiResult.model,
        latencyMs: totalLatency,
        usage: totalUsage,
        textStats: { wordCount, estimatedLines },
        persistence: {
          databaseConnected: dbConnected,
          evaluationId,
          webhookStatus: webhookResult.status,
          warning: dbWarning
        },
        consistencia:
          passCount > 1 && totais.length > 0
            ? {
                passadas: passCount,
                notas: totais,
                mediana,
                variacao: Math.max(...totais) - Math.min(...totais)
              }
            : null,
        auditoria: pipeline.auditoria,
        ...parsed
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
