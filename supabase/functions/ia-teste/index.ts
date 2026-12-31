// Teste temporário: o gpt-6-luna aceita os formatos que o sistema usa? Só chama a OpenAI, não lê nem grava dados.
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
Deno.serve(async (req) => {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!data?.valor || req.headers.get("x-lucro-token") !== data.valor) return new Response("não", { status: 401 });
  const base = { model: "gpt-6-luna", reasoning_effort: "none", temperature: 0, max_completion_tokens: 100 };
  const casos: Record<string, any> = {
    esquema: { ...base, response_format: { type: "json_schema", json_schema: { name: "r", strict: true, schema: { type: "object", additionalProperties: false, required: ["ok"], properties: { ok: { type: "boolean" } } } } }, messages: [{ role: "user", content: "Responda ok=true" }] },
    ferramenta: { ...base, tools: [{ type: "function", function: { name: "contar", description: "conta pedidos", parameters: { type: "object", properties: {} } } }], messages: [{ role: "user", content: "Conte os pedidos usando a ferramenta." }] },
    imagem: { ...base, messages: [{ role: "user", content: [{ type: "text", text: "Que cor é esta imagem? Uma palavra." }, { type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==" } }] }] },
  };
  const saida: Record<string, unknown> = {};
  for (const [nome, corpo] of Object.entries(casos)) {
    const r = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("OPENAI_API_KEY")}` }, body: JSON.stringify(corpo) });
    const j: any = await r.json().catch(() => ({}));
    saida[nome] = r.ok ? { conteudo: j.choices?.[0]?.message?.content, ferramenta: j.choices?.[0]?.message?.tool_calls?.[0]?.function?.name, uso: j.usage?.total_tokens } : { status: r.status, erro: String(j.error?.message ?? "").slice(0, 200) };
  }
  return new Response(JSON.stringify(saida), { headers: { "Content-Type": "application/json" } });
});
