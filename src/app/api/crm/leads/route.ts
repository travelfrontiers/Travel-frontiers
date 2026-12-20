import { crmConfig, CrmError, failure, payload, privateJson, rows } from "@/lib/crm-office-api";
import { manualLeadFields } from "@/lib/crm-manual-lead-api";
import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedStudioUser, supabaseAdminConfig } from "@/lib/crm-api";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const config = await crmConfig(request);
    const fields = manualLeadFields(await payload(request));
    const response = await fetch(config.url + "/rest/v1/crm_leads?select=*", {
      method: "POST", headers: { ...config.headers, Prefer: "return=representation" },
      body: JSON.stringify({ ...fields, status: "new" }), cache: "no-store",
    });
    if (response.status === 409) throw new CrmError("O cliente selecionado já não está disponível.", 409);
    if (!response.ok) throw new CrmError("Não foi possível guardar o pedido.", 502);
    const [lead] = await response.json();
    return privateJson({ lead }, 201);
  } catch (error) { return failure(error); }
}

export async function GET(request: NextRequest) {
  if (!await isAuthorizedStudioUser(request)) {
    return NextResponse.json({ error: "Acesso não autorizado." }, { status: 401 });
  }
  const config = supabaseAdminConfig();
  if (!config) return NextResponse.json({ error: "A ligação segura à base de dados não está configurada." }, { status: 503 });

  try {
    const related = "crm_proposals!crm_proposals_lead_id_fkey(id,title,status,current_version,trip_id,updated_at)";
    const query = new URLSearchParams({ select: "*", order: "created_at.desc,id" });
    const withProposals = new URLSearchParams(query);
    withProposals.set("select", "*,recent_proposals:" + related + ",active_proposals:" + related + ",email_links:crm_emails!crm_emails_lead_id_fkey(id)");
    withProposals.set("email_links.limit","1");
    withProposals.set("recent_proposals.order", "updated_at.desc,id");
    withProposals.set("recent_proposals.limit", "8");
    withProposals.set("active_proposals.status", "in.(draft,sent,accepted)");
    withProposals.set("active_proposals.order", "updated_at.desc,id");
    withProposals.set("active_proposals.limit", "1");
    const records = await rows<Record<string, unknown>>(config, "crm_leads", withProposals).catch(() => {
      console.warn("CRM request proposal links unavailable");
      return rows<Record<string, unknown>>(config, "crm_leads", query);
    });
    const leads = records.map((lead) => ({
      ...lead,
      // Keep older saved requests visible after simplifying the commercial pipeline.
      status: lead.status === "qualifying" ? "new" : lead.status === "research" ? "quote_preparing" : lead.status,
    }));
    return NextResponse.json({ leads }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível ligar à base de dados." }, { status: 502 });
  }
}
