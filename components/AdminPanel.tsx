"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";

import { getClinicRotationStartDate } from "@/lib/clinic-rotation";
import { parseFormattedQuestion } from "@/lib/question-parser";
import type { AdminQuestion, ClinicContext, QuickFact } from "@/lib/types";

type AnalyticsResponse = {
  summary: {
    totalVisits: number;
    sessionsStarted: number;
    sessionsCompleted: number;
    averageScore: number;
    questionPoolCount: number;
    activeQuestionCount: number;
    archivedQuestionCount: number;
    usedQuestionCount: number;
    remainingQuestions: number;
  };
  daily: Array<{
    period: string;
    visits: number;
    sessionsStarted: number;
    sessionsCompleted: number;
    averageScore: number | null;
  }>;
  monthly: Array<{
    period: string;
    visits: number;
    sessionsStarted: number;
    sessionsCompleted: number;
    averageScore: number | null;
  }>;
  clinicGroups: Array<{
    groupNumber: number | null;
    groupLabel: string;
    visits: number;
    sessionsStarted: number;
    sessionsCompleted: number;
    questionsCompleted: number;
    correctAnswers: number;
    accuracy: number | null;
  }>;
  questionAccuracy: Array<{
    questionId: number;
    sequenceNumber: number;
    prompt: string;
    isActive: boolean;
    attempts: number;
    correctAnswers: number;
    accuracy: number | null;
  }>;
};

type QuestionsResponse = {
  questions: AdminQuestion[];
  error?: string;
};

type QuickFactsResponse = {
  quickFacts: QuickFact[];
  error?: string;
};

