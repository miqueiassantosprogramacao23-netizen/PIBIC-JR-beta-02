-- =============================================================================
-- Schema MySQL — Tutor Socrático de Redação ENEM (Nota 1000)
-- Compatível com MySQL 8+ (Local / MySQL Workbench) e MySQL em Nuvem (Aiven/TiDB)
-- =============================================================================

CREATE DATABASE IF NOT EXISTS enem_tutor_ic
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE enem_tutor_ic;

-- 0. Usuários autenticados
CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  username VARCHAR(80) NOT NULL UNIQUE,
  email VARCHAR(160) NULL UNIQUE,
  email_verified TINYINT(1) NOT NULL DEFAULT 0,
  verification_code_hash VARCHAR(255) NULL,
  verification_expires_at BIGINT NULL,
  reset_code_hash VARCHAR(255) NULL,
  reset_expires_at BIGINT NULL,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(120) NOT NULL DEFAULT 'Estudante',
  level ENUM('iniciante', 'intermediario', 'avancado') NOT NULL DEFAULT 'iniciante',
  role ENUM('student', 'researcher') NOT NULL DEFAULT 'student',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS oauth_accounts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  provider VARCHAR(32) NOT NULL,
  provider_user_id VARCHAR(190) NOT NULL,
  user_id CHAR(36) NOT NULL,
  email VARCHAR(160) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_oauth_provider_user (provider, provider_user_id),
  CONSTRAINT fk_oauth_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 1. Catálogo de temas de treino (ENEM oficiais e inéditos)
CREATE TABLE IF NOT EXISTS essay_themes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(120) NOT NULL UNIQUE,
  titulo VARCHAR(255) NOT NULL,
  eixo_tematico VARCHAR(100) NOT NULL,
  ano_referencia SMALLINT NULL,
  textos_motivadores_resumo TEXT NULL,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2. Sessões de estudo do aluno
CREATE TABLE IF NOT EXISTS tutor_sessions (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NULL,
  student_name VARCHAR(120) NOT NULL DEFAULT 'Estudante',
  theme_id INT NULL,
  custom_theme VARCHAR(255) NULL,
  ai_provider VARCHAR(30) NOT NULL DEFAULT 'groq',
  ai_model VARCHAR(120) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_sessions_theme
    FOREIGN KEY (theme_id) REFERENCES essay_themes(id)
    ON DELETE SET NULL
) ENGINE=InnoDB;

-- 3. Submissões / rascunhos de redação
CREATE TABLE IF NOT EXISTS essay_submissions (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  session_id CHAR(36) NOT NULL,
  etapa ENUM('introducao', 'desenvolvimento', 'conclusao', 'completa') NOT NULL DEFAULT 'completa',
  essay_text LONGTEXT NOT NULL,
  word_count INT NOT NULL DEFAULT 0,
  estimated_lines INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_submissions_session (session_id, created_at),
  CONSTRAINT fk_submissions_session
    FOREIGN KEY (session_id) REFERENCES tutor_sessions(id)
    ON DELETE CASCADE
) ENGINE=InnoDB;

-- 4. Histórico da conversa socrática
CREATE TABLE IF NOT EXISTS tutor_messages (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  session_id CHAR(36) NOT NULL,
  role ENUM('user', 'assistant') NOT NULL,
  content TEXT NOT NULL,
  ai_provider VARCHAR(30) NULL,
  latency_ms INT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_messages_session (session_id, created_at),
  CONSTRAINT fk_messages_session
    FOREIGN KEY (session_id) REFERENCES tutor_sessions(id)
    ON DELETE CASCADE
) ENGINE=InnoDB;

-- 5. Avaliações estruturadas C1-C5 e tabulação de erros (núcleo da IC)
CREATE TABLE IF NOT EXISTS competency_evaluations (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  session_id CHAR(36) NOT NULL,
  submission_id BIGINT NULL,
  ai_provider VARCHAR(30) NOT NULL,
  ai_model VARCHAR(120) NOT NULL,
  nota_c1 SMALLINT NOT NULL,
  nota_c2 SMALLINT NOT NULL,
  nota_c3 SMALLINT NOT NULL,
  nota_c4 SMALLINT NOT NULL,
  nota_c5 SMALLINT NOT NULL,
  nota_total SMALLINT NOT NULL,
  risco_nota_zero TINYINT(1) NOT NULL DEFAULT 0,
  motivo_zero VARCHAR(255) NULL,
  operadores_interparagrafos TINYINT NOT NULL DEFAULT 0,
  elementos_c5_json JSON NOT NULL,
  erros_json JSON NOT NULL,
  latency_ms INT NOT NULL DEFAULT 0,
  prompt_tokens INT NULL,
  completion_tokens INT NULL,
  webhook_status ENUM('pending', 'sent', 'skipped', 'failed') NOT NULL DEFAULT 'pending',
  webhook_error VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_eval_session (session_id, created_at),
  INDEX idx_eval_total (nota_total),
  CONSTRAINT fk_eval_session
    FOREIGN KEY (session_id) REFERENCES tutor_sessions(id)
    ON DELETE CASCADE,
  CONSTRAINT fk_eval_submission
    FOREIGN KEY (submission_id) REFERENCES essay_submissions(id)
    ON DELETE SET NULL
) ENGINE=InnoDB;

-- 6. Dados iniciais de temas ENEM para treino imediato
INSERT IGNORE INTO essay_themes (slug, titulo, eixo_tematico, ano_referencia, textos_motivadores_resumo) VALUES
  ('enem-2025-envelhecimento', 'Perspectivas acerca do envelhecimento na sociedade brasileira', 'Trabalho, Envelhecimento e Dignidade Humana', 2025, 'Crescimento acelerado da população idosa no Brasil, desafios previdenciários, saúde geriátrica e combate ao etarismo.'),
  ('enem-2024-heranca-africana', 'Desafios para a valorização da herança africana no Brasil', 'Desigualdade, Racismo e Invisibilidade Social', 2024, 'Apagamento histórico, Lei 10.639/03, preservação de patrimônios culturais e religiões de matriz africana.'),
  ('enem-2023-trabalho-cuidado', 'Desafios para o enfrentamento da invisibilidade do trabalho de cuidado realizado pela mulher no Brasil', 'Estado, Cidadania e Direitos', 2023, 'Sobrecarga feminina em atividades domésticas e de cuidado não remuneradas, ausência de creches e amparo estatal.'),
  ('tema-inedito-ia-educacao', 'Caminhos para democratizar e regulamentar o uso da Inteligência Artificial na educação básica brasileira', 'Cultura, Tecnologia e Educação', NULL, 'Desigualdade de acesso digital, formação docente, letramento crítico e ética no uso de LLMs nas escolas públicas.');
