import { getDb } from "@/lib/db";
import { insertQuestions, normalizeQuestionInput, parseStoredQuestion } from "@/lib/questions";
import { pickQuickFact } from "@/lib/quick-facts";
import { getTodayAvailability } from "@/lib/time";
import type {
  ActiveQuestion,
  AdminQuestion,
  AppStateResponse,
  QuickFact,
  QuickFactInput,
  QuestionReview,
  SessionAnswerState,
  SessionState,
  StoredQuestion
} from "@/lib/types";

type DailySetRow = {
  id: number;
  set_date: string;
};

type DailySessionRow = {
  session_id: string;
  set_date: string;
  started_at: string;
  current_q_index: number;
  completed_at: string | null;
  score: number;
  feedback_emoji: string | null;
};

type SessionAnswerRow = {
  question_id: number;
  question_position: number;
  selected_option_index: number;
  is_correct: number;
  answered_at: string;
};

type QuestionRecord = {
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
  references_text: string | null;
  is_active: number;
  created_at: string;
  updated_at: string | null;
};

type AdminQuestionRow = QuestionRecord & {
  assigned_count: number;
  answer_count: number;
};

type DatedDailySetRow = DailySetRow;

type QuickFactRow = {
  id: number;
  title: string;
  fact: string;
  created_at: string;
  updated_at: string | null;
};

type DailySetQuestionSummary = {
  id: number;
  sequenceNumber: number;
  prompt: string;
};

const db = getDb();

const questionSelectFields = `
  q.id,
  q.sequence_number,
  q.prompt,
  q.options_json,
  q.correct_option_index,
  q.explanation,
  q.wrong_reasons_json,
  q.teaching_pearl,
  q.core_takeaway,
  q.references_text,
  q.is_active,
  q.created_at,
  q.updated_at
`;

