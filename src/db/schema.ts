/**
 * Drizzle schema for QuranicBeliefs CMS.
 *
 * Reflects CMS Design Spec v1.1 — multi-answer structural, single-answer UI.
 * The `answers` table sits between `questions` and `evidence_blocks`/etc.
 *
 * To regenerate the SQL migration after schema changes:
 *   npx drizzle-kit generate
 *
 * To apply migrations to your DB:
 *   npm run db:migrate
 */

import {
  mysqlTable,
  varchar,
  text,
  int,
  bigint,
  boolean,
  datetime,
  mysqlEnum,
  primaryKey,
  index,
  uniqueIndex,
  type AnyMySqlColumn,
} from "drizzle-orm/mysql-core";
import { sql } from "drizzle-orm";

// ============================================================
// 1.1 projects
// ============================================================
export const projects = mysqlTable(
  "projects",
  {
    id: int("id").autoincrement().primaryKey(),
    slug: varchar("slug", { length: 64 }).notNull(),
    nameEn: varchar("name_en", { length: 255 }).notNull(),
    nameUr: varchar("name_ur", { length: 255 }),
    descriptionEn: text("description_en"),
    descriptionUr: text("description_ur"),
    primaryLang: mysqlEnum("primary_lang", ["en", "ur"]).notNull().default("ur"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    createdBy: int("created_by").notNull(),
  },
  (t) => ({
    slugIdx: uniqueIndex("uk_projects_slug").on(t.slug),
  })
);

// ============================================================
// 1.2 users
// ============================================================
export const users = mysqlTable(
  "users",
  {
    id: int("id").autoincrement().primaryKey(),
    email: varchar("email", { length: 255 }).notNull(),
    displayName: varchar("display_name", { length: 255 }).notNull(),
    passwordHash: varchar("password_hash", { length: 255 }), // bcrypt; null for magic-link-only
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    role: mysqlEnum("role", ["admin", "composer", "scholar", "senior_scholar"]).notNull(),
    isActive: boolean("is_active").notNull().default(true),
    lastLoginAt: datetime("last_login_at"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    createdBy: int("created_by"),
  },
  (t) => ({
    emailIdx: uniqueIndex("uk_users_email").on(t.email),
    roleIdx: index("idx_users_role").on(t.role),
    activeIdx: index("idx_users_active").on(t.isActive),
  })
);

// ============================================================
// 1.3 user_project_roles
// ============================================================
export const userProjectRoles = mysqlTable(
  "user_project_roles",
  {
    userId: int("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: int("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    role: mysqlEnum("role", ["composer", "scholar", "senior_scholar", "viewer"]).notNull(),
    grantedAt: datetime("granted_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    grantedBy: int("granted_by")
      .notNull()
      .references(() => users.id),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.projectId] }),
  })
);

