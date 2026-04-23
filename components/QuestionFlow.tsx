"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { getOrCreateSessionId } from "@/lib/client-session";
import type { AppStateResponse, QuestionReview } from "@/lib/types";

type AnswerResponse = {
  completed: boolean;
  score: number;
  review: QuestionReview;
};

function optionLabel(index: number) {
  return String.fromCharCode(65 + index);
}

export function QuestionFlow() {
  const router = useRouter();
  const [sessionId, setSessionId] = useState("");
  const [state, setState] = useState<AppStateResponse | null>(null);
  const [review, setReview] = useState<QuestionReview | null>(null);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [selectedOptionIndex, setSelectedOptionIndex] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function loadState(currentSessionId: string) {
    const response = await fetch(`/api/app-state?sessionId=${currentSessionId}`, {
      cache: "no-store"
    });
    const data = (await response.json()) as AppStateResponse & { error?: string };

    if (!response.ok) {
      throw new Error(data.error ?? "Unable to load question flow.");
    }

    setState(data as AppStateResponse);
    setReview(null);
    setSelectedOptionIndex(null);
    setReviewIndex(0);
  }

  useEffect(() => {
    const currentSessionId = getOrCreateSessionId();
    setSessionId(currentSessionId);

    async function boot() {
      try {
        await loadState(currentSessionId);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load question flow.");
      } finally {
        setLoading(false);
      }
    }

    void boot();
  }, []);

  const completedReviews = state?.reviewQuestions ?? [];
  const isCompletedReviewMode = state?.status === "completed";
  const activeReview = isCompletedReviewMode ? completedReviews[reviewIndex] ?? null : review;
  const totalVisibleQuestions = isCompletedReviewMode ? completedReviews.length : state?.totalQuestions ?? 0;
  const currentPrompt = useMemo(() => {
    if (activeReview) {
      return activeReview.prompt;
    }

    return state?.currentQuestion?.prompt ?? "";
  }, [activeReview, state]);
  const options = activeReview?.options ?? state?.currentQuestion?.options ?? [];
  const progressLabel =
    activeReview?.position ??
    state?.currentPosition ??
    (state?.status === "ready" ? 1 : null);
  const rationales =
    activeReview?.options
      .map((option, index) => ({
        key: `${option}-rationale-${index}`,
        label: `${optionLabel(index)}. ${option}`,
        reason: activeReview.wrongReasons[index]?.trim() ?? ""
      }))
      .filter((entry) => entry.reason) ?? [];

  async function handleSubmit() {
    if (!sessionId || selectedOptionIndex === null) {
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      const response = await fetch("/api/session/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, selectedOptionIndex })
      });
      const data = (await response.json()) as AnswerResponse & { error?: string };

      if (!response.ok) {
        throw new Error(data.error ?? "Unable to submit answer.");
      }

      setReview((data as AnswerResponse).review);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to submit answer.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleNext() {
    if (!sessionId || !review || state?.status !== "in_progress") {
      return;
    }

    if (review.position === state.totalQuestions) {
      router.push("/end");
      return;
    }

    setLoading(true);
    try {
      await loadState(sessionId);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load next question.");
    } finally {
      setLoading(false);
    }
  }

  function stepCompletedReview(delta: number) {
    setReviewIndex((currentIndex) => {
      const nextIndex = currentIndex + delta;

      if (nextIndex < 0) {
        return 0;
      }

      if (nextIndex >= completedReviews.length) {
        return Math.max(completedReviews.length - 1, 0);
      }

      return nextIndex;
    });
  }

  return (
    <main className="page-shell">
      <section className="screen-card">
        {loading ? <p className="muted-text">Loading today&apos;s question...</p> : null}

        {!loading && state?.status === "ready" ? (
          <>
            <p className="eyebrow">Session not started</p>
            <h1>Use the landing page to start today&apos;s set.</h1>
            <div className="hero-actions">
              <button className="secondary-button" onClick={() => router.push("/")}>
                Back to landing
              </button>
            </div>
          </>
        ) : null}

        {!loading && ["weekend", "before_release", "no_questions"].includes(state?.status ?? "") ? (
          <>
            <p className="eyebrow">Not available</p>
            <h1>{state?.message}</h1>
            <div className="hero-actions">
              <button className="secondary-button" onClick={() => router.push("/")}>
                Back to landing
              </button>
            </div>
          </>
        ) : null}

        {!loading && ["in_progress", "completed"].includes(state?.status ?? "") ? (
          !activeReview && isCompletedReviewMode ? (
            <>
              <p className="eyebrow">Review unavailable</p>
              <h1>Today&apos;s answers can&apos;t be reopened anymore.</h1>
              <p className="reading-copy">
                One or more questions from this completed set were removed from the bank after the session was
                answered, so the locked review is no longer available.
              </p>
              <div className="hero-actions">
                <button className="secondary-button" onClick={() => router.push("/end")}>
                  Back to result
                </button>
              </div>
            </>
          ) : (
            <>
            <div className="progress-row">
              <span className="meta-pill">
                Question {progressLabel}/{totalVisibleQuestions}
              </span>
              {state?.clinic.clinicGroupLabel ? <span className="meta-pill">{state.clinic.clinicGroupLabel}</span> : null}
              {state?.clinic.weekdayPosition ? (
                <span className="meta-pill">
                  Clinic day {state.clinic.weekdayPosition}/{state.clinic.totalWeekdays}
                </span>
              ) : null}
              <span className="meta-pill">
                {isCompletedReviewMode ? "Locked review" : activeReview ? "Answer locked" : "Forward only"}
              </span>
            </div>

            <div className="question-reading-card">
              <p className="eyebrow">{isCompletedReviewMode ? "Today's review" : "Clinical stem"}</p>
              <div className="question-stem">{currentPrompt}</div>
            </div>

            <div className="option-list">
              {options.map((option, index) => {
                const isSelected = selectedOptionIndex === index;
                const isCorrect = activeReview?.correctOptionIndex === index;
                const isChosen = activeReview?.selectedOptionIndex === index;
                const statusClass = activeReview
                  ? isCorrect
                    ? "option-card-correct"
                    : isChosen
                      ? "option-card-incorrect"
                      : "option-card-muted"
                  : isSelected
                    ? "option-card-selected"
                    : "";

                return (
                  <button
                    key={`${option}-${index}`}
                    className={`option-card ${statusClass}`}
                    onClick={() => !activeReview && setSelectedOptionIndex(index)}
                    disabled={Boolean(activeReview)}
                  >
                    <span className="option-letter">{optionLabel(index)}</span>
                    <span className="option-copy">{option}</span>
                  </button>
                );
              })}
            </div>

            {!activeReview && state?.status === "in_progress" ? (
              <div className="hero-actions">
                <button
                  className="primary-button"
                  onClick={handleSubmit}
                  disabled={selectedOptionIndex === null || submitting}
                >
                  {submitting ? "Submitting..." : "Submit answer"}
                </button>
              </div>
            ) : activeReview ? (
              <div className="review-panel">
                <div
                  className={`result-badge ${activeReview.isCorrect ? "result-badge-correct" : "result-badge-incorrect"}`}
                >
                  {activeReview.isCorrect ? "Correct" : "Incorrect"}
                </div>

                <div className="callout-card">
                  <strong>Explanation</strong>
                  <p className="reading-copy">{activeReview.explanation}</p>
                </div>

                {rationales.length > 0 ? (
                  <div className="rationale-list">
                    {rationales.map((entry) => (
                      <div key={entry.key} className="rationale-item">
                        <strong>{entry.label}</strong>
                        <p className="reading-copy">{entry.reason}</p>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="callout-card">
                  <strong>Teaching pearl</strong>
                  <p className="reading-copy">{activeReview.teachingPearl}</p>
                </div>
                <div className="callout-card">
                  <strong>Core takeaway</strong>
                  <p className="reading-copy">{activeReview.coreTakeaway}</p>
                </div>
                {activeReview.referencesText ? (
                  <div className="callout-card">
                    <strong>References</strong>
                    <p className="reading-copy">{activeReview.referencesText}</p>
                  </div>
                ) : null}

                {isCompletedReviewMode ? (
                  <div className="hero-actions">
                    <button
                      className="secondary-button"
                      onClick={() => stepCompletedReview(-1)}
                      disabled={reviewIndex === 0}
                    >
                      Previous
                    </button>
                    {reviewIndex < completedReviews.length - 1 ? (
                      <button className="primary-button" onClick={() => stepCompletedReview(1)}>
                        Next review
                      </button>
                    ) : null}
                    <button className="secondary-button" onClick={() => router.push("/end")}>
                      Back to result
                    </button>
                  </div>
                ) : (
                  <div className="hero-actions">
                    <button className="primary-button" onClick={handleNext}>
                      {activeReview.position === state?.totalQuestions ? "Finish" : "Next question"}
                    </button>
                  </div>
                )}
              </div>
            ) : null}
            </>
          )
        ) : null}

        {error ? <p className="error-text">{error}</p> : null}
      </section>
    </main>
  );
}
