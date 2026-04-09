import fs from "node:fs";
import path from "node:path";

import Database from "better-sqlite3";

import { insertQuestions } from "@/lib/questions";
import { defaultQuickFacts } from "@/lib/quick-facts";
import { sampleQuestions } from "@/lib/sample-questions";

declare global {
  var __qrMcqDb__: Database.Database | undefined;
}

function initializeDatabase(database: Database.Database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS question_pool (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sequence_number INTEGER NOT NULL UNIQUE,
      prompt TEXT NOT NULL,
      options_json TEXT NOT NULL,
      correct_option_index INTEGER NOT NULL,
      explanation TEXT NOT NULL,
      wrong_reasons_json TEXT NOT NULL,
      teaching_pearl TEXT NOT NULL,
      core_takeaway TEXT NOT NULL,
      references_text TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      set_date TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_set_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      daily_set_id INTEGER NOT NULL,
      question_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      UNIQUE(daily_set_id, position),
      UNIQUE(daily_set_id, question_id),
      FOREIGN KEY (daily_set_id) REFERENCES daily_sets(id),
      FOREIGN KEY (question_id) REFERENCES question_pool(id)
    );

    CREATE TABLE IF NOT EXISTS daily_sessions (
      session_id TEXT NOT NULL,
      set_date TEXT NOT NULL,
      daily_set_id INTEGER NOT NULL,
      started_at TEXT NOT NULL,
      current_q_index INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      score INTEGER NOT NULL DEFAULT 0,
      feedback_emoji TEXT,
      last_seen_at TEXT NOT NULL,
      PRIMARY KEY (session_id, set_date),
      FOREIGN KEY (daily_set_id) REFERENCES daily_sets(id)
    );

    CREATE TABLE IF NOT EXISTS session_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      set_date TEXT NOT NULL,
      question_id INTEGER NOT NULL,
      question_position INTEGER NOT NULL,
      selected_option_index INTEGER NOT NULL,
      is_correct INTEGER NOT NULL,
      answered_at TEXT NOT NULL,
      UNIQUE(session_id, set_date, question_id),
      FOREIGN KEY (question_id) REFERENCES question_pool(id)
    );

    CREATE TABLE IF NOT EXISTS analytics_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      set_date TEXT NOT NULL,
      session_id TEXT,
      question_id INTEGER,
      payload_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quick_facts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      fact TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_daily_set_questions_question_id ON daily_set_questions(question_id);
    CREATE INDEX IF NOT EXISTS idx_session_answers_question_id ON session_answers(question_id);
    CREATE INDEX IF NOT EXISTS idx_analytics_events_type_date ON analytics_events(event_type, set_date);
  `);

  const columns = database
    .prepare("PRAGMA table_info(question_pool)")
    .all() as Array<{ name: string }>;
  const columnNames = new Set(columns.map((column) => column.name));

  if (!columnNames.has("references_text")) {
    database.exec("ALTER TABLE question_pool ADD COLUMN references_text TEXT");
  }

  if (!columnNames.has("is_active")) {
    database.exec("ALTER TABLE question_pool ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1");
  }

  if (!columnNames.has("updated_at")) {
    database.exec("ALTER TABLE question_pool ADD COLUMN updated_at TEXT");
    database.exec("UPDATE question_pool SET updated_at = created_at WHERE updated_at IS NULL");
  }

  database.exec("CREATE INDEX IF NOT EXISTS idx_question_pool_active_sequence ON question_pool(is_active, sequence_number)");

  const questionCount =
    (database.prepare("SELECT COUNT(*) AS value FROM question_pool").get() as { value: number }).value ?? 0;

  if (questionCount === 0) {
    try {
      insertQuestions(database, sampleQuestions);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!message.includes("question_pool.sequence_number")) {
        throw error;
      }
    }
  }

  const quickFactCount =
    (database.prepare("SELECT COUNT(*) AS value FROM quick_facts").get() as { value: number }).value ?? 0;

  if (quickFactCount === 0) {
    const insertQuickFact = database.prepare(
      "INSERT INTO quick_facts (title, fact, created_at, updated_at) VALUES (?, ?, ?, ?)"
    );
    const seedQuickFacts = database.transaction(() => {
      const now = new Date().toISOString();

      defaultQuickFacts.forEach((quickFact) => {
        insertQuickFact.run(quickFact.title, quickFact.fact, now, now);
      });
    });

    seedQuickFacts();
  }
}

export function getDb() {
  if (global.__qrMcqDb__) {
    return global.__qrMcqDb__;
  }

  const dbPath = path.join(process.cwd(), "data", "app.db");
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const database = new Database(dbPath);
  database.pragma("journal_mode = WAL");
  initializeDatabase(database);

  global.__qrMcqDb__ = database;

  return database;
}
