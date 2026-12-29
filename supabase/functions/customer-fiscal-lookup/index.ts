// Retired provider endpoint: no credentials, external requests or mutations.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};
Deno.serve((request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "POST") return new Response(JSON.stringify({ error: "Método no permitido." }), { status: 405, headers: corsHeaders });
  return new Response(JSON.stringify({ ok: false, code: "NOT_CONFIGURED", error: "Validación oficial de CUIT no configurada: se retiró AFIPSDK y falta habilitar el padrón directo de ARCA." }), { status: 503, headers: corsHeaders });
});
