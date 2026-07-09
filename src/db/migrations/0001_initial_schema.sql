-- ============================================================
-- QuranicBeliefs CMS — Initial schema (Layer 1)
--
-- This file is the source of truth for the v1.1 schema. Hand-maintained
-- to ensure correct creation order, indexes, and foreign-key constraints
-- across cross-referencing tables.
--
-- Run via: npm run db:migrate
-- ============================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ============================================================
-- 1. users (created first — others reference it)
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  display_name VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255),
  role ENUM('admin', 'composer', 'scholar', 'senior_scholar') NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at DATETIME,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by INT,
  UNIQUE KEY uk_users_email (email),
  INDEX idx_users_role (role),
  INDEX idx_users_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Self-referential FK on created_by added after table exists
ALTER TABLE users
  ADD CONSTRAINT fk_users_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

-- ============================================================
-- 2. projects
-- ============================================================
CREATE TABLE IF NOT EXISTS projects (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(64) NOT NULL,
  name_en VARCHAR(255) NOT NULL,
  name_ur VARCHAR(255),
  description_en TEXT,
  description_ur TEXT,
  primary_lang ENUM('en', 'ur') NOT NULL DEFAULT 'ur',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by INT NOT NULL,
  UNIQUE KEY uk_projects_slug (slug),
  CONSTRAINT fk_projects_created_by FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 3. user_project_roles
-- ============================================================
CREATE TABLE IF NOT EXISTS user_project_roles (
  user_id INT NOT NULL,
  project_id INT NOT NULL,
  role ENUM('composer', 'scholar', 'senior_scholar', 'viewer') NOT NULL,
  granted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  granted_by INT NOT NULL,
  PRIMARY KEY (user_id, project_id),
  CONSTRAINT fk_upr_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_upr_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_upr_granted_by FOREIGN KEY (granted_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 4. sessions
-- ============================================================
CREATE TABLE IF NOT EXISTS sessions (
  id VARCHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ip_address VARCHAR(45),
  user_agent VARCHAR(255),
  INDEX idx_sessions_user (user_id),
  INDEX idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 5. magic_links
-- ============================================================
CREATE TABLE IF NOT EXISTS magic_links (
  token VARCHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  used_at DATETIME,
  purpose ENUM('login', 'invite', 'reset') NOT NULL DEFAULT 'login',
  INDEX idx_magic_expires (expires_at),
  INDEX idx_magic_user (user_id),
  CONSTRAINT fk_magic_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 6. questions (container per v1.1)
-- ============================================================
CREATE TABLE IF NOT EXISTS questions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  display_id VARCHAR(32) NOT NULL,
  legacy_id VARCHAR(64),
  question_ur TEXT,
  question_en TEXT,
  category_slug VARCHAR(64),
  category_ur VARCHAR(255),
  category_en VARCHAR(255),
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME,
  UNIQUE KEY uk_question_display_per_project (project_id, display_id),
  INDEX idx_q_project (project_id),
  CONSTRAINT fk_q_project FOREIGN KEY (project_id) REFERENCES projects(id),
  CONSTRAINT fk_q_created_by FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 7. answers (NEW per v1.1)
-- ============================================================
CREATE TABLE IF NOT EXISTS answers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  question_id INT NOT NULL,
  position INT NOT NULL DEFAULT 0,
  display_suffix VARCHAR(8),
  source_discipline ENUM('tafseer', 'hadith', 'fiqh', 'aqeedah', 'general') NOT NULL DEFAULT 'general',
  primary_source VARCHAR(255),
  state ENUM('draft', 'scholar_review', 'senior_review', 'admin_review', 'rework', 'approved', 'published') NOT NULL DEFAULT 'draft',
  short_answer_ur TEXT,
  short_answer_en TEXT,
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  current_owner INT,
  approved_at DATETIME,
  approved_by INT,
  published_at DATETIME,
  last_updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME,
  INDEX idx_a_question (question_id, position),
  INDEX idx_a_state (state),
  INDEX idx_a_owner_state (current_owner, state),
  INDEX idx_a_published (state, published_at),
  INDEX idx_a_discipline (source_discipline),
  CONSTRAINT fk_a_question FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  CONSTRAINT fk_a_created_by FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_a_current_owner FOREIGN KEY (current_owner) REFERENCES users(id),
  CONSTRAINT fk_a_approved_by FOREIGN KEY (approved_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 8. evidence_blocks (parent now = answer)
-- ============================================================
CREATE TABLE IF NOT EXISTS evidence_blocks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  answer_id INT NOT NULL,
  position INT NOT NULL,
  arabic_text TEXT,
  ayah_ref_pretty VARCHAR(255),
  surah_number INT,
  ayah_number INT,
  translation_ur TEXT,
  translation_en TEXT,
  translation_source VARCHAR(255),
  tafseer_ur TEXT,
  tafseer_en TEXT,
  tafseer_source_ur VARCHAR(512),
  tafseer_source_en VARCHAR(512),
  added_by_reviewer BOOLEAN NOT NULL DEFAULT FALSE,
  added_by INT,
  added_at DATETIME,
  INDEX idx_eb_answer_pos (answer_id, position),
  CONSTRAINT fk_eb_answer FOREIGN KEY (answer_id) REFERENCES answers(id) ON DELETE CASCADE,
  CONSTRAINT fk_eb_added_by FOREIGN KEY (added_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 9. variations (parent now = answer)
-- ============================================================
CREATE TABLE IF NOT EXISTS variations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  answer_id INT NOT NULL,
  position INT NOT NULL,
  variation_type VARCHAR(32),
  text_ur TEXT,
  text_en TEXT,
  INDEX idx_var_answer (answer_id),
  CONSTRAINT fk_var_answer FOREIGN KEY (answer_id) REFERENCES answers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 10. tags
-- ============================================================
CREATE TABLE IF NOT EXISTS tags (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  slug VARCHAR(64) NOT NULL,
  name_ur VARCHAR(255),
  name_en VARCHAR(255),
  UNIQUE KEY uk_tag_slug_per_project (project_id, slug),
  CONSTRAINT fk_tag_project FOREIGN KEY (project_id) REFERENCES projects(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 11. question_tags
-- ============================================================
CREATE TABLE IF NOT EXISTS question_tags (
  question_id INT NOT NULL,
  tag_id INT NOT NULL,
  PRIMARY KEY (question_id, tag_id),
  CONSTRAINT fk_qt_question FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  CONSTRAINT fk_qt_tag FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 12. related_questions
-- ============================================================
CREATE TABLE IF NOT EXISTS related_questions (
  question_id INT NOT NULL,
  related_question_id INT NOT NULL,
  position INT NOT NULL DEFAULT 0,
  PRIMARY KEY (question_id, related_question_id),
  CONSTRAINT fk_rq_q FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  CONSTRAINT fk_rq_related FOREIGN KEY (related_question_id) REFERENCES questions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 13. state_transitions (per-answer per v1.1)
-- ============================================================
CREATE TABLE IF NOT EXISTS state_transitions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  answer_id INT NOT NULL,
  from_state VARCHAR(32),
  to_state VARCHAR(32) NOT NULL,
  transitioned_by INT NOT NULL,
  transitioned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  note TEXT,
  INDEX idx_st_answer_time (answer_id, transitioned_at),
  INDEX idx_st_user_time (transitioned_by, transitioned_at),
  CONSTRAINT fk_st_answer FOREIGN KEY (answer_id) REFERENCES answers(id) ON DELETE CASCADE,
  CONSTRAINT fk_st_user FOREIGN KEY (transitioned_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 14. flags
-- ============================================================
CREATE TABLE IF NOT EXISTS flags (
  id INT AUTO_INCREMENT PRIMARY KEY,
  question_id INT NOT NULL,
  answer_id INT NOT NULL,
  severity ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL') NOT NULL,
  category VARCHAR(64) NOT NULL,
  target_section VARCHAR(32),
  original_text TEXT,
  suggestion_text TEXT,
  rationale TEXT NOT NULL,
  raised_by INT NOT NULL,
  raised_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_by INT,
  resolved_at DATETIME,
  resolution_action ENUM('accepted', 'edited', 'returned', 'admin_referral'),
  resolution_note TEXT,
  INDEX idx_flag_q (question_id),
  INDEX idx_flag_a_resolved (answer_id, resolved_at),
  CONSTRAINT fk_flag_question FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  CONSTRAINT fk_flag_answer FOREIGN KEY (answer_id) REFERENCES answers(id) ON DELETE CASCADE,
  CONSTRAINT fk_flag_raised_by FOREIGN KEY (raised_by) REFERENCES users(id),
  CONSTRAINT fk_flag_resolved_by FOREIGN KEY (resolved_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