function requireText(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} must be a non-empty string.`);
  }

  return value.trim();
}

function mapQuickFactRow(row: QuickFactRow): QuickFact {
  return {
    id: row.id,
    title: row.title,
    fact: row.fact,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function normalizeQuickFactInput(rawQuickFact: unknown): QuickFactInput {
  if (!rawQuickFact || typeof rawQuickFact !== "object") {
    throw new Error("Quick fact must be an object.");
  }

  const source = rawQuickFact as Record<string, unknown>;

  return {
    title: requireText(source.title, "Quick fact title"),
    fact: requireText(source.fact, "Quick fact body")
  };
}

function recordEvent(eventType: string, setDate: string, sessionId?: string, questionId?: number, payload?: unknown) {
  db.prepare(
    `
      INSERT INTO analytics_events (event_type, set_date, session_id, question_id, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `
  ).run(
    eventType,
    setDate,
    sessionId ?? null,
    questionId ?? null,
    payload ? JSON.stringify(payload) : null,
    new Date().toISOString()
  );
}

function serializeActiveQuestion(question: StoredQuestion): ActiveQuestion {
  return {
    id: question.id,
    position: question.position,
    sequenceNumber: question.sequenceNumber,
    prompt: question.prompt,
    options: question.options
  };
}

function summarizeQuestion(question: StoredQuestion): DailySetQuestionSummary {
  return {
    id: question.id,
    sequenceNumber: question.sequenceNumber,
    prompt: question.prompt
  };
}

function serializeReview(question: StoredQuestion, selectedOptionIndex: number): QuestionReview {
  return {
    ...serializeActiveQuestion(question),
    selectedOptionIndex,
    correctOptionIndex: question.correctOptionIndex,
    isCorrect: selectedOptionIndex === question.correctOptionIndex,
    explanation: question.explanation,
    wrongReasons: question.wrongReasons,
    teachingPearl: question.teachingPearl,
    coreTakeaway: question.coreTakeaway,
    referencesText: question.referencesText ?? null
  };
}

function buildCompletedReviews(session: SessionState, questions: StoredQuestion[]) {
  const questionsById = new Map(questions.map((question) => [question.id, question]));

  return session.answers
    .slice()
    .sort((left, right) => left.questionPosition - right.questionPosition)
    .map((answer) => {
      const question = questionsById.get(answer.questionId);

      if (!question) {
        return null;
      }

      return serializeReview({ ...question, position: answer.questionPosition }, answer.selectedOptionIndex);
    })
    .filter((review): review is QuestionReview => Boolean(review));
}

function getDailySet(dateKey: string) {
  return (db.prepare("SELECT id, set_date FROM daily_sets WHERE set_date = ?").get(dateKey) as DailySetRow | undefined) ?? null;
}

function getQuestionsForSet(dateKey: string) {
  const rows = db
    .prepare(
      `
        SELECT
          ${questionSelectFields},
          dsq.position
        FROM daily_sets ds
        INNER JOIN daily_set_questions dsq ON dsq.daily_set_id = ds.id
        INNER JOIN question_pool q ON q.id = dsq.question_id
        WHERE ds.set_date = ?
        ORDER BY dsq.position ASC
      `
    )
    .all(dateKey) as QuestionRecord[];

  return rows.map((row) => parseStoredQuestion(row));
}

function getQuestionById(questionId: number) {
  const row =
    (db
      .prepare(
        `
          SELECT
            ${questionSelectFields}
          FROM question_pool q
          WHERE q.id = ?
        `
      )
      .get(questionId) as QuestionRecord | undefined) ?? null;

  return row ? parseStoredQuestion(row) : null;
}

function getQuickFactById(quickFactId: number) {
  const row =
    (db
      .prepare(
        `
          SELECT id, title, fact, created_at, updated_at
          FROM quick_facts
          WHERE id = ?
        `
      )
      .get(quickFactId) as QuickFactRow | undefined) ?? null;

  return row ? mapQuickFactRow(row) : null;
}

function requireExistingQuickFact(quickFactId: number) {
  const quickFact = getQuickFactById(quickFactId);

  if (!quickFact) {
    throw new Error("Quick fact not found.");
  }

  return quickFact;
}

function getAllQuickFacts() {
  const rows = db
    .prepare(
      `
        SELECT id, title, fact, created_at, updated_at
        FROM quick_facts
        ORDER BY created_at ASC, id ASC
      `
    )
    .all() as QuickFactRow[];

  return rows.map(mapQuickFactRow);
}

function getQuickFactForSeed(seed: string) {
  return pickQuickFact(seed, getAllQuickFacts());
}

function getActiveQuestionsOrdered() {
  const rows = db
    .prepare(
      `
        SELECT
          ${questionSelectFields}
        FROM question_pool q
        WHERE q.is_active = 1
        ORDER BY q.sequence_number ASC
      `
    )
    .all() as QuestionRecord[];

  return rows.map((row) => parseStoredQuestion(row));
}

function getPreviousDailySet(dateKey: string) {
  return (
    (db
      .prepare("SELECT id, set_date FROM daily_sets WHERE set_date < ? ORDER BY set_date DESC LIMIT 1")
      .get(dateKey) as DailySetRow | undefined) ?? null
  );
}

function getDailySetsContainingQuestion(questionId: number) {
  return db
    .prepare(
      `
        SELECT ds.id, ds.set_date
        FROM daily_sets ds
        INNER JOIN daily_set_questions dsq ON dsq.daily_set_id = ds.id
        WHERE dsq.question_id = ?
        ORDER BY ds.set_date ASC
      `
    )
    .all(questionId) as DatedDailySetRow[];
}

function getSetQuestionsById(dailySetId: number) {
  const rows = db
    .prepare(
      `
        SELECT
          ${questionSelectFields},
          dsq.position
        FROM daily_set_questions dsq
        INNER JOIN question_pool q ON q.id = dsq.question_id
        WHERE dsq.daily_set_id = ?
        ORDER BY dsq.position ASC
      `
    )
    .all(dailySetId) as QuestionRecord[];

  return rows.map((row) => parseStoredQuestion(row));
}

function getExpectedQuestionsForDate(dateKey: string) {
  const activeQuestions = getActiveQuestionsOrdered();

  if (activeQuestions.length < 3) {
    return [];
  }

  const previousDailySet = getPreviousDailySet(dateKey);

  if (!previousDailySet) {
    return activeQuestions.slice(0, 3);
  }

  const previousQuestions = getSetQuestionsById(previousDailySet.id);
  const previousLastSequence = previousQuestions[previousQuestions.length - 1]?.sequenceNumber ?? 0;
  const startIndex = activeQuestions.findIndex((question) => question.sequenceNumber > previousLastSequence);
  const firstIndex = startIndex >= 0 ? startIndex : 0;

  return Array.from({ length: 3 }, (_, offset) => activeQuestions[(firstIndex + offset) % activeQuestions.length]);
}

function getNextQuestionsForRotation(dateKey: string) {
  return getExpectedQuestionsForDate(dateKey);
}

function createDailySet(dateKey: string) {
  const createdAt = new Date().toISOString();
  const result = db.prepare("INSERT INTO daily_sets (set_date, created_at) VALUES (?, ?)").run(dateKey, createdAt);

  return {
    id: Number(result.lastInsertRowid),
    set_date: dateKey
  } satisfies DailySetRow;
}

function replaceDailySetQuestions(dailySetId: number, questions: StoredQuestion[]) {
  const remove = db.prepare("DELETE FROM daily_set_questions WHERE daily_set_id = ?");
  const insert = db.prepare(
    "INSERT INTO daily_set_questions (daily_set_id, question_id, position) VALUES (?, ?, ?)"
  );

  remove.run(dailySetId);

  questions.forEach((question, index) => {
    insert.run(dailySetId, question.id, index + 1);
  });
}

function reconcileSessionsForSet(dailySetId: number, setDate: string) {
  const setQuestions = getSetQuestionsById(dailySetId);
  const totalQuestions = setQuestions.length;
  const positionByQuestionId = new Map(setQuestions.map((question) => [question.id, question.position]));
  const sessionIds = db
    .prepare("SELECT session_id FROM daily_sessions WHERE set_date = ?")
    .all(setDate) as Array<{ session_id: string }>;

  const updateAnswerPosition = db.prepare(
    `
      UPDATE session_answers
      SET question_position = ?
      WHERE session_id = ? AND set_date = ? AND question_id = ?
    `
  );
  const updateSession = db.prepare(
    `
      UPDATE daily_sessions
      SET current_q_index = ?, score = ?, completed_at = ?
      WHERE session_id = ? AND set_date = ?
    `
  );

  sessionIds.forEach(({ session_id }) => {
    const answers = db
      .prepare(
        `
          SELECT question_id, is_correct, answered_at
          FROM session_answers
          WHERE session_id = ? AND set_date = ?
          ORDER BY answered_at ASC
        `
      )
      .all(session_id, setDate) as Array<{ question_id: number; is_correct: number; answered_at: string }>;

    answers.forEach((answer) => {
      const nextPosition = positionByQuestionId.get(answer.question_id);
      if (typeof nextPosition === "number") {
        updateAnswerPosition.run(nextPosition, session_id, setDate, answer.question_id);
      }
    });

    const answerCount = answers.filter((answer) => positionByQuestionId.has(answer.question_id)).length;
    const score = answers
      .filter((answer) => positionByQuestionId.has(answer.question_id))
      .reduce((total, answer) => total + (answer.is_correct ? 1 : 0), 0);
    const currentIndex = Math.min(answerCount, totalQuestions);
    const existingSession =
      (db
        .prepare("SELECT completed_at FROM daily_sessions WHERE session_id = ? AND set_date = ?")
        .get(session_id, setDate) as { completed_at: string | null } | undefined) ?? null;

    updateSession.run(
      currentIndex,
      score,
      answerCount >= totalQuestions && totalQuestions > 0 ? existingSession?.completed_at ?? new Date().toISOString() : null,
      session_id,
      setDate
    );
  });
}

function repairDailySet(setDate: string) {
  const dailySet = getDailySet(setDate);

  if (!dailySet) {
    return;
  }

  const expectedQuestions = getExpectedQuestionsForDate(setDate);
  replaceDailySetQuestions(dailySet.id, expectedQuestions);
  reconcileSessionsForSet(dailySet.id, setDate);
}

function ensureDailySet(dateKey: string) {
  const existing = getDailySet(dateKey);

  if (existing) {
    return existing;
  }

  const nextQuestions = getNextQuestionsForRotation(dateKey);

  if (nextQuestions.length < 3) {
    return null;
  }

  const createSet = db.transaction(() => {
    const dailySet = createDailySet(dateKey);
    replaceDailySetQuestions(dailySet.id, nextQuestions);
  });

  try {
    createSet();
  } catch {
    return getDailySet(dateKey);
  }

  return getDailySet(dateKey);
}

function getSession(sessionId: string, dateKey: string): SessionState | null {
  const row =
    (db
      .prepare(
        `
          SELECT session_id, set_date, started_at, current_q_index, completed_at, score, feedback_emoji
          FROM daily_sessions
          WHERE session_id = ? AND set_date = ?
        `
      )
      .get(sessionId, dateKey) as DailySessionRow | undefined) ?? null;

  if (!row) {
    return null;
  }

  const answers = db
    .prepare(
      `
        SELECT question_id, question_position, selected_option_index, is_correct, answered_at
        FROM session_answers
        WHERE session_id = ? AND set_date = ?
        ORDER BY question_position ASC
      `
    )
    .all(sessionId, dateKey) as SessionAnswerRow[];

  return {
    sessionId: row.session_id,
    setDate: row.set_date,
    startedAt: row.started_at,
    currentQIndex: row.current_q_index,
    completedAt: row.completed_at,
    score: row.score,
    feedbackEmoji: row.feedback_emoji,
    answers: answers.map(
      (answer): SessionAnswerState => ({
        questionId: answer.question_id,
        questionPosition: answer.question_position,
        selectedOptionIndex: answer.selected_option_index,
        isCorrect: Boolean(answer.is_correct),
        answeredAt: answer.answered_at
      })
    )
  };
}

function touchSession(sessionId: string, dateKey: string) {
  db.prepare("UPDATE daily_sessions SET last_seen_at = ? WHERE session_id = ? AND set_date = ?").run(
    new Date().toISOString(),
    sessionId,
    dateKey
  );
}

function buildState(sessionId: string, trackVisit = false, isAdminVisit = false): AppStateResponse {
  const availability = getTodayAvailability();

  if (trackVisit && !isAdminVisit) {
    recordEvent("visit", availability.dateKey, sessionId, undefined, {
      status: availability.isWeekend ? "weekend" : availability.beforeRelease ? "before_release" : "live"
    });
  }

  if (availability.isWeekend) {
    return {
      dateKey: availability.dateKey,
      status: "weekend",
      message: "No questions today. Weekday sets go live at 6:00 AM.",
      totalQuestions: 0,
      currentPosition: null,
      session: null,
      currentQuestion: null,
      quickFact: null,
      reviewQuestions: null
    };
  }

  if (availability.beforeRelease) {
    return {
      dateKey: availability.dateKey,
      status: "before_release",
      message: "Today's questions unlock at 6:00 AM.",
      totalQuestions: 0,
      currentPosition: null,
      session: null,
      currentQuestion: null,
      quickFact: null,
      reviewQuestions: null
    };
  }

  const dailySet = ensureDailySet(availability.dateKey);

  if (!dailySet) {
    return {
      dateKey: availability.dateKey,
      status: "no_questions",
      message: "At least 3 active questions are required. Add more or restore archived questions in the admin panel.",
      totalQuestions: 0,
      currentPosition: null,
      session: null,
      currentQuestion: null,
      quickFact: null,
      reviewQuestions: null
    };
  }

  const questions = getQuestionsForSet(availability.dateKey);
  if (questions.length < 3) {
    return {
      dateKey: availability.dateKey,
      status: "no_questions",
      message: "At least 3 active questions are required. Add more or restore archived questions in the admin panel.",
      totalQuestions: 0,
      currentPosition: null,
      session: null,
      currentQuestion: null,
      quickFact: null,
      reviewQuestions: null
    };
  }
  const session = getSession(sessionId, availability.dateKey);

  if (!session) {
    return {
      dateKey: availability.dateKey,
      status: "ready",
      message: "Today's 3-question set is ready.",
      totalQuestions: questions.length,
      currentPosition: 1,
      session: null,
      currentQuestion: null,
      quickFact: null,
      reviewQuestions: null
    };
  }

  touchSession(sessionId, availability.dateKey);

  if (session.completedAt) {
    return {
      dateKey: availability.dateKey,
      status: "completed",
      message: "You finished today's questions.",
      totalQuestions: questions.length,
      currentPosition: null,
      session,
      currentQuestion: null,
      quickFact: getQuickFactForSeed(`${availability.dateKey}-${session.score}`),
      reviewQuestions: buildCompletedReviews(session, questions)
    };
  }

  const currentQuestion = questions[session.currentQIndex] ?? null;

  return {
    dateKey: availability.dateKey,
    status: "in_progress",
    message: "Pick up where you left off.",
    totalQuestions: questions.length,
    currentPosition: currentQuestion ? currentQuestion.position : null,
    session,
    currentQuestion: currentQuestion ? serializeActiveQuestion(currentQuestion) : null,
    quickFact: null,
    reviewQuestions: null
  };
}

function mapAdminQuestion(row: AdminQuestionRow): AdminQuestion {
  const question = parseStoredQuestion(row);

  return {
    ...question,
    hasBeenUsed: row.assigned_count > 0,
    assignedCount: row.assigned_count,
    answerCount: row.answer_count
  };
}

function requireExistingQuestion(questionId: number) {
  const question = getQuestionById(questionId);

  if (!question) {
    throw new Error("Question not found.");
  }

  return question;
}

export function getAppState(sessionId: string, trackVisit = false, isAdminVisit = false) {
  return buildState(sessionId, trackVisit, isAdminVisit);
}

export function startSession(sessionId: string) {
  const state = buildState(sessionId, false);

  if (state.status !== "ready") {
    return state;
  }

  const dailySet = getDailySet(state.dateKey);

  if (!dailySet) {
    return state;
  }

  const now = new Date().toISOString();

  db.prepare(
    `
      INSERT OR IGNORE INTO daily_sessions (
        session_id,
        set_date,
        daily_set_id,
        started_at,
        current_q_index,
        score,
        last_seen_at
      ) VALUES (?, ?, ?, ?, 0, 0, ?)
    `
  ).run(sessionId, state.dateKey, dailySet.id, now, now);

  recordEvent("session_started", state.dateKey, sessionId, undefined, { dailySetId: dailySet.id });

  return buildState(sessionId, false);
}

export function submitAnswer(sessionId: string, selectedOptionIndex: number) {
  const state = buildState(sessionId, false);

  if (state.status !== "in_progress" || !state.session || !state.currentQuestion) {
    throw new Error("There is no active question to answer right now.");
  }

  const questions = getQuestionsForSet(state.dateKey);
  const currentQuestion = questions[state.session.currentQIndex];

  if (!currentQuestion) {
    throw new Error("Question not found for the current session.");
  }

  if (
    !Number.isInteger(selectedOptionIndex) ||
    selectedOptionIndex < 0 ||
    selectedOptionIndex >= currentQuestion.options.length
  ) {
    throw new Error("Selected option must match one of the available answers.");
  }

  const existingAnswer =
    (db
      .prepare(
        `
          SELECT selected_option_index
          FROM session_answers
          WHERE session_id = ? AND set_date = ? AND question_id = ?
        `
      )
      .get(sessionId, state.dateKey, currentQuestion.id) as { selected_option_index: number } | undefined) ?? null;

  if (existingAnswer) {
    return {
      completed: Boolean(state.session.completedAt),
      score: state.session.score,
      session: state.session,
      review: serializeReview(currentQuestion, existingAnswer.selected_option_index)
    };
  }

  const now = new Date().toISOString();
  const isCorrect = selectedOptionIndex === currentQuestion.correctOptionIndex;
  const completed = currentQuestion.position === questions.length;
  const newScore = state.session.score + (isCorrect ? 1 : 0);
  const nextIndex = completed ? questions.length : state.session.currentQIndex + 1;

  const transaction = db.transaction(() => {
    db.prepare(
      `
        INSERT INTO session_answers (
          session_id,
          set_date,
          question_id,
          question_position,
          selected_option_index,
          is_correct,
          answered_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      sessionId,
      state.dateKey,
      currentQuestion.id,
      currentQuestion.position,
      selectedOptionIndex,
      isCorrect ? 1 : 0,
      now
    );

    db.prepare(
      `
        UPDATE daily_sessions
        SET current_q_index = ?, score = ?, completed_at = ?, last_seen_at = ?
        WHERE session_id = ? AND set_date = ?
      `
    ).run(nextIndex, newScore, completed ? now : null, now, sessionId, state.dateKey);
  });

  transaction();

  recordEvent("answer_submitted", state.dateKey, sessionId, currentQuestion.id, {
    questionPosition: currentQuestion.position,
    selectedOptionIndex,
    isCorrect
  });

  if (completed) {
    recordEvent("session_completed", state.dateKey, sessionId, undefined, { score: newScore });
  }

  return {
    completed,
    score: newScore,
    session: getSession(sessionId, state.dateKey),
    review: serializeReview(currentQuestion, selectedOptionIndex)
  };
}

