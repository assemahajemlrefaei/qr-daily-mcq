import type { QuickFact, QuickFactInput } from "@/lib/types";

export const defaultQuickFacts: QuickFactInput[] = [
  {
    title: "CAP pearl",
    fact: "Many otherwise healthy outpatients with community-acquired pneumonia can start with amoxicillin-based therapy instead of broad-spectrum hospital antibiotics."
  },
  {
    title: "ECG pearl",
    fact: "Hyperkalemia classically causes peaked T waves before more dangerous widening and conduction changes appear."
  },
  {
    title: "Bradycardia pearl",
    fact: "Atropine is a first-line medication for symptomatic unstable bradycardia while the team prepares for pacing if needed."
  },
  {
    title: "Asthma pearl",
    fact: "In an acute asthma flare, a rescue short-acting bronchodilator comes before long-term controller adjustments."
  },
  {
    title: "Anemia pearl",
    fact: "Ferritin is the usual first branching test for microcytic anemia because it helps separate iron deficiency from thalassemia and other causes."
  },
  {
    title: "Gout pearl",
    fact: "Losartan is the ARB with meaningful uricosuric activity, which is why it is often favored in patients who also have gout."
  },
  {
    title: "Renal pearl",
    fact: "Most filtered sodium and water are reabsorbed in the proximal tubule, so many nephron questions start there."
  },
  {
    title: "Diabetes pearl",
    fact: "Hemoglobin A1c reflects average glycemia over the prior two to three months rather than a single moment in time."
  }
];

function hashText(input: string) {
  let hash = 0;

  for (let index = 0; index < input.length; index += 1) {
    hash = (hash * 31 + input.charCodeAt(index)) >>> 0;
  }

  return hash;
}

export function pickQuickFact(seed: string, quickFacts: QuickFact[]) {
  if (quickFacts.length === 0) {
    return null;
  }

  return quickFacts[hashText(seed) % quickFacts.length];
}
