import { supabaseAdminConfig } from "@/lib/crm-api";
import { fetchPrecontractFile, readPrecontractTemplate } from "@/lib/crm-precontract-email";
import { precontractDocument } from "@/lib/crm-precontract-documents";
import { readBounded } from "@/lib/studio-request";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow" };
export async function GET(_request: Request, { params }: { params: Promise<{ document: string }> }) {
  const { document } = await params;
  if (!/^[a-z-]{2,30}$/.test(document)) return new Response("Documento não encontrado.", { status: 404, headers });
  const config = supabaseAdminConfig();
  const unavailable = () => new Response("Documento temporariamente indisponível.", { status: 503, headers });
  if (!config) return unavailable();
  try {
    const template = await readPrecontractTemplate(config);
    if (!template) return unavailable();
    const item = precontractDocument(document, template.attachments);
    if (!item) return new Response("Documento não encontrado.", { status: 404, headers });
    const file = await fetchPrecontractFile(config, item.filename);
    if (!file.ok) return unavailable();
    const bytes = await readBounded(file.body, 4_000_000);
    if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") return unavailable();
    return new Response(new Uint8Array(bytes), { headers: {
      ...headers, "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="' + item.filename + '"',
    }});
  } catch { return unavailable(); }
}