// ============================================================
// 1.4 sessions
// ============================================================
export const sessions = mysqlTable(
  "sessions",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    userId: int("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    expiresAt: datetime("expires_at").notNull(),
    lastSeenAt: datetime("last_seen_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    ipAddress: varchar("ip_address", { length: 45 }),
    userAgent: varchar("user_agent", { length: 255 }),
    csrfToken: varchar("csrf_token", { length: 64 }),
  },
  (t) => ({
    userIdx: index("idx_sessions_user").on(t.userId),
    expiresIdx: index("idx_sessions_expires").on(t.expiresAt),
  })
);

// ============================================================
// 1.5 magic_links
// ============================================================
export const magicLinks = mysqlTable(
  "magic_links",
  {
    token: varchar("token", { length: 64 }).primaryKey(),
    userId: int("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    expiresAt: datetime("expires_at").notNull(),
    usedAt: datetime("used_at"),
    purpose: mysqlEnum("purpose", ["login", "invite", "reset"]).notNull().default("login"),
  },
  (t) => ({
    expiresIdx: index("idx_magic_expires").on(t.expiresAt),
    userIdx: index("idx_magic_user").on(t.userId),
  })
);

// ============================================================
// 1.6 questions (container — per v1.1)
// ============================================================
export const questions = mysqlTable(
  "questions",
  {
    id: int("id").autoincrement().primaryKey(),
    projectId: int("project_id")
      .notNull()
      .references(() => projects.id),
    displayId: varchar("display_id", { length: 32 }).notNull(),
    legacyId: varchar("legacy_id", { length: 64 }),
    questionUr: text("question_ur"),
    questionEn: text("question_en"),
    categorySlug: varchar("category_slug", { length: 64 }),
    categoryUr: varchar("category_ur", { length: 255 }),
    categoryEn: varchar("category_en", { length: 255 }),
    createdBy: int("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    lastUpdatedAt: datetime("last_updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`),
    deletedAt: datetime("deleted_at"),
  },
  (t) => ({
    displayIdxPerProject: uniqueIndex("uk_question_display_per_project").on(
      t.projectId,
      t.displayId
    ),
    projectIdx: index("idx_q_project").on(t.projectId),
  })
);

// ============================================================
// 1.7 answers (NEW per v1.1)
// ============================================================
export const answers = mysqlTable(
  "answers",
  {
    id: int("id").autoincrement().primaryKey(),
    questionId: int("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    position: int("position").notNull().default(0),
    displaySuffix: varchar("display_suffix", { length: 8 }), // "a", "b", "c" or null
    sourceDiscipline: mysqlEnum("source_discipline", [
      "tafseer",
      "hadith",
      "fiqh",
      "aqeedah",
      "general",
    ])
      .notNull()
      .default("general"),
    primarySource: varchar("primary_source", { length: 255 }),
    state: mysqlEnum("state", [
      "draft",
      "scholar_review",
      "senior_review",
      "admin_review",
      "rework",
      "approved",
      "published",
    ])
      .notNull()
      .default("draft"),
    shortAnswerUr: text("short_answer_ur"),
    shortAnswerEn: text("short_answer_en"),
    createdBy: int("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    currentOwner: int("current_owner").references(() => users.id),
    approvedAt: datetime("approved_at"),
    approvedBy: int("approved_by").references(() => users.id),
    publishedAt: datetime("published_at"),
    lastUpdatedAt: datetime("last_updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`),
    deletedAt: datetime("deleted_at"),
  },
  (t) => ({
    questionIdx: index("idx_a_question").on(t.questionId, t.position),
    stateIdx: index("idx_a_state").on(t.state),
    ownerStateIdx: index("idx_a_owner_state").on(t.currentOwner, t.state),
    publishedIdx: index("idx_a_published").on(t.state, t.publishedAt),
    disciplineIdx: index("idx_a_discipline").on(t.sourceDiscipline),
  })
);

// ============================================================
// 1.8 evidence_blocks (parent now = answer_id per v1.1)
// ============================================================
export const evidenceBlocks = mysqlTable(
  "evidence_blocks",
  {
    id: int("id").autoincrement().primaryKey(),
    answerId: int("answer_id")
      .notNull()
      .references(() => answers.id, { onDelete: "cascade" }),
    position: int("position").notNull(),
    arabicText: text("arabic_text"),
    ayahRefPretty: varchar("ayah_ref_pretty", { length: 255 }),
    surahNumber: int("surah_number"),
    ayahNumber: int("ayah_number"),
    translationUr: text("translation_ur"),
    translationEn: text("translation_en"),
    translationSource: varchar("translation_source", { length: 255 }),
    tafseerUr: text("tafseer_ur"),
    tafseerEn: text("tafseer_en"),
    tafseerSourceUr: varchar("tafseer_source_ur", { length: 512 }),
    tafseerSourceEn: varchar("tafseer_source_en", { length: 512 }),
    addedByReviewer: boolean("added_by_reviewer").notNull().default(false),
    addedBy: int("added_by").references(() => users.id),
    addedAt: datetime("added_at"),
  },
  (t) => ({
    answerIdx: index("idx_eb_answer_pos").on(t.answerId, t.position),
  })
);

// ============================================================
// 1.9 variations (parent now = answer_id per v1.1)
// ============================================================
export const variations = mysqlTable(
  "variations",
  {
    id: int("id").autoincrement().primaryKey(),
    answerId: int("answer_id")
      .notNull()
      .references(() => answers.id, { onDelete: "cascade" }),
    position: int("position").notNull(),
    variationType: varchar("variation_type", { length: 32 }),
    textUr: text("text_ur"),
    textEn: text("text_en"),
  },
  (t) => ({
    answerIdx: index("idx_var_answer").on(t.answerId),
  })
);

// ============================================================
// 1.10 tags + question_tags (at question level — unchanged)
// ============================================================
export const tags = mysqlTable(
  "tags",
  {
    id: int("id").autoincrement().primaryKey(),
    projectId: int("project_id")
      .notNull()
      .references(() => projects.id),
    slug: varchar("slug", { length: 64 }).notNull(),
    nameUr: varchar("name_ur", { length: 255 }),
    nameEn: varchar("name_en", { length: 255 }),
  },
  (t) => ({
    slugIdxPerProject: uniqueIndex("uk_tag_slug_per_project").on(t.projectId, t.slug),
  })
);

export const questionTags = mysqlTable(
  "question_tags",
  {
    questionId: int("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    tagId: int("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.questionId, t.tagId] }),
  })
);