export function saveFeedback(sessionId: string, emoji: string) {
  if (!["happy", "neutral", "sad"].includes(emoji)) {
    throw new Error("Feedback emoji must be one of happy, neutral, or sad.");
  }

  const state = buildState(sessionId, false);

  if (state.status !== "completed" || !state.session) {
    throw new Error("Feedback can only be saved after a completed session.");
  }

  db.prepare(
    "UPDATE daily_sessions SET feedback_emoji = ?, last_seen_at = ? WHERE session_id = ? AND set_date = ?"
  ).run(emoji, new Date().toISOString(), sessionId, state.dateKey);

  recordEvent("feedback_submitted", state.dateKey, sessionId, undefined, { emoji });

  return buildState(sessionId, false);
}

export function uploadQuestions(rawQuestions: unknown[]) {
  return insertQuestions(db, rawQuestions);
}

export function getAdminQuestions() {
  const rows = db
    .prepare(
      `
        SELECT
          ${questionSelectFields},
          COUNT(DISTINCT dsq.id) AS assigned_count,
          COUNT(DISTINCT sa.id) AS answer_count
        FROM question_pool q
        LEFT JOIN daily_set_questions dsq ON dsq.question_id = q.id
        LEFT JOIN session_answers sa ON sa.question_id = q.id
        GROUP BY
          q.id,
          q.sequence_number,
          q.prompt,
          q.options_json,
          q.correct_option_index,
          q.explanation,
          q.wrong_reasons_json,
          q.teaching_pearl,
          q.core_takeaway,
          q.references_text,
          q.is_active,
          q.created_at,
          q.updated_at
        ORDER BY q.sequence_number ASC
      `
    )
    .all() as AdminQuestionRow[];

  return rows.map(mapAdminQuestion);
}

