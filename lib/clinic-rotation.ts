import type { ClinicContext } from "@/lib/types";

const ROTATION_START_DATE = "2026-04-20";
const CLINIC_BLOCK_DAYS = 14;
const CLINIC_BLOCK_WEEKDAYS = 10;
const QUESTIONS_PER_CLINIC_DAY = 3;
const QUESTIONS_PER_SHARED_BLOCK = CLINIC_BLOCK_WEEKDAYS * QUESTIONS_PER_CLINIC_DAY;
const CLINIC_GROUP_SEQUENCE = [2, 3, 4, 1] as const;
const CLINIC_GROUP_COUNT = CLINIC_GROUP_SEQUENCE.length;

export type ClinicBlockInfo = {
  clinicBlockIndex: number;
  clinicGroupNumber: 1 | 2 | 3 | 4;
  clinicGroupLabel: string;
  questionSetIndex: number;
  questionSetNumber: number;
  blockStartDate: string;
  blockEndDate: string;
  totalWeekdays: number;
  questionsPerDay: number;
  questionsPerBlock: number;
};

export type ClinicRotationReset = {
  effectiveBlockIndex: number;
  questionSetIndex: number;
  createdAt?: string | null;
};

function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map((value) => Number(value));
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDateKey(date: Date) {
  const year = date.getUTCFullYear();
  const month = `${date.getUTCMonth() + 1}`.padStart(2, "0");
  const day = `${date.getUTCDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(dateKey: string, days: number) {
  const date = parseDateKey(dateKey);
  date.setUTCDate(date.getUTCDate() + days);
  return formatDateKey(date);
}

function differenceInDays(leftDateKey: string, rightDateKey: string) {
  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  return Math.floor((parseDateKey(leftDateKey).getTime() - parseDateKey(rightDateKey).getTime()) / millisecondsPerDay);
}

function isWeekday(dateKey: string) {
  const weekday = parseDateKey(dateKey).getUTCDay();
  return weekday !== 0 && weekday !== 6;
}

function countWeekdaysInclusive(startDateKey: string, endDateKey: string) {
  let count = 0;
  const cursor = parseDateKey(startDateKey);
  const endDate = parseDateKey(endDateKey).getTime();

  while (cursor.getTime() <= endDate) {
    const weekday = cursor.getUTCDay();

    if (weekday !== 0 && weekday !== 6) {
      count += 1;
    }

    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return count;
}

function buildInactiveContext(): ClinicContext {
  return {
    scheduleStarted: false,
    clinicGroupNumber: null,
    clinicGroupLabel: null,
    clinicBlockIndex: null,
    questionSetIndex: null,
    questionSetNumber: null,
    blockStartDate: null,
    blockEndDate: null,
    weekdayIndex: null,
    weekdayPosition: null,
    totalWeekdays: CLINIC_BLOCK_WEEKDAYS,
    questionsPerDay: QUESTIONS_PER_CLINIC_DAY,
    questionsPerBlock: QUESTIONS_PER_SHARED_BLOCK
  };
}

export function getClinicRotationStartDate() {
  return ROTATION_START_DATE;
}

export function getDefaultQuestionSetIndexForBlock(clinicBlockIndex: number) {
  return Math.floor(clinicBlockIndex / CLINIC_GROUP_COUNT);
}

export function resolveQuestionSetIndexForBlock(
  clinicBlockIndex: number,
  rotationResets: ClinicRotationReset[] = []
) {
  const applicableReset = rotationResets
    .filter((reset) => reset.effectiveBlockIndex <= clinicBlockIndex)
    .sort((left, right) => right.effectiveBlockIndex - left.effectiveBlockIndex)[0];

  if (!applicableReset) {
    return getDefaultQuestionSetIndexForBlock(clinicBlockIndex);
  }

  return applicableReset.questionSetIndex + Math.floor((clinicBlockIndex - applicableReset.effectiveBlockIndex) / CLINIC_GROUP_COUNT);
}

export function getClinicContextForDate(dateKey: string, rotationResets: ClinicRotationReset[] = []): ClinicContext {
  if (differenceInDays(dateKey, ROTATION_START_DATE) < 0) {
    return buildInactiveContext();
  }

  const daysSinceStart = differenceInDays(dateKey, ROTATION_START_DATE);
  const clinicBlockIndex = Math.floor(daysSinceStart / CLINIC_BLOCK_DAYS);
  const questionSetIndex = resolveQuestionSetIndexForBlock(clinicBlockIndex, rotationResets);
  const clinicGroupNumber = CLINIC_GROUP_SEQUENCE[clinicBlockIndex % CLINIC_GROUP_SEQUENCE.length];
  const blockStartDate = addDays(ROTATION_START_DATE, clinicBlockIndex * CLINIC_BLOCK_DAYS);
  const blockEndDate = addDays(blockStartDate, CLINIC_BLOCK_DAYS - 1);
  const weekdayPosition = isWeekday(dateKey) ? countWeekdaysInclusive(blockStartDate, dateKey) : null;

  return {
    scheduleStarted: true,
    clinicGroupNumber,
    clinicGroupLabel: `Group ${clinicGroupNumber}`,
    clinicBlockIndex,
    questionSetIndex,
    questionSetNumber: questionSetIndex + 1,
    blockStartDate,
    blockEndDate,
    weekdayIndex: weekdayPosition === null ? null : weekdayPosition - 1,
    weekdayPosition,
    totalWeekdays: CLINIC_BLOCK_WEEKDAYS,
    questionsPerDay: QUESTIONS_PER_CLINIC_DAY,
    questionsPerBlock: QUESTIONS_PER_SHARED_BLOCK
  };
}

export function getClinicBlockInfo(blockIndex: number, rotationResets: ClinicRotationReset[] = []): ClinicBlockInfo {
  const clinicGroupNumber = CLINIC_GROUP_SEQUENCE[blockIndex % CLINIC_GROUP_SEQUENCE.length];
  const blockStartDate = addDays(ROTATION_START_DATE, blockIndex * CLINIC_BLOCK_DAYS);
  const questionSetIndex = resolveQuestionSetIndexForBlock(blockIndex, rotationResets);

  return {
    clinicBlockIndex: blockIndex,
    clinicGroupNumber,
    clinicGroupLabel: `Group ${clinicGroupNumber}`,
    questionSetIndex,
    questionSetNumber: questionSetIndex + 1,
    blockStartDate,
    blockEndDate: addDays(blockStartDate, CLINIC_BLOCK_DAYS - 1),
    totalWeekdays: CLINIC_BLOCK_WEEKDAYS,
    questionsPerDay: QUESTIONS_PER_CLINIC_DAY,
    questionsPerBlock: QUESTIONS_PER_SHARED_BLOCK
  };
}

export function selectSharedQuestionBlock<T>(questions: T[], questionSetIndex: number) {
  if (questions.length < QUESTIONS_PER_SHARED_BLOCK) {
    return [];
  }

  const startIndex = (questionSetIndex * QUESTIONS_PER_SHARED_BLOCK) % questions.length;

  return Array.from(
    { length: QUESTIONS_PER_SHARED_BLOCK },
    (_, index) => questions[(startIndex + index) % questions.length]
  );
}

export function selectClinicQuestionsForDate<T>(questions: T[], dateKey: string, rotationResets: ClinicRotationReset[] = []) {
  const clinic = getClinicContextForDate(dateKey, rotationResets);

  if (!clinic.scheduleStarted || clinic.weekdayIndex === null || questions.length < QUESTIONS_PER_SHARED_BLOCK) {
    return [];
  }

  const sharedQuestionBlock = selectSharedQuestionBlock(questions, clinic.questionSetIndex!);
  const dayStart = clinic.weekdayIndex * QUESTIONS_PER_CLINIC_DAY;

  return sharedQuestionBlock.slice(dayStart, dayStart + QUESTIONS_PER_CLINIC_DAY);
}

export function getClinicGroupLabel(groupNumber: number | null) {
  return groupNumber === null ? "Legacy / pre-rotation" : `Group ${groupNumber}`;
}

export {
  CLINIC_BLOCK_DAYS,
  CLINIC_BLOCK_WEEKDAYS,
  QUESTIONS_PER_CLINIC_DAY,
  QUESTIONS_PER_SHARED_BLOCK
};
