function splitTopics(syllabusText) {
  return syllabusText
    .split(/\n|,|;/)
    .map((topic) => topic.trim())
    .filter(Boolean);
}

function buildQuestionStem(topic, complexity) {
  if (complexity === "easy") {
    return `Which statement best describes ${topic}?`;
  }

  if (complexity === "hard") {
    return `In an advanced scenario involving ${topic}, which option is the most accurate?`;
  }

  return `For ${topic}, which option is correct?`;
}

function buildOptions(topic, complexity) {
  const levelWord = complexity === "hard" ? "advanced" : complexity === "easy" ? "basic" : "intermediate";
  return [
    `${topic} focuses on ${levelWord} conceptual understanding and practical use.`,
    `${topic} is only relevant for historical reference and has no modern applications.`,
    `${topic} can never be connected to real-world examples or problem solving.`,
    `${topic} should be avoided when building foundational subject knowledge.`,
  ];
}

function generateFallbackMcqs({ syllabus, complexity, questionCount }) {
  const topics = splitTopics(syllabus);
  const safeTopics = topics.length > 0 ? topics : ["General Concepts"];

  const questions = [];
  for (let i = 0; i < questionCount; i += 1) {
    const topic = safeTopics[i % safeTopics.length];
    const options = buildOptions(topic, complexity);
    questions.push({
      id: `q${i + 1}`,
      question: buildQuestionStem(topic, complexity),
      options,
      correctIndex: 0,
      explanation: `The first option captures a valid core idea for ${topic}, while the other options are intentionally incorrect distractors.`,
    });
  }

  return {
    title: `${complexity[0].toUpperCase()}${complexity.slice(1)} Test: ${safeTopics[0]}`,
    questions,
    source: "fallback",
  };
}

module.exports = {
  generateFallbackMcqs,
};