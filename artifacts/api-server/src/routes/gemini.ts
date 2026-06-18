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

router.post("/gemini", async (req, res) => {
  const apiKey = process.env["GEMINI_API_KEY"];
  if (!apiKey) {
    res.status(503).json({ error: "Tortoise AI is not configured. Please set GEMINI_API_KEY." });
    return;
  }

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

  try {
    const ai = new GoogleGenAI({ apiKey });

    const parts: string[] = [SSC_SYSTEM_PROMPT];
    if (subject) parts.push(`\nThe student is currently studying: ${subject}.`);
    if (context) parts.push(`\n\n--- Student's Study Data (use this to personalize your response) ---\n${context}`);
    if (mode === "suggestion") {
      parts.push(`\n\nIMPORTANT: The student is asking for a quick study suggestion for today. Give exactly 2-3 short, specific, actionable bullet points based on their data. No preamble. Be direct and encouraging.`);
    }

    const systemPrompt = parts.join("");

    const contents = messages.map(m => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents,
      config: {
        systemInstruction: systemPrompt,
        maxOutputTokens: 8192,
      },
    });

    const text = response.text ?? "I couldn't generate a response. Please try again. 🐢";
    res.json({ message: text });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: `Tortoise stumbled: ${msg}` });
  }
});

export default router;
