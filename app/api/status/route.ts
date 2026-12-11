import { summary } from "@/lib/analytics";

/** Firma del dataset servido. El cliente la consulta periódicamente para detectar actualizaciones reales. */
export async function GET(req: Request) {
  new URL(req.url); // lectura de la request: evita prerender estático
  const s = summary();
  return Response.json(
    { points: s.points, to: s.to, incidents: s.incidents, downMinutes: s.downMinutes },
    { headers: { "Cache-Control": "no-store" } },
  );
}
