# AI-Powered Test Generator

A full-stack web application that automatically generates MCQ tests from syllabus topics and selected complexity levels.

## Features

- Professional frontend interface for syllabus input and difficulty selection
- AI-backed MCQ generation using OpenAI (with automatic fallback generation)
- Backend APIs for generation, retrieval, and submission
- SQLite database persistence for syllabus, generated tests, and results
- Score calculation and attempt history tracking

## Tech Stack

- Frontend: HTML, CSS, JavaScript
- Backend: Node.js, Express
- Database: SQLite
- AI Integration: OpenAI API

## Setup

1. Install dependencies:

```bash
npm install
```

2. Copy environment file:

```bash
copy .env.example .env
```

3. (Optional) Add your OpenAI API key to `.env`:

```env
OPENAI_API_KEY=your_key_here
OPENAI_MODEL=gpt-4o-mini
```

4. Start the application:

```bash
npm run dev
```

5. Open:

```text
http://localhost:4000
```

## API Endpoints

- `POST /api/tests/generate`
- `GET /api/tests`
- `GET /api/tests/:id`
- `POST /api/tests/:id/submit`
- `GET /api/results`

## Notes

- If `OPENAI_API_KEY` is not configured, the app still works via a fallback question generator.
- Generated data is stored in `data/app.db`.
- Live Excel-compatible files are auto-updated after every generate/submit action:
	- `data/generated_tests_live.csv`
	- `data/attempts_live.csv`
	- `data/answers_live.csv`