export function updateQuestion(questionId: number, rawQuestion: unknown) {
  const existingQuestion = requireExistingQuestion(questionId);
  const normalized = normalizeQuestionInput(rawQuestion);
  const now = new Date().toISOString();

  db.prepare(
    `
      UPDATE question_pool
      SET
        prompt = ?,
        options_json = ?,
        correct_option_index = ?,
        explanation = ?,
        wrong_reasons_json = ?,
        teaching_pearl = ?,
        core_takeaway = ?,
        references_text = ?,
        updated_at = ?
      WHERE id = ?
    `
  ).run(
    normalized.prompt,
    JSON.stringify(normalized.options),
    normalized.correctOptionIndex,
    normalized.explanation,
    JSON.stringify(normalized.wrongReasons),
    normalized.teachingPearl,
    normalized.coreTakeaway,
    normalized.referencesText ?? null,
    now,
    questionId
  );

  return {
    question: {
      ...requireExistingQuestion(questionId),
      isActive: existingQuestion.isActive
    }
  };
}

export function setQuestionArchived(questionId: number, archived: boolean) {
  requireExistingQuestion(questionId);
  const affectedSets = archived ? getDailySetsContainingQuestion(questionId) : [];

  const transaction = db.transaction(() => {
    db.prepare("UPDATE question_pool SET is_active = ?, updated_at = ? WHERE id = ?").run(
      archived ? 0 : 1,
      new Date().toISOString(),
      questionId
    );

    affectedSets.forEach((setRow) => {
      repairDailySet(setRow.set_date);
    });
  });

  transaction();

  return {
    question: requireExistingQuestion(questionId)
  };
}

