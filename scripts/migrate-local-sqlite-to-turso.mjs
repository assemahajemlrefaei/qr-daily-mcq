import fs from "node:fs";
import path from "node:path";

import Database from "better-sqlite3";
import { createClient } from "@libsql/client";

const projectRoot = process.cwd();

function loadEnvFile(filename) {
  const filePath = path.join(projectRoot, filename);

  if (!fs.existsSync(filePath)) {
    return;
  }

  const content = fs.readFileSync(filePath, "utf8");

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith("#")) {
      continue;
    }

    const separatorIndex = line.indexOf("=");

    if (separatorIndex === -1) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    let value = line.slice(separatorIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    process.env[key] = value;
  }
}

function requireEnv(name) {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`${name} is required to run the migration.`);
  }

  return value;
}

function countRows(db, tableName) {
  return Number(db.prepare(`SELECT COUNT(*) AS count FROM ${tableName}`).get().count ?? 0);
}

async function countRemoteRows(client, tableName) {
  const result = await client.execute(`SELECT COUNT(*) AS count FROM ${tableName}`);
  return Number(result.rows[0][0] ?? 0);
}

async function main() {
  loadEnvFile(".env.local");

  const localDbPath = path.join(projectRoot, "data", "app.db");

  if (!fs.existsSync(localDbPath)) {
    throw new Error(`Local SQLite database not found at ${localDbPath}`);
  }

  const localDb = new Database(localDbPath, { readonly: true });
  const integrity = localDb.pragma("integrity_check", { simple: true });

  if (integrity !== "ok") {
    throw new Error(`Local SQLite integrity check failed: ${integrity}`);
  }

  const client = createClient({
    url: requireEnv("TURSO_DATABASE_URL"),
    authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined,
    intMode: "number"
  });

  await client.executeMultiple(`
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
      created_at TEXT NOT NULL,
      updated_at TEXT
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
      UNIQUE(daily_set_id, question_id)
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
      PRIMARY KEY (session_id, set_date)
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
      UNIQUE(session_id, set_date, question_id)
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

    CREATE INDEX IF NOT EXISTS idx_question_pool_active_sequence ON question_pool(is_active, sequence_number);
    CREATE INDEX IF NOT EXISTS idx_daily_set_questions_question_id ON daily_set_questions(question_id);
    CREATE INDEX IF NOT EXISTS idx_session_answers_question_id ON session_answers(question_id);
    CREATE INDEX IF NOT EXISTS idx_analytics_events_type_date ON analytics_events(event_type, set_date);
  `);

  const questionPool = localDb.prepare("SELECT * FROM question_pool ORDER BY id ASC").all();
  const dailySets = localDb.prepare("SELECT * FROM daily_sets ORDER BY id ASC").all();
  const dailySetQuestions = localDb.prepare("SELECT * FROM daily_set_questions ORDER BY id ASC").all();
  const dailySessions = localDb.prepare("SELECT * FROM daily_sessions ORDER BY set_date ASC, session_id ASC").all();
  const sessionAnswers = localDb
    .prepare("SELECT * FROM session_answers ORDER BY id ASC")
    .all();
  const analyticsEvents = localDb.prepare("SELECT * FROM analytics_events ORDER BY id ASC").all();
  const quickFacts = localDb.prepare("SELECT * FROM quick_facts ORDER BY id ASC").all();

  await client.executeMultiple(`
    DELETE FROM analytics_events;
    DELETE FROM session_answers;
    DELETE FROM daily_sessions;
    DELETE FROM daily_set_questions;
    DELETE FROM daily_sets;
    DELETE FROM quick_facts;
    DELETE FROM question_pool;
  `);

  for (const row of questionPool) {
    await client.execute({
      sql: `
        INSERT INTO question_pool (
          id,
          sequence_number,
          prompt,
          options_json,
          correct_option_index,
          explanation,
          wrong_reasons_json,
          teaching_pearl,
          core_takeaway,
          references_text,
          is_active,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      args: [
        row.id,
        row.sequence_number,
        row.prompt,
        row.options_json,
        row.correct_option_index,
        row.explanation,
        row.wrong_reasons_json,
        row.teaching_pearl,
        row.core_takeaway,
        row.references_text ?? null,
        row.is_active ?? 1,
        row.created_at,
        row.updated_at ?? row.created_at
      ]
    });
  }

  for (const row of dailySets) {
    await client.execute({
      sql: "INSERT INTO daily_sets (id, set_date, created_at) VALUES (?, ?, ?)",
      args: [row.id, row.set_date, row.created_at]
    });
  }

  for (const row of dailySetQuestions) {
    await client.execute({
      sql: "INSERT INTO daily_set_questions (id, daily_set_id, question_id, position) VALUES (?, ?, ?, ?)",
      args: [row.id, row.daily_set_id, row.question_id, row.position]
    });
  }

  for (const row of dailySessions) {
    await client.execute({
      sql: `
        INSERT INTO daily_sessions (
          session_id,
          set_date,
          daily_set_id,
          started_at,
          current_q_index,
          completed_at,
          score,
          feedback_emoji,
          last_seen_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      args: [
        row.session_id,
        row.set_date,
        row.daily_set_id,
        row.started_at,
        row.current_q_index,
        row.completed_at ?? null,
        row.score,
        row.feedback_emoji ?? null,
        row.last_seen_at
      ]
    });
  }

  for (const row of sessionAnswers) {
    await client.execute({
      sql: `
        INSERT INTO session_answers (
          id,
          session_id,
          set_date,
          question_id,
          question_position,
          selected_option_index,
          is_correct,
          answered_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      args: [
        row.id,
        row.session_id,
        row.set_date,
        row.question_id,
        row.question_position,
        row.selected_option_index,
        row.is_correct,
        row.answered_at
      ]
    });
  }

  for (const row of analyticsEvents) {
    await client.execute({
      sql: `
        INSERT INTO analytics_events (
          id,
          event_type,
          set_date,
          session_id,
          question_id,
          payload_json,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
      args: [
        row.id,
        row.event_type,
        row.set_date,
        row.session_id ?? null,
        row.question_id ?? null,
        row.payload_json ?? null,
        row.created_at
      ]
    });
  }

  for (const row of quickFacts) {
    await client.execute({
      sql: "INSERT INTO quick_facts (id, title, fact, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      args: [row.id, row.title, row.fact, row.created_at, row.updated_at ?? row.created_at]
    });
  }

  const tables = [
    "question_pool",
    "daily_sets",
    "daily_set_questions",
    "daily_sessions",
    "session_answers",
    "analytics_events",
    "quick_facts"
  ];

  console.log("Migration complete.");

  for (const table of tables) {
    const localCount = countRows(localDb, table);
    const remoteCount = await countRemoteRows(client, table);
    console.log(`${table}: local=${localCount} remote=${remoteCount}`);
  }

  localDb.close();
  client.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
