import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const INITIAL_THEMES = [
  [
    'enem-2025-envelhecimento',
    'Perspectivas acerca do envelhecimento na sociedade brasileira',
    'Trabalho, Envelhecimento e Dignidade Humana',
    2025,
    'Crescimento acelerado da população idosa no Brasil, desafios previdenciários, saúde geriátrica e combate ao etarismo.'
  ],
  [
    'enem-2024-heranca-africana',
    'Desafios para a valorização da herança africana no Brasil',
    'Desigualdade, Racismo e Invisibilidade Social',
    2024,
    'Apagamento histórico, Lei 10.639/03, preservação de patrimônios culturais e religiões de matriz africana.'
  ],
  [
    'enem-2023-trabalho-cuidado',
    'Desafios para o enfrentamento da invisibilidade do trabalho de cuidado realizado pela mulher no Brasil',
    'Estado, Cidadania e Direitos',
    2023,
    'Sobrecarga feminina em atividades domésticas e de cuidado não remuneradas, ausência de creches e amparo estatal.'
  ],
  [
    'tema-inedito-ia-educacao',
    'Caminhos para democratizar e regulamentar o uso da Inteligência Artificial na educação básica brasileira',
    'Cultura, Tecnologia e Educação',
    null,
    'Desigualdade de acesso digital, formação docente, letramento crítico e ética no uso de LLMs nas escolas públicas.'
  ]
];

export class SqliteEssayRepository {
  constructor(dbConfig) {
    this.sqlitePath = dbConfig.sqlitePath || './data/enem_tutor.db';
    this.db = null;
  }

  getDb() {
    if (this.db) return this.db;
    if (this.sqlitePath !== ':memory:') {
      mkdirSync(dirname(this.sqlitePath), { recursive: true });
    }
    this.db = new DatabaseSync(this.sqlitePath);
    this.initSchema();
    return this.db;
  }

