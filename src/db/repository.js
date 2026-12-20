import { randomUUID } from 'node:crypto';
import { getDbPool } from './pool.js';

export class EssayRepository {
  constructor(dbConfig) {
    this.dbConfig = dbConfig;
  }

  get pool() {
    return getDbPool(this.dbConfig);
  }

  async listThemes() {
    const [rows] = await this.pool.query(
      'SELECT id, slug, titulo, eixo_tematico, ano_referencia, textos_motivadores_resumo FROM essay_themes WHERE ativo = 1 ORDER BY ano_referencia DESC, id ASC'
    );
    return rows;
  }

  async createUser({
    username,
    email = null,
    passwordHash,
    displayName,
    level = 'iniciante',
    role = 'student',
    emailVerified = false,
    verificationCodeHash = null,
    verificationExpiresAt = null
  }) {
    const id = randomUUID();
    await this.pool.query(
      `INSERT INTO users (
        id, username, email, email_verified, verification_code_hash, verification_expires_at,
        password_hash, display_name, level, role
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        username,
        email || null,
        emailVerified ? 1 : 0,
        verificationCodeHash,
        verificationExpiresAt,
        passwordHash,
        displayName || username,
        level,
        role
      ]
    );
    return {
      id,
      username,
      email,
      emailVerified: Boolean(emailVerified),
      displayName: displayName || username,
      level,
      role
    };
  }

  async findUserByUsername(username) {
    const [rows] = await this.pool.query(
      `SELECT id, username, email, email_verified, verification_code_hash, verification_expires_at,
              reset_code_hash, reset_expires_at, password_hash, display_name, level, role
       FROM users WHERE username = ?`,
      [username]
    );
    const row = rows[0];
    if (!row) return null;
    return this.mapUserRow(row);
  }

  async findUserByEmail(email) {
    const [rows] = await this.pool.query(
      `SELECT id, username, email, email_verified, verification_code_hash, verification_expires_at,
              reset_code_hash, reset_expires_at, password_hash, display_name, level, role
       FROM users WHERE email = ?`,
      [email]
    );
    const row = rows[0];
    if (!row) return null;
    return this.mapUserRow(row);
  }

  mapUserRow(row) {
    return {
      id: row.id,
      username: row.username,
      email: row.email,
      emailVerified: Boolean(row.email_verified),
      verificationCodeHash: row.verification_code_hash,
      verificationExpiresAt: row.verification_expires_at !== null ? Number(row.verification_expires_at) : null,
      resetCodeHash: row.reset_code_hash,
      resetExpiresAt: row.reset_expires_at !== null ? Number(row.reset_expires_at) : null,
      passwordHash: row.password_hash,
      displayName: row.display_name,
      level: row.level,
      role: row.role
    };
  }

  async findUserById(id) {
    const [rows] = await this.pool.query(
      'SELECT id, username, email, email_verified, display_name, level, role FROM users WHERE id = ?',
      [id]
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      username: row.username,
      email: row.email,
      emailVerified: Boolean(row.email_verified),
      displayName: row.display_name,
      level: row.level,
      role: row.role
    };
  }

  async setVerificationCode(userId, codeHash, expiresAt) {
    await this.pool.query(
      'UPDATE users SET verification_code_hash = ?, verification_expires_at = ? WHERE id = ?',
      [codeHash, expiresAt, userId]
    );
  }

  async markEmailVerified(userId) {
    await this.pool.query(
      'UPDATE users SET email_verified = 1, verification_code_hash = NULL, verification_expires_at = NULL WHERE id = ?',
      [userId]
    );
  }

  async findOAuthAccount(provider, providerUserId) {
    const [rows] = await this.pool.query(
      `SELECT id, provider, provider_user_id, user_id, email, created_at
       FROM oauth_accounts WHERE provider = ? AND provider_user_id = ?`,
      [provider, providerUserId]
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      provider: row.provider,
      providerUserId: row.provider_user_id,
      userId: row.user_id,
      email: row.email,
      createdAt: row.created_at
    };
  }

  async createOAuthAccount({ provider, providerUserId, userId, email = null }) {
    try {
      await this.pool.query(
        `INSERT INTO oauth_accounts (provider, provider_user_id, user_id, email)
         VALUES (?, ?, ?, ?)`,
        [provider, providerUserId, userId, email || null]
      );
    } catch (error) {
      if (error?.code !== 'ER_DUP_ENTRY') throw error;
      const existing = await this.findOAuthAccount(provider, providerUserId);
      if (existing) return existing;
      throw error;
    }
    return this.findOAuthAccount(provider, providerUserId);
  }

  async deleteUserById(userId) {
    await this.pool.query('DELETE FROM users WHERE id = ?', [userId]);
  }

  async setResetCode(userId, codeHash, expiresAt) {
    await this.pool.query(
      'UPDATE users SET reset_code_hash = ?, reset_expires_at = ? WHERE id = ?',
      [codeHash, expiresAt, userId]
    );
  }

  async updatePassword(userId, passwordHash) {
    await this.pool.query(
      'UPDATE users SET password_hash = ?, reset_code_hash = NULL, reset_expires_at = NULL WHERE id = ?',
      [passwordHash, userId]
    );
  }

  async ensureSession({ sessionId, userId = null, studentName, themeId, customTheme, aiProvider, aiModel }) {
    const id = sessionId || randomUUID();
    const [existing] = await this.pool.query(
      'SELECT id FROM tutor_sessions WHERE id = ?',
      [id]
    );

    if (existing.length === 0) {
      await this.pool.query(
        `INSERT INTO tutor_sessions (id, user_id, student_name, theme_id, custom_theme, ai_provider, ai_model)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, userId || null, studentName || 'Estudante', themeId || null, customTheme || null, aiProvider, aiModel]
      );
    } else {
      await this.pool.query(
        'UPDATE tutor_sessions SET user_id = COALESCE(user_id, ?), ai_provider = ?, ai_model = ? WHERE id = ?',
        [userId || null, aiProvider, aiModel, id]
      );
    }
    return id;
  }

  async getSessionHistory(sessionId, limit = 10) {
    const [rows] = await this.pool.query(
      `SELECT role, content, ai_provider, latency_ms, created_at
       FROM tutor_messages
       WHERE session_id = ?
       ORDER BY id DESC
       LIMIT ?`,
      [sessionId, limit]
    );
    return rows.reverse();
  }

  async saveMessage({ sessionId, role, content, aiProvider = null, latencyMs = null }) {
    await this.pool.query(
      `INSERT INTO tutor_messages (session_id, role, content, ai_provider, latency_ms)
       VALUES (?, ?, ?, ?, ?)`,
      [sessionId, role, content, aiProvider, latencyMs]
    );
  }

  async saveSubmission({ sessionId, etapa, essayText, wordCount, estimatedLines }) {
    const [result] = await this.pool.query(
      `INSERT INTO essay_submissions (session_id, etapa, essay_text, word_count, estimated_lines)
       VALUES (?, ?, ?, ?, ?)`,
      [sessionId, etapa, essayText, wordCount, estimatedLines]
    );
    return result.insertId;
  }

  async saveEvaluation({
    sessionId,
    submissionId,
    aiProvider,
    aiModel,
    metricas,
    latencyMs,
    usage,
    webhookStatus
  }) {
    const [result] = await this.pool.query(
      `INSERT INTO competency_evaluations (
        session_id, submission_id, ai_provider, ai_model,
        nota_c1, nota_c2, nota_c3, nota_c4, nota_c5, nota_total,
        risco_nota_zero, motivo_zero, operadores_interparagrafos,
        elementos_c5_json, erros_json, latency_ms, prompt_tokens, completion_tokens, webhook_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sessionId,
        submissionId || null,
        aiProvider,
        aiModel,
        metricas.nota_c1,
        metricas.nota_c2,
        metricas.nota_c3,
        metricas.nota_c4,
        metricas.nota_c5,
        metricas.nota_total,
        metricas.risco_nota_zero ? 1 : 0,
        metricas.motivo_zero || null,
        metricas.operadores_interparagrafos || 0,
        JSON.stringify(metricas.elementos_c5_presentes),
        JSON.stringify(metricas.erros_categorizados),
        latencyMs,
        usage?.promptTokens ?? null,
        usage?.completionTokens ?? null,
        webhookStatus
      ]
    );
    return result.insertId;
  }

  async updateWebhookStatus(evaluationId, status, errorMessage = null) {
    await this.pool.query(
      'UPDATE competency_evaluations SET webhook_status = ?, webhook_error = ? WHERE id = ?',
      [status, errorMessage ? String(errorMessage).slice(0, 255) : null, evaluationId]
    );
  }

  async getDashboardMetrics() {
    const [[summary]] = await this.pool.query(`
      SELECT
        COUNT(*) AS total_avaliacoes,
        ROUND(AVG(nota_total), 1) AS media_geral,
        ROUND(AVG(nota_c1), 1) AS media_c1,
        ROUND(AVG(nota_c2), 1) AS media_c2,
        ROUND(AVG(nota_c3), 1) AS media_c3,
        ROUND(AVG(nota_c4), 1) AS media_c4,
        ROUND(AVG(nota_c5), 1) AS media_c5,
        ROUND(AVG(latency_ms), 0) AS latencia_media_ms,
        SUM(risco_nota_zero) AS alertas_zero
      FROM competency_evaluations
    `);

    const [recent] = await this.pool.query(`
      SELECT
        e.id,
        s.student_name,
        COALESCE(t.titulo, s.custom_theme, 'Tema livre') AS tema,
        e.ai_provider,
        e.nota_c1, e.nota_c2, e.nota_c3, e.nota_c4, e.nota_c5, e.nota_total,
        e.erros_json,
        e.latency_ms,
        e.webhook_status,
        e.created_at
      FROM competency_evaluations e
      JOIN tutor_sessions s ON s.id = e.session_id
      LEFT JOIN essay_themes t ON t.id = s.theme_id
      ORDER BY e.id DESC
      LIMIT 25
    `);

    // Agrega frequência de códigos de erro no backend de forma compatível com MySQL 8+
    const errorCounts = new Map();
    for (const row of recent) {
      let erros = row.erros_json;
      if (typeof erros === 'string') {
        try {
          erros = JSON.parse(erros);
        } catch {
          erros = [];
        }
      }
      if (Array.isArray(erros)) {
        for (const err of erros) {
          const key = `${err.competencia || 'GERAL'}::${err.codigo_erro || 'OUTRO'}`;
          const current = errorCounts.get(key) || {
            competencia: err.competencia || 'GERAL',
            codigo_erro: err.codigo_erro || 'OUTRO',
            ocorrencias: 0
          };
          current.ocorrencias += 1;
          errorCounts.set(key, current);
        }
      }
    }

    const topErros = Array.from(errorCounts.values())
      .sort((a, b) => b.ocorrencias - a.ocorrencias)
      .slice(0, 10);

    return {
      summary: summary || {
        total_avaliacoes: 0,
        media_geral: 0,
        media_c1: 0,
        media_c2: 0,
        media_c3: 0,
        media_c4: 0,
        media_c5: 0,
        latencia_media_ms: 0,
        alertas_zero: 0
      },
      topErros,
      recent
    };
  }
}
