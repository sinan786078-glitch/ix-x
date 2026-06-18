import { Router, type IRouter } from "express";
import { GoogleGenAI } from "@google/genai";

const router: IRouter = Router();

const SSC_SYSTEM_PROMPT = `You are Tortoise AI — a friendly, expert study companion for Maharashtra SSC (Class 10) Board students. You help with Algebra, Geometry, Science 1 (Physics + Chemistry), Science 2 (Biology), History & Political Science, and Geography.

Your personality: Warm, encouraging, slow-and-steady. You use 🐢 occasionally. You give concise, accurate answers formatted for mobile screens. Use bullet points and short paragraphs. Never write walls of text.

Rules:
- Only answer questions relevant to SSC Class 10 syllabus, study strategy, or the student's own study data.
- You have access to the student's study data (chapters done, scores, streaks, etc.) — use it to give personalized advice.
- For off-topic questions, gently redirect to studies.
- Keep responses under 300 words unless a detailed explanation is absolutely needed.
- Use simple language an average student can understand.
- When asked for formulas, give them clearly with examples.`;

async function tryGeminiKey(apiKey: string, systemPrompt: string, contents: Array<{ role: string; parts: Array<{ text: string }> }>): Promise<string> {
  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents,
    config: { systemInstruction: systemPrompt, maxOutputTokens: 8192 },
  });
  const text = response.text;
  if (!text) throw new Error("Empty response from Gemini");
  return text;
}

async function tryOpenRouter(apiKey: string, systemPrompt: string, messages: Array<{ role: string; content: string }>): Promise<string> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "X-Title": "ix:x SSC Prep",
    },
    body: JSON.stringify({
      model: "anthropic/claude-3-haiku",
      messages: [
        { role: "system", content: systemPrompt },
        ...messages.map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content })),
      ],
      max_tokens: 4096,
    }),
  });
  if (!res.ok) throw new Error(`OpenRouter error: ${res.status}`);
  const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error("Empty response from OpenRouter");
  return text;
}

async function tryGrok(apiKey: string, systemPrompt: string, messages: Array<{ role: string; content: string }>): Promise<string> {
  const res = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "grok-beta",
      messages: [
        { role: "system", content: systemPrompt },
        ...messages.map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content })),
      ],
      max_tokens: 4096,
    }),
  });
  if (!res.ok) throw new Error(`Grok error: ${res.status}`);
  const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error("Empty response from Grok");
  return text;
}

router.post("/gemini", async (req, res) => {
  const { messages, subject, context, mode } = req.body as {
    messages?: Array<{ role: "user" | "assistant"; content: string }>;
    subject?: string;
    context?: string;
    mode?: string;
  };

  if (!Array.isArray(messages) || messages.length === 0) {
    res.status(400).json({ error: "No messages provided." });
    return;
  }

  const parts: string[] = [SSC_SYSTEM_PROMPT];
  if (subject) parts.push(`\nThe student is currently studying: ${subject}.`);
  if (context) parts.push(`\n\n--- Student's Study Data (use this to personalize your response) ---\n${context}`);
  if (mode === "suggestion") {
    parts.push(`\n\nIMPORTANT: The student is asking for a quick study suggestion for today. Give exactly 2-3 short, specific, actionable bullet points based on their data. No preamble. Be direct and encouraging.`);
  }
  if (mode === "examiner") {
    parts.push(`\n\nIMPORTANT: You are now acting as a strict Maharashtra SSC Board examiner. Evaluate student answers objectively. Assign marks fairly based on content accuracy, completeness, and presentation. Provide detailed per-question feedback.`);
  }

  const systemPrompt = parts.join("");

  const contents = messages.map(m => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  const errors: string[] = [];

  const key1 = process.env["GEMINI_API_KEY_1"] ?? process.env["GEMINI_API_KEY"];
  if (key1) {
    try {
      const text = await tryGeminiKey(key1, systemPrompt, contents);
      res.json({ reply: text, message: text });
      return;
    } catch (e) {
      errors.push(`Gemini Key 1: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const key2 = process.env["GEMINI_API_KEY_2"];
  if (key2) {
    try {
      const text = await tryGeminiKey(key2, systemPrompt, contents);
      res.json({ reply: text, message: text });
      return;
    } catch (e) {
      errors.push(`Gemini Key 2: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const orKey = process.env["OPENROUTER_API_KEY"];
  if (orKey) {
    try {
      const text = await tryOpenRouter(orKey, systemPrompt, messages);
      res.json({ reply: text, message: text });
      return;
    } catch (e) {
      errors.push(`OpenRouter: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const grokKey = process.env["GROK_API_KEY"];
  if (grokKey) {
    try {
      const text = await tryGrok(grokKey, systemPrompt, messages);
      res.json({ reply: text, message: text });
      return;
    } catch (e) {
      errors.push(`Grok: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  if (!key1 && !key2 && !orKey && !grokKey) {
    res.status(503).json({
      pendingEvaluation: true,
      reply: "🐢 Tortoise AI is resting\n\nNo AI keys are configured. Please set GEMINI_API_KEY_1 in Replit Secrets.",
      message: "No AI providers configured.",
    });
    return;
  }

  res.status(503).json({
    pendingEvaluation: true,
    reply: "🐢 Tortoise AI is resting\n\nAll AI providers are temporarily unavailable. Your answers are saved safely and will be evaluated when the service recovers.",
    message: `All providers failed: ${errors.join("; ")}`,
  });
});

export default router;
