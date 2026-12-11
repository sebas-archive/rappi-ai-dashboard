import { statsContext } from "@/lib/chat";
import { richAnswer } from "@/lib/chat-meta";

const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";
const DEEPSEEK_TIMEOUT_MS = 20_000;
const MAX_QUESTION = 500;
const MAX_HISTORY = 6;
const MAX_HISTORY_CONTENT = 600;

type ChatRole = "user" | "assistant";
interface HistoryMessage { role: ChatRole; content: string; }

/** Valida y recorta el historial opcional: solo roles user/assistant y 6 mensajes máx. */
function sanitizeHistory(raw: unknown): HistoryMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: HistoryMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const role = (item as Record<string, unknown>).role;
    const content = (item as Record<string, unknown>).content;
    if ((role === "user" || role === "assistant") && typeof content === "string" && content.trim()) {
      out.push({ role, content: content.trim().slice(0, MAX_HISTORY_CONTENT) });
    }
  }
  return out.slice(-MAX_HISTORY);
}

/**
 * Pide la respuesta a DeepSeek con el resumen estadístico real como system prompt.
 * Devuelve null ante CUALQUIER fallo (sin clave, non-2xx, timeout, JSON roto o
 * contenido vacío) para que el llamador use el fallback determinístico.
 * Nunca expone la clave ni errores internos del proveedor.
 */
async function deepseekAnswer(question: string, history: HistoryMessage[]): Promise<string | null> {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEEPSEEK_TIMEOUT_MS);
  try {
    const response = await fetch(DEEPSEEK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "deepseek-chat",
        messages: [
          { role: "system", content: statsContext() },
          ...history,
          { role: "user", content: question },
        ],
        temperature: 0.2,
        max_tokens: 700,
        stream: false,
      }),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { choices?: { message?: { content?: unknown } }[] };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) return null;
    return content.trim().slice(0, 4000);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(req: Request) {
  const t0 = performance.now();
  const body = (await req.json().catch(() => null)) as { question?: unknown; history?: unknown } | null;
  const question = typeof body?.question === "string" ? body.question.slice(0, MAX_QUESTION).trim() : "";

  // Siempre se calcula primero la respuesta determinística: aporta attachments/sources/topic
  // y es el fallback intacto si el LLM falla.
  const rich = richAnswer(question);
  let answer = rich.answer;
  let engine: "deterministic" | "deepseek" = "deterministic";

  if (question) {
    const llmText = await deepseekAnswer(question, sanitizeHistory(body?.history));
    if (llmText) {
      answer = llmText;
      engine = "deepseek";
      rich.sources = [...rich.sources, "Respuesta redactada por DeepSeek sobre el resumen estadístico real"];
    }
  }

  return Response.json({ ...rich, answer, engine, ms: Math.round(performance.now() - t0) });
}
