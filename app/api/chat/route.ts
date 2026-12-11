import { answer } from "@/lib/chat";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { question?: unknown } | null;
  const question = typeof body?.question === "string" ? body.question.slice(0, 500) : "";
  return Response.json({ answer: answer(question) });
}
