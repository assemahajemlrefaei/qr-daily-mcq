export type AppStatus =
  | "weekend"
  | "before_release"
  | "no_questions"
  | "ready"
  | "in_progress"
  | "completed";

export interface ClinicContext {
  scheduleStarted: boolean;
  clinicGroupNumber: 1 | 2 | 3 | 4 | null;
  clinicGroupLabel: string | null;
  clinicBlockIndex: number | null;
  questionSetIndex: number | null;
  questionSetNumber: number | null;
  blockStartDate: string | null;
  blockEndDate: string | null;
  weekdayIndex: number | null;
  weekdayPosition: number | null;
  totalWeekdays: number;
  questionsPerDay: number;
  questionsPerBlock: number;
}

export interface QuestionInput {
  prompt: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  wrongReasons: string[];
  teachingPearl: string;
  coreTakeaway: string;
  referencesText?: string | null;
}

export interface StoredQuestion extends QuestionInput {
  id: number;
  position: number;
  sequenceNumber: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string | null;
}

export interface SessionAnswerState {
  questionId: number;
  questionPosition: number;
  selectedOptionIndex: number;
  isCorrect: boolean;
  answeredAt: string;
}

export interface SessionState {
  sessionId: string;
  setDate: string;
  startedAt: string;
  currentQIndex: number;
  completedAt: string | null;
  score: number;
  feedbackEmoji: string | null;
  answers: SessionAnswerState[];
}

export interface ActiveQuestion {
  id: number;
  position: number;
  sequenceNumber: number;
  prompt: string;
  options: string[];
}

export interface QuestionReview extends ActiveQuestion {
  selectedOptionIndex: number;
  correctOptionIndex: number;
  isCorrect: boolean;
  explanation: string;
  wrongReasons: string[];
  teachingPearl: string;
  coreTakeaway: string;
  referencesText?: string | null;
}

export interface AdminQuestion extends StoredQuestion {
  hasBeenUsed: boolean;
  assignedCount: number;
  answerCount: number;
}

export interface QuickFactInput {
  title: string;
  fact: string;
}

export interface QuickFact extends QuickFactInput {
  id: number;
  createdAt: string;
  updatedAt: string | null;
}

export interface AppStateResponse {
  dateKey: string;
  status: AppStatus;
  message: string;
  clinic: ClinicContext;
  totalQuestions: number;
  currentPosition: number | null;
  session: SessionState | null;
  currentQuestion: ActiveQuestion | null;
  quickFact: QuickFact | null;
  reviewQuestions: QuestionReview[] | null;
}
