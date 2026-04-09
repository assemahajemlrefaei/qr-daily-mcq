import type { QuestionInput } from "@/lib/types";

type SectionKey =
  | "clinicalVignette"
  | "question"
  | "answerChoices"
  | "correctAnswer"
  | "explanation"
  | "wrongOptions"
  | "teachingPearl"
  | "coreTakeaway"
  | "references";

type HeadingMarker = {
  key: SectionKey;
  index: number;
  contentStart: number;
};

const headingPatterns: Array<{ key: SectionKey; pattern: RegExp }> = [
  { key: "clinicalVignette", pattern: /(?:^|\n)\s*Clinical Vignette\s*:/i },
  { key: "question", pattern: /(?:^|\n)\s*Question\s*:/i },
  { key: "answerChoices", pattern: /(?:^|\n)\s*Answer Choices\s*:/i },
  { key: "correctAnswer", pattern: /(?:^|\n)\s*Correct Answer\s*:/i },
  { key: "explanation", pattern: /(?:^|\n)\s*Explanation\s*:/i },
  { key: "wrongOptions", pattern: /(?:^|\n)\s*Why the other options are incorrect\s*:/i },
  { key: "teachingPearl", pattern: /(?:^|\n)\s*Teaching Pearl\s*:/i },
  { key: "coreTakeaway", pattern: /(?:^|\n)\s*Core Takeaway\s*:/i },
  { key: "references", pattern: /(?:^|\n)\s*References?\s*:/i }
];

function cleanTextBlock(value: string) {
  return value.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeForCompare(value: string) {
  return value
    .toLowerCase()
    .replace(/[\s\W]+/g, " ")
    .trim();
}

function findHeadingMarkers(input: string) {
  return headingPatterns
    .map((heading) => {
      const match = heading.pattern.exec(input);

      if (!match) {
        return null;
      }

      return {
        key: heading.key,
        index: match.index,
        contentStart: match.index + match[0].length
      } satisfies HeadingMarker;
    })
    .filter((marker): marker is HeadingMarker => Boolean(marker))
    .sort((left, right) => left.index - right.index);
}

function getSections(input: string) {
  const markers = findHeadingMarkers(input);
  const sections = new Map<SectionKey, string>();

  markers.forEach((marker, index) => {
    const nextMarker = markers[index + 1];
    const rawSection = input.slice(marker.contentStart, nextMarker?.index ?? input.length);
    sections.set(marker.key, cleanTextBlock(rawSection));
  });

  return sections;
}

function parseOptionBlocks(block: string) {
  const matches = block.matchAll(/(?:^|\n)\s*([A-Z])\.\s*([\s\S]*?)(?=(?:\n\s*[A-Z]\.\s)|$)/g);
  const options = Array.from(matches).map((match) => ({
    letter: match[1].toUpperCase(),
    text: cleanTextBlock(match[2])
  }));

  return options.filter((option) => option.text);
}

function normalizeCitationSpacing(value: string) {
  return value.replace(/(\S)\s*\n\s*(?=\[[^\]]+\])/g, "$1 ");
}

function stripLeadingNarrativeLabel(value: string) {
  return value.replace(
    /^(?:why the correct answer is (?:correct|right)|correct answer explanation)\s*:\s*/i,
    ""
  );
}

export function normalizeNarrativeSection(value: string) {
  return cleanTextBlock(stripLeadingNarrativeLabel(normalizeCitationSpacing(value)));
}

function buildPrompt(vignette: string, question: string) {
  const sections: string[] = [];

  if (vignette) {
    sections.push(cleanTextBlock(vignette));
  }

  if (question) {
    sections.push(cleanTextBlock(question));
  }

  return sections.join("\n\n");
}

function resolveCorrectOptionIndex(correctAnswer: string, options: string[]) {
  const normalized = correctAnswer.trim();
  const letterMatch = normalized.match(/^([A-Z])(?:\b|[.)\s-])/i);

  if (letterMatch) {
    const optionIndex = letterMatch[1].toUpperCase().charCodeAt(0) - 65;

    if (optionIndex >= 0 && optionIndex < options.length) {
      return optionIndex;
    }
  }

  const cleaned = normalizeForCompare(normalized.replace(/^[A-Z][.)-]?\s*/i, ""));
  const optionIndex = options.findIndex((option) => normalizeForCompare(option) === cleaned);

  if (optionIndex >= 0) {
    return optionIndex;
  }

  throw new Error("Unable to match the correct answer to one of the parsed answer choices.");
}

function stripOptionPrefix(value: string, optionText: string) {
  const pattern = new RegExp(`^${escapeRegex(optionText)}\\s*[-:\\u2013\\u2014]\\s*`, "i");
  return cleanTextBlock(value.replace(pattern, ""));
}

export function parseFormattedQuestion(input: string): QuestionInput {
  const trimmedInput = input.trim();
  const normalizedInput = cleanTextBlock(
    trimmedInput.startsWith("(") && trimmedInput.endsWith(")") ? trimmedInput.slice(1, -1) : trimmedInput
  );

  if (!normalizedInput) {
    throw new Error("Paste a formatted question first.");
  }

  const sections = getSections(normalizedInput);
  const vignette = sections.get("clinicalVignette") ?? "";
  const question = sections.get("question") ?? "";
  const prompt = buildPrompt(vignette, question);
  const answerChoices = parseOptionBlocks(sections.get("answerChoices") ?? "");

  if (!prompt) {
    throw new Error('The pasted text needs at least a "Question:" section.');
  }

  if (answerChoices.length < 5) {
    throw new Error("The parser found fewer than 5 answer choices.");
  }

  const correctAnswer = sections.get("correctAnswer") ?? "";

  if (!correctAnswer) {
    throw new Error('The pasted text needs a "Correct Answer:" section.');
  }

  const options = answerChoices.map((choice) => choice.text);
  const correctOptionIndex = resolveCorrectOptionIndex(correctAnswer, options);
  const wrongReasonEntries = parseOptionBlocks(sections.get("wrongOptions") ?? "");
  const reasonMap = new Map<string, string>();

  wrongReasonEntries.forEach((entry) => {
    const optionIndex = entry.letter.charCodeAt(0) - 65;
    const optionText = options[optionIndex] ?? "";
    reasonMap.set(
      entry.letter,
      normalizeNarrativeSection(optionText ? stripOptionPrefix(entry.text, optionText) : entry.text)
    );
  });

  const wrongReasons = options.map((_, index) => reasonMap.get(String.fromCharCode(65 + index)) ?? "");
  const explanation = normalizeNarrativeSection(sections.get("explanation") ?? "");
  const teachingPearl = normalizeNarrativeSection(sections.get("teachingPearl") ?? "");
  const coreTakeaway = normalizeNarrativeSection(sections.get("coreTakeaway") ?? "");
  const referencesText = normalizeNarrativeSection(sections.get("references") ?? "");

  if (!explanation) {
    throw new Error('The pasted text needs an "Explanation:" section.');
  }

  if (!teachingPearl) {
    throw new Error('The pasted text needs a "Teaching Pearl:" section.');
  }

  if (!coreTakeaway) {
    throw new Error('The pasted text needs a "Core Takeaway:" section.');
  }

  return {
    prompt,
    options,
    correctOptionIndex,
    explanation,
    wrongReasons,
    teachingPearl,
    coreTakeaway,
    referencesText: referencesText || null
  };
}
