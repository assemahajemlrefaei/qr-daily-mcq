import { executeStatement, getDb, queryAll, queryOne, type DbExecutor, withWriteTransaction } from "@/lib/db";
import {
  getClinicBlockInfo,
  getClinicContextForDate,
  getClinicGroupLabel,
  getClinicRotationStartDate,
  selectSharedQuestionBlock,
  type ClinicRotationReset,
  QUESTIONS_PER_SHARED_BLOCK,
  selectClinicQuestionsForDate
} from "@/lib/clinic-rotation";
import { normalizeQuestionInput, parseStoredQuestion } from "@/lib/questions";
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

type QuickFactRow = {
  id: number;
  title: string;
  fact: string;
  created_at: string;
  updated_at: string | null;
};

type ClinicRotationResetRow = {
  id: number;
  effective_block_index: number;
  question_set_index: number;
  created_at: string;
};

type DailySetQuestionSummary = {
  id: number;
  sequenceNumber: number;
  prompt: string;
};

type ClinicRotationAnchor = {
  source: "default" | "admin_reset";
  effectiveBlockIndex: number | null;
  effectiveBlockStartDate: string | null;
  effectiveBlockEndDate: string | null;
  effectiveGroupNumber: number | null;
  effectiveGroupLabel: string | null;
  effectiveQuestionSetIndex: number | null;
  effectiveQuestionSetNumber: number | null;
  createdAt: string | null;
  description: string;
};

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

