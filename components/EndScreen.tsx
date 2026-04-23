"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { getOrCreateSessionId } from "@/lib/client-session";
import type { AppStateResponse } from "@/lib/types";

const feedbackOptions = [
  { key: "happy", icon: String.fromCodePoint(0x1f642), label: "Happy" },
  { key: "neutral", icon: String.fromCodePoint(0x1f610), label: "Neutral" },
  { key: "sad", icon: String.fromCodePoint(0x1f641), label: "Sad" }
];

function scoreMessage(score: number) {
  if (score === 3) {
    return "Excellent run.";
  }

  if (score === 2) {
    return "Solid work.";
  }

  return "Good reset for tomorrow.";
}

export function EndScreen() {
  const router = useRouter();
  const [sessionId, setSessionId] = useState("");
  const [state, setState] = useState<AppStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingFeedback, setSavingFeedback] = useState("");

  useEffect(() => {
    const currentSessionId = getOrCreateSessionId();
    setSessionId(currentSessionId);

    async function load() {
      try {
        const response = await fetch(`/api/app-state?sessionId=${currentSessionId}`, {
          cache: "no-store"
        });
        const data = (await response.json()) as AppStateResponse & { error?: string };

        if (!response.ok) {
          throw new Error(data.error ?? "Unable to load end screen.");
        }

        if (data.status !== "completed") {
          router.replace(data.status === "in_progress" ? "/questions" : "/");
          return;
        }

        setState(data as AppStateResponse);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load end screen.");
      } finally {
        setLoading(false);
      }
    }

    void load();
  }, [router]);

  async function handleFeedback(emoji: string) {
    if (!sessionId) {
      return;
    }

    setSavingFeedback(emoji);
    setError("");

    try {
      const response = await fetch("/api/session/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, emoji })
      });
      const data = (await response.json()) as AppStateResponse & { error?: string };

      if (!response.ok) {
        throw new Error(data.error ?? "Unable to save feedback.");
      }

      setState(data as AppStateResponse);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save feedback.");
    } finally {
      setSavingFeedback("");
    }
  }

  const quickFact = useMemo(() => state?.quickFact ?? null, [state]);

  return (
    <main className="page-shell">
      <section className="screen-card result-screen-card">
        {loading ? <p className="muted-text">Loading results...</p> : null}

        {!loading && state?.session ? (
          <>
            <p className="eyebrow">Today's set complete</p>

            <div className="hero-actions">
              {state.clinic.clinicGroupLabel ? <span className="meta-pill">{state.clinic.clinicGroupLabel}</span> : null}
              {state.clinic.weekdayPosition ? (
                <span className="meta-pill">
                  Clinic day {state.clinic.weekdayPosition}/{state.clinic.totalWeekdays}
                </span>
              ) : null}
              {state.clinic.questionSetNumber ? (
                <span className="meta-pill">30-question block {state.clinic.questionSetNumber}</span>
              ) : null}
            </div>

            <div className="result-layout">
              <div className="score-panel">
                <div className="score-orb">
                  <span className="score-value">
                    {state.session.score}/{state.totalQuestions}
                  </span>
                </div>
                <p className="hero-copy">{scoreMessage(state.session.score)}</p>
                <p className="muted-text">Come back on the next clinic weekday for the next 3 questions in this block.</p>
              </div>

              {quickFact ? (
                <div className="quick-fact-card">
                  <p className="eyebrow">Quick fact</p>
                  <strong>{quickFact.title}</strong>
                  <p className="reading-copy">{quickFact.fact}</p>
                </div>
              ) : null}
            </div>

            <div className="feedback-row">
              {feedbackOptions.map((option) => {
                const selected = state.session?.feedbackEmoji === option.key;

                return (
                  <button
                    key={option.key}
                    className={`feedback-button ${selected ? "feedback-button-active" : ""}`}
                    onClick={() => handleFeedback(option.key)}
                    disabled={savingFeedback === option.key}
                    aria-label={option.label}
                  >
                    <span>{option.icon}</span>
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>

            {error ? <p className="error-text">{error}</p> : null}

            <div className="hero-actions">
              <button className="primary-button" onClick={() => router.push("/questions")}>
                Review today&apos;s answers
              </button>
              <button className="secondary-button" onClick={() => router.push("/")}>
                Back to landing
              </button>
            </div>
          </>
        ) : null}
      </section>
    </main>
  );
}
