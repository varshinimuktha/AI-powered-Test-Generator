const OpenAI = require("openai");
const { generateFallbackMcqs } = require("./generatorFallback");

function extractJson(text) {
  const fenced = text.match(/```json\s*([\s\S]*?)\s*```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  return text.trim();
}

function sanitizeQuestions(payload, questionCount) {
  const rawQuestions = Array.isArray(payload.questions) ? payload.questions.slice(0, questionCount) : [];

  const questions = rawQuestions
    .map((q, index) => {
      if (!q || typeof q !== "object") {
        return null;
      }

      const options = Array.isArray(q.options) ? q.options.filter((opt) => typeof opt === "string") : [];
      if (options.length !== 4) {
        return null;
      }

      const rawIndex = Number(q.correctIndex);
      if (!Number.isInteger(rawIndex) || rawIndex < 0 || rawIndex > 3) {
        return null;
      }

      return {
        id: `q${index + 1}`,
        question: String(q.question || "").trim(),
        options,
        correctIndex: rawIndex,
        explanation: String(q.explanation || "").trim(),
      };
    })
    .filter(Boolean)
    .filter((q) => q.question.length > 0);

  return {
    title: String(payload.title || "Generated Test").trim() || "Generated Test",
    questions,
  };
}

async function generateWithOpenAI({ syllabus, complexity, questionCount }) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return null;
  }

  const client = new OpenAI({ apiKey });
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";

  const prompt = `You are an expert assessment creator.
Create a test based on the syllabus and difficulty below.

Syllabus:\n${syllabus}\n
Difficulty: ${complexity}
Number of MCQs: ${questionCount}

Return valid JSON only (no prose) in this format:
{
  "title": "...",
  "questions": [
    {
      "question": "...",
      "options": ["...", "...", "...", "..."],
      "correctIndex": 0,
      "explanation": "..."
    }
  ]
}

Rules:
- Exactly ${questionCount} questions.
- 4 options per question.
- correctIndex must be 0 to 3.
- Questions must align with the syllabus and ${complexity} level.`;

  const response = await client.chat.completions.create({
    model,
    temperature: 0.4,
    messages: [
      { role: "system", content: "You create high-quality, syllabus-aligned MCQs." },
      { role: "user", content: prompt },
    ],
  });

  const text = response.choices?.[0]?.message?.content;
  if (!text) {
    return null;
  }

  let parsed;
  try {
    parsed = JSON.parse(extractJson(text));
  } catch (error) {
    return null;
  }

  const sanitized = sanitizeQuestions(parsed, questionCount);
  if (sanitized.questions.length < Math.max(3, Math.floor(questionCount * 0.7))) {
    return null;
  }

  return {
    ...sanitized,
    source: "openai",
  };
}

async function generateMcqs(input) {
  try {
    const aiResult = await generateWithOpenAI(input);
    if (aiResult) {
      return aiResult;
    }
  } catch (error) {
    // Fail open to fallback so user still gets generated tests.
  }

  return generateFallbackMcqs(input);
}

module.exports = {
  generateMcqs,
};