// ============================================================
// 1.11 related_questions (at question level — unchanged)
// ============================================================
export const relatedQuestions = mysqlTable(
  "related_questions",
  {
    questionId: int("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    relatedQuestionId: int("related_question_id")
      .notNull()
      .references((): AnyMySqlColumn => questions.id, { onDelete: "cascade" }),
    position: int("position").notNull().default(0),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.questionId, t.relatedQuestionId] }),
  })
);

// ============================================================
// 1.12 state_transitions (per-answer per v1.1)
// ============================================================
export const stateTransitions = mysqlTable(
  "state_transitions",
  {
    id: int("id").autoincrement().primaryKey(),
    answerId: int("answer_id")
      .notNull()
      .references(() => answers.id, { onDelete: "cascade" }),
    fromState: varchar("from_state", { length: 32 }),
    toState: varchar("to_state", { length: 32 }).notNull(),
    transitionedBy: int("transitioned_by")
      .notNull()
      .references(() => users.id),
    transitionedAt: datetime("transitioned_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    note: text("note"),
  },
  (t) => ({
    answerIdx: index("idx_st_answer_time").on(t.answerId, t.transitionedAt),
    userIdx: index("idx_st_user_time").on(t.transitionedBy, t.transitionedAt),
  })
);

// ============================================================
// 1.13 flags (per v1.1: linked to BOTH question and answer)
// ============================================================
export const flags = mysqlTable(
  "flags",
  {
    id: int("id").autoincrement().primaryKey(),
    questionId: int("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    answerId: int("answer_id")
      .notNull()
      .references(() => answers.id, { onDelete: "cascade" }),
    severity: mysqlEnum("severity", ["LOW", "MEDIUM", "HIGH", "CRITICAL"]).notNull(),
    category: varchar("category", { length: 64 }).notNull(),
    targetSection: varchar("target_section", { length: 32 }),
    originalText: text("original_text"),
    suggestionText: text("suggestion_text"),
    rationale: text("rationale").notNull(),
    raisedBy: int("raised_by")
      .notNull()
      .references(() => users.id),
    raisedAt: datetime("raised_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    resolvedBy: int("resolved_by").references(() => users.id),
    resolvedAt: datetime("resolved_at"),
    resolutionAction: mysqlEnum("resolution_action", [
      "accepted",
      "edited",
      "returned",
      "admin_referral",
    ]),
    resolutionNote: text("resolution_note"),
  },
  (t) => ({
    questionIdx: index("idx_flag_q").on(t.questionId),
    answerResolvedIdx: index("idx_flag_a_resolved").on(t.answerId, t.resolvedAt),
  })
);

// ============================================================
// activity_events — silent instrumentation (Layer 5)
//
// Append-only event stream. Write-mostly. Never blocks user actions.
// duration_ms is a touch-time PROXY (edit-session window), not a
// precise stopwatch. See migration 0004 for the full rationale.
// ============================================================
export const activityEvents = mysqlTable(
  "activity_events",
  {
    id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
    userId: int("user_id").notNull(),
    projectId: int("project_id"),
    answerId: int("answer_id"),
    eventType: varchar("event_type", { length: 48 }).notNull(),
    fromState: varchar("from_state", { length: 32 }),
    toState: varchar("to_state", { length: 32 }),
    durationMs: int("duration_ms", { unsigned: true }),
    detail: text("detail"),
    occurredAt: datetime("occurred_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => ({
    userIdx: index("idx_ae_user_time").on(t.userId, t.occurredAt),
    answerIdx: index("idx_ae_answer_time").on(t.answerId, t.occurredAt),
    projectIdx: index("idx_ae_project_time").on(t.projectId, t.occurredAt),
    typeIdx: index("idx_ae_type_time").on(t.eventType, t.occurredAt),
  })
);
