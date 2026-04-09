import type Database from "better-sqlite3";

import { normalizeNarrativeSection } from "@/lib/question-parser";
import type { QuestionInput, StoredQuestion } from "@/lib/types";

type QuestionRow = {
  id: number;
  position?: number;
  sequence_number: number;
  prompt: string;
  options_json: string;
  correct_option_index: number;
  explanation: string;
  wrong_reasons_json: string;
  teaching_pearl: string;
  core_takeaway: string;
  references_text?: string | null;
  is_active?: number;
  created_at?: string;
  updated_at?: string | null;
};

function requireText(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Question field "${field}" must be a non-empty string.`);
  }

  return value.trim();
}

function requireNarrativeText(value: unknown, field: string) {
  return normalizeNarrativeSection(requireText(value, field));
}

function requireStringArray(value: unknown, field: string) {
  if (!Array.isArray(value) || value.length < 5) {
    throw new Error(`Question field "${field}" must contain at least 5 items.`);
  }

  return value.map((item, index) => requireText(item, `${field}[${index}]`));
}

function normalizeOptionalStringArray(value: unknown, field: string) {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new Error(`Question field "${field}" must be an array.`);
  }

  return value.map((item, index) => {
    if (typeof item !== "string") {
      throw new Error(`Question field "${field}[${index}]" must be a string.`);
    }

    return normalizeNarrativeSection(item.trim());
  });
}

function normalizeReferencesText(value: unknown) {
  if (typeof value === "string") {
    const trimmed = normalizeNarrativeSection(value);
    return trimmed ? trimmed : null;
  }

  if (Array.isArray(value)) {
    const lines = value
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter(Boolean);

    return lines.length > 0 ? normalizeNarrativeSection(lines.join("\n")) : null;
  }

  return null;
}

function parseCorrectOptionIndex(source: Record<string, unknown>, optionCount: number) {
  const rawIndex = source.correctOptionIndex;
  const rawOption = source.correctOption;

  if (typeof rawIndex === "number" && Number.isInteger(rawIndex) && rawIndex >= 0 && rawIndex < optionCount) {
    return rawIndex;
  }

  if (typeof rawOption === "string") {
    const normalized = rawOption.trim().toUpperCase();
    const mapped = normalized.charCodeAt(0) - 65;
    if (mapped >= 0 && mapped < optionCount) {
      return mapped;
    }
  }

  throw new Error(`Question field "correctOptionIndex" must point to one of ${optionCount} options.`);
}

export function normalizeQuestionInput(rawQuestion: unknown): QuestionInput {
  if (!rawQuestion || typeof rawQuestion !== "object") {
    throw new Error("Each question must be an object.");
  }

  const source = rawQuestion as Record<string, unknown>;
  const options = requireStringArray(source.options, "options");
  const wrongReasons = normalizeOptionalStringArray(source.wrongReasons, "wrongReasons");

  if (wrongReasons.length > options.length) {
    throw new Error('Question field "wrongReasons" cannot contain more items than "options".');
  }

  return {
    prompt: requireText(source.prompt, "prompt"),
    options,
    correctOptionIndex: parseCorrectOptionIndex(source, options.length),
    explanation: requireNarrativeText(source.explanation, "explanation"),
    wrongReasons: options.map((_, index) => wrongReasons[index] ?? ""),
    teachingPearl: requireNarrativeText(source.teachingPearl, "teachingPearl"),
    coreTakeaway: requireNarrativeText(source.coreTakeaway, "coreTakeaway"),
    referencesText: normalizeReferencesText(source.referencesText ?? source.references)
  };
}

export function insertQuestions(database: Database.Database, rawQuestions: unknown[]) {
  const questions = rawQuestions.map(normalizeQuestionInput);
  const maxSequence =
    (database.prepare("SELECT COALESCE(MAX(sequence_number), 0) AS value FROM question_pool").get() as {
      value: number;
    }).value ?? 0;
  const insert = database.prepare(`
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
      created_at,
      updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const transaction = database.transaction(() => {
    const createdAt = new Date().toISOString();

    questions.forEach((question, index) => {
      insert.run(
        maxSequence + index + 1,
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
      );
    });
  });

  transaction();

  return { inserted: questions.length };
}

export function parseStoredQuestion(row: QuestionRow): StoredQuestion {
  const options = JSON.parse(row.options_json) as string[];
  const storedWrongReasons = JSON.parse(row.wrong_reasons_json) as string[];

  return {
    id: row.id,
    position: row.position ?? 0,
    sequenceNumber: row.sequence_number,
    prompt: row.prompt,
    options,
    correctOptionIndex: row.correct_option_index,
    explanation: normalizeNarrativeSection(row.explanation),
    wrongReasons: options.map((_, index) =>
      typeof storedWrongReasons[index] === "string" ? normalizeNarrativeSection(storedWrongReasons[index]) : ""
    ),
    teachingPearl: normalizeNarrativeSection(row.teaching_pearl),
    coreTakeaway: normalizeNarrativeSection(row.core_takeaway),
    referencesText: row.references_text ? normalizeNarrativeSection(row.references_text) : null,
    isActive: Boolean(row.is_active ?? 1),
    createdAt: row.created_at ?? "",
    updatedAt: row.updated_at ?? null
  };
}