export function deleteQuestion(questionId: number) {
  requireExistingQuestion(questionId);

  const affectedSets = getDailySetsContainingQuestion(questionId);

  const transaction = db.transaction(() => {
    db.prepare("DELETE FROM session_answers WHERE question_id = ?").run(questionId);
    db.prepare("DELETE FROM daily_set_questions WHERE question_id = ?").run(questionId);
    db.prepare("DELETE FROM question_pool WHERE id = ?").run(questionId);

    affectedSets.forEach((setRow) => {
      repairDailySet(setRow.set_date);
    });
  });

  transaction();

  return { deleted: true };
}

export function getQuickFacts() {
  return getAllQuickFacts();
}

export function getTodayDailySetAdminState() {
  const availability = getTodayAvailability();
  const currentQuestions = getDailySet(availability.dateKey) ? getQuestionsForSet(availability.dateKey) : [];
  const suggestedQuestions = getExpectedQuestionsForDate(availability.dateKey);
  const startedSessionCount =
    (db
      .prepare("SELECT COUNT(*) AS value FROM daily_sessions WHERE set_date = ?")
      .get(availability.dateKey) as { value: number }).value ?? 0;

  return {
    dateKey: availability.dateKey,
    isWeekend: availability.isWeekend,
    beforeRelease: availability.beforeRelease,
    isLive: availability.isLive,
    currentQuestions: currentQuestions.map(summarizeQuestion),
    currentQuestionIds: currentQuestions.map((question) => question.id),
    suggestedQuestions: suggestedQuestions.map(summarizeQuestion),
    suggestedQuestionIds: suggestedQuestions.map((question) => question.id),
    startedSessionCount
  };
}

