const fs = require("fs");
const path = require("path");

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

async function writeCsvFile(filePath, headers, rows) {
  const csv = rowsToCsv(headers, rows);
  await fs.promises.writeFile(filePath, csv, "utf8");
}

async function syncLiveCsvFiles(db) {
  const dataDir = path.join(__dirname, "..", "data");
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const tests = await db.all(
    `SELECT gt.id AS serial_no,
            gt.id AS test_id,
            gt.title AS test_title,
            sr.complexity,
            sr.syllabus_text,
            sr.question_count,
            gt.created_at
     FROM generated_tests gt
     JOIN syllabus_requests sr ON sr.id = gt.request_id
     ORDER BY gt.id ASC`
  );

  const attempts = await db.all(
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
     ORDER BY ta.id ASC`
  );

  const answers = await db.all(
    `SELECT taa.id AS serial_no,
            taa.id AS answer_id,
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
     ORDER BY taa.id ASC`
  );

  await writeCsvFile(
    path.join(dataDir, "generated_tests_live.csv"),
    [
      "serial_no",
      "test_id",
      "test_title",
      "complexity",
      "syllabus_text",
      "question_count",
      "created_at",
    ],
    tests
  );

  await writeCsvFile(
    path.join(dataDir, "attempts_live.csv"),
    ["serial_no", "attempt_id", "test_id", "test_title", "score", "total", "percentage", "created_at"],
    attempts
  );

  await writeCsvFile(
    path.join(dataDir, "answers_live.csv"),
    [
      "serial_no",
      "answer_id",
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
    ],
    answers
  );
}

module.exports = {
  syncLiveCsvFiles,
};