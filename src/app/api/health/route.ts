// Liveness check for Render. Says nothing about data and needs no auth.
export function GET() {
  return Response.json({ ok: true });
}