export function overrideTodayDailySet(questionIds: number[]) {
  const availability = getTodayAvailability();

  if (availability.isWeekend) {
    throw new Error("Weekend delivery is disabled, so today's set cannot be overridden.");
  }

  const uniqueQuestionIds = [...new Set(questionIds)];

  if (uniqueQuestionIds.length !== 3) {
    throw new Error("Choose exactly 3 active questions for today's set.");
  }

  const selectedQuestions = uniqueQuestionIds.map((questionId) => {
    const question = requireExistingQuestion(questionId);

    if (!question.isActive) {
      throw new Error(`Question #${question.sequenceNumber} is archived. Restore it before using it in today's set.`);
    }

    return question;
  });

  const transaction = db.transaction(() => {
    const dailySet = getDailySet(availability.dateKey) ?? createDailySet(availability.dateKey);
    replaceDailySetQuestions(dailySet.id, selectedQuestions);
    db.prepare("DELETE FROM session_answers WHERE set_date = ?").run(availability.dateKey);
    db.prepare("DELETE FROM daily_sessions WHERE set_date = ?").run(availability.dateKey);
  });

  transaction();

  recordEvent("admin_daily_set_override", availability.dateKey, undefined, undefined, {
    questionIds: uniqueQuestionIds
  });

  return getTodayDailySetAdminState();
}

