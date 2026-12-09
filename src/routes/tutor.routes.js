import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { createAIProvider, listProvidersStatus } from '../ai/provider-factory.js';
import { buildSystemPrompt, buildUserMessages } from '../ai/prompt-builder.js';
import { parseDualTutorResponse } from '../ai/response-parser.js';
import { dispatchSheetsWebhook } from '../integrations/sheets-webhook.js';

const VALID_STAGES = new Set(['introducao', 'desenvolvimento', 'conclusao', 'completa']);

function countWordsAndLines(text) {
  const clean = String(text || '').trim();
  if (!clean) return { wordCount: 0, estimatedLines: 0 };
  const wordCount = clean.split(/\s+/).length;
  // Estimativa conservadora de folha ENEM (~10 palavras/linha ou quebras explícitas)
  const explicitLines = clean.split(/\r?\n/).length;
  const estimatedLines = Math.max(explicitLines, Math.ceil(wordCount / 10));
  return { wordCount, estimatedLines };
}

export function createTutorRouter({ config, repository }) {
  const router = Router();

  router.get('/providers', (_req, res) => {
    res.json({
      activeProvider: config.ai.provider,
      providers: listProvidersStatus(config)
    });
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
        provider: overrideProvider,
        model: overrideModel,
        recordToSheets = true,
        history: clientHistory = []
      } = req.body || {};

      if (!essayText.trim() && !question.trim()) {
        return res.status(400).json({
          error: 'Envie o texto da redação ou uma dúvida para iniciar a tutoria.'
        });
      }

      const normalizedStage = VALID_STAGES.has(etapa) ? etapa : 'completa';
      const aiProvider = createAIProvider(config, overrideProvider, overrideModel);

      let sessionId = incomingSessionId || randomUUID();
      let dbConnected = false;
      let dbWarning = null;
      let history = Array.isArray(clientHistory) ? clientHistory : [];

      try {
        sessionId = await repository.ensureSession({
          sessionId,
          studentName: String(studentName).slice(0, 120),
          themeId: themeId ? Number(themeId) : null,
          customTheme: tema ? String(tema).slice(0, 255) : null,
          aiProvider: aiProvider.name,
          aiModel: aiProvider.model
        });
        dbConnected = true;
        const dbHistory = await repository.getSessionHistory(sessionId, 6);
        if (dbHistory.length > 0) {
          history = dbHistory;
        }
      } catch (err) {
        dbWarning = `MySQL indisponível no momento (${err.message}). Operando em modo sessão em memória.`;
      }

      const systemPrompt = buildSystemPrompt({ etapa: normalizedStage, tema });
      const messages = buildUserMessages({
        history,
        essayText,
        question,
        etapa: normalizedStage
      });

      const aiResult = await aiProvider.generate({
        systemPrompt,
        messages,
        temperature: config.ai.temperature,
        maxTokens: config.ai.maxTokens
      });

      const parsed = parseDualTutorResponse(aiResult.content);
      const { wordCount, estimatedLines } = countWordsAndLines(essayText);

      // Persistência MySQL + Disparo Webhook Google Sheets
      let submissionId = null;
      let evaluationId = null;
      let webhookResult = { status: 'skipped' };

      if (recordToSheets && essayText.trim().length > 0) {
        webhookResult = await dispatchSheetsWebhook(config.webhook, {
          timestamp: new Date().toISOString(),
          sessionId,
          studentName,
          tema: tema || 'Tema livre ENEM',
          etapa: normalizedStage,
          provider: aiResult.provider,
          model: aiResult.model,
          latencyMs: aiResult.latencyMs,
          metricas: parsed.metricas_sistema
        });
      }

      if (dbConnected) {
        try {
          const userLog = question.trim()
            ? `${question.trim()}${essayText.trim() ? `\n[Trecho enviado: ${wordCount} palavras]` : ''}`
            : `[Submissão de redação - ${normalizedStage} - ${wordCount} palavras]`;

          await repository.saveMessage({
            sessionId,
            role: 'user',
            content: userLog
          });

          await repository.saveMessage({
            sessionId,
            role: 'assistant',
            content: parsed.feedback_aluno.diagnostico_resumido,
            aiProvider: aiResult.provider,
            latencyMs: aiResult.latencyMs
          });

          if (essayText.trim()) {
            submissionId = await repository.saveSubmission({
              sessionId,
              etapa: normalizedStage,
              essayText,
              wordCount,
              estimatedLines
            });
          }

          evaluationId = await repository.saveEvaluation({
            sessionId,
            submissionId,
            aiProvider: aiResult.provider,
            aiModel: aiResult.model,
            metricas: parsed.metricas_sistema,
            latencyMs: aiResult.latencyMs,
            usage: aiResult.usage,
            webhookStatus: webhookResult.status
          });

          if (webhookResult.status === 'failed' && evaluationId) {
            await repository.updateWebhookStatus(evaluationId, 'failed', webhookResult.error);
          }
        } catch (err) {
          dbWarning = `Falha ao gravar no MySQL: ${err.message}`;
        }
      }

      return res.json({
        sessionId,
        etapa: normalizedStage,
        provider: aiResult.provider,
        model: aiResult.model,
        latencyMs: aiResult.latencyMs,
        usage: aiResult.usage,
        textStats: { wordCount, estimatedLines },
        persistence: {
          mysqlConnected: dbConnected,
          evaluationId,
          webhookStatus: webhookResult.status,
          warning: dbWarning
        },
        ...parsed
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
