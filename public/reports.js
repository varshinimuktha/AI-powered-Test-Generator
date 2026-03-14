const testsBody = document.getElementById("tests-body");
const attemptsBody = document.getElementById("attempts-body");
const answersBody = document.getElementById("answers-body");
const refreshBtn = document.getElementById("refresh-btn");
const updatedEl = document.getElementById("last-updated");

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderTests(rows) {
  testsBody.innerHTML = rows
    .map(
      (r) => `
      <tr>
        <td>${r.serial_no}</td>
        <td>${r.test_id}</td>
        <td>${escapeHtml(r.test_title)}</td>
        <td>${escapeHtml(r.complexity)}</td>
        <td>${r.question_count}</td>
        <td>${escapeHtml(r.created_at)}</td>
      </tr>
    `
    )
    .join("");
}

function renderAttempts(rows) {
  attemptsBody.innerHTML = rows
    .map(
      (r) => `
      <tr>
        <td>${r.serial_no}</td>
        <td>${r.attempt_id}</td>
        <td>${r.test_id}</td>
        <td>${escapeHtml(r.test_title)}</td>
        <td>${r.score}/${r.total}</td>
        <td>${r.percentage}%</td>
        <td>${escapeHtml(r.created_at)}</td>
      </tr>
    `
    )
    .join("");
}

function renderAnswers(rows) {
  answersBody.innerHTML = rows
    .map((r) => {
      const ok = Number(r.is_correct) === 1;
      return `
      <tr>
        <td>${r.serial_no}</td>
        <td>${r.attempt_id}</td>
        <td>${escapeHtml(r.question_text)}</td>
        <td>${escapeHtml(r.selected_option || "Not Answered")}</td>
        <td>${escapeHtml(r.correct_option)}</td>
        <td class="${ok ? "ok" : "bad"}">${ok ? "Correct" : "Incorrect"}</td>
        <td>${escapeHtml(r.explanation || "-")}</td>
      </tr>
    `;
    })
    .join("");
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load ${url}`);
  }
  return res.json();
}

async function refreshAll() {
  refreshBtn.disabled = true;
  try {
    const [tests, attempts, answers] = await Promise.all([
      fetchJson("/api/live/tests?limit=200"),
      fetchJson("/api/live/attempts?limit=200"),
      fetchJson("/api/live/answers?limit=300"),
    ]);

    renderTests(tests);
    renderAttempts(attempts);
    renderAnswers(answers);
    updatedEl.textContent = `Last updated: ${new Date().toLocaleString()}`;
  } catch (error) {
    updatedEl.textContent = `Last updated: failed (${error.message})`;
  } finally {
    refreshBtn.disabled = false;
  }
}

refreshBtn.addEventListener("click", refreshAll);

refreshAll();
setInterval(refreshAll, 10000);