type DailySetResponse = {
  dateKey: string;
  clinic: ClinicContext;
  isWeekend: boolean;
  beforeRelease: boolean;
  isLive: boolean;
  currentQuestions: Array<{
    id: number;
    sequenceNumber: number;
    prompt: string;
  }>;
  currentQuestionIds: number[];
  suggestedQuestions: Array<{
    id: number;
    sequenceNumber: number;
    prompt: string;
  }>;
  suggestedQuestionIds: number[];
  restartPreviewQuestions: Array<{
    id: number;
    sequenceNumber: number;
    prompt: string;
  }>;
  restartPreviewQuestionIds: number[];
  canRestartFromBeginning: boolean;
  rotationAnchor: {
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
  clinicScheduleRows: Array<{
    clinicBlockIndex: number;
    clinicGroupNumber: number;
    clinicGroupLabel: string;
    questionSetIndex: number;
    questionSetNumber: number;
    blockStartDate: string;
    blockEndDate: string;
    totalWeekdays: number;
    questionsPerDay: number;
    questionsPerBlock: number;
    sharedSequenceLabel: string;
    dayOneLabel: string;
    dayTenLabel: string;
  }>;
  startedSessionCount: number;
  error?: string;
};

type SelectionTarget = number | "last" | null;

type QuestionDraft = {
  prompt: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  wrongReasons: string[];
  teachingPearl: string;
  coreTakeaway: string;
  referencesText: string;
};

type QuickFactDraft = {
  title: string;
  fact: string;
};

type SectionPanelProps = {
  title: string;
  description: string;
  children: ReactNode;
  defaultOpen?: boolean;
  pill?: string;
};

const examplePayload = JSON.stringify(
  [
    {
      prompt:
        "A patient with outpatient community-acquired pneumonia has no major comorbidities. Which empiric treatment is preferred?",
      options: ["Amoxicillin", "Azithromycin", "Vancomycin", "Meropenem", "Cefepime"],
      correctOption: "A",
      explanation:
        "For many otherwise healthy outpatients with CAP, amoxicillin is a recommended first-line option.",
      wrongReasons: [
        "",
        "Azithromycin can be appropriate in selected settings, but it is not the default best answer in this simplified example.",
        "Vancomycin is unnecessarily broad for routine uncomplicated outpatient CAP.",
        "Meropenem is too broad for standard outpatient CAP treatment.",
        "Cefepime is not a routine first-line outpatient CAP choice."
      ],
      teachingPearl:
        "Outpatient CAP treatment should match the likely organisms and the patient's comorbidities, not default to the broadest drug.",
      coreTakeaway:
        "Routine outpatient CAP often starts with narrower empiric coverage, not broad-spectrum hospital regimens.",
      referencesText: "Optional plain-text references can be added here."
    }
  ],
  null,
  2
);

function optionLabel(index: number) {
  return String.fromCharCode(65 + index);
}

function formatAverage(value: number | null) {
  if (value === null || Number.isNaN(value)) {
    return "-";
  }

  return value.toFixed(2);
}

function formatPercent(value: number | null) {
  if (value === null || Number.isNaN(value)) {
    return "-";
  }

  return `${Math.round(value * 100)}%`;
}

function emptyDraft(): QuestionDraft {
  return {
    prompt: "",
    options: ["", "", "", "", ""],
    correctOptionIndex: 0,
    explanation: "",
    wrongReasons: ["", "", "", "", ""],
    teachingPearl: "",
    coreTakeaway: "",
    referencesText: ""
  };
}

function toDraft(question: AdminQuestion): QuestionDraft {
  const options = [...question.options];
  const wrongReasons = [...question.wrongReasons];

  while (options.length < 5) {
    options.push("");
    wrongReasons.push("");
  }

  return {
    prompt: question.prompt,
    options,
    correctOptionIndex: question.correctOptionIndex,
    explanation: question.explanation,
    wrongReasons,
    teachingPearl: question.teachingPearl,
    coreTakeaway: question.coreTakeaway,
    referencesText: question.referencesText ?? ""
  };
}

function normalizeDraft(draft: QuestionDraft) {
  return {
    ...draft,
    referencesText: draft.referencesText.trim() ? draft.referencesText : null
  };
}

function emptyQuickFactDraft(): QuickFactDraft {
  return {
    title: "",
    fact: ""
  };
}

function toQuickFactDraft(quickFact: QuickFact): QuickFactDraft {
  return {
    title: quickFact.title,
    fact: quickFact.fact
  };
}

function resolveSelectedId<T extends { id: number }>(items: T[], selection: SelectionTarget) {
  if (selection === "last") {
    return items[items.length - 1]?.id ?? null;
  }

  if (typeof selection === "number" && items.some((item) => item.id === selection)) {
    return selection;
  }

  return items[0]?.id ?? null;
}

function CollapsibleSection({ title, description, children, defaultOpen = false, pill }: SectionPanelProps) {
  return (
    <details className="collapsible-panel" open={defaultOpen}>
      <summary className="collapsible-summary">
        <div className="collapsible-summary-copy">
          <strong>{title}</strong>
          <span>{description}</span>
        </div>
        <div className="collapsible-summary-meta">
          {pill ? <span className="meta-pill">{pill}</span> : null}
          <span className="collapsible-indicator" aria-hidden="true">
            ▾
          </span>
        </div>
      </summary>
      <div className="collapsible-content">{children}</div>
    </details>
  );
}

function QuestionFields({
  title,
  description,
  draft,
  onChange,
  submitLabel,
  onSubmit,
  busy,
  submitId,
  hideHeading = false
}: {
  title: string;
  description: string;
  draft: QuestionDraft;
  onChange: (draft: QuestionDraft) => void;
  submitLabel: string;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  submitId: string;
  hideHeading?: boolean;
}) {
  function patchDraft(partial: Partial<QuestionDraft>) {
    onChange({ ...draft, ...partial });
  }

  function updateOption(index: number, value: string) {
    const next = [...draft.options];
    next[index] = value;
    patchDraft({ options: next });
  }

  function updateWrongReason(index: number, value: string) {
    const next = [...draft.wrongReasons];
    next[index] = value;
    patchDraft({ wrongReasons: next });
  }

  function addOption() {
    patchDraft({
      options: [...draft.options, ""],
      wrongReasons: [...draft.wrongReasons, ""]
    });
  }

  function removeOption(index: number) {
    if (draft.options.length <= 5) {
      return;
    }

    const nextOptions = draft.options.filter((_, optionIndex) => optionIndex !== index);
    const nextWrongReasons = draft.wrongReasons.filter((_, optionIndex) => optionIndex !== index);
    const nextCorrectIndex =
      draft.correctOptionIndex === index
        ? 0
        : draft.correctOptionIndex > index
          ? draft.correctOptionIndex - 1
          : draft.correctOptionIndex;

    patchDraft({
      options: nextOptions,
      wrongReasons: nextWrongReasons,
      correctOptionIndex: nextCorrectIndex
    });
  }

  return (
    <form className="editor-form" onSubmit={onSubmit}>
      {!hideHeading ? (
        <div className="section-heading">
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
      ) : null}

      <label className="field-label" htmlFor={`${submitId}-prompt`}>
        Prompt / stem
      </label>
      <textarea
        id={`${submitId}-prompt`}
        className="long-text-input"
        value={draft.prompt}
        onChange={(event) => patchDraft({ prompt: event.target.value })}
      />

      <div className="option-editor-list">
        {draft.options.map((option, index) => (
          <div key={`${submitId}-option-${index}`} className="option-editor-card">
            <div className="option-editor-header">
              <strong>Option {optionLabel(index)}</strong>
              <button
                type="button"
                className="text-link-button"
                onClick={() => removeOption(index)}
                disabled={draft.options.length <= 5}
              >
                Remove
              </button>
            </div>

            <label className="field-label" htmlFor={`${submitId}-option-value-${index}`}>
              Answer text
            </label>
            <textarea
              id={`${submitId}-option-value-${index}`}
              className="long-text-input compact-textarea"
              value={option}
              onChange={(event) => updateOption(index, event.target.value)}
            />

            <label className="field-label" htmlFor={`${submitId}-option-reason-${index}`}>
              Optional note for this option
            </label>
            <p className="field-note">Leave this blank if the main explanation already covers it.</p>
            <textarea
              id={`${submitId}-option-reason-${index}`}
              className="long-text-input compact-textarea"
              value={draft.wrongReasons[index] ?? ""}
              onChange={(event) => updateWrongReason(index, event.target.value)}
            />
          </div>
        ))}
      </div>

      <div className="hero-actions">
        <button type="button" className="secondary-button" onClick={addOption}>
          Add option
        </button>
      </div>

      <label className="field-label" htmlFor={`${submitId}-correct`}>
        Correct option
      </label>
      <select
        id={`${submitId}-correct`}
        className="text-input"
        value={draft.correctOptionIndex}
        onChange={(event) => patchDraft({ correctOptionIndex: Number(event.target.value) })}
      >
        {draft.options.map((_, index) => (
          <option key={`${submitId}-correct-${index}`} value={index}>
            {optionLabel(index)}
          </option>
        ))}
      </select>

      <label className="field-label" htmlFor={`${submitId}-explanation`}>
        Explanation
      </label>
      <textarea
        id={`${submitId}-explanation`}
        className="long-text-input"
        value={draft.explanation}
        onChange={(event) => patchDraft({ explanation: event.target.value })}
      />

      <label className="field-label" htmlFor={`${submitId}-teaching-pearl`}>
        Teaching pearl
      </label>
      <textarea
        id={`${submitId}-teaching-pearl`}
        className="long-text-input compact-textarea"
        value={draft.teachingPearl}
        onChange={(event) => patchDraft({ teachingPearl: event.target.value })}
      />

      <label className="field-label" htmlFor={`${submitId}-core-takeaway`}>
        Core takeaway
      </label>
      <textarea
        id={`${submitId}-core-takeaway`}
        className="long-text-input compact-textarea"
        value={draft.coreTakeaway}
        onChange={(event) => patchDraft({ coreTakeaway: event.target.value })}
      />

      <label className="field-label" htmlFor={`${submitId}-references`}>
        References (optional)
      </label>
      <textarea
        id={`${submitId}-references`}
        className="long-text-input"
        value={draft.referencesText}
        onChange={(event) => patchDraft({ referencesText: event.target.value })}
      />

      <div className="hero-actions">
        <button className="primary-button" type="submit" disabled={busy}>
          {busy ? "Saving..." : submitLabel}
        </button>
      </div>
    </form>
  );
}

function QuickFactFields({
  title,
  description,
  draft,
  onChange,
  submitLabel,
  onSubmit,
  busy,
  submitId,
  hideHeading = false
}: {
  title: string;
  description: string;
  draft: QuickFactDraft;
  onChange: (draft: QuickFactDraft) => void;
  submitLabel: string;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  submitId: string;
  hideHeading?: boolean;
}) {
  function patchDraft(partial: Partial<QuickFactDraft>) {
    onChange({ ...draft, ...partial });
  }

  return (
    <form className="editor-form" onSubmit={onSubmit}>
      {!hideHeading ? (
        <div className="section-heading">
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
      ) : null}

      <label className="field-label" htmlFor={`${submitId}-title`}>
        Title
      </label>
      <input
        id={`${submitId}-title`}
        className="text-input"
        value={draft.title}
        onChange={(event) => patchDraft({ title: event.target.value })}
      />

      <label className="field-label" htmlFor={`${submitId}-fact`}>
        Quick fact
      </label>
      <textarea
        id={`${submitId}-fact`}
        className="long-text-input compact-textarea"
        value={draft.fact}
        onChange={(event) => patchDraft({ fact: event.target.value })}
      />

      <div className="hero-actions">
        <button className="primary-button" type="submit" disabled={busy}>
          {busy ? "Saving..." : submitLabel}
        </button>
      </div>
    </form>
  );
}

export function AdminPanel({ initialAuthorized }: { initialAuthorized: boolean }) {
  const [authorized, setAuthorized] = useState(initialAuthorized);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loading, setLoading] = useState(false);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [dailySet, setDailySet] = useState<DailySetResponse | null>(null);
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [quickFacts, setQuickFacts] = useState<QuickFact[]>([]);
  const [selectedQuestionId, setSelectedQuestionId] = useState<number | null>(null);
  const [selectedQuickFactId, setSelectedQuickFactId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<QuestionDraft>(emptyDraft());
  const [newDraft, setNewDraft] = useState<QuestionDraft>(emptyDraft());
  const [editQuickFactDraft, setEditQuickFactDraft] = useState<QuickFactDraft>(emptyQuickFactDraft());
  const [newQuickFactDraft, setNewQuickFactDraft] = useState<QuickFactDraft>(emptyQuickFactDraft());
  const [smartPaste, setSmartPaste] = useState("");
  const [smartPasteMessage, setSmartPasteMessage] = useState("");
  const [smartPasteError, setSmartPasteError] = useState("");
  const [bulkJson, setBulkJson] = useState(examplePayload);
  const [todayQuestionIds, setTodayQuestionIds] = useState<number[]>([]);
  const [uploadMessage, setUploadMessage] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [dailySetMessage, setDailySetMessage] = useState("");
  const [dailySetError, setDailySetError] = useState("");
  const [questionMessage, setQuestionMessage] = useState("");
  const [questionError, setQuestionError] = useState("");
  const [quickFactMessage, setQuickFactMessage] = useState("");
  const [quickFactError, setQuickFactError] = useState("");
  const [analyticsMessage, setAnalyticsMessage] = useState("");
  const [analyticsError, setAnalyticsError] = useState("");
  const [busyAction, setBusyAction] = useState("");

  async function loadAnalytics() {
    const response = await fetch("/api/admin/analytics", { cache: "no-store" });
    const data = (await response.json()) as AnalyticsResponse & { error?: string };

    if (!response.ok) {
      throw new Error(data.error ?? "Unable to load analytics.");
    }

    return data as AnalyticsResponse;
  }

  async function loadQuestions() {
    const response = await fetch("/api/admin/questions", { cache: "no-store" });
    const data = (await response.json()) as QuestionsResponse;

    if (!response.ok) {
      throw new Error(data.error ?? "Unable to load questions.");
    }

    return data.questions;
  }

  async function loadDailySet() {
    const response = await fetch("/api/admin/daily-set", { cache: "no-store" });
    const data = (await response.json()) as DailySetResponse;

    if (!response.ok) {
      throw new Error(data.error ?? "Unable to load today's set.");
    }

    return data;
  }

  async function loadQuickFacts() {
    const response = await fetch("/api/admin/quick-facts", { cache: "no-store" });
    const data = (await response.json()) as QuickFactsResponse;

    if (!response.ok) {
      throw new Error(data.error ?? "Unable to load quick facts.");
    }

    return data.quickFacts;
  }

  async function refreshAdminData(
    selection: { question?: SelectionTarget; quickFact?: SelectionTarget } = {}
  ) {
    setLoading(true);

    try {
      const [analyticsData, dailySetData, questionsData, quickFactsData] = await Promise.all([
        loadAnalytics(),
        loadDailySet(),
        loadQuestions(),
        loadQuickFacts()
      ]);
      setAnalytics(analyticsData);
      setDailySet(dailySetData);
      setQuestions(questionsData);
      setQuickFacts(quickFactsData);
      setLoginError("");
      setTodayQuestionIds(
        dailySetData.currentQuestionIds.length === 3 ? dailySetData.currentQuestionIds : dailySetData.suggestedQuestionIds
      );

      const nextQuestionId = resolveSelectedId(
        questionsData,
        selection.question === undefined ? selectedQuestionId : selection.question
      );
      const nextQuickFactId = resolveSelectedId(
        quickFactsData,
        selection.quickFact === undefined ? selectedQuickFactId : selection.quickFact
      );

      setSelectedQuestionId(nextQuestionId);
      setSelectedQuickFactId(nextQuickFactId);

      const selectedQuestion = questionsData.find((question) => question.id === nextQuestionId) ?? null;
      const selectedQuickFact = quickFactsData.find((quickFact) => quickFact.id === nextQuickFactId) ?? null;

      setEditDraft(selectedQuestion ? toDraft(selectedQuestion) : emptyDraft());
      setEditQuickFactDraft(selectedQuickFact ? toQuickFactDraft(selectedQuickFact) : emptyQuickFactDraft());
    } catch (error) {
      setAnalytics(null);
      setDailySet(null);
      setQuestions([]);
      setQuickFacts([]);
      setSelectedQuestionId(null);
      setSelectedQuickFactId(null);
      if (error instanceof Error && error.message === "Unauthorized.") {
        setAuthorized(false);
      } else {
        setLoginError(error instanceof Error ? error.message : "Unable to load admin data.");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (authorized) {
      void refreshAdminData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authorized]);

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError("");
    setLoading(true);

    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password })
      });
      const data = (await response.json()) as { ok?: boolean; error?: string };

      if (!response.ok || !data.ok) {
        throw new Error(data.error ?? "Unable to log in.");
      }

      setAuthorized(true);
      setPassword("");
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : "Unable to log in.");
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/admin/logout", { method: "POST" });
    setAuthorized(false);
    setAnalytics(null);
    setDailySet(null);
    setQuestions([]);
    setQuickFacts([]);
    setTodayQuestionIds([]);
    setSelectedQuestionId(null);
    setSelectedQuickFactId(null);
    setEditDraft(emptyDraft());
    setNewDraft(emptyDraft());
    setEditQuickFactDraft(emptyQuickFactDraft());
    setNewQuickFactDraft(emptyQuickFactDraft());
    setSmartPaste("");
    setSmartPasteMessage("");
    setSmartPasteError("");
    setDailySetMessage("");
    setDailySetError("");
  }

  function handleSmartPaste() {
    setSmartPasteError("");
    setSmartPasteMessage("");

    try {
      const parsed = parseFormattedQuestion(smartPaste);
      setNewDraft({
        prompt: parsed.prompt,
        options: parsed.options,
        correctOptionIndex: parsed.correctOptionIndex,
        explanation: parsed.explanation,
        wrongReasons: parsed.wrongReasons,
        teachingPearl: parsed.teachingPearl,
        coreTakeaway: parsed.coreTakeaway,
        referencesText: parsed.referencesText ?? ""
      });
      setSmartPasteMessage("Fields filled below. Review anything you want to tweak, then save the question.");
    } catch (error) {
      setSmartPasteError(error instanceof Error ? error.message : "Unable to extract fields from the pasted text.");
    }
  }

  function toggleTodayQuestion(questionId: number) {
    setTodayQuestionIds((currentIds) => {
      if (currentIds.includes(questionId)) {
        return currentIds.filter((currentId) => currentId !== questionId);
      }

      if (currentIds.length >= 3) {
        return [...currentIds.slice(1), questionId];
      }

      return [...currentIds, questionId];
    });
  }

  async function saveTodaySet(questionIds: number[], successMessage: string) {
    setBusyAction("save-daily-set");
    setDailySetError("");
    setDailySetMessage("");

    try {
      const response = await fetch("/api/admin/daily-set", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionIds })
      });
      const data = (await response.json()) as DailySetResponse;

      if (!response.ok) {
        throw new Error(data.error ?? "Unable to update today's set.");
      }

      setDailySet(data);
      setTodayQuestionIds(data.currentQuestionIds);
      setDailySetMessage(successMessage);
      await refreshAdminData();
    } catch (error) {
      setDailySetError(error instanceof Error ? error.message : "Unable to update today's set.");
    } finally {
      setBusyAction("");
    }
  }

  async function handleSaveTodaySet() {
    if (!dailySet || todayQuestionIds.length !== 3) {
      setDailySetError("Choose exactly 3 questions first.");
      return;
    }

    const confirmMessage =
      dailySet.startedSessionCount > 0
        ? `Replace today's clinic-day set with these 3 questions? This will reset ${dailySet.startedSessionCount} started learner session${dailySet.startedSessionCount === 1 ? "" : "s"} for ${dailySet.dateKey}.`
        : "Save these 3 questions as today's clinic-day set?";

    if (!window.confirm(confirmMessage)) {
      return;
    }

    await saveTodaySet(todayQuestionIds, "Today's clinic-day set updated.");
  }

  async function handleUseAutomaticTodaySet() {
    if (!dailySet || dailySet.suggestedQuestionIds.length !== 3) {
      setDailySetError("The automatic clinic rotation does not have a full 3-question slice available yet.");
      return;
    }

    const confirmMessage =
      dailySet.startedSessionCount > 0
        ? `Reset today's clinic-day set back to the automatic clinic slice? This will reset ${dailySet.startedSessionCount} started learner session${dailySet.startedSessionCount === 1 ? "" : "s"} for ${dailySet.dateKey}.`
        : "Use the automatic clinic slice for today?";

    if (!window.confirm(confirmMessage)) {
      return;
    }

    await saveTodaySet(dailySet.suggestedQuestionIds, "Today's clinic-day set reset to the automatic clinic slice.");
  }

  async function handleRestartFromBeginning() {
    if (!dailySet?.clinic.scheduleStarted) {
      setDailySetError("The clinic rotation has not started yet.");
      return;
    }

    if (!dailySet.canRestartFromBeginning) {
      setDailySetError("At least 30 active questions are required before the clinic curriculum can restart from the beginning.");
      return;
    }

    const resetImpact =
      dailySet.startedSessionCount > 0
        ? ` This will reset ${dailySet.startedSessionCount} started learner session${dailySet.startedSessionCount === 1 ? "" : "s"} for ${dailySet.dateKey}.`
        : "";
    const previewNumbers = dailySet.restartPreviewQuestions.map((question) => `#${question.sequenceNumber}`).join(", ");
    const dayContext = dailySet.clinic.weekdayPosition
      ? `The clinic calendar stays on day ${dailySet.clinic.weekdayPosition}/${dailySet.clinic.totalWeekdays}`
      : "The clinic calendar stays on the current block timing";
    const confirmMessage =
      `Restart the clinic curriculum from the beginning for the current ${dailySet.clinic.clinicGroupLabel} block? ${dayContext}, so the automatic slice will become ${previewNumbers || "the matching day slice from the restarted block"}.${resetImpact}`;

    if (!window.confirm(confirmMessage)) {
      return;
    }

    setBusyAction("restart-curriculum");
    setDailySetError("");
    setDailySetMessage("");

    try {
      const response = await fetch("/api/admin/daily-set", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restart-from-beginning" })
      });
      const data = (await response.json()) as DailySetResponse;

      if (!response.ok) {
        throw new Error(data.error ?? "Unable to restart the clinic curriculum.");
      }

      setDailySet(data);
      setTodayQuestionIds(data.currentQuestionIds.length === 3 ? data.currentQuestionIds : data.suggestedQuestionIds);
      setDailySetMessage(
        data.clinic.weekdayPosition
          ? `Clinic curriculum restarted from the beginning for the current block. ${data.clinic.clinicGroupLabel} stays on clinic day ${data.clinic.weekdayPosition}/${data.clinic.totalWeekdays}.`
          : `Clinic curriculum restarted from the beginning for the current ${data.clinic.clinicGroupLabel} block without changing the calendar timing.`
      );
      await refreshAdminData();
    } catch (error) {
      setDailySetError(error instanceof Error ? error.message : "Unable to restart the clinic curriculum.");
    } finally {
      setBusyAction("");
    }
  }

  async function handleCreateQuestion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusyAction("create");
    setQuestionError("");
    setQuestionMessage("");

    try {
      const response = await fetch("/api/admin/questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questions: [normalizeDraft(newDraft)] })
      });
      const data = (await response.json()) as { inserted?: number; error?: string };

      if (!response.ok || typeof data.inserted !== "number") {
        throw new Error(data.error ?? "Unable to create question.");
      }

      setQuestionMessage("Question added to the pool.");
      setNewDraft(emptyDraft());
      setSmartPaste("");
      setSmartPasteMessage("");
      await refreshAdminData({ question: "last" });
    } catch (error) {
      setQuestionError(error instanceof Error ? error.message : "Unable to create question.");
    } finally {
      setBusyAction("");
    }
  }

  async function handleBulkUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusyAction("bulk-upload");
    setUploadError("");
    setUploadMessage("");

    try {
      const parsed = JSON.parse(bulkJson) as unknown[];

      if (!Array.isArray(parsed)) {
        throw new Error("Bulk import payload must be a JSON array.");
      }

      const response = await fetch("/api/admin/questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questions: parsed })
      });
      const data = (await response.json()) as { inserted?: number; error?: string };

      if (!response.ok || typeof data.inserted !== "number") {
        throw new Error(data.error ?? "Unable to import questions.");
      }

      setUploadMessage(`Imported ${data.inserted} question${data.inserted === 1 ? "" : "s"}.`);
      await refreshAdminData({ question: "last" });
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Unable to import questions.");
    } finally {
      setBusyAction("");
    }
  }

  function selectQuestion(question: AdminQuestion) {
    setSelectedQuestionId(question.id);
    setEditDraft(toDraft(question));
    setQuestionMessage("");
    setQuestionError("");
  }

  async function handleSaveQuestion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedQuestionId) {
      return;
    }

    setBusyAction(`save-${selectedQuestionId}`);
    setQuestionError("");
    setQuestionMessage("");

    try {
      const response = await fetch(`/api/admin/questions/${selectedQuestionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "edit",
          question: normalizeDraft(editDraft)
        })
      });
      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(data.error ?? "Unable to save question.");
      }

      setQuestionMessage("Question updated.");
      await refreshAdminData({ question: selectedQuestionId });
    } catch (error) {
      setQuestionError(error instanceof Error ? error.message : "Unable to save question.");
    } finally {
      setBusyAction("");
    }
  }

  async function handleArchiveToggle(question: AdminQuestion) {
    setBusyAction(`archive-${question.id}`);
    setQuestionError("");
    setQuestionMessage("");

    try {
      const response = await fetch(`/api/admin/questions/${question.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "archive",
          archived: question.isActive
        })
      });
      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(data.error ?? "Unable to update question status.");
      }

      setQuestionMessage(question.isActive ? "Question archived." : "Question restored.");
      await refreshAdminData({ question: question.id });
    } catch (error) {
      setQuestionError(error instanceof Error ? error.message : "Unable to update question status.");
    } finally {
      setBusyAction("");
    }
  }

  async function handleDelete(question: AdminQuestion) {
    const confirmed = window.confirm(
      `Delete question #${question.sequenceNumber}? This permanently removes it from the pool and repairs any affected daily set.`
    );

    if (!confirmed) {
      return;
    }

    setBusyAction(`delete-${question.id}`);
    setQuestionError("");
    setQuestionMessage("");

    try {
      const response = await fetch(`/api/admin/questions/${question.id}`, { method: "DELETE" });
      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(data.error ?? "Unable to delete question.");
      }

      setQuestionMessage("Question deleted.");
      await refreshAdminData({ question: selectedQuestionId === question.id ? null : selectedQuestionId });
    } catch (error) {
      setQuestionError(error instanceof Error ? error.message : "Unable to delete question.");
    } finally {
      setBusyAction("");
    }
  }

  function selectQuickFact(quickFact: QuickFact) {
    setSelectedQuickFactId(quickFact.id);
    setEditQuickFactDraft(toQuickFactDraft(quickFact));
    setQuickFactMessage("");
    setQuickFactError("");
  }

  async function handleCreateQuickFact(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusyAction("create-quick-fact");
    setQuickFactError("");
    setQuickFactMessage("");

    try {
      const response = await fetch("/api/admin/quick-facts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quickFact: newQuickFactDraft })
      });
      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(data.error ?? "Unable to create quick fact.");
      }

      setQuickFactMessage("Quick fact added.");
      setNewQuickFactDraft(emptyQuickFactDraft());
      await refreshAdminData({ quickFact: "last" });
    } catch (error) {
      setQuickFactError(error instanceof Error ? error.message : "Unable to create quick fact.");
    } finally {
      setBusyAction("");
    }
  }

  async function handleSaveQuickFact(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedQuickFactId) {
      return;
    }

    setBusyAction(`save-quick-fact-${selectedQuickFactId}`);
    setQuickFactError("");
    setQuickFactMessage("");

    try {
      const response = await fetch(`/api/admin/quick-facts/${selectedQuickFactId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quickFact: editQuickFactDraft })
      });
      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(data.error ?? "Unable to save quick fact.");
      }

      setQuickFactMessage("Quick fact updated.");
      await refreshAdminData({ quickFact: selectedQuickFactId });
    } catch (error) {
      setQuickFactError(error instanceof Error ? error.message : "Unable to save quick fact.");
    } finally {
      setBusyAction("");
    }
  }

  async function handleDeleteQuickFact(quickFact: QuickFact) {
    const confirmed = window.confirm(
      `Delete quick fact "${quickFact.title}"? It will stop appearing on the results screen.`
    );

    if (!confirmed) {
      return;
    }

    setBusyAction(`delete-quick-fact-${quickFact.id}`);
    setQuickFactError("");
    setQuickFactMessage("");

    try {
      const response = await fetch(`/api/admin/quick-facts/${quickFact.id}`, { method: "DELETE" });
      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(data.error ?? "Unable to delete quick fact.");
      }

      setQuickFactMessage("Quick fact deleted.");
      await refreshAdminData({ quickFact: selectedQuickFactId === quickFact.id ? null : selectedQuickFactId });
    } catch (error) {
      setQuickFactError(error instanceof Error ? error.message : "Unable to delete quick fact.");
    } finally {
      setBusyAction("");
    }
  }

  async function handleResetStats() {
    const confirmed = window.confirm(
      "Reset learner stats? This clears analytics, daily sets, active progress, answers, and feedback, but keeps your question bank and quick facts."
    );

    if (!confirmed) {
      return;
    }

    setBusyAction("reset-stats");
    setAnalyticsError("");
    setAnalyticsMessage("");

    try {
      const response = await fetch("/api/admin/analytics", { method: "DELETE" });
      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(data.error ?? "Unable to reset learner stats.");
      }

      setAnalyticsMessage("Learner stats reset. New sessions will rebuild daily sets from the current active question pool.");
      await refreshAdminData();
    } catch (error) {
      setAnalyticsError(error instanceof Error ? error.message : "Unable to reset learner stats.");
    } finally {
      setBusyAction("");
    }
  }

  function handleExportQuestions() {
    window.open("/api/admin/export?format=md", "_blank", "noopener,noreferrer");
  }

  const selectedQuestion = questions.find((question) => question.id === selectedQuestionId) ?? null;
  const selectedQuickFact = quickFacts.find((quickFact) => quickFact.id === selectedQuickFactId) ?? null;

  const summaryCards = useMemo(() => {
    if (!analytics) {
      return [];
    }

    return [
      { label: "Learner visits", value: analytics.summary.totalVisits },
      { label: "Sessions started", value: analytics.summary.sessionsStarted },
      { label: "Sessions completed", value: analytics.summary.sessionsCompleted },
      { label: "Average score", value: formatAverage(analytics.summary.averageScore) },
      { label: "Questions total", value: analytics.summary.questionPoolCount },
      { label: "Active", value: analytics.summary.activeQuestionCount },
      { label: "Archived", value: analytics.summary.archivedQuestionCount },
      { label: "Never scheduled", value: analytics.summary.remainingQuestions }
    ];
  }, [analytics]);

  const activeQuestions = useMemo(
    () => questions.filter((question) => question.isActive).sort((left, right) => left.sequenceNumber - right.sequenceNumber),
    [questions]
  );
  const clinicScheduleRows = dailySet?.clinicScheduleRows ?? [];

  return (
    <main className="page-shell admin-shell">
      <section className="screen-card admin-card">
        <div className="admin-header">
          <div>
            <p className="eyebrow">Admin</p>
            <h1>Question pool and analytics</h1>
          </div>
          {authorized ? (
            <button className="secondary-button" onClick={handleLogout}>
              Logout
            </button>
          ) : null}
        </div>

        {!authorized ? (
          <form className="admin-login" onSubmit={handleLogin}>
            <label className="field-label" htmlFor="admin-password">
              Password
            </label>
            <input
              id="admin-password"
              className="text-input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter admin password"
            />
            <button className="primary-button" type="submit" disabled={loading}>
              {loading ? "Checking..." : "Unlock admin"}
            </button>
            {loginError ? <p className="error-text">{loginError}</p> : null}
          </form>
        ) : null}

        {authorized ? (
          <>
            {loading && !analytics ? <p className="muted-text">Loading analytics...</p> : null}

            <CollapsibleSection
              title="Learner analytics"
              description="Clinic-aware totals across visits, starts, completions, and score outcomes."
              pill={analytics ? `${analytics.summary.sessionsStarted} started` : undefined}
            >
              <div className="admin-header section-heading-inline">
                <div className="section-heading">
                  <h2>Learner analytics</h2>
                  <p>
                    Admin visits are excluded from the visit count. Reset clears learner progress and rebuilds future
                    clinic-block sets from the active question pool.
                  </p>
                </div>
                <button
                  className="secondary-button danger-button"
                  onClick={handleResetStats}
                  disabled={busyAction === "reset-stats"}
                >
                  {busyAction === "reset-stats" ? "Resetting..." : "Reset learner stats"}
                </button>
              </div>

              <div className="summary-grid">
                {summaryCards.map((card) => (
                  <article key={card.label} className="summary-card">
                    <span className="summary-label">{card.label}</span>
                    <strong className="summary-value">{card.value}</strong>
                  </article>
                ))}
              </div>

              {analyticsMessage ? <p className="success-text">{analyticsMessage}</p> : null}
              {analyticsError ? <p className="error-text">{analyticsError}</p> : null}
            </CollapsibleSection>

            <CollapsibleSection
              title="Today's clinic-day set"
              description="Override or inspect the 3-question slice for the active clinic group."
              pill={dailySet?.clinic.clinicGroupLabel ?? undefined}
            >
              <div className="hero-actions">
                <span className="meta-pill">{dailySet?.dateKey ?? "Today"}</span>
                <span className="meta-pill">{dailySet?.clinic.clinicGroupLabel ?? "Clinic rotation pending"}</span>
                {dailySet?.clinic.questionSetNumber ? (
                  <span className="meta-pill">30-question block {dailySet.clinic.questionSetNumber}</span>
                ) : null}
                {dailySet?.clinic.weekdayPosition ? (
                  <span className="meta-pill">
                    Day {dailySet.clinic.weekdayPosition}/{dailySet.clinic.totalWeekdays}
                  </span>
                ) : null}
                <span className="meta-pill">
                  {dailySet?.isWeekend ? "Weekend delivery off" : dailySet?.beforeRelease ? "Queued for 6:00 AM" : "Live now"}
                </span>
                <span className="meta-pill">{todayQuestionIds.length}/3 selected</span>
                <span className="meta-pill">
                  {dailySet?.startedSessionCount ?? 0} started session{dailySet?.startedSessionCount === 1 ? "" : "s"}
                </span>
                {dailySet?.rotationAnchor.source === "admin_reset" ? <span className="meta-pill">Curriculum restart active</span> : null}
              </div>

              <div className="admin-grid">
                <article className="status-panel">
                  <strong>Current clinic-day set</strong>
                  {dailySet?.clinic.blockStartDate && dailySet?.clinic.blockEndDate ? (
                    <p className="muted-text">
                      {dailySet.clinic.clinicGroupLabel} block: {dailySet.clinic.blockStartDate} to {dailySet.clinic.blockEndDate}
                    </p>
                  ) : null}
                  {dailySet?.currentQuestions.length ? (
                    <div className="daily-set-list">
                      {dailySet.currentQuestions.map((question) => (
                        <div key={`current-${question.id}`} className="daily-set-item">
                          <span className="meta-pill">#{question.sequenceNumber}</span>
                          <p>{question.prompt}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="muted-text">No questions have been locked in for today yet.</p>
                  )}
                </article>

                <article className="status-panel">
                  <strong>Automatic clinic slice</strong>
                  <p className="muted-text">
                    This is the 3-question slice pulled from the active 30-question clinic block for today's group/day.
                  </p>
                  {dailySet?.suggestedQuestions.length ? (
                    <div className="daily-set-list">
                      {dailySet.suggestedQuestions.map((question) => (
                        <div key={`suggested-${question.id}`} className="daily-set-item">
                          <span className="meta-pill">#{question.sequenceNumber}</span>
                          <p>{question.prompt}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="muted-text">
                      At least 30 active questions are needed before the clinic rotation can lock a full 30-question block.
                    </p>
                  )}
                </article>

                <article className="status-panel">
                  <strong>Curriculum restart control</strong>
                  <p className="muted-text">{dailySet?.rotationAnchor.description}</p>
                  {dailySet?.rotationAnchor.effectiveGroupLabel && dailySet?.rotationAnchor.effectiveBlockStartDate ? (
                    <div className="daily-set-list">
                      <div className="daily-set-item">
                        <span className="meta-pill">
                          {dailySet.rotationAnchor.source === "admin_reset" ? "Restart anchor" : "Original anchor"}
                        </span>
                        <p>
                          {dailySet.rotationAnchor.effectiveGroupLabel} block: {dailySet.rotationAnchor.effectiveBlockStartDate} to{" "}
                          {dailySet.rotationAnchor.effectiveBlockEndDate}
                        </p>
                      </div>
                    </div>
                  ) : null}
                  <p className="muted-text">
                    Restarting does not change the clinic calendar. It keeps the active group and clinic block timing
                    exactly where they are, but restarts the 30-question curriculum from question #1 for this clinic block
                    onward.
                  </p>
                  <p className="muted-text">
                    Past clinic dates stay in the history as-is. The restart realigns today and the upcoming clinic dates so
                    the automatic slice matches the correct clinic day inside the restarted 30-question set.
                  </p>
                  {dailySet?.restartPreviewQuestions.length ? (
                    <>
                      <p className="muted-text">
                        If you restart now, today's automatic slice will be:
                      </p>
                      <div className="daily-set-list">
                        {dailySet.restartPreviewQuestions.map((question) => (
                          <div key={`restart-preview-${question.id}`} className="daily-set-item">
                            <span className="meta-pill">#{question.sequenceNumber}</span>
                            <p>{question.prompt}</p>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="muted-text">
                      A full restart preview appears once at least 30 active questions are available in the pool.
                    </p>
                  )}
                  <div className="hero-actions">
                    <button
                      className="secondary-button danger-button"
                      onClick={handleRestartFromBeginning}
                      disabled={
                        busyAction === "restart-curriculum" ||
                        !dailySet?.canRestartFromBeginning ||
                        dailySet?.clinic.scheduleStarted === false
                      }
                    >
                      {busyAction === "restart-curriculum"
                        ? "Restarting..."
                        : "Restart curriculum from beginning for this clinic block"}
                    </button>
                  </div>
                </article>
              </div>

              <div className="question-bank-grid daily-set-picker">
                {questions
                  .filter((question) => question.isActive)
                  .map((question) => {
                    const pickedPosition = todayQuestionIds.indexOf(question.id);

                    return (
                      <button
                        key={`today-set-${question.id}`}
                        type="button"
                        className={`question-bank-card daily-set-card ${pickedPosition >= 0 ? "question-bank-card-active" : ""}`}
                        onClick={() => toggleTodayQuestion(question.id)}
                        disabled={Boolean(dailySet?.isWeekend) || dailySet?.clinic.scheduleStarted === false}
                      >
                        <div className="question-bank-topline">
                          <span className="meta-pill">#{question.sequenceNumber}</span>
                          {pickedPosition >= 0 ? <span className="status-pill status-pill-active">Pick {pickedPosition + 1}</span> : null}
                        </div>
                        <p className="question-bank-prompt">{question.prompt}</p>
                      </button>
                    );
                  })}
              </div>

              <div className="hero-actions">
                <button
                  className="primary-button"
                  onClick={handleSaveTodaySet}
                  disabled={
                    busyAction === "save-daily-set" ||
                    busyAction === "restart-curriculum" ||
                    todayQuestionIds.length !== 3 ||
                    Boolean(dailySet?.isWeekend) ||
                    dailySet?.clinic.scheduleStarted === false
                  }
                >
                  {busyAction === "save-daily-set" ? "Saving..." : "Save today's 3 questions"}
                </button>
                <button
                  className="secondary-button"
                  onClick={handleUseAutomaticTodaySet}
                  disabled={
                    busyAction === "save-daily-set" ||
                    busyAction === "restart-curriculum" ||
                    Boolean(dailySet?.isWeekend) ||
                    dailySet?.clinic.scheduleStarted === false ||
                    (dailySet?.suggestedQuestionIds.length ?? 0) !== 3
                  }
                >
                  Use automatic clinic slice
                </button>
              </div>

              {dailySetMessage ? <p className="success-text">{dailySetMessage}</p> : null}
              {dailySetError ? <p className="error-text">{dailySetError}</p> : null}
            </CollapsibleSection>

            <CollapsibleSection
              title="Clinic group comparison"
              description="Participation and performance split by resident clinic group."
              pill={analytics ? `${analytics.clinicGroups.length} cohorts` : undefined}
            >
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Group</th>
                      <th>Visits</th>
                      <th>Started</th>
                      <th>Completed</th>
                      <th>Questions completed</th>
                      <th>Correct</th>
                      <th>Accuracy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics?.clinicGroups.map((row) => (
                      <tr key={row.groupLabel}>
                        <td>{row.groupLabel}</td>
                        <td>{row.visits}</td>
                        <td>{row.sessionsStarted}</td>
                        <td>{row.sessionsCompleted}</td>
                        <td>{row.questionsCompleted}</td>
                        <td>{row.correctAnswers}</td>
                        <td>{formatPercent(row.accuracy)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CollapsibleSection>

            <CollapsibleSection
              title="Clinic rotation schedule"
              description="Current and upcoming 2-week group windows, plus which 30-question block each group receives."
              pill={`Starts ${getClinicRotationStartDate()}`}
            >
              <div className="hero-actions">
                {dailySet?.clinic.clinicGroupLabel ? <span className="meta-pill">Active: {dailySet.clinic.clinicGroupLabel}</span> : null}
                {dailySet?.clinic.blockEndDate ? <span className="meta-pill">Switches after {dailySet.clinic.blockEndDate}</span> : null}
                {dailySet?.rotationAnchor.effectiveGroupLabel ? (
                  <span className="meta-pill">
                    Anchor: {dailySet.rotationAnchor.effectiveGroupLabel} {dailySet.rotationAnchor.effectiveBlockStartDate}
                  </span>
                ) : null}
                <span className="meta-pill">{activeQuestions.length} active questions in pool</span>
              </div>
              {dailySet?.rotationAnchor.description ? <p className="muted-text">{dailySet.rotationAnchor.description}</p> : null}

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Clinic window</th>
                      <th>Group</th>
                      <th>30-question block</th>
                      <th>Shared question span</th>
                      <th>Day 1 slice</th>
                      <th>Day 10 slice</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clinicScheduleRows.map((row) => (
                      <tr key={`${row.blockStartDate}-${row.clinicGroupNumber}`}>
                        <td>
                          {row.blockStartDate} to {row.blockEndDate}
                        </td>
                        <td>{row.clinicGroupLabel}</td>
                        <td>{row.questionSetNumber}</td>
                        <td>{row.sharedSequenceLabel}</td>
                        <td>{row.dayOneLabel}</td>
                        <td>{row.dayTenLabel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CollapsibleSection>

            <section className="upload-form">
              <div className="section-heading">
                <h2>Smart paste</h2>
                <p>
                  Paste a full formatted question block with sections like Clinical Vignette, Question, Answer Choices,
                  Correct Answer, Explanation, Teaching Pearl, and Core Takeaway. The fields below will auto-fill so
                  you can edit instead of typing everything one by one.
                </p>
              </div>
              <textarea
                className="long-text-input smart-paste-input"
                value={smartPaste}
                onChange={(event) => setSmartPaste(event.target.value)}
              />
              <div className="hero-actions">
                <button className="secondary-button" type="button" onClick={handleSmartPaste}>
                  Extract into add-question form
                </button>
              </div>
              {smartPasteMessage ? <p className="success-text">{smartPasteMessage}</p> : null}
              {smartPasteError ? <p className="error-text">{smartPasteError}</p> : null}
            </section>

            <CollapsibleSection
              title="Question authoring"
              description="Manual add-question form plus optional batch JSON import."
              pill="Collapsed by default"
            >
              <QuestionFields
                title="Add question"
                description="Fill the fields directly instead of composing JSON. Five answer choices are included by default, and optional per-choice notes can be left blank."
                draft={newDraft}
                onChange={setNewDraft}
                submitLabel="Add question to pool"
                onSubmit={handleCreateQuestion}
                busy={busyAction === "create"}
                submitId="create-question"
                hideHeading
              />

              <details className="upload-form bulk-import-panel">
                <summary className="bulk-import-summary">Bulk import with JSON</summary>
                <p className="muted-text">
                  This is optional now. Use it if you already have a batch prepared and want to paste multiple questions at
                  once.
                </p>
                <form className="upload-form" onSubmit={handleBulkUpload}>
                  <textarea
                    className="json-input"
                    value={bulkJson}
                    onChange={(event) => setBulkJson(event.target.value)}
                    spellCheck={false}
                  />
                  <div className="hero-actions">
                    <button className="secondary-button" type="submit" disabled={busyAction === "bulk-upload"}>
                      {busyAction === "bulk-upload" ? "Importing..." : "Import JSON batch"}
                    </button>
                  </div>
                  {uploadMessage ? <p className="success-text">{uploadMessage}</p> : null}
                  {uploadError ? <p className="error-text">{uploadError}</p> : null}
                </form>
              </details>
            </CollapsibleSection>

            <CollapsibleSection
              title="Question bank"
              description="Browse, export, archive, delete, and edit the active bank."
              pill={`${questions.length} questions`}
            >
              <div className="admin-header section-heading-inline">
                <div className="section-heading">
                  <h2>Question bank</h2>
                  <p>
                    Future clinic blocks take the next 30 active questions in sequence, repeat that same 30-question
                    block across all 4 clinic groups, then advance to the next 30 after the full 4-group cycle is done.
                    Archived questions are skipped automatically, and deleting a used question repairs any affected
                    clinic-day set.
                  </p>
                </div>
                <button className="secondary-button" type="button" onClick={handleExportQuestions}>
                  Export question bank
                </button>
              </div>

              <div className="question-bank-grid">
                {questions.map((question) => (
                  <article
                    key={question.id}
                    className={`question-bank-card ${selectedQuestionId === question.id ? "question-bank-card-active" : ""}`}
                  >
                    <button className="question-bank-select" onClick={() => selectQuestion(question)}>
                      <div className="question-bank-topline">
                        <span className="meta-pill">#{question.sequenceNumber}</span>
                        <span className={`status-pill ${question.isActive ? "status-pill-active" : "status-pill-archived"}`}>
                          {question.isActive ? "Active" : "Archived"}
                        </span>
                      </div>
                      <p className="question-bank-prompt">{question.prompt}</p>
                      <div className="question-bank-meta">
                        <span>{question.options.length} options</span>
                        <span>{question.hasBeenUsed ? "Scheduled before" : "Never scheduled"}</span>
                        <span>{question.answerCount} answers</span>
                      </div>
                    </button>

                    <div className="question-bank-actions">
                      <button
                        className="secondary-button"
                        onClick={() => handleArchiveToggle(question)}
                        disabled={busyAction === `archive-${question.id}`}
                      >
                        {question.isActive ? "Archive" : "Restore"}
                      </button>
                      <button
                        className="secondary-button danger-button"
                        onClick={() => handleDelete(question)}
                        disabled={busyAction === `delete-${question.id}`}
                        title="Delete permanently"
                      >
                        Delete
                      </button>
                    </div>
                  </article>
                ))}
              </div>

              {questionMessage ? <p className="success-text">{questionMessage}</p> : null}
              {questionError ? <p className="error-text">{questionError}</p> : null}

              {selectedQuestion ? (
                <QuestionFields
                  title={`Edit question #${selectedQuestion.sequenceNumber}`}
                  description="Update the content anytime. Archive keeps it out of future sets, while delete permanently removes it and repairs affected sets."
                  draft={editDraft}
                  onChange={setEditDraft}
                  submitLabel="Save changes"
                  onSubmit={handleSaveQuestion}
                  busy={busyAction === `save-${selectedQuestion.id}`}
                  submitId={`edit-question-${selectedQuestion.id}`}
                  hideHeading
                />
              ) : (
                <section className="table-panel empty-panel">
                  <div className="section-heading">
                    <h2>Edit question</h2>
                    <p>Select a question card to edit it here.</p>
                  </div>
                </section>
              )}
            </CollapsibleSection>

            <CollapsibleSection
              title="Quick facts"
              description="Manage the short teaching pearls shown after a learner completes the daily set."
              pill={`${quickFacts.length} facts`}
            >
              <div className="question-bank-grid">
                {quickFacts.map((quickFact) => (
                  <article
                    key={quickFact.id}
                    className={`question-bank-card ${selectedQuickFactId === quickFact.id ? "question-bank-card-active" : ""}`}
                  >
                    <button className="question-bank-select" onClick={() => selectQuickFact(quickFact)}>
                      <div className="question-bank-topline">
                        <span className="meta-pill">Fact #{quickFact.id}</span>
                      </div>
                      <p className="question-bank-prompt quick-fact-title">{quickFact.title}</p>
                      <p className="question-bank-body">{quickFact.fact}</p>
                    </button>

                    <div className="question-bank-actions">
                      <button
                        className="secondary-button danger-button"
                        onClick={() => handleDeleteQuickFact(quickFact)}
                        disabled={busyAction === `delete-quick-fact-${quickFact.id}`}
                      >
                        Delete
                      </button>
                    </div>
                  </article>
                ))}
              </div>

              {quickFactMessage ? <p className="success-text">{quickFactMessage}</p> : null}
              {quickFactError ? <p className="error-text">{quickFactError}</p> : null}

              <div className="admin-grid">
                <QuickFactFields
                  title="Add quick fact"
                  description="Keep these short, useful, and memorable. They rotate automatically on the result screen."
                  draft={newQuickFactDraft}
                  onChange={setNewQuickFactDraft}
                  submitLabel="Add quick fact"
                  onSubmit={handleCreateQuickFact}
                  busy={busyAction === "create-quick-fact"}
                  submitId="create-quick-fact"
                  hideHeading
                />

                {selectedQuickFact ? (
                  <QuickFactFields
                    title={`Edit quick fact #${selectedQuickFact.id}`}
                    description="Update any quick fact in place. Changes show up automatically on future result screens."
                    draft={editQuickFactDraft}
                    onChange={setEditQuickFactDraft}
                    submitLabel="Save quick fact"
                    onSubmit={handleSaveQuickFact}
                    busy={busyAction === `save-quick-fact-${selectedQuickFact.id}`}
                    submitId={`edit-quick-fact-${selectedQuickFact.id}`}
                    hideHeading
                  />
                ) : (
                  <section className="table-panel empty-panel">
                    <div className="section-heading">
                      <h2>Edit quick fact</h2>
                      <p>Select a quick fact card to edit it here.</p>
                    </div>
                  </section>
                )}
              </div>
            </CollapsibleSection>

            <CollapsibleSection
              title="Aggregate trends"
              description="Daily and monthly rollups for the learner flow."
              pill="Daily + monthly"
            >
              <div className="admin-grid">
                <section className="table-panel">
                  <div className="section-heading">
                    <h2>Daily aggregates</h2>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Visits</th>
                          <th>Started</th>
                          <th>Completed</th>
                          <th>Avg score</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics?.daily.map((row) => (
                          <tr key={row.period}>
                            <td>{row.period}</td>
                            <td>{row.visits}</td>
                            <td>{row.sessionsStarted}</td>
                            <td>{row.sessionsCompleted}</td>
                            <td>{formatAverage(row.averageScore)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="table-panel">
                  <div className="section-heading">
                    <h2>Monthly aggregates</h2>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Month</th>
                          <th>Visits</th>
                          <th>Started</th>
                          <th>Completed</th>
                          <th>Avg score</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics?.monthly.map((row) => (
                          <tr key={row.period}>
                            <td>{row.period}</td>
                            <td>{row.visits}</td>
                            <td>{row.sessionsStarted}</td>
                            <td>{row.sessionsCompleted}</td>
                            <td>{formatAverage(row.averageScore)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            </CollapsibleSection>

            <CollapsibleSection
              title="Question-level accuracy"
              description="Attempts and correctness for each individual question."
              pill={analytics ? `${analytics.questionAccuracy.length} tracked` : undefined}
            >
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Status</th>
                      <th>Prompt</th>
                      <th>Attempts</th>
                      <th>Correct</th>
                      <th>Accuracy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics?.questionAccuracy.map((row) => (
                      <tr key={row.questionId}>
                        <td>{row.sequenceNumber}</td>
                        <td>{row.isActive ? "Active" : "Archived"}</td>
                        <td>{row.prompt}</td>
                        <td>{row.attempts}</td>
                        <td>{row.correctAnswers}</td>
                        <td>{formatPercent(row.accuracy)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CollapsibleSection>
          </>
        ) : null}
      </section>
    </main>
  );
}
