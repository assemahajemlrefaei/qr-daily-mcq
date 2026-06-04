import { createClient, type Client, type InArgs, type ResultSet, type Transaction } from "@libsql/client";

import { normalizeQuestionInput } from "@/lib/questions";
import { defaultQuickFacts } from "@/lib/quick-facts";
import { sampleQuestions } from "@/lib/sample-questions";

declare global {
  var __qrMcqDbClient__: Client | undefined;
  var __qrMcqDbReady__: Promise<Client> | undefined;
}

export type DbExecutor = Pick<Client, "execute" | "batch" | "executeMultiple"> | Transaction;

function getRequiredEnv(name: string) {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`${name} is required for the database connection.`);
  }

  return value;
}

function buildClient() {
  return createClient({
    url: getRequiredEnv("TURSO_DATABASE_URL"),
    authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined,
    intMode: "number",
    readYourWrites: true
  });
}

function mapResultRows<T>(result: ResultSet) {
  return result.rows.map((row) => {
    const mapped: Record<string, unknown> = {};

    result.columns.forEach((column, index) => {
      mapped[column] = row[index];
    });

    return mapped as T;
  });
}

export async function queryAll<T>(executor: DbExecutor, sql: string, args?: InArgs) {
  const result =
    args === undefined ? await executor.execute(sql) : await executor.execute({ sql, args });
  return mapResultRows<T>(result);
}

export async function queryOne<T>(executor: DbExecutor, sql: string, args?: InArgs) {
  const rows = await queryAll<T>(executor, sql, args);
  return rows[0] ?? null;
}

export async function executeStatement(executor: DbExecutor, sql: string, args?: InArgs) {
  return args === undefined ? executor.execute(sql) : executor.execute({ sql, args });
}

async function seedQuestionPool(client: Client) {
  const questions = sampleQuestions.map(normalizeQuestionInput);
  const createdAt = new Date().toISOString();

  const statements = questions.map((question, index) => ({
    sql: `
      INSERT INTO question_pool (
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
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `,
    args: [
      index + 1,
      question.prompt,
      JSON.stringify(question.options),
      question.correctOptionIndex,
      question.explanation,
      JSON.stringify(question.wrongReasons),
      question.teachingPearl,
      question.coreTakeaway,
      question.referencesText ?? null,
      createdAt,
      createdAt
    ]
  }));

  if (statements.length > 0) {
    await client.batch(statements, "write");
  }
}

async function seedQuickFacts(client: Client) {
  const createdAt = new Date().toISOString();
  const statements = defaultQuickFacts.map((quickFact) => ({
    sql: "INSERT INTO quick_facts (title, fact, created_at, updated_at) VALUES (?, ?, ?, ?)",
    args: [quickFact.title, quickFact.fact, createdAt, createdAt]
  }));

  if (statements.length > 0) {
    await client.batch(statements, "write");
  }
}

async function initializeDatabase(client: Client) {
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

    CREATE TABLE IF NOT EXISTS clinic_rotation_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      effective_block_index INTEGER NOT NULL,
      question_set_index INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_question_pool_active_sequence ON question_pool(is_active, sequence_number);
    CREATE INDEX IF NOT EXISTS idx_daily_set_questions_question_id ON daily_set_questions(question_id);
    CREATE INDEX IF NOT EXISTS idx_session_answers_question_id ON session_answers(question_id);
    CREATE INDEX IF NOT EXISTS idx_analytics_events_type_date ON analytics_events(event_type, set_date);
    CREATE INDEX IF NOT EXISTS idx_clinic_rotation_resets_block ON clinic_rotation_resets(effective_block_index, created_at);
  `);

  const columns = await queryAll<{ name: string }>(client, "PRAGMA table_info(question_pool)");
  const columnNames = new Set(columns.map((column) => column.name));

  if (!columnNames.has("references_text")) {
    await client.execute("ALTER TABLE question_pool ADD COLUMN references_text TEXT");
  }

  if (!columnNames.has("is_active")) {
    await client.execute("ALTER TABLE question_pool ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1");
  }

  if (!columnNames.has("updated_at")) {
    await client.execute("ALTER TABLE question_pool ADD COLUMN updated_at TEXT");
    await client.execute("UPDATE question_pool SET updated_at = created_at WHERE updated_at IS NULL");
  }

  const questionCountRow = await queryOne<{ value: number }>(
    client,
    "SELECT COUNT(*) AS value FROM question_pool"
  );

  if ((Number(questionCountRow?.value ?? 0) || 0) === 0) {
    await seedQuestionPool(client);
  }

  const quickFactCountRow = await queryOne<{ value: number }>(
    client,
    "SELECT COUNT(*) AS value FROM quick_facts"
  );

  if ((Number(quickFactCountRow?.value ?? 0) || 0) === 0) {
    await seedQuickFacts(client);
  }
}

export async function getDb() {
  if (global.__qrMcqDbClient__) {
    return global.__qrMcqDbClient__;
  }

  if (!global.__qrMcqDbReady__) {
    global.__qrMcqDbReady__ = (async () => {
      const client = buildClient();
      await initializeDatabase(client);
      global.__qrMcqDbClient__ = client;
      return client;
    })();
  }

  return global.__qrMcqDbReady__;
}

export async function withWriteTransaction<T>(fn: (transaction: Transaction) => Promise<T>) {
  const db = await getDb();
  const transaction = await db.transaction("write");

  try {
    const result = await fn(transaction);
    await transaction.commit();
    return result;
  } catch (error) {
    if (!transaction.closed) {
      await transaction.rollback().catch(() => undefined);
    }
    throw error;
  } finally {
    transaction.close();
  }
}