export function createQuickFact(rawQuickFact: unknown) {
  const quickFact = normalizeQuickFactInput(rawQuickFact);
  const now = new Date().toISOString();
  const result = db
    .prepare("INSERT INTO quick_facts (title, fact, created_at, updated_at) VALUES (?, ?, ?, ?)")
    .run(quickFact.title, quickFact.fact, now, now);

  return {
    quickFact: requireExistingQuickFact(Number(result.lastInsertRowid))
  };
}

export function updateQuickFact(quickFactId: number, rawQuickFact: unknown) {
  requireExistingQuickFact(quickFactId);
  const quickFact = normalizeQuickFactInput(rawQuickFact);

  db.prepare(
    `
      UPDATE quick_facts
      SET title = ?, fact = ?, updated_at = ?
      WHERE id = ?
    `
  ).run(quickFact.title, quickFact.fact, new Date().toISOString(), quickFactId);

  return {
    quickFact: requireExistingQuickFact(quickFactId)
  };
}

export function deleteQuickFact(quickFactId: number) {
  requireExistingQuickFact(quickFactId);
  db.prepare("DELETE FROM quick_facts WHERE id = ?").run(quickFactId);
  return { deleted: true };
}

export function resetLearnerStats() {
  const transaction = db.transaction(() => {
    db.prepare("DELETE FROM analytics_events").run();
    db.prepare("DELETE FROM session_answers").run();
    db.prepare("DELETE FROM daily_sessions").run();
    db.prepare("DELETE FROM daily_set_questions").run();
    db.prepare("DELETE FROM daily_sets").run();
  });

  transaction();

  return { reset: true };
}