  initSchema() {
    const db = this.db;
    db.exec(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        email TEXT NULL UNIQUE,
        email_verified INTEGER NOT NULL DEFAULT 0,
        verification_code_hash TEXT NULL,
        verification_expires_at INTEGER NULL,
        reset_code_hash TEXT NULL,
        reset_expires_at INTEGER NULL,
        password_hash TEXT NOT NULL,
        display_name TEXT NOT NULL DEFAULT 'Estudante',
        level TEXT NOT NULL DEFAULT 'iniciante',
        role TEXT NOT NULL DEFAULT 'student',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS oauth_accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        provider TEXT NOT NULL,
        provider_user_id TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        email TEXT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(provider, provider_user_id)
      );

      CREATE TABLE IF NOT EXISTS essay_themes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL UNIQUE,
        titulo TEXT NOT NULL,
        eixo_tematico TEXT NOT NULL,
        ano_referencia INTEGER NULL,
        textos_motivadores_resumo TEXT NULL,
        ativo INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS tutor_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
        student_name TEXT NOT NULL DEFAULT 'Estudante',
        theme_id INTEGER NULL REFERENCES essay_themes(id) ON DELETE SET NULL,
        custom_theme TEXT NULL,
        ai_provider TEXT NOT NULL DEFAULT 'groq',
        ai_model TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS essay_submissions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL REFERENCES tutor_sessions(id) ON DELETE CASCADE,
        etapa TEXT NOT NULL DEFAULT 'completa',
        essay_text TEXT NOT NULL,
        word_count INTEGER NOT NULL DEFAULT 0,
        estimated_lines INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS tutor_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL REFERENCES tutor_sessions(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        ai_provider TEXT NULL,
        latency_ms INTEGER NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS competency_evaluations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL REFERENCES tutor_sessions(id) ON DELETE CASCADE,
        submission_id INTEGER NULL REFERENCES essay_submissions(id) ON DELETE SET NULL,
        ai_provider TEXT NOT NULL,
        ai_model TEXT NOT NULL,
        nota_c1 INTEGER NOT NULL,
        nota_c2 INTEGER NOT NULL,
        nota_c3 INTEGER NOT NULL,
        nota_c4 INTEGER NOT NULL,
        nota_c5 INTEGER NOT NULL,
        nota_total INTEGER NOT NULL,
        risco_nota_zero INTEGER NOT NULL DEFAULT 0,
        motivo_zero TEXT NULL,
        operadores_interparagrafos INTEGER NOT NULL DEFAULT 0,
        elementos_c5_json TEXT NOT NULL,
        erros_json TEXT NOT NULL,
        latency_ms INTEGER NOT NULL DEFAULT 0,
        prompt_tokens INTEGER NULL,
        completion_tokens INTEGER NULL,
        webhook_status TEXT NOT NULL DEFAULT 'pending',
        webhook_error TEXT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    const insertTheme = db.prepare(`
      INSERT OR IGNORE INTO essay_themes
        (slug, titulo, eixo_tematico, ano_referencia, textos_motivadores_resumo)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const row of INITIAL_THEMES) {
      insertTheme.run(...row);
    }

    // Migração segura para bancos SQLite já existentes sem user_id
    const cols = db.prepare('PRAGMA table_info(tutor_sessions)').all();
    if (!cols.some((c) => c.name === 'user_id')) {
      db.exec('ALTER TABLE tutor_sessions ADD COLUMN user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL;');
    }

    const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    if (!userCols.includes('email')) db.exec('ALTER TABLE users ADD COLUMN email TEXT NULL;');
    if (!userCols.includes('email_verified')) db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;');
    if (!userCols.includes('verification_code_hash')) db.exec('ALTER TABLE users ADD COLUMN verification_code_hash TEXT NULL;');
    if (!userCols.includes('verification_expires_at')) db.exec('ALTER TABLE users ADD COLUMN verification_expires_at INTEGER NULL;');
    if (!userCols.includes('reset_code_hash')) db.exec('ALTER TABLE users ADD COLUMN reset_code_hash TEXT NULL;');
    if (!userCols.includes('reset_expires_at')) db.exec('ALTER TABLE users ADD COLUMN reset_expires_at INTEGER NULL;');
  }

  async checkHealth() {
    try {
      const db = this.getDb();
      db.prepare('SELECT 1 AS ok').get();
      return { connected: true, engine: 'sqlite', error: null };
    } catch (error) {
      return { connected: false, engine: 'sqlite', error: error.message };
    }
  }

  async close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  async listThemes() {
    const db = this.getDb();
    return db
      .prepare(
        'SELECT id, slug, titulo, eixo_tematico, ano_referencia, textos_motivadores_resumo FROM essay_themes WHERE ativo = 1 ORDER BY ano_referencia DESC, id ASC'
      )
      .all();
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
    const db = this.getDb();
    const id = randomUUID();
    db.prepare(
      `INSERT INTO users (
        id, username, email, email_verified, verification_code_hash, verification_expires_at,
        password_hash, display_name, level, role
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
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
    const db = this.getDb();
    const row = db
      .prepare(
        `SELECT id, username, email, email_verified, verification_code_hash, verification_expires_at,
                reset_code_hash, reset_expires_at, password_hash, display_name, level, role
         FROM users WHERE username = ?`
      )
      .get(username);
    if (!row) return null;
    return {
      id: row.id,
      username: row.username,
      email: row.email,
      emailVerified: Boolean(row.email_verified),
      verificationCodeHash: row.verification_code_hash,
      verificationExpiresAt: row.verification_expires_at,
      resetCodeHash: row.reset_code_hash,
      resetExpiresAt: row.reset_expires_at,
      passwordHash: row.password_hash,
      displayName: row.display_name,
      level: row.level,
      role: row.role
    };
  }

  async findUserByEmail(email) {
    const db = this.getDb();
    const row = db
      .prepare(
        `SELECT id, username, email, email_verified, verification_code_hash, verification_expires_at,
                reset_code_hash, reset_expires_at, password_hash, display_name, level, role
         FROM users WHERE email = ?`
      )
      .get(email);
    if (!row) return null;
    return {
      id: row.id,
      username: row.username,
      email: row.email,
      emailVerified: Boolean(row.email_verified),
      verificationCodeHash: row.verification_code_hash,
      verificationExpiresAt: row.verification_expires_at,
      resetCodeHash: row.reset_code_hash,
      resetExpiresAt: row.reset_expires_at,
      passwordHash: row.password_hash,
      displayName: row.display_name,
      level: row.level,
      role: row.role
    };
  }

  async findUserById(id) {
    const db = this.getDb();
    const row = db
      .prepare('SELECT id, username, email, email_verified, display_name, level, role FROM users WHERE id = ?')
      .get(id);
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
    const db = this.getDb();
    db.prepare(
      'UPDATE users SET verification_code_hash = ?, verification_expires_at = ? WHERE id = ?'
    ).run(codeHash, expiresAt, userId);
  }

  async markEmailVerified(userId) {
    const db = this.getDb();
    db.prepare(
      'UPDATE users SET email_verified = 1, verification_code_hash = NULL, verification_expires_at = NULL WHERE id = ?'
    ).run(userId);
  }

  async findOAuthAccount(provider, providerUserId) {
    const db = this.getDb();
    const row = db
      .prepare(
        `SELECT id, provider, provider_user_id, user_id, email, created_at
         FROM oauth_accounts WHERE provider = ? AND provider_user_id = ?`
      )
      .get(provider, providerUserId);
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
    const db = this.getDb();
    try {
      db.prepare(
        `INSERT INTO oauth_accounts (provider, provider_user_id, user_id, email)
         VALUES (?, ?, ?, ?)`
      ).run(provider, providerUserId, userId, email || null);
    } catch (error) {
      // Corrida no primeiro login: outra requisição já vinculou a mesma conta.
      const existing = await this.findOAuthAccount(provider, providerUserId);
      if (existing) return existing;
      throw error;
    }
    return this.findOAuthAccount(provider, providerUserId);
  }

  async deleteUserById(userId) {
    const db = this.getDb();
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  }

  async setResetCode(userId, codeHash, expiresAt) {
    const db = this.getDb();
    db.prepare(
      'UPDATE users SET reset_code_hash = ?, reset_expires_at = ? WHERE id = ?'
    ).run(codeHash, expiresAt, userId);
  }

  async updatePassword(userId, passwordHash) {
    const db = this.getDb();
    db.prepare(
      'UPDATE users SET password_hash = ?, reset_code_hash = NULL, reset_expires_at = NULL WHERE id = ?'
    ).run(passwordHash, userId);
  }

  async ensureSession({ sessionId, userId = null, studentName, themeId, customTheme, aiProvider, aiModel }) {
    const db = this.getDb();
    const id = sessionId || randomUUID();
    const existing = db.prepare('SELECT id FROM tutor_sessions WHERE id = ?').get(id);

    if (!existing) {
      db.prepare(
        `INSERT INTO tutor_sessions (id, user_id, student_name, theme_id, custom_theme, ai_provider, ai_model)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(id, userId || null, studentName || 'Estudante', themeId || null, customTheme || null, aiProvider, aiModel);
    } else {
      db.prepare(
        "UPDATE tutor_sessions SET user_id = COALESCE(user_id, ?), ai_provider = ?, ai_model = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(userId || null, aiProvider, aiModel, id);
    }
    return id;
  }

  async getSessionHistory(sessionId, limit = 10) {
    const db = this.getDb();
    const rows = db
      .prepare(
        `SELECT role, content, ai_provider, latency_ms, created_at
         FROM tutor_messages
         WHERE session_id = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(sessionId, limit);
    return rows.reverse();
  }

  async saveMessage({ sessionId, role, content, aiProvider = null, latencyMs = null }) {
    const db = this.getDb();
    db.prepare(
      `INSERT INTO tutor_messages (session_id, role, content, ai_provider, latency_ms)
       VALUES (?, ?, ?, ?, ?)`
    ).run(sessionId, role, content, aiProvider, latencyMs);
  }

  async saveSubmission({ sessionId, etapa, essayText, wordCount, estimatedLines }) {
    const db = this.getDb();
    const result = db
      .prepare(
        `INSERT INTO essay_submissions (session_id, etapa, essay_text, word_count, estimated_lines)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(sessionId, etapa, essayText, wordCount, estimatedLines);
    return Number(result.lastInsertRowid);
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
    const db = this.getDb();
    const result = db
      .prepare(
        `INSERT INTO competency_evaluations (
          session_id, submission_id, ai_provider, ai_model,
          nota_c1, nota_c2, nota_c3, nota_c4, nota_c5, nota_total,
          risco_nota_zero, motivo_zero, operadores_interparagrafos,
          elementos_c5_json, erros_json, latency_ms, prompt_tokens, completion_tokens, webhook_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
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
      );
    return Number(result.lastInsertRowid);
  }

  async updateWebhookStatus(evaluationId, status, errorMessage = null) {
    const db = this.getDb();
    db.prepare('UPDATE competency_evaluations SET webhook_status = ?, webhook_error = ? WHERE id = ?').run(
      status,
      errorMessage ? String(errorMessage).slice(0, 255) : null,
      evaluationId
    );
  }

  async getDashboardMetrics() {
    const db = this.getDb();
    const summary = db
      .prepare(
        `SELECT
          COUNT(*) AS total_avaliacoes,
          ROUND(COALESCE(AVG(nota_total), 0), 1) AS media_geral,
          ROUND(COALESCE(AVG(nota_c1), 0), 1) AS media_c1,
          ROUND(COALESCE(AVG(nota_c2), 0), 1) AS media_c2,
          ROUND(COALESCE(AVG(nota_c3), 0), 1) AS media_c3,
          ROUND(COALESCE(AVG(nota_c4), 0), 1) AS media_c4,
          ROUND(COALESCE(AVG(nota_c5), 0), 1) AS media_c5,
          ROUND(COALESCE(AVG(latency_ms), 0), 0) AS latencia_media_ms,
          COALESCE(SUM(risco_nota_zero), 0) AS alertas_zero
        FROM competency_evaluations`
      )
      .get();

    const recent = db
      .prepare(
        `SELECT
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
        LIMIT 25`
      )
      .all();

    const errorCounts = new Map();
    for (const row of recent) {
      let erros = [];
      try {
        erros = JSON.parse(row.erros_json || '[]');
      } catch {
        erros = [];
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

    return { summary, topErros, recent };
  }
}
