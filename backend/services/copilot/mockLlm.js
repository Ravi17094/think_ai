/*
 * Mock LLM provider (J-02). Selected with COPILOT_PROVIDER=mock.
 *
 * Streams a deterministic answer token by token, so the copilot can be demoed
 * and tested end to end without a provider key or network access. Output
 * follows what the real prompts ask for: chat prose, a short hint, or the JSON
 * structure requested by the content generator.
 *
 *   COPILOT_MOCK_TOKEN_MS  delay between tokens (default 15 ms)
 */
const MODEL = "thinkz-mock-llm-v1";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function lastUser(messages) {
    return [...messages].reverse().find((m) => m.role === "user")?.content || "";
}

function draftFor(type, topic) {
    if (type === "mcq") {
        return {
            title: `${topic}: quick check`,
            questions: [1, 2, 3].map((n) => ({
                question: `Question ${n} about ${topic}?`,
                options: ["Option A", "Option B", "Option C", "Option D"],
                answerIndex: (n - 1) % 4,
                explanation: `Option ${"ABCD"[(n - 1) % 4]} is correct because it matches the definition.`,
            })),
        };
    }
    if (type === "prompt") {
        return {
            title: `${topic}: practice task`,
            prompt: `Explain ${topic} in your own words and give one real example.`,
            expectedPoints: ["Clear definition", "Correct example", "Common mistake to avoid"],
            rubric: [
                { criterion: "Accuracy", points: 5 },
                { criterion: "Clarity", points: 3 },
                { criterion: "Example", points: 2 },
            ],
        };
    }
    return {
        title: `${topic}: lesson outline`,
        sections: [
            { heading: "Introduction", points: [`What ${topic} is`, "Why it matters"] },
            { heading: "Core ideas", points: ["Key concept 1", "Key concept 2"] },
            { heading: "Practice", points: ["Worked example", "Short exercise"] },
        ],
    };
}

/** Builds the full mock answer text for a conversation. */
function answerFor(messages) {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
    const user = lastUser(messages);
    const json = /"contentType"\s*:\s*"(mcq|prompt|outline)"/.exec(system);
    if (json) {
        const topic = (/^Topic:\s*(.+)$/m.exec(user)?.[1] || "the topic").trim();
        return JSON.stringify(draftFor(json[1], topic));
    }
    if (/giving a HINT/.test(system)) {
        return "Look at the line the error points to and check the values your variables hold there. " +
            "What happens on the first and last pass of your loop?";
    }
    const question = user.trim().slice(0, 120);
    return `Here is a short explanation for: "${question}". ` +
        "Start from the key idea, try a small example, and check each step against the lesson notes.";
}

/** Splits text into word-sized tokens, keeping the spacing. */
function tokenize(text) {
    return text.match(/\s*\S+/g) || [];
}

const approxTokens = (text) => Math.max(1, Math.ceil(String(text).length / 4));

async function* mockStream({ messages, signal }) {
    const delay = Number(process.env.COPILOT_MOCK_TOKEN_MS);
    const pause = Number.isFinite(delay) && delay >= 0 ? delay : 15;
    const tokens = tokenize(answerFor(messages));
    for (const token of tokens) {
        if (signal?.aborted) return;
        if (pause) await sleep(pause);
        yield { type: "token", text: token };
    }
    yield {
        type: "usage",
        promptTokens: approxTokens(messages.map((m) => m.content).join("\n")),
        completionTokens: tokens.length,
    };
}

module.exports = { MODEL, mockStream, answerFor, tokenize, draftFor };