export function getAnalytics() {
  const totalVisits =
    (db
      .prepare("SELECT COUNT(*) AS value FROM analytics_events WHERE event_type = 'visit'")
      .get() as { value: number }).value ?? 0;
  const sessionsStarted =
    (db.prepare("SELECT COUNT(*) AS value FROM daily_sessions").get() as { value: number }).value ?? 0;
  const sessionsCompleted =
    (db
      .prepare("SELECT COUNT(*) AS value FROM daily_sessions WHERE completed_at IS NOT NULL")
      .get() as { value: number }).value ?? 0;
  const averageScore =
    (db
      .prepare("SELECT AVG(score * 1.0) AS value FROM daily_sessions WHERE completed_at IS NOT NULL")
      .get() as { value: number | null }).value ?? 0;
  const questionPoolCount =
    (db.prepare("SELECT COUNT(*) AS value FROM question_pool").get() as { value: number }).value ?? 0;
  const activeQuestionCount =
    (db.prepare("SELECT COUNT(*) AS value FROM question_pool WHERE is_active = 1").get() as { value: number }).value ??
    0;
  const archivedQuestionCount =
    (db.prepare("SELECT COUNT(*) AS value FROM question_pool WHERE is_active = 0").get() as { value: number }).value ??
    0;
  const usedQuestionCount =
    (db
      .prepare("SELECT COUNT(DISTINCT question_id) AS value FROM daily_set_questions")
      .get() as { value: number }).value ?? 0;
  const remainingQuestions =
    (db
      .prepare(
        `
          SELECT COUNT(*) AS value
          FROM question_pool q
          WHERE q.is_active = 1
            AND q.id NOT IN (SELECT question_id FROM daily_set_questions)
        `
      )
      .get() as { value: number }).value ?? 0;

  const dailyVisits = db
    .prepare(
      `
        SELECT set_date, COUNT(*) AS visits
        FROM analytics_events
        WHERE event_type = 'visit'
        GROUP BY set_date
        ORDER BY set_date DESC
      `
    )
    .all() as Array<{ set_date: string; visits: number }>;

  const dailySessions = db
    .prepare(
      `
        SELECT
          set_date,
          COUNT(*) AS started,
          SUM(CASE WHEN completed_at IS NOT NULL THEN 1 ELSE 0 END) AS completed,
          AVG(CASE WHEN completed_at IS NOT NULL THEN score * 1.0 END) AS average_score
        FROM daily_sessions
        GROUP BY set_date
        ORDER BY set_date DESC
      `
    )
    .all() as Array<{ set_date: string; started: number; completed: number; average_score: number | null }>;

  const monthlySessions = db
    .prepare(
      `
        SELECT
          SUBSTR(set_date, 1, 7) AS month_key,
          COUNT(*) AS started,
          SUM(CASE WHEN completed_at IS NOT NULL THEN 1 ELSE 0 END) AS completed,
          AVG(CASE WHEN completed_at IS NOT NULL THEN score * 1.0 END) AS average_score
        FROM daily_sessions
        GROUP BY month_key
        ORDER BY month_key DESC
      `
    )
    .all() as Array<{ month_key: string; started: number; completed: number; average_score: number | null }>;

  const monthlyVisits = db
    .prepare(
      `
        SELECT SUBSTR(set_date, 1, 7) AS month_key, COUNT(*) AS visits
        FROM analytics_events
        WHERE event_type = 'visit'
        GROUP BY month_key
        ORDER BY month_key DESC
      `
    )
    .all() as Array<{ month_key: string; visits: number }>;

  const questionAccuracy = db
    .prepare(
      `
        SELECT
          q.id,
          q.sequence_number,
          q.prompt,
          q.is_active,
          COUNT(sa.id) AS attempts,
          COALESCE(SUM(sa.is_correct), 0) AS correct_answers
        FROM question_pool q
        LEFT JOIN session_answers sa ON sa.question_id = q.id
        GROUP BY q.id, q.sequence_number, q.prompt, q.is_active
        ORDER BY q.sequence_number ASC
      `
    )
    .all() as Array<{
    id: number;
    sequence_number: number;
    prompt: string;
    is_active: number;
    attempts: number;
    correct_answers: number;
  }>;

  const dailyMap = new Map<
    string,
    { period: string; visits: number; sessionsStarted: number; sessionsCompleted: number; averageScore: number | null }
  >();

  dailyVisits.forEach((row) => {
    dailyMap.set(row.set_date, {
      period: row.set_date,
      visits: row.visits,
      sessionsStarted: 0,
      sessionsCompleted: 0,
      averageScore: null
    });
  });

  dailySessions.forEach((row) => {
    const current = dailyMap.get(row.set_date) ?? {
      period: row.set_date,
      visits: 0,
      sessionsStarted: 0,
      sessionsCompleted: 0,
      averageScore: null
    };

    current.sessionsStarted = row.started;
    current.sessionsCompleted = row.completed;
    current.averageScore = row.average_score;
    dailyMap.set(row.set_date, current);
  });

  const monthlyMap = new Map<
    string,
    { period: string; visits: number; sessionsStarted: number; sessionsCompleted: number; averageScore: number | null }
  >();

  monthlyVisits.forEach((row) => {
    monthlyMap.set(row.month_key, {
      period: row.month_key,
      visits: row.visits,
      sessionsStarted: 0,
      sessionsCompleted: 0,
      averageScore: null
    });
  });

  monthlySessions.forEach((row) => {
    const current = monthlyMap.get(row.month_key) ?? {
      period: row.month_key,
      visits: 0,
      sessionsStarted: 0,
      sessionsCompleted: 0,
      averageScore: null
    };

    current.sessionsStarted = row.started;
    current.sessionsCompleted = row.completed;
    current.averageScore = row.average_score;
    monthlyMap.set(row.month_key, current);
  });

  return {
    summary: {
      totalVisits,
      sessionsStarted,
      sessionsCompleted,
      averageScore,
      questionPoolCount,
      activeQuestionCount,
      archivedQuestionCount,
      usedQuestionCount,
      remainingQuestions
    },
    daily: Array.from(dailyMap.values()).sort((a, b) => b.period.localeCompare(a.period)),
    monthly: Array.from(monthlyMap.values()).sort((a, b) => b.period.localeCompare(a.period)),
    questionAccuracy: questionAccuracy.map((row) => ({
      questionId: row.id,
      sequenceNumber: row.sequence_number,
      prompt: row.prompt,
      isActive: Boolean(row.is_active),
      attempts: row.attempts,
      correctAnswers: row.correct_answers,
      accuracy: row.attempts === 0 ? null : row.correct_answers / row.attempts
    }))
  };
}