function mapQuickFactRow(row: QuickFactRow): QuickFact {
  return {
    id: row.id,
    title: row.title,
    fact: row.fact,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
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

function formatQuestionSliceLabel(sequenceNumbers: number[]) {
  if (sequenceNumbers.length === 0) {
    return "Not enough active questions";
  }

  if (sequenceNumbers.length === 1) {
    return `#${sequenceNumbers[0]}`;
  }

  return `#${sequenceNumbers[0]} to #${sequenceNumbers[sequenceNumbers.length - 1]}`;
}

function mapClinicRotationResetRow(row: ClinicRotationResetRow): ClinicRotationReset {
  return {
    effectiveBlockIndex: row.effective_block_index,
    questionSetIndex: row.question_set_index,
    createdAt: row.created_at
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

async function getClinicRotationResets(executor?: DbExecutor) {
  const db = executor ?? (await getDb());
  const rows = await queryAll<ClinicRotationResetRow>(
    db,
    `
      SELECT id, effective_block_index, question_set_index, created_at
      FROM clinic_rotation_resets
      ORDER BY effective_block_index ASC, created_at ASC, id ASC
    `
  );

  return rows.map(mapClinicRotationResetRow);
}

async function getResolvedClinicContextForDate(
  dateKey: string,
  executor?: DbExecutor,
  rotationResets?: ClinicRotationReset[]
) {
  const resets = rotationResets ?? (await getClinicRotationResets(executor));
  return getClinicContextForDate(dateKey, resets);
}

function buildRotationAnchorForDate(dateKey: string, rotationResets: ClinicRotationReset[]): ClinicRotationAnchor {
  const clinic = getClinicContextForDate(dateKey, rotationResets);

  if (!clinic.scheduleStarted || clinic.clinicBlockIndex === null) {
    return {
      source: "default",
      effectiveBlockIndex: null,
      effectiveBlockStartDate: null,
      effectiveBlockEndDate: null,
      effectiveGroupNumber: null,
      effectiveGroupLabel: null,
      effectiveQuestionSetIndex: null,
      effectiveQuestionSetNumber: null,
      createdAt: null,
      description: `Clinic rotation begins on ${getClinicRotationStartDate()}.`
    };
  }

  const latestApplicableReset =
    rotationResets
      .filter((reset) => reset.effectiveBlockIndex <= clinic.clinicBlockIndex!)
      .sort((left, right) => right.effectiveBlockIndex - left.effectiveBlockIndex)[0] ?? null;

  const anchorBlock = getClinicBlockInfo(latestApplicableReset?.effectiveBlockIndex ?? 0, rotationResets);

  if (!latestApplicableReset) {
    return {
      source: "default",
      effectiveBlockIndex: anchorBlock.clinicBlockIndex,
      effectiveBlockStartDate: anchorBlock.blockStartDate,
      effectiveBlockEndDate: anchorBlock.blockEndDate,
      effectiveGroupNumber: anchorBlock.clinicGroupNumber,
      effectiveGroupLabel: anchorBlock.clinicGroupLabel,
      effectiveQuestionSetIndex: anchorBlock.questionSetIndex,
      effectiveQuestionSetNumber: anchorBlock.questionSetNumber,
      createdAt: null,
      description: `The curriculum is following the original clinic anchor that began with ${anchorBlock.clinicGroupLabel} on ${anchorBlock.blockStartDate}.`
    };
  }

  return {
    source: "admin_reset",
    effectiveBlockIndex: anchorBlock.clinicBlockIndex,
    effectiveBlockStartDate: anchorBlock.blockStartDate,
    effectiveBlockEndDate: anchorBlock.blockEndDate,
    effectiveGroupNumber: anchorBlock.clinicGroupNumber,
    effectiveGroupLabel: anchorBlock.clinicGroupLabel,
    effectiveQuestionSetIndex: latestApplicableReset.questionSetIndex,
    effectiveQuestionSetNumber: latestApplicableReset.questionSetIndex + 1,
    createdAt: latestApplicableReset.createdAt ?? null,
    description: `An admin restart anchored the current curriculum to ${anchorBlock.clinicGroupLabel}'s block starting ${anchorBlock.blockStartDate}, while the clinic calendar kept running normally.`
  };
}

function buildAnalyticsPayload(clinic: Awaited<ReturnType<typeof getResolvedClinicContextForDate>>, payload?: unknown) {
  const clinicPayload = clinic.scheduleStarted
    ? {
        clinicGroupNumber: clinic.clinicGroupNumber,
        clinicGroupLabel: clinic.clinicGroupLabel,
        questionSetNumber: clinic.questionSetNumber,
        weekdayPosition: clinic.weekdayPosition
      }
    : { clinicGroupNumber: null, clinicGroupLabel: getClinicGroupLabel(null) };

  if (payload === undefined) {
    return clinicPayload;
  }

  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    return { ...clinicPayload, ...(payload as Record<string, unknown>) };
  }

  return {
    ...clinicPayload,
    value: payload
  };
}

async function recordEvent(
  eventType: string,
  setDate: string,
  sessionId?: string,
  questionId?: number,
  payload?: unknown,
  executor?: DbExecutor
) {
  const db = executor ?? (await getDb());
  const clinic = await getResolvedClinicContextForDate(setDate, db);

  await executeStatement(
    db,
    `
      INSERT INTO analytics_events (event_type, set_date, session_id, question_id, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `,
    [
      eventType,
      setDate,
      sessionId ?? null,
      questionId ?? null,
      JSON.stringify(buildAnalyticsPayload(clinic, payload)),
      new Date().toISOString()
    ]
  );
}

async function getDailySet(dateKey: string, executor?: DbExecutor) {
  const db = executor ?? (await getDb());
  return (await queryOne<DailySetRow>(db, "SELECT id, set_date FROM daily_sets WHERE set_date = ?", [dateKey])) ?? null;
}

async function getQuestionsForSet(dateKey: string, executor?: DbExecutor) {
  const db = executor ?? (await getDb());
  const rows = await queryAll<QuestionRecord>(
    db,
    `
      SELECT
        ${questionSelectFields},
        dsq.position
      FROM daily_sets ds
      INNER JOIN daily_set_questions dsq ON dsq.daily_set_id = ds.id
      INNER JOIN question_pool q ON q.id = dsq.question_id
      WHERE ds.set_date = ?
      ORDER BY dsq.position ASC
    `,
    [dateKey]
  );

  return rows.map((row) => parseStoredQuestion(row));
}

async function getQuestionById(questionId: number, executor?: DbExecutor) {
  const db = executor ?? (await getDb());
  const row = await queryOne<QuestionRecord>(
    db,
    `
      SELECT
        ${questionSelectFields}
      FROM question_pool q
      WHERE q.id = ?
    `,
    [questionId]
  );

  return row ? parseStoredQuestion(row) : null;
}

async function getQuickFactById(quickFactId: number, executor?: DbExecutor) {
  const db = executor ?? (await getDb());
  const row = await queryOne<QuickFactRow>(
    db,
    `
      SELECT id, title, fact, created_at, updated_at
      FROM quick_facts
      WHERE id = ?
    `,
    [quickFactId]
  );

  return row ? mapQuickFactRow(row) : null;
}

async function requireExistingQuickFact(quickFactId: number, executor?: DbExecutor) {
  const quickFact = await getQuickFactById(quickFactId, executor);

  if (!quickFact) {
    throw new Error("Quick fact not found.");
  }

  return quickFact;
}

async function getAllQuickFacts(executor?: DbExecutor) {
  const db = executor ?? (await getDb());
  const rows = await queryAll<QuickFactRow>(
    db,
    `
      SELECT id, title, fact, created_at, updated_at
      FROM quick_facts
      ORDER BY created_at ASC, id ASC
    `
  );

  return rows.map(mapQuickFactRow);
}

async function getQuickFactForSeed(seed: string) {
  return pickQuickFact(seed, await getAllQuickFacts());
}

async function getActiveQuestionsOrdered(executor?: DbExecutor) {
  const db = executor ?? (await getDb());
  const rows = await queryAll<QuestionRecord>(
    db,
    `
      SELECT
        ${questionSelectFields}
      FROM question_pool q
      WHERE q.is_active = 1
      ORDER BY q.sequence_number ASC
    `
  );

  return rows.map((row) => parseStoredQuestion(row));
}

async function buildClinicScheduleRows(
  currentBlockIndex: number,
  activeQuestions: StoredQuestion[],
  rotationResets: ClinicRotationReset[]
) {
  return Array.from({ length: 8 }, (_, offset) => {
    const block = getClinicBlockInfo(currentBlockIndex + offset, rotationResets);
    const sharedBlock = selectSharedQuestionBlock(activeQuestions, block.questionSetIndex);
    const sharedSequenceNumbers = sharedBlock.map((question) => question.sequenceNumber);
    const dayOneSequenceNumbers = sharedBlock.slice(0, 3).map((question) => question.sequenceNumber);
    const dayTenSequenceNumbers = sharedBlock.slice(-3).map((question) => question.sequenceNumber);

    return {
      ...block,
      sharedSequenceLabel: formatQuestionSliceLabel(sharedSequenceNumbers),
      dayOneLabel: formatQuestionSliceLabel(dayOneSequenceNumbers),
      dayTenLabel: formatQuestionSliceLabel(dayTenSequenceNumbers)
    };
  });
}

async function getPreviousDailySet(dateKey: string, executor?: DbExecutor) {
  const db = executor ?? (await getDb());
  return (
    (await queryOne<DailySetRow>(
      db,
      "SELECT id, set_date FROM daily_sets WHERE set_date < ? ORDER BY set_date DESC LIMIT 1",
      [dateKey]
    )) ?? null
  );
}

async function getDailySetsContainingQuestion(questionId: number, executor?: DbExecutor) {
  const db = executor ?? (await getDb());
  return queryAll<DailySetRow>(
    db,
    `
      SELECT ds.id, ds.set_date
      FROM daily_sets ds
      INNER JOIN daily_set_questions dsq ON dsq.daily_set_id = ds.id
      WHERE dsq.question_id = ?
      ORDER BY ds.set_date ASC
    `,
    [questionId]
  );
}

async function getDailySetsOnOrAfter(dateKey: string, executor?: DbExecutor) {
  const db = executor ?? (await getDb());
  return queryAll<DailySetRow>(
    db,
    `
      SELECT id, set_date
      FROM daily_sets
      WHERE set_date >= ?
      ORDER BY set_date ASC
    `,
    [dateKey]
  );
}

async function getSetQuestionsById(dailySetId: number, executor?: DbExecutor) {
  const db = executor ?? (await getDb());
  const rows = await queryAll<QuestionRecord>(
    db,
    `
      SELECT
        ${questionSelectFields},
        dsq.position
      FROM daily_set_questions dsq
      INNER JOIN question_pool q ON q.id = dsq.question_id
      WHERE dsq.daily_set_id = ?
      ORDER BY dsq.position ASC
    `,
    [dailySetId]
  );

  return rows.map((row) => parseStoredQuestion(row));
}

async function getExpectedQuestionsForDate(
  dateKey: string,
  executor?: DbExecutor,
  rotationResets?: ClinicRotationReset[]
) {
  const activeQuestions = await getActiveQuestionsOrdered(executor);
  const resets = rotationResets ?? (await getClinicRotationResets(executor));
  return selectClinicQuestionsForDate(activeQuestions, dateKey, resets);
}

async function getNextQuestionsForRotation(
  dateKey: string,
  executor?: DbExecutor,
  rotationResets?: ClinicRotationReset[]
) {
  return getExpectedQuestionsForDate(dateKey, executor, rotationResets);
}

async function createDailySet(executor: DbExecutor, dateKey: string) {
  const createdAt = new Date().toISOString();
  const result = await executeStatement(executor, "INSERT INTO daily_sets (set_date, created_at) VALUES (?, ?)", [
    dateKey,
    createdAt
  ]);

  return {
    id: Number(result.lastInsertRowid ?? 0),
    set_date: dateKey
  } satisfies DailySetRow;
}

async function replaceDailySetQuestions(executor: DbExecutor, dailySetId: number, questions: StoredQuestion[]) {
  await executeStatement(executor, "DELETE FROM daily_set_questions WHERE daily_set_id = ?", [dailySetId]);

  for (const [index, question] of questions.entries()) {
    await executeStatement(
      executor,
      "INSERT INTO daily_set_questions (daily_set_id, question_id, position) VALUES (?, ?, ?)",
      [dailySetId, question.id, index + 1]
    );
  }
}

async function reconcileSessionsForSet(executor: DbExecutor, dailySetId: number, setDate: string) {
  const setQuestions = await getSetQuestionsById(dailySetId, executor);
  const totalQuestions = setQuestions.length;
  const positionByQuestionId = new Map(setQuestions.map((question) => [question.id, question.position]));
  const sessionIds = await queryAll<{ session_id: string }>(
    executor,
    "SELECT session_id FROM daily_sessions WHERE set_date = ?",
    [setDate]
  );

  for (const { session_id } of sessionIds) {
    const answers = await queryAll<{ question_id: number; is_correct: number; answered_at: string }>(
      executor,
      `
        SELECT question_id, is_correct, answered_at
        FROM session_answers
        WHERE session_id = ? AND set_date = ?
        ORDER BY answered_at ASC
      `,
      [session_id, setDate]
    );

    for (const answer of answers) {
      const nextPosition = positionByQuestionId.get(answer.question_id);
      if (typeof nextPosition === "number") {
        await executeStatement(
          executor,
          `
            UPDATE session_answers
            SET question_position = ?
            WHERE session_id = ? AND set_date = ? AND question_id = ?
          `,
          [nextPosition, session_id, setDate, answer.question_id]
        );
      }
    }

    const keptAnswers = answers.filter((answer) => positionByQuestionId.has(answer.question_id));
    const answerCount = keptAnswers.length;
    const score = keptAnswers.reduce((total, answer) => total + (answer.is_correct ? 1 : 0), 0);
    const currentIndex = Math.min(answerCount, totalQuestions);
    const existingSession = await queryOne<{ completed_at: string | null }>(
      executor,
      "SELECT completed_at FROM daily_sessions WHERE session_id = ? AND set_date = ?",
      [session_id, setDate]
    );

    await executeStatement(
      executor,
      `
        UPDATE daily_sessions
        SET current_q_index = ?, score = ?, completed_at = ?
        WHERE session_id = ? AND set_date = ?
      `,
      [
        currentIndex,
        score,
        answerCount >= totalQuestions && totalQuestions > 0
          ? existingSession?.completed_at ?? new Date().toISOString()
          : null,
        session_id,
        setDate
      ]
    );
  }
}

async function repairDailySet(setDate: string, executor?: DbExecutor, rotationResets?: ClinicRotationReset[]) {
  if (!executor) {
    await withWriteTransaction(async (transaction) => {
      await repairDailySet(setDate, transaction, rotationResets);
    });
    return;
  }

  const dailySet = await getDailySet(setDate, executor);

  if (!dailySet) {
    return;
  }

  const expectedQuestions = await getExpectedQuestionsForDate(setDate, executor, rotationResets);
  await replaceDailySetQuestions(executor, dailySet.id, expectedQuestions);
  await reconcileSessionsForSet(executor, dailySet.id, setDate);
}

async function ensureDailySet(dateKey: string, rotationResets?: ClinicRotationReset[]) {
  const existing = await getDailySet(dateKey);

  if (existing) {
    return existing;
  }

  const nextQuestions = await getNextQuestionsForRotation(dateKey, undefined, rotationResets);

  if (nextQuestions.length < 3) {
    return null;
  }

  try {
    return await withWriteTransaction(async (transaction) => {
      const dailySet = await createDailySet(transaction, dateKey);
      await replaceDailySetQuestions(transaction, dailySet.id, nextQuestions);
      return dailySet;
    });
  } catch {
    return getDailySet(dateKey);
  }
}

async function getSession(sessionId: string, dateKey: string, executor?: DbExecutor): Promise<SessionState | null> {
  const db = executor ?? (await getDb());
  const row = await queryOne<DailySessionRow>(
    db,
    `
      SELECT session_id, set_date, started_at, current_q_index, completed_at, score, feedback_emoji
      FROM daily_sessions
      WHERE session_id = ? AND set_date = ?
    `,
    [sessionId, dateKey]
  );

  if (!row) {
    return null;
  }

  const answers = await queryAll<SessionAnswerRow>(
    db,
    `
      SELECT question_id, question_position, selected_option_index, is_correct, answered_at
      FROM session_answers
      WHERE session_id = ? AND set_date = ?
      ORDER BY question_position ASC
    `,
    [sessionId, dateKey]
  );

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

async function touchSession(sessionId: string, dateKey: string) {
  const db = await getDb();

  await executeStatement(db, "UPDATE daily_sessions SET last_seen_at = ? WHERE session_id = ? AND set_date = ?", [
    new Date().toISOString(),
    sessionId,
    dateKey
  ]);
}

async function buildState(sessionId: string, trackVisit = false, isAdminVisit = false): Promise<AppStateResponse> {
  const availability = getTodayAvailability();
  const rotationResets = await getClinicRotationResets();
  const clinic = getClinicContextForDate(availability.dateKey, rotationResets);

  if (trackVisit && !isAdminVisit) {
    await recordEvent("visit", availability.dateKey, sessionId, undefined, {
      status: !clinic.scheduleStarted
        ? "pre_rotation"
        : availability.isWeekend
          ? "weekend"
          : availability.beforeRelease
            ? "before_release"
            : "live"
    });
  }

  if (!clinic.scheduleStarted) {
    return {
      dateKey: availability.dateKey,
      status: "no_questions",
      message: `Clinic rotation begins on ${getClinicRotationStartDate()}.`,
      clinic,
      totalQuestions: 0,
      currentPosition: null,
      session: null,
      currentQuestion: null,
      quickFact: null,
      reviewQuestions: null
    };
  }

  if (availability.isWeekend) {
    return {
      dateKey: availability.dateKey,
      status: "weekend",
      message: `${clinic.clinicGroupLabel} is active from ${clinic.blockStartDate} to ${clinic.blockEndDate}. Questions are released on weekdays only.`,
      clinic,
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
      message: `${clinic.clinicGroupLabel} clinic questions unlock at 6:00 AM.`,
      clinic,
      totalQuestions: 0,
      currentPosition: null,
      session: null,
      currentQuestion: null,
      quickFact: null,
      reviewQuestions: null
    };
  }

  const dailySet = await ensureDailySet(availability.dateKey, rotationResets);

  if (!dailySet) {
    return {
      dateKey: availability.dateKey,
      status: "no_questions",
      message: `At least ${QUESTIONS_PER_SHARED_BLOCK} active questions are required to build a full clinic question block. Add more or restore archived questions in the admin panel.`,
      clinic,
      totalQuestions: 0,
      currentPosition: null,
      session: null,
      currentQuestion: null,
      quickFact: null,
      reviewQuestions: null
    };
  }

  const questions = await getQuestionsForSet(availability.dateKey);

  if (questions.length < 3) {
    return {
      dateKey: availability.dateKey,
      status: "no_questions",
      message: `At least ${QUESTIONS_PER_SHARED_BLOCK} active questions are required to build a full clinic question block. Add more or restore archived questions in the admin panel.`,
      clinic,
      totalQuestions: 0,
      currentPosition: null,
      session: null,
      currentQuestion: null,
      quickFact: null,
      reviewQuestions: null
    };
  }

  const session = await getSession(sessionId, availability.dateKey);

  if (!session) {
    return {
      dateKey: availability.dateKey,
      status: "ready",
      message: `${clinic.clinicGroupLabel} day ${clinic.weekdayPosition} of ${clinic.totalWeekdays} is ready.`,
      clinic,
      totalQuestions: questions.length,
      currentPosition: 1,
      session: null,
      currentQuestion: null,
      quickFact: null,
      reviewQuestions: null
    };
  }

  await touchSession(sessionId, availability.dateKey);

  if (session.completedAt) {
    return {
      dateKey: availability.dateKey,
      status: "completed",
      message: `You finished ${clinic.clinicGroupLabel} day ${clinic.weekdayPosition}.`,
      clinic,
      totalQuestions: questions.length,
      currentPosition: null,
      session,
      currentQuestion: null,
      quickFact: await getQuickFactForSeed(`${availability.dateKey}-${session.score}`),
      reviewQuestions: buildCompletedReviews(session, questions)
    };
  }

  const currentQuestion = questions[session.currentQIndex] ?? null;

  return {
    dateKey: availability.dateKey,
    status: "in_progress",
    message: `Pick up where you left off in ${clinic.clinicGroupLabel} day ${clinic.weekdayPosition}.`,
    clinic,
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

async function requireExistingQuestion(questionId: number, executor?: DbExecutor) {
  const question = await getQuestionById(questionId, executor);

  if (!question) {
    throw new Error("Question not found.");
  }

  return question;
}

export async function getAppState(sessionId: string, trackVisit = false, isAdminVisit = false) {
  return buildState(sessionId, trackVisit, isAdminVisit);
}

export async function startSession(sessionId: string) {
  const state = await buildState(sessionId, false);

  if (state.status !== "ready") {
    return state;
  }

  const dailySet = await getDailySet(state.dateKey);

  if (!dailySet) {
    return state;
  }

  const now = new Date().toISOString();
  const db = await getDb();

  await executeStatement(
    db,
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
    `,
    [sessionId, state.dateKey, dailySet.id, now, now]
  );

  await recordEvent("session_started", state.dateKey, sessionId, undefined, { dailySetId: dailySet.id });

  return buildState(sessionId, false);
}

export async function submitAnswer(sessionId: string, selectedOptionIndex: number) {
  const state = await buildState(sessionId, false);

  if (state.status !== "in_progress" || !state.session || !state.currentQuestion) {
    throw new Error("There is no active question to answer right now.");
  }

  const questions = await getQuestionsForSet(state.dateKey);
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

  const db = await getDb();
  const existingAnswer = await queryOne<{ selected_option_index: number }>(
    db,
    `
      SELECT selected_option_index
      FROM session_answers
      WHERE session_id = ? AND set_date = ? AND question_id = ?
    `,
    [sessionId, state.dateKey, currentQuestion.id]
  );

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

  await withWriteTransaction(async (transaction) => {
    await executeStatement(
      transaction,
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
      `,
      [
        sessionId,
        state.dateKey,
        currentQuestion.id,
        currentQuestion.position,
        selectedOptionIndex,
        isCorrect ? 1 : 0,
        now
      ]
    );

    await executeStatement(
      transaction,
      `
        UPDATE daily_sessions
        SET current_q_index = ?, score = ?, completed_at = ?, last_seen_at = ?
        WHERE session_id = ? AND set_date = ?
      `,
      [nextIndex, newScore, completed ? now : null, now, sessionId, state.dateKey]
    );
  });

  await recordEvent("answer_submitted", state.dateKey, sessionId, currentQuestion.id, {
    questionPosition: currentQuestion.position,
    selectedOptionIndex,
    isCorrect
  });

  if (completed) {
    await recordEvent("session_completed", state.dateKey, sessionId, undefined, { score: newScore });
  }

  return {
    completed,
    score: newScore,
    session: await getSession(sessionId, state.dateKey),
    review: serializeReview(currentQuestion, selectedOptionIndex)
  };
}

export async function saveFeedback(sessionId: string, emoji: string) {
  if (!["happy", "neutral", "sad"].includes(emoji)) {
    throw new Error("Feedback emoji must be one of happy, neutral, or sad.");
  }

  const state = await buildState(sessionId, false);

  if (state.status !== "completed" || !state.session) {
    throw new Error("Feedback can only be saved after a completed session.");
  }

  const db = await getDb();

  await executeStatement(
    db,
    "UPDATE daily_sessions SET feedback_emoji = ?, last_seen_at = ? WHERE session_id = ? AND set_date = ?",
    [emoji, new Date().toISOString(), sessionId, state.dateKey]
  );

  await recordEvent("feedback_submitted", state.dateKey, sessionId, undefined, { emoji });

  return buildState(sessionId, false);
}

export async function uploadQuestions(rawQuestions: unknown[]) {
  const questions = rawQuestions.map(normalizeQuestionInput);

  await withWriteTransaction(async (transaction) => {
    const maxSequenceRow = await queryOne<{ value: number }>(
      transaction,
      "SELECT COALESCE(MAX(sequence_number), 0) AS value FROM question_pool"
    );
    const maxSequence = Number(maxSequenceRow?.value ?? 0);
    const createdAt = new Date().toISOString();

    for (const [index, question] of questions.entries()) {
      await executeStatement(
        transaction,
        `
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
        `,
        [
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
        ]
      );
    }
  });

  return { inserted: questions.length };
}

export async function getAdminQuestions() {
  const db = await getDb();
  const rows = await queryAll<AdminQuestionRow>(
    db,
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
  );

  return rows.map(mapAdminQuestion);
}

export async function updateQuestion(questionId: number, rawQuestion: unknown) {
  await requireExistingQuestion(questionId);
  const normalized = normalizeQuestionInput(rawQuestion);
  const now = new Date().toISOString();
  const db = await getDb();

  await executeStatement(
    db,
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
    `,
    [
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
    ]
  );

  return {
    question: await requireExistingQuestion(questionId)
  };
}

export async function setQuestionArchived(questionId: number, archived: boolean) {
  await requireExistingQuestion(questionId);
  const affectedSets = archived ? await getDailySetsContainingQuestion(questionId) : [];

  await withWriteTransaction(async (transaction) => {
    await executeStatement(transaction, "UPDATE question_pool SET is_active = ?, updated_at = ? WHERE id = ?", [
      archived ? 0 : 1,
      new Date().toISOString(),
      questionId
    ]);

    for (const setRow of affectedSets) {
      await repairDailySet(setRow.set_date, transaction);
    }
  });

  return {
    question: await requireExistingQuestion(questionId)
  };
}

export async function deleteQuestion(questionId: number) {
  await requireExistingQuestion(questionId);
  const affectedSets = await getDailySetsContainingQuestion(questionId);

  await withWriteTransaction(async (transaction) => {
    await executeStatement(transaction, "DELETE FROM session_answers WHERE question_id = ?", [questionId]);
    await executeStatement(transaction, "DELETE FROM daily_set_questions WHERE question_id = ?", [questionId]);
    await executeStatement(transaction, "DELETE FROM question_pool WHERE id = ?", [questionId]);

    for (const setRow of affectedSets) {
      await repairDailySet(setRow.set_date, transaction);
    }
  });

  return { deleted: true };
}

export async function getQuickFacts() {
  return getAllQuickFacts();
}

export async function getTodayDailySetAdminState() {
  const availability = getTodayAvailability();
  const rotationResets = await getClinicRotationResets();
  const clinic = getClinicContextForDate(availability.dateKey, rotationResets);
  const activeQuestions = await getActiveQuestionsOrdered();
  const currentQuestions = (await getDailySet(availability.dateKey)) ? await getQuestionsForSet(availability.dateKey) : [];
  const suggestedQuestions = await getExpectedQuestionsForDate(availability.dateKey, undefined, rotationResets);
  const restartPreviewQuestions =
    clinic.scheduleStarted && clinic.clinicBlockIndex !== null
      ? selectClinicQuestionsForDate(activeQuestions, availability.dateKey, [
          { effectiveBlockIndex: clinic.clinicBlockIndex, questionSetIndex: 0 }
        ])
      : [];
  const clinicScheduleRows = await buildClinicScheduleRows(clinic.clinicBlockIndex ?? 0, activeQuestions, rotationResets);
  const rotationAnchor = buildRotationAnchorForDate(availability.dateKey, rotationResets);
  const db = await getDb();
  const startedSessionCountRow = await queryOne<{ value: number }>(
    db,
    "SELECT COUNT(*) AS value FROM daily_sessions WHERE set_date = ?",
    [availability.dateKey]
  );

  return {
    dateKey: availability.dateKey,
    clinic,
    isWeekend: availability.isWeekend,
    beforeRelease: availability.beforeRelease,
    isLive: availability.isLive,
    currentQuestions: currentQuestions.map(summarizeQuestion),
    currentQuestionIds: currentQuestions.map((question) => question.id),
    suggestedQuestions: suggestedQuestions.map(summarizeQuestion),
    suggestedQuestionIds: suggestedQuestions.map((question) => question.id),
    restartPreviewQuestions: restartPreviewQuestions.map(summarizeQuestion),
    restartPreviewQuestionIds: restartPreviewQuestions.map((question) => question.id),
    canRestartFromBeginning: clinic.scheduleStarted && activeQuestions.length >= QUESTIONS_PER_SHARED_BLOCK,
    rotationAnchor,
    clinicScheduleRows,
    startedSessionCount: Number(startedSessionCountRow?.value ?? 0)
  };
}

export async function overrideTodayDailySet(questionIds: number[]) {
  const availability = getTodayAvailability();
  const clinic = await getResolvedClinicContextForDate(availability.dateKey);

  if (!clinic.scheduleStarted) {
    throw new Error(`Clinic rotation begins on ${getClinicRotationStartDate()}, so today's set cannot be overridden yet.`);
  }

  if (availability.isWeekend) {
    throw new Error("Weekend delivery is disabled, so today's set cannot be overridden.");
  }

  const uniqueQuestionIds = [...new Set(questionIds)];

  if (uniqueQuestionIds.length !== 3) {
    throw new Error("Choose exactly 3 active questions for today's set.");
  }

  const selectedQuestions: StoredQuestion[] = [];

  for (const questionId of uniqueQuestionIds) {
    const question = await requireExistingQuestion(questionId);

    if (!question.isActive) {
      throw new Error(`Question #${question.sequenceNumber} is archived. Restore it before using it in today's set.`);
    }

    selectedQuestions.push(question);
  }

  await withWriteTransaction(async (transaction) => {
    const dailySet =
      (await getDailySet(availability.dateKey, transaction)) ?? (await createDailySet(transaction, availability.dateKey));
    await replaceDailySetQuestions(transaction, dailySet.id, selectedQuestions);
    await executeStatement(transaction, "DELETE FROM session_answers WHERE set_date = ?", [availability.dateKey]);
    await executeStatement(transaction, "DELETE FROM daily_sessions WHERE set_date = ?", [availability.dateKey]);
  });

  await recordEvent("admin_daily_set_override", availability.dateKey, undefined, undefined, {
    questionIds: uniqueQuestionIds
  });

  return getTodayDailySetAdminState();
}

export async function restartClinicRotationFromBeginning() {
  const availability = getTodayAvailability();
  const rotationResets = await getClinicRotationResets();
  const clinic = getClinicContextForDate(availability.dateKey, rotationResets);

  if (!clinic.scheduleStarted || clinic.clinicBlockIndex === null || clinic.blockStartDate === null) {
    throw new Error(`Clinic rotation begins on ${getClinicRotationStartDate()}, so the curriculum cannot be restarted yet.`);
  }

  const activeQuestions = await getActiveQuestionsOrdered();

  if (activeQuestions.length < QUESTIONS_PER_SHARED_BLOCK) {
    throw new Error(
      `At least ${QUESTIONS_PER_SHARED_BLOCK} active questions are required before the curriculum can restart from the beginning.`
    );
  }

  await withWriteTransaction(async (transaction) => {
    await executeStatement(
      transaction,
      `
        INSERT INTO clinic_rotation_resets (effective_block_index, question_set_index, created_at)
        VALUES (?, ?, ?)
      `,
      [clinic.clinicBlockIndex, 0, new Date().toISOString()]
    );

    await executeStatement(transaction, "DELETE FROM session_answers WHERE set_date >= ?", [availability.dateKey]);
    await executeStatement(transaction, "DELETE FROM daily_sessions WHERE set_date >= ?", [availability.dateKey]);

    const affectedSets = await getDailySetsOnOrAfter(availability.dateKey, transaction);
    const updatedResets = await getClinicRotationResets(transaction);

    for (const setRow of affectedSets) {
      await repairDailySet(setRow.set_date, transaction, updatedResets);
    }
  });

  await recordEvent("admin_clinic_rotation_restart", availability.dateKey, undefined, undefined, {
    effectiveBlockIndex: clinic.clinicBlockIndex,
    effectiveBlockStartDate: clinic.blockStartDate
  });

  return getTodayDailySetAdminState();
}

export async function createQuickFact(rawQuickFact: unknown) {
  const quickFact = normalizeQuickFactInput(rawQuickFact);
  const now = new Date().toISOString();
  const db = await getDb();
  const result = await executeStatement(
    db,
    "INSERT INTO quick_facts (title, fact, created_at, updated_at) VALUES (?, ?, ?, ?)",
    [quickFact.title, quickFact.fact, now, now]
  );

  return {
    quickFact: await requireExistingQuickFact(Number(result.lastInsertRowid ?? 0))
  };
}

export async function updateQuickFact(quickFactId: number, rawQuickFact: unknown) {
  await requireExistingQuickFact(quickFactId);
  const quickFact = normalizeQuickFactInput(rawQuickFact);
  const db = await getDb();

  await executeStatement(
    db,
    `
      UPDATE quick_facts
      SET title = ?, fact = ?, updated_at = ?
      WHERE id = ?
    `,
    [quickFact.title, quickFact.fact, new Date().toISOString(), quickFactId]
  );

  return {
    quickFact: await requireExistingQuickFact(quickFactId)
  };
}

export async function deleteQuickFact(quickFactId: number) {
  await requireExistingQuickFact(quickFactId);
  const db = await getDb();
  await executeStatement(db, "DELETE FROM quick_facts WHERE id = ?", [quickFactId]);
  return { deleted: true };
}

export async function resetLearnerStats() {
  await withWriteTransaction(async (transaction) => {
    await executeStatement(transaction, "DELETE FROM analytics_events");
    await executeStatement(transaction, "DELETE FROM session_answers");
    await executeStatement(transaction, "DELETE FROM daily_sessions");
    await executeStatement(transaction, "DELETE FROM daily_set_questions");
    await executeStatement(transaction, "DELETE FROM daily_sets");
  });

  return { reset: true };
}

export async function getAnalytics() {
  const db = await getDb();
  const totalVisits = Number(
    (
      await queryOne<{ value: number }>(db, "SELECT COUNT(*) AS value FROM analytics_events WHERE event_type = 'visit'")
    )?.value ?? 0
  );
  const sessionsStarted = Number(
    (await queryOne<{ value: number }>(db, "SELECT COUNT(*) AS value FROM daily_sessions"))?.value ?? 0
  );
  const sessionsCompleted = Number(
    (
      await queryOne<{ value: number }>(
        db,
        "SELECT COUNT(*) AS value FROM daily_sessions WHERE completed_at IS NOT NULL"
      )
    )?.value ?? 0
  );
  const averageScore = Number(
    (
      await queryOne<{ value: number | null }>(
        db,
        "SELECT AVG(score * 1.0) AS value FROM daily_sessions WHERE completed_at IS NOT NULL"
      )
    )?.value ?? 0
  );
  const questionPoolCount = Number(
    (await queryOne<{ value: number }>(db, "SELECT COUNT(*) AS value FROM question_pool"))?.value ?? 0
  );
  const activeQuestionCount = Number(
    (
      await queryOne<{ value: number }>(db, "SELECT COUNT(*) AS value FROM question_pool WHERE is_active = 1")
    )?.value ?? 0
  );
  const archivedQuestionCount = Number(
    (
      await queryOne<{ value: number }>(db, "SELECT COUNT(*) AS value FROM question_pool WHERE is_active = 0")
    )?.value ?? 0
  );
  const usedQuestionCount = Number(
    (
      await queryOne<{ value: number }>(db, "SELECT COUNT(DISTINCT question_id) AS value FROM daily_set_questions")
    )?.value ?? 0
  );
  const remainingQuestions = Number(
    (
      await queryOne<{ value: number }>(
        db,
        `
          SELECT COUNT(*) AS value
          FROM question_pool q
          WHERE q.is_active = 1
            AND q.id NOT IN (SELECT question_id FROM daily_set_questions)
        `
      )
    )?.value ?? 0
  );

  const dailyVisits = await queryAll<{ set_date: string; visits: number }>(
    db,
    `
      SELECT set_date, COUNT(*) AS visits
      FROM analytics_events
      WHERE event_type = 'visit'
      GROUP BY set_date
      ORDER BY set_date DESC
    `
  );

  const dailySessions = await queryAll<{
    set_date: string;
    started: number;
    completed: number;
    average_score: number | null;
  }>(
    db,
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
  );

  const monthlySessions = await queryAll<{
    month_key: string;
    started: number;
    completed: number;
    average_score: number | null;
  }>(
    db,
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
  );

  const monthlyVisits = await queryAll<{ month_key: string; visits: number }>(
    db,
    `
      SELECT SUBSTR(set_date, 1, 7) AS month_key, COUNT(*) AS visits
      FROM analytics_events
      WHERE event_type = 'visit'
      GROUP BY month_key
      ORDER BY month_key DESC
    `
  );

  const questionAccuracy = await queryAll<{
    id: number;
    sequence_number: number;
    prompt: string;
    is_active: number;
    attempts: number;
    correct_answers: number;
  }>(
    db,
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
  );

  const clinicGroupSessions = await queryAll<{
    set_date: string;
    completed_at: string | null;
    answered_questions: number;
    correct_answers: number;
  }>(
    db,
    `
      SELECT
        ds.set_date,
        ds.completed_at,
        COUNT(sa.id) AS answered_questions,
        COALESCE(SUM(sa.is_correct), 0) AS correct_answers
      FROM daily_sessions ds
      LEFT JOIN session_answers sa
        ON sa.session_id = ds.session_id
       AND sa.set_date = ds.set_date
      GROUP BY ds.set_date, ds.session_id, ds.completed_at
    `
  );

  const dailyMap = new Map<
    string,
    { period: string; visits: number; sessionsStarted: number; sessionsCompleted: number; averageScore: number | null }
  >();

  dailyVisits.forEach((row) => {
    dailyMap.set(row.set_date, {
      period: row.set_date,
      visits: Number(row.visits),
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

    current.sessionsStarted = Number(row.started);
    current.sessionsCompleted = Number(row.completed ?? 0);
    current.averageScore = row.average_score === null ? null : Number(row.average_score);
    dailyMap.set(row.set_date, current);
  });

  const monthlyMap = new Map<
    string,
    { period: string; visits: number; sessionsStarted: number; sessionsCompleted: number; averageScore: number | null }
  >();

  monthlyVisits.forEach((row) => {
    monthlyMap.set(row.month_key, {
      period: row.month_key,
      visits: Number(row.visits),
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

    current.sessionsStarted = Number(row.started);
    current.sessionsCompleted = Number(row.completed ?? 0);
    current.averageScore = row.average_score === null ? null : Number(row.average_score);
    monthlyMap.set(row.month_key, current);
  });

  const clinicGroupMap = new Map<
    string,
    {
      groupNumber: number | null;
      groupLabel: string;
      visits: number;
      sessionsStarted: number;
      sessionsCompleted: number;
      questionsCompleted: number;
      correctAnswers: number;
    }
  >();

  function getClinicGroupBucket(groupNumber: number | null) {
    const key = groupNumber === null ? "legacy" : `${groupNumber}`;
    const existing = clinicGroupMap.get(key);

    if (existing) {
      return existing;
    }

    const created = {
      groupNumber,
      groupLabel: getClinicGroupLabel(groupNumber),
      visits: 0,
      sessionsStarted: 0,
      sessionsCompleted: 0,
      questionsCompleted: 0,
      correctAnswers: 0
    };

    clinicGroupMap.set(key, created);
    return created;
  }

  [1, 2, 3, 4].forEach((groupNumber) => {
    getClinicGroupBucket(groupNumber as 1 | 2 | 3 | 4);
  });

  dailyVisits.forEach((row) => {
    const clinic = getClinicContextForDate(row.set_date);
    const bucket = getClinicGroupBucket(clinic.scheduleStarted ? clinic.clinicGroupNumber : null);
    bucket.visits += Number(row.visits);
  });

  clinicGroupSessions.forEach((row) => {
    const clinic = getClinicContextForDate(row.set_date);
    const bucket = getClinicGroupBucket(clinic.scheduleStarted ? clinic.clinicGroupNumber : null);
    bucket.sessionsStarted += 1;
    bucket.sessionsCompleted += row.completed_at ? 1 : 0;
    bucket.questionsCompleted += Number(row.answered_questions ?? 0);
    bucket.correctAnswers += Number(row.correct_answers ?? 0);
  });

  const clinicGroups = Array.from(clinicGroupMap.values())
    .filter(
      (group) =>
        group.groupNumber !== null ||
        group.visits > 0 ||
        group.sessionsStarted > 0 ||
        group.questionsCompleted > 0
    )
    .sort((left, right) => {
      const leftOrder = left.groupNumber === null ? 99 : left.groupNumber;
      const rightOrder = right.groupNumber === null ? 99 : right.groupNumber;
      return leftOrder - rightOrder;
    })
    .map((group) => ({
      ...group,
      accuracy: group.questionsCompleted === 0 ? null : group.correctAnswers / group.questionsCompleted
    }));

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
    daily: Array.from(dailyMap.values()).sort((left, right) => right.period.localeCompare(left.period)),
    monthly: Array.from(monthlyMap.values()).sort((left, right) => right.period.localeCompare(left.period)),
    clinicGroups,
    questionAccuracy: questionAccuracy.map((row) => ({
      questionId: row.id,
      sequenceNumber: row.sequence_number,
      prompt: row.prompt,
      isActive: Boolean(row.is_active),
      attempts: Number(row.attempts),
      correctAnswers: Number(row.correct_answers),
      accuracy: Number(row.attempts) === 0 ? null : Number(row.correct_answers) / Number(row.attempts)
    }))
  };
}
