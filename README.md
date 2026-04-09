# QR Daily MCQ

Minimal full-stack daily MCQ platform built with Next.js, React, and SQLite.

## Features

- Mobile-first landing, question flow, and end screen
- Anonymous daily session via `localStorage` UUID
- Weekday-only question release at 6:00 AM
- Sequential 3-question daily sets that advance through the active pool and wrap after the full pool has been traversed
- Resume same-day progress automatically
- Post-answer teaching content:
  - explanation
  - why each wrong answer is wrong
  - teaching pearl
  - core takeaway
- End-of-session score plus emoji feedback
- Protected admin page for:
  - smart paste from a full formatted question block
  - guided add-question form
  - optional bulk JSON import
  - admin override for today's 3-question set
  - question editing
  - archive / restore
  - delete, including already-used questions
  - quick fact management
  - learner stats reset
  - analytics dashboard
- SQLite-backed analytics:
  - total visits
  - sessions started
  - sessions completed
  - average score
  - question-level accuracy
  - daily aggregates
  - monthly aggregates

## Tech Stack

- Next.js App Router
- React + TypeScript
- SQLite via `better-sqlite3`
- API routes inside Next.js

## Local Run

1. Install dependencies:

```bash
npm install
```

2. Create local env file:

```bash
copy .env.example .env.local
```

3. Update `ADMIN_PASSWORD` in `.env.local`.

4. Start the app:

```bash
npm run dev
```

5. Open:

- App: [http://localhost:3000](http://localhost:3000)
- Admin: [http://localhost:3000/admin](http://localhost:3000/admin)

The app auto-seeds a starter question pool the first time the SQLite database is created. The database file is stored at `data/app.db`.

## Folder Structure

```text
app/
  admin/                Admin page
  api/                  App API routes
  end/                  End screen
  questions/            Question flow screen
  globals.css           Global styles
  layout.tsx            App shell
  page.tsx              Landing page
components/
  AdminPanel.tsx        Admin UI
  EndScreen.tsx         Result screen UI
  LandingClient.tsx     Landing page UI
  QuestionFlow.tsx      Question runner UI
lib/
  admin.ts              Admin auth helpers
  client-session.ts     Browser session UUID helper
  db.ts                 SQLite bootstrap
  question-parser.ts    Smart paste parser for formatted question blocks
  questions.ts          Question validation + inserts
  quick-facts.ts        Quick fact defaults + rotation helper
  sample-questions.ts   Demo seed questions
  store.ts              Core app logic + analytics queries
  time.ts               Weekday/6 AM release logic
  types.ts              Shared app types
```

## Admin Upload Format

Upload a JSON array where each object includes:

```json
[
  {
    "prompt": "Which chamber receives oxygenated blood from the lungs?",
    "options": ["Right atrium", "Left atrium", "Right ventricle", "Left ventricle", "Pulmonary artery"],
    "correctOption": "B",
    "explanation": "Pulmonary veins return oxygenated blood to the left atrium.",
    "wrongReasons": [
      "The right atrium receives systemic venous blood.",
      "",
      "The right ventricle pumps blood to the lungs.",
      "The left ventricle pumps blood to the body.",
      "The pulmonary artery carries blood away from the heart and is not a chamber."
    ],
    "teachingPearl": "Pulmonary veins feed the left atrium.",
    "coreTakeaway": "Left atrium equals oxygenated pulmonary return."
  }
]
```

Questions are appended in the order you upload them, archived questions are skipped for future daily sets, and new authoring is geared toward 5-answer questions. Per-option notes in `wrongReasons` are optional and can be left blank.

## Notes

- Weekend visits show `No questions today`.
- If fewer than 3 active questions exist, the learner sees a no-questions message until more are added or restored.
- After the app reaches the end of the active pool, the next day wraps back to the beginning in sequence.
- Deleting a question also repairs affected daily sets so the learner flow stays at 3 questions when possible.
- Quick facts are managed in the admin and rotate on the end screen after learners finish the daily set.
- Resetting learner stats clears visits, sessions, answers, feedback, and generated daily sets, but keeps the question bank and quick facts.
- No login is required for learners.
- No timers, difficulty labels, or answer randomization are used.
