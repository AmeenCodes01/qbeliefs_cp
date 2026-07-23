-- ============================================================
-- 0005_add_lessons.sql  (G1: generic-content step 1 — "lesson" type)
-- Lessons are self-contained workflow units (state lives on the row),
-- reusing the SAME state machine as answers via src/lib/workflow.ts.
-- Content is Darse-Nizami shaped: notes / glossary / self-checks /
-- audio script / submission task. No existing tables are modified.
-- ============================================================
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS lessons (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  display_id VARCHAR(32) NOT NULL,
  lesson_no INT NOT NULL,
  title_ur VARCHAR(500) NOT NULL,
  notes_html_ur MEDIUMTEXT,
  audio_script_ur TEXT,
  submission_task_ur TEXT,
  glossary_json JSON,
  selfchecks_json JSON,
  state ENUM('draft','scholar_review','senior_review','admin_review','rework','approved','published') NOT NULL DEFAULT 'draft',
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  current_owner INT,
  approved_at DATETIME,
  approved_by INT,
  published_at DATETIME,
  last_updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME,
  UNIQUE KEY uk_lessons_display (project_id, display_id),
  UNIQUE KEY uk_lessons_no (project_id, lesson_no),
  INDEX idx_l_state (state),
  INDEX idx_l_owner_state (current_owner, state),
  CONSTRAINT fk_l_project FOREIGN KEY (project_id) REFERENCES projects(id),
  CONSTRAINT fk_l_created_by FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_l_owner FOREIGN KEY (current_owner) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lesson_state_transitions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  lesson_id INT NOT NULL,
  from_state VARCHAR(32),
  to_state VARCHAR(32) NOT NULL,
  transitioned_by INT NOT NULL,
  transitioned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  note TEXT,
  INDEX idx_lst_lesson_time (lesson_id, transitioned_at),
  INDEX idx_lst_user_time (transitioned_by, transitioned_at),
  CONSTRAINT fk_lst_lesson FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,
  CONSTRAINT fk_lst_user FOREIGN KEY (transitioned_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
