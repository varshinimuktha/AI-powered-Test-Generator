const path = require("path");
const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const { z } = require("zod");
const { initDb, getDb } = require("./db");
const { generateMcqs } = require("./aiService");
const { syncLiveCsvFiles } = require("./csvSyncService");

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 4000);

app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

function csvEscape(value) {
  if (value === null || value === undefined) {
    return "";
  }

  const str = String(value);
  if (str.includes('"') || str.includes(",") || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

function rowsToCsv(headers, rows) {
  const headerLine = headers.map(csvEscape).join(",");
  const dataLines = rows.map((row) => headers.map((h) => csvEscape(row[h])).join(","));
  return [headerLine, ...dataLines].join("\n");
}

const generateSchema = z.object({
  syllabus: z.string().trim().min(10),
  complexity: z.enum(["easy", "medium", "hard"]),
  questionCount: z.coerce.number().int().min(5).max(30),
});

app.post("/api/tests/generate", async (req, res) => {
  const parseResult = generateSchema.safeParse(req.body);
  if (!parseResult.success) {
    const fieldErrors = parseResult.error.flatten().fieldErrors;
    return res.status(400).json({
      message: "Invalid input. Provide syllabus, complexity, and questionCount (5-30).",
      fieldErrors,
    });
  }

  const { syllabus, complexity, questionCount } = parseResult.data;

  try {
    const db = getDb();

    const requestInsert = await db.run(
      `INSERT INTO syllabus_requests (syllabus_text, complexity, question_count)
       VALUES (?, ?, ?)`,
      syllabus,
      complexity,
      questionCount
    );

    const generated = await generateMcqs({ syllabus, complexity, questionCount });

    const testInsert = await db.run(
      `INSERT INTO generated_tests (request_id, title, questions_json)
       VALUES (?, ?, ?)`,
      requestInsert.lastID,
      generated.title,
      JSON.stringify(generated.questions)
    );

    await syncLiveCsvFiles(db);

    return res.status(201).json({
      id: testInsert.lastID,
      title: generated.title,
      complexity,
      syllabus,
      source: generated.source,
      questions: generated.questions.map((q) => ({
        id: q.id,
        question: q.question,
        options: q.options,
      })),
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to generate test", details: error.message });
  }
});

app.get("/api/tests", async (_req, res) => {
  try {
    const db = getDb();
    const rows = await db.all(
      `SELECT gt.id, gt.title, sr.complexity, sr.syllabus_text, gt.created_at,
              json_array_length(gt.questions_json) AS question_count
       FROM generated_tests gt
       JOIN syllabus_requests sr ON sr.id = gt.request_id
       ORDER BY gt.id DESC
       LIMIT 50`
    );

    return res.json(rows);
  } catch (error) {
    return res.status(500).json({ message: "Failed to load tests" });
  }
});

app.get("/api/tests/:id", async (req, res) => {
  const testId = Number(req.params.id);
  if (!Number.isInteger(testId)) {
    return res.status(400).json({ message: "Invalid test id" });
  }

  try {
    const db = getDb();
    const row = await db.get(
      `SELECT gt.id, gt.title, sr.complexity, sr.syllabus_text, gt.questions_json, gt.created_at
       FROM generated_tests gt
       JOIN syllabus_requests sr ON sr.id = gt.request_id
       WHERE gt.id = ?`,
      testId
    );

    if (!row) {
      return res.status(404).json({ message: "Test not found" });
    }

    const questions = JSON.parse(row.questions_json);
    return res.json({
      id: row.id,
      title: row.title,
      complexity: row.complexity,
      syllabus: row.syllabus_text,
      createdAt: row.created_at,
      questions: questions.map((q) => ({
        id: q.id,
        question: q.question,
        options: q.options,
      })),
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load test" });
  }
});

const submitSchema = z.object({
  answers: z.record(z.string(), z.number().int().min(0).max(3)),
});

app.post("/api/tests/:id/submit", async (req, res) => {
  const testId = Number(req.params.id);
  if (!Number.isInteger(testId)) {
    return res.status(400).json({ message: "Invalid test id" });
  }

  const parseResult = submitSchema.safeParse(req.body);
  if (!parseResult.success) {
    return res.status(400).json({ message: "Invalid answers payload" });
  }

  try {
    const db = getDb();
    const row = await db.get("SELECT id, title, questions_json FROM generated_tests WHERE id = ?", testId);
    if (!row) {
      return res.status(404).json({ message: "Test not found" });
    }

    const answers = parseResult.data.answers;
    const questions = JSON.parse(row.questions_json);

    let score = 0;
    const details = questions.map((q) => {
      const selected = answers[q.id];
      const isCorrect = selected === q.correctIndex;
      if (isCorrect) {
        score += 1;
      }

      const selectedOptionText = Number.isInteger(selected) ? q.options[selected] || null : null;
      const correctOptionText = q.options[q.correctIndex] || "";

      return {
        id: q.id,
        question: q.question,
        selectedIndex: Number.isInteger(selected) ? selected : null,
        correctIndex: q.correctIndex,
        selectedOptionText,
        correctOptionText,
        isCorrect,
        explanation: q.explanation,
      };
    });

    const total = questions.length;

    const attemptInsert = await db.run(
      `INSERT INTO test_attempts (test_id, answers_json, score, total)
       VALUES (?, ?, ?, ?)`,
      testId,
      JSON.stringify(answers),
      score,
      total
    );

    const attemptId = attemptInsert.lastID;
    await db.run("BEGIN TRANSACTION");
    try {
      for (const d of details) {
        await db.run(
          `INSERT INTO test_attempt_answers (
             attempt_id,
             question_id,
             question_text,
             selected_index,
             correct_index,
             selected_option,
             correct_option,
             is_correct,
             explanation
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          attemptId,
          d.id,
          d.question,
          d.selectedIndex,
          d.correctIndex,
          d.selectedOptionText,
          d.correctOptionText,
          d.isCorrect ? 1 : 0,
          d.explanation
        );
      }
      await db.run("COMMIT");
    } catch (txError) {
      await db.run("ROLLBACK");
      throw txError;
    }

    await syncLiveCsvFiles(db);

    return res.json({
      attemptId,
      testId,
      title: row.title,
      score,
      total,
      percentage: Math.round((score / total) * 100),
      details,
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to submit test" });
  }
});

app.get("/api/results", async (_req, res) => {
  try {
    const db = getDb();
    const rows = await db.all(
      `SELECT ta.id, ta.test_id, gt.title, ta.score, ta.total, ta.created_at
       FROM test_attempts ta
       JOIN generated_tests gt ON gt.id = ta.test_id
       ORDER BY ta.id DESC
       LIMIT 50`
    );

    return res.json(rows);
  } catch (error) {
    return res.status(500).json({ message: "Failed to load results" });
  }
});

app.get("/api/live/tests", async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000);

  try {
    const db = getDb();
    const rows = await db.all(
      `SELECT gt.id AS serial_no,
              gt.id AS test_id,
              gt.title AS test_title,
              sr.complexity,
              sr.syllabus_text,
              sr.question_count,
              gt.created_at
       FROM generated_tests gt
       JOIN syllabus_requests sr ON sr.id = gt.request_id
       ORDER BY gt.id DESC
       LIMIT ?`,
      limit
    );

    return res.json(rows);
  } catch (error) {
    return res.status(500).json({ message: "Failed to load live tests" });
  }
});

app.get("/api/live/attempts", async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000);

  try {
    const db = getDb();
    const rows = await db.all(
      `SELECT ta.id AS serial_no,
              ta.id AS attempt_id,
              ta.test_id,
              gt.title AS test_title,
              ta.score,
              ta.total,
              ROUND((ta.score * 100.0) / ta.total, 2) AS percentage,
              ta.created_at
       FROM test_attempts ta
       JOIN generated_tests gt ON gt.id = ta.test_id
       ORDER BY ta.id DESC
       LIMIT ?`,
      limit
    );

    return res.json(rows);
  } catch (error) {
    return res.status(500).json({ message: "Failed to load live attempts" });
  }
});

app.get("/api/live/answers", async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 300, 1), 2000);

  try {
    const db = getDb();
    const rows = await db.all(
      `SELECT taa.id AS serial_no,
              taa.id AS answer_id,
              taa.attempt_id,
              ta.test_id,
              gt.title AS test_title,
              taa.question_id,
              taa.question_text,
              taa.selected_option,
              taa.correct_option,
              taa.is_correct,
              taa.explanation,
              ta.created_at AS attempt_created_at
       FROM test_attempt_answers taa
       JOIN test_attempts ta ON ta.id = taa.attempt_id
       JOIN generated_tests gt ON gt.id = ta.test_id
       ORDER BY taa.id DESC
       LIMIT ?`,
      limit
    );

    return res.json(rows);
  } catch (error) {
    return res.status(500).json({ message: "Failed to load live answers" });
  }
});

app.get("/reports", (_req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "reports.html"));
});

app.get("/api/export/attempts.csv", async (_req, res) => {
  try {
    const db = getDb();
    const rows = await db.all(
      `SELECT ta.id AS attempt_id,
              ta.test_id,
              gt.title AS test_title,
              sr.complexity,
              sr.syllabus_text,
              ta.score,
              ta.total,
              ROUND((ta.score * 100.0) / ta.total, 2) AS percentage,
              ta.created_at
       FROM test_attempts ta
       JOIN generated_tests gt ON gt.id = ta.test_id
       JOIN syllabus_requests sr ON sr.id = gt.request_id
       ORDER BY ta.id DESC`
    );

    const headers = [
      "attempt_id",
      "test_id",
      "test_title",
      "complexity",
      "syllabus_text",
      "score",
      "total",
      "percentage",
      "created_at",
    ];
    const csv = rowsToCsv(headers, rows);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="attempts_export.csv"');
    return res.send(csv);
  } catch (error) {
    return res.status(500).json({ message: "Failed to export attempts" });
  }
});

app.get("/api/export/answers.csv", async (_req, res) => {
  try {
    const db = getDb();
    const rows = await db.all(
      `SELECT taa.id,
              taa.attempt_id,
              ta.test_id,
              gt.title AS test_title,
              taa.question_id,
              taa.question_text,
              taa.selected_index,
              taa.correct_index,
              taa.selected_option,
              taa.correct_option,
              taa.is_correct,
              taa.explanation,
              ta.created_at AS attempt_created_at
       FROM test_attempt_answers taa
       JOIN test_attempts ta ON ta.id = taa.attempt_id
       JOIN generated_tests gt ON gt.id = ta.test_id
       ORDER BY taa.id DESC`
    );

    const headers = [
      "id",
      "attempt_id",
      "test_id",
      "test_title",
      "question_id",
      "question_text",
      "selected_index",
      "correct_index",
      "selected_option",
      "correct_option",
      "is_correct",
      "explanation",
      "attempt_created_at",
    ];
    const csv = rowsToCsv(headers, rows);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="answers_export.csv"');
    return res.send(csv);
  } catch (error) {
    return res.status(500).json({ message: "Failed to export answers" });
  }
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

async function start() {
  try {
    const db = await initDb();
    await syncLiveCsvFiles(db);
    app.listen(PORT, () => {
      // eslint-disable-next-line no-console
      console.log(`Server running at http://localhost:${PORT}`);
    });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("Failed to start server", error);
    process.exit(1);
  }
}

start();