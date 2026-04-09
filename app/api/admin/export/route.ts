import { NextRequest, NextResponse } from "next/server";

import { ADMIN_COOKIE_NAME, isAuthorizedAdminCookie } from "@/lib/admin";
import { getAdminQuestions } from "@/lib/store";

async function buildMarkdownExport() {
  const questions = await getAdminQuestions();
  const lines: string[] = [
    "# QR Daily MCQ Question Bank",
    "",
    `Generated: ${new Date().toISOString()}`,
    "",
    `Total questions: ${questions.length}`,
    ""
  ];

  questions.forEach((question) => {
    lines.push(`## Question #${question.sequenceNumber} (${question.isActive ? "Active" : "Archived"})`);
    lines.push("");
    lines.push("### Prompt");
    lines.push(question.prompt);
    lines.push("");
    lines.push("### Answer choices");

    question.options.forEach((option, index) => {
      const suffix = index === question.correctOptionIndex ? " [Correct]" : "";
      lines.push(`${String.fromCharCode(65 + index)}. ${option}${suffix}`);
    });

    lines.push("");
    lines.push(
      `Correct answer: ${String.fromCharCode(65 + question.correctOptionIndex)}. ${question.options[question.correctOptionIndex]}`
    );
    lines.push("");
    lines.push("### Explanation");
    lines.push(question.explanation);
    lines.push("");

    const optionNotes = question.wrongReasons
      .map((reason, index) => ({ label: String.fromCharCode(65 + index), reason: reason.trim() }))
      .filter((entry) => entry.reason);

    if (optionNotes.length > 0) {
      lines.push("### Option notes");
      optionNotes.forEach((entry) => {
        lines.push(`${entry.label}. ${entry.reason}`);
      });
      lines.push("");
    }

    lines.push("### Teaching pearl");
    lines.push(question.teachingPearl);
    lines.push("");
    lines.push("### Core takeaway");
    lines.push(question.coreTakeaway);
    lines.push("");

    if (question.referencesText) {
      lines.push("### References");
      lines.push(question.referencesText);
      lines.push("");
    }

    lines.push("---");
    lines.push("");
  });

  return { markdown: lines.join("\n"), questions };
}

export async function GET(request: NextRequest) {
  const cookieValue = request.cookies.get(ADMIN_COOKIE_NAME)?.value;

  if (!isAuthorizedAdminCookie(cookieValue)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const format = request.nextUrl.searchParams.get("format")?.toLowerCase() ?? "md";
  const { markdown, questions } = await buildMarkdownExport();

  if (format === "json") {
    return NextResponse.json(
      {
        exportedAt: new Date().toISOString(),
        totalQuestions: questions.length,
        questions
      },
      {
        headers: {
          "Content-Disposition": 'attachment; filename="qr-daily-mcq-question-bank.json"'
        }
      }
    );
  }

  return new NextResponse(markdown, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": 'attachment; filename="qr-daily-mcq-question-bank.md"'
    }
  });
}
