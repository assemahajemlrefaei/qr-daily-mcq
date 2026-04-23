"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { getOrCreateSessionId } from "@/lib/client-session";
import type { AppStateResponse } from "@/lib/types";

export function LandingClient() {
  const router = useRouter();
  const [sessionId, setSessionId] = useState("");
  const [state, setState] = useState<AppStateResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  useEffect(() => {
    const currentSessionId = getOrCreateSessionId();
    setSessionId(currentSessionId);

    async function load() {
      try {
        const response = await fetch(`/api/app-state?sessionId=${currentSessionId}&trackVisit=1`, {
          cache: "no-store"
        });
        const data = (await response.json()) as AppStateResponse & { error?: string };

        if (!response.ok) {
          throw new Error(data.error ?? "Unable to load app state.");
        }

        setState(data as AppStateResponse);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load app state.");
      } finally {
        setLoading(false);
      }
    }

    void load();
  }, []);

  async function handleStart() {
    if (!sessionId || !state) {
      return;
    }

    if (state.status === "in_progress" || state.status === "completed") {
      router.push("/questions");
      return;
    }

    setActionLoading(true);
    setError("");

    try {
      const response = await fetch("/api/session/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId })
      });
      const data = (await response.json()) as AppStateResponse & { error?: string };

      if (!response.ok) {
        throw new Error(data.error ?? "Unable to start session.");
      }

      setState(data as AppStateResponse);
      router.push("/questions");
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : "Unable to start session.");
      setActionLoading(false);
    }
  }

  const primaryLabel =
    state?.status === "in_progress"
      ? `Resume question ${state.currentPosition ?? 1}`
      : state?.status === "completed"
        ? "Review today's answers"
        : "Start today's set";

  return (
    <main className="page-shell">
      <section className="hero-card">
        <div className="hero-layout">
          <div className="hero-copy-column">
            <div className="hero-badge">Weekdays only | 6:00 AM release</div>
            <p className="eyebrow">QR Daily MCQ</p>
            <h1>Three questions. Clean flow. Built for quick clinical recall.</h1>
            <p className="hero-copy">
              Scan in, answer in order, review the teaching points, and pick up exactly where you left off if you come
              back later the same day.
            </p>

            <div className="status-panel">
              {loading ? <p className="muted-text">Loading today's set...</p> : <p>{state?.message}</p>}
              {error ? <p className="error-text">{error}</p> : null}
            </div>

            <div className="hero-actions">
              <button
                className="primary-button"
                onClick={handleStart}
                disabled={
                  loading ||
                  actionLoading ||
                  !state ||
                  ["weekend", "before_release", "no_questions"].includes(state.status)
                }
              >
                {actionLoading ? "Opening..." : primaryLabel}
              </button>
              <button className="secondary-button" onClick={() => router.push("/admin")}>
                Admin
              </button>
            </div>

            <div className="hero-meta">
              <span className="meta-pill">3 questions</span>
              <span className="meta-pill">{state?.clinic.clinicGroupLabel ?? "4 clinic groups"}</span>
              <span className="meta-pill">Anonymous session</span>
              <span className="meta-pill">No timers</span>
            </div>
          </div>

          <div className="hero-visual-card">
            <div className="hero-visual-topline">
              <span className="status-pill status-pill-active">Daily 3-question set</span>
              <span className="visual-caption">Fast, focused review</span>
            </div>
            <div className="qr-art" aria-hidden="true" />
            <div className="hero-stat-stack">
              <div className="hero-stat-card">
                <strong>2-week clinic blocks</strong>
                <span>Each active clinic group receives the same 30-question block over 10 weekdays.</span>
              </div>
              <div className="hero-stat-card">
                <strong>Shared curriculum</strong>
                <span>After all 4 groups finish that block, the next rotation advances to a new 30-question set.</span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
