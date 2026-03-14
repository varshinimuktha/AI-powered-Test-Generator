const state = {
  activeTest: null,
};

const generatorForm = document.getElementById("generator-form");
const questionsForm = document.getElementById("questions-form");
const submitBtn = document.getElementById("submit-btn");
const generateBtn = document.getElementById("generate-btn");
const statusEl = document.getElementById("status");
const titleEl = document.getElementById("test-title");
const sourceBadge = document.getElementById("source-badge");
const resultBox = document.getElementById("result-box");
const historyList = document.getElementById("history-list");
const resultsList = document.getElementById("results-list");

function setStatus(message) {
  statusEl.textContent = message;
}

function setSourceBadge(source) {
  sourceBadge.classList.remove("ai", "fallback");

  if (source === "openai") {
    sourceBadge.textContent = "AI Generated";
    sourceBadge.classList.add("ai");
  } else if (source === "fallback") {
    sourceBadge.textContent = "Fallback Generated";
    sourceBadge.classList.add("fallback");
  } else {
    sourceBadge.textContent = "Waiting";
  }
}

function renderQuestions(test) {
  questionsForm.innerHTML = "";
  titleEl.textContent = test.title;

  test.questions.forEach((q, idx) => {
    const card = document.createElement("article");
    card.className = "question-card";

    const question = document.createElement("p");
    question.className = "question-text";
    question.textContent = `${idx + 1}. ${q.question}`;
    card.appendChild(question);

    q.options.forEach((opt, optionIdx) => {
      const label = document.createElement("label");
      label.className = "option";

      const input = document.createElement("input");
      input.type = "radio";
      input.name = q.id;
      input.value = String(optionIdx);

      const span = document.createElement("span");
      span.textContent = opt;

      label.appendChild(input);
      label.appendChild(span);
      card.appendChild(label);
    });

    questionsForm.appendChild(card);
  });
}

function collectAnswers() {
  const answers = {};
  if (!state.activeTest) {
    return answers;
  }

  state.activeTest.questions.forEach((q) => {
    const selected = questionsForm.querySelector(`input[name="${q.id}"]:checked`);
    if (selected) {
      answers[q.id] = Number(selected.value);
    }
  });

  return answers;
}

function renderResult(result) {
  resultBox.classList.remove("hidden");
  const scoreClass = result.percentage >= 60 ? "result-good" : "result-bad";

  const detailRows = result.details
    .map((d, idx) => {
      const status = d.isCorrect ? "Correct" : "Incorrect";
      const statusClass = d.isCorrect ? "result-good" : "result-bad";
      const selected = d.selectedOptionText || "Not Answered";
      const correct = d.correctOptionText || "-";
      const explanation = d.explanation || "-";

      return `
        <tr>
          <td>${idx + 1}</td>
          <td>${d.question}</td>
          <td>${selected}</td>
          <td>${correct}</td>
          <td class="${statusClass}">${status}</td>
          <td>${explanation}</td>
        </tr>
      `;
    })
    .join("");

  resultBox.innerHTML = `
    <p class="result-score ${scoreClass}">Score: ${result.score}/${result.total} (${result.percentage}%)</p>
    <p>Detailed evaluation table:</p>
    <div class="table-wrap">
      <table class="result-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Question</th>
            <th>Your Answer</th>
            <th>Correct Answer</th>
            <th>Status</th>
            <th>Explanation</th>
          </tr>
        </thead>
        <tbody>
          ${detailRows}
        </tbody>
      </table>
    </div>
  `;
}

async function generateTest(payload) {
  const response = await fetch("/api/tests/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const fieldErrors = error.fieldErrors || {};
    const details = Object.entries(fieldErrors)
      .map(([field, messages]) => `${field}: ${(messages || []).join(", ")}`)
      .filter((line) => !line.endsWith(": "))
      .join(" | ");

    throw new Error(details ? `${error.message} ${details}` : error.message || "Failed to generate test");
  }

  return response.json();
}

async function submitTest(testId, answers) {
  const response = await fetch(`/api/tests/${testId}/submit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ answers }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || "Failed to submit test");
  }

  return response.json();
}

async function loadHistory() {
  const response = await fetch("/api/tests");
  const tests = await response.json();

  historyList.innerHTML = "";
  tests.forEach((test) => {
    const li = document.createElement("li");
    li.className = "history-item";
    li.innerHTML = `
      <button type="button" data-id="${test.id}">
        <div class="history-item-title">${test.title}</div>
        <div class="history-item-meta">${test.complexity.toUpperCase()} • ${test.question_count} questions</div>
      </button>
    `;
    historyList.appendChild(li);
  });
}

async function loadResults() {
  const response = await fetch("/api/results");
  const results = await response.json();

  resultsList.innerHTML = "";
  results.forEach((result) => {
    const li = document.createElement("li");
    li.className = "history-item";
    li.innerHTML = `
      <div class="history-item-title">${result.title}</div>
      <div class="history-item-meta">Score ${result.score}/${result.total}</div>
    `;
    resultsList.appendChild(li);
  });
}

async function loadSingleTest(testId) {
  const response = await fetch(`/api/tests/${testId}`);
  if (!response.ok) {
    throw new Error("Could not load selected test");
  }

  const test = await response.json();
  state.activeTest = test;
  renderQuestions(test);
  submitBtn.disabled = false;
  setSourceBadge(null);
  setStatus("Loaded an existing test from history.");
  resultBox.classList.add("hidden");
}

generatorForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  resultBox.classList.add("hidden");

  const formData = new FormData(generatorForm);
  const payload = {
    syllabus: String(formData.get("syllabus") || "").trim(),
    complexity: String(formData.get("complexity") || "medium"),
    questionCount: Number(formData.get("questionCount") || 10),
  };

  if (payload.syllabus.length < 10) {
    setStatus("Please enter at least 10 characters in syllabus topics.");
    return;
  }

  if (!["easy", "medium", "hard"].includes(payload.complexity)) {
    setStatus("Please select a valid complexity level.");
    return;
  }

  if (!Number.isInteger(payload.questionCount) || payload.questionCount < 5 || payload.questionCount > 30) {
    setStatus("Question count must be an integer between 5 and 30.");
    return;
  }

  generateBtn.disabled = true;
  setStatus("Generating test. Please wait...");

  try {
    const test = await generateTest(payload);
    state.activeTest = test;
    renderQuestions(test);
    setSourceBadge(test.source);
    setStatus("Test generated successfully. Answer and submit below.");
    submitBtn.disabled = false;
    await Promise.all([loadHistory(), loadResults()]);
  } catch (error) {
    setStatus(error.message);
  } finally {
    generateBtn.disabled = false;
  }
});

submitBtn.addEventListener("click", async () => {
  if (!state.activeTest) {
    return;
  }

  const answers = collectAnswers();
  setStatus("Submitting answers...");
  submitBtn.disabled = true;

  try {
    const result = await submitTest(state.activeTest.id, answers);
    renderResult(result);
    setStatus("Submission complete.");
    await loadResults();
  } catch (error) {
    setStatus(error.message);
  } finally {
    submitBtn.disabled = false;
  }
});

historyList.addEventListener("click", async (event) => {
  const target = event.target.closest("button[data-id]");
  if (!target) {
    return;
  }

  const testId = Number(target.dataset.id);
  if (!Number.isInteger(testId)) {
    return;
  }

  try {
    await loadSingleTest(testId);
  } catch (error) {
    setStatus(error.message);
  }
});

Promise.all([loadHistory(), loadResults()]).catch(() => {
  setStatus("Unable to load history/results yet.");
});