import { failure, setArchived } from "@/lib/crm-office-api";
import { NextRequest, NextResponse } from "next/server";
import { travelTypes } from "@/lib/crm-office-api";
import { isAuthorizedStudioUser, supabaseAdminConfig } from "@/lib/crm-api";

import { normalizeTripServices } from "@/lib/crm-trip-services";

export const runtime = "nodejs";
const tripStatuses = ["planning", "confirmed", "travelling", "completed", "cancelled"] as const;
const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!await isAuthorizedStudioUser(request)) return NextResponse.json({ error: "Acesso não autorizado." }, { status: 401 });
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Viagem inválida." }, { status: 400 });
  const config = supabaseAdminConfig();
  if (!config) return NextResponse.json({ error: "A ligação segura à base de dados não está configurada." }, { status: 503 });

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Pedido inválido." }, { status: 400 }); }
  if (typeof body.archived === "boolean") {
    try { return await setArchived(config, "crm_trips", id, body.archived); }
    catch (cause) { return failure(cause); }
  }
  if (body.action === "booking_reference" || body.action === "rename") {
    const rename = body.action === "rename";
    const field = rename ? "destination" : "reference";
    const limit = rename ? 240 : 80;
    const raw = body[field];
    const value = typeof raw === "string" ? raw.trim() : "";
    const previous = body["previous_" + field];
    if (!value || value.length > limit || !(previous === null || typeof previous === "string" && previous.length <= limit)) {
      return NextResponse.json({ error: rename ? "Indica um nome com até 240 caracteres." : "Indica uma referência de reserva com até 80 caracteres." }, { status: 400 });
    }
    const query = new URLSearchParams({ id: "eq." + id, select: "id," + field,
      [field]: previous === null ? "is.null" : "eq." + previous });
    try {
      const response = await fetch(config.url + "/rest/v1/crm_trips?" + query, {
        method: "PATCH", headers: { ...config.headers, Prefer: "return=representation" }, cache: "no-store",
        body: JSON.stringify({ [field]: value, updated_at: new Date().toISOString() }),
      });
      if (!response.ok) return NextResponse.json({ error: rename ? "Não foi possível guardar o nome." : "Não foi possível guardar a referência." }, { status: 502 });
      const [trip] = await response.json();
      if (!trip) return NextResponse.json({ error: rename ? "O nome mudou. Revê a ficha antes de voltar a guardar." : "A referência mudou. Atualiza a ficha para rever o valor." }, { status: 409 });
      return NextResponse.json({ trip }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (cause) { return failure(cause); }
  }
  if (body.action === "move") {
    const status = tripStatuses.find(value => value === body.status);
    const previous = tripStatuses.find(value => value === body.previous_status);
    if (!status || !previous) return NextResponse.json({ error: "Estado da viagem inválido." }, { status: 400 });
    const query = new URLSearchParams({ id: "eq." + id, status: "eq." + previous, archived_at: "is.null", select: "id,status" });
    try {
      const response = await fetch(config.url + "/rest/v1/crm_trips?" + query, {
        method: "PATCH", headers: { ...config.headers, Prefer: "return=representation" }, cache: "no-store",
        body: JSON.stringify({ status, updated_at: new Date().toISOString() }),
      });
      if (!response.ok) return NextResponse.json({ error: "Não foi possível mudar o estado da viagem." }, { status: 502 });
      const [trip] = await response.json();
      if (!trip) return NextResponse.json({ error: "A viagem foi alterada. Revê o quadro antes de tentar novamente." }, { status: 409 });
      return NextResponse.json({ trip }, { headers: { "Cache-Control": "private, no-store" } });
    } catch {
      return NextResponse.json({ error: "Não foi possível ligar à base de dados." }, { status: 502 });
    }
  }
  if (body.action === "import_services") {
    const services = normalizeTripServices(body.services);
    if (!services?.length) return NextResponse.json({ error: "Revê e seleciona os serviços a importar." }, { status: 400 });
    try {
      const response = await fetch(`${config.url}/rest/v1/rpc/crm_import_trip_services`, {
        method: "POST", headers: config.headers, cache: "no-store", body: JSON.stringify({ p_trip_id: id, p_services: services }),
      });
      const result = await response.json();
      if (response.ok) return NextResponse.json({ imported: result }, { headers: { "Cache-Control": "private, no-store" } });
      if (result?.message?.includes("invalid_flight_schedule")) return NextResponse.json({ error: "Revê as datas, horas e fusos dos voos." }, { status: 400 });
      if (result?.message?.includes("trip_not_found")) return NextResponse.json({ error: "A viagem já não existe." }, { status: 404 });
    } catch { /* Return the same message when the database cannot be reached. */ }
    return NextResponse.json({ error: "Não foi possível importar os serviços." }, { status: 502 });
  }
  const reference = typeof body.reference === "string" ? body.reference.trim() : "";
  const extraReferences = typeof body.extra_references === "string" ? body.extra_references.trim() : "";
  const travelType = typeof body.travel_type === "string" ? body.travel_type : "general";
  const { status, destination, departure_date, return_date } = body;
  const clientIds = body.client_ids;
  const validDate = (value: unknown) => {
    if (value === null) return true;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  const operator = typeof body.operator === "string" ? body.operator.trim() : "";
  const adults = body.adults === "" || body.adults === null || body.adults === undefined ? null : Number(body.adults);
  const childrenCount = body.children_count === "" || body.children_count === null || body.children_count === undefined ? null : Number(body.children_count);
  const totalAmount = body.total_amount === "" || body.total_amount === null || body.total_amount === undefined ? null : Number(body.total_amount);
  const currency = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "EUR";
  const tripNotes = typeof body.trip_notes === "string" ? body.trip_notes.trim() : "";
  const validClientIds = Array.isArray(clientIds) && clientIds.length > 0 && clientIds.length <= 30 && clientIds.every((clientId) => typeof clientId === "string" && isUuid(clientId));
  if (!travelTypes.includes(travelType as (typeof travelTypes)[number]) || !validClientIds || typeof status !== "string" || !tripStatuses.includes(status as (typeof tripStatuses)[number]) ||
      !(destination === null || typeof destination === "string" && destination.length <= 240) ||
      !validDate(departure_date) ||
      !validDate(return_date) ||
      typeof departure_date === "string" && typeof return_date === "string" && return_date < departure_date ||
      operator.length > 160 || reference.length > 80 || extraReferences.length > 1000 || adults !== null && (!Number.isInteger(adults) || adults < 1 || adults > 20) ||
      childrenCount !== null && (!Number.isInteger(childrenCount) || childrenCount < 0 || childrenCount > 30) ||
      totalAmount !== null && (!Number.isFinite(totalAmount) || totalAmount < 0 || totalAmount > 9999999999.99) ||
      !/^[A-Z]{3}$/.test(currency) || tripNotes.length > 4000) {
    return NextResponse.json({ error: "Revê o estado, o destino, as datas e os dados de viagem." }, { status: 400 });
  }

  try {
    const response = await fetch(`${config.url}/rest/v1/rpc/crm_update_trip`, {
      method: "POST", headers: config.headers,
      body: JSON.stringify({
        p_trip_id: id, p_client_ids: [...new Set(clientIds as string[])],
        p_fields: { travel_type: travelType, status, destination, departure_date, return_date, operator, adults,
          children_count: childrenCount, total_amount: totalAmount, currency, trip_notes: tripNotes,
          ...(body.reference !== undefined && { reference }), ...(body.extra_references !== undefined && { extra_references: extraReferences }) },
      }), cache: "no-store",
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => null) as { message?: string; code?: string } | null;
      if (failure?.code === "23505") return NextResponse.json({ error: "Já existe uma viagem com este localizador." }, { status: 409 });
      if (failure?.message?.includes("discount_exceeds_total")) return NextResponse.json({error:"Os descontos a deduzir excedem o total da reserva."},{status:409});
      if (failure?.message?.includes("payment_plan_exceeds_total")) return NextResponse.json({error:"Ajusta as prestações antes de reduzir o valor total."},{status:409});
      if (failure?.message?.includes("finance_currency_locked")) return NextResponse.json({error:"A moeda está associada a pagamentos, prestações ou comissão já registados."},{status:409});
      if (failure?.message?.includes("payment_total_required")) return NextResponse.json({error:"Mantém o valor total enquanto a viagem tiver pagamentos registados."},{status:409});
      if (failure?.message?.includes("trip_not_found")) return NextResponse.json({ error: "A viagem já não existe." }, { status: 404 });
      if (failure?.message?.includes("client_not_found")) return NextResponse.json({ error: "Um dos clientes selecionados já não existe. Nenhuma alteração foi guardada." }, { status: 409 });
      return NextResponse.json({ error: "Não foi possível guardar a viagem. Nenhuma alteração foi guardada." }, { status: 502 });
    }
    return NextResponse.json({ trip: await response.json() }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível ligar à base de dados." }, { status: 502 });
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!await isAuthorizedStudioUser(request)) return NextResponse.json({ error: "Acesso não autorizado." }, { status: 401 });
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Viagem inválida." }, { status: 400 });
  const config = supabaseAdminConfig();
  if (!config) return NextResponse.json({ error: "A ligação segura à base de dados não está configurada." }, { status: 503 });

  try {
    if(request.nextUrl.searchParams.get("force")==="1"){
      const raw=await request.text();
      if(raw.length>1024)return NextResponse.json({error:"Confirmação inválida."},{status:400});
      let body:unknown;
      try{body=JSON.parse(raw);}catch{return NextResponse.json({error:"Confirmação inválida."},{status:400});}
      const confirmation=body&&typeof body==="object"&&"confirmation" in body?body.confirmation:null;
      if(typeof confirmation!=="string"||!confirmation||confirmation.length>80)return NextResponse.json({error:"Confirmação inválida."},{status:400});
      const result=await fetch(config.url+"/rest/v1/rpc/crm_confirmed_delete_trip",{method:"POST",headers:config.headers,cache:"no-store",body:JSON.stringify({p_trip_id:id,p_confirmation:confirmation})});
      if(!result.ok){
        const e=await result.json().catch(()=>({})) as {code?:string;message?:string};
        if(e.message?.includes("invalid_delete_confirmation"))return NextResponse.json({error:"O localizador não coincide. Nenhuma alteração foi guardada."},{status:409});
        if(e.message?.includes("trip_not_found"))return NextResponse.json({error:"A viagem já não existe."},{status:404});
        if(e.code==="PGRST202"||e.code==="42883")return NextResponse.json({error:"A eliminação protegida ainda não está ativada na base de dados. Nenhum registo foi apagado."},{status:503});
        return NextResponse.json({error:"Não foi possível concluir a eliminação protegida. A transação foi anulada."},{status:409});
      }
      if(await result.json()!==true)return NextResponse.json({error:"Não foi possível confirmar a eliminação. Atualiza a lista."},{status:502});
      return NextResponse.json({ok:true},{headers:{"Cache-Control":"private, no-store"}});
    }
    const response = await fetch(`${config.url}/rest/v1/crm_trips?id=eq.${encodeURIComponent(id)}&select=id`, {
      method: "DELETE",
      headers: { ...config.headers, Prefer: "return=representation" },
      cache: "no-store",
    });
    if (!response.ok) {
      const error = await response.json().catch(() => null) as { message?: string } | null;
      if (error?.message?.includes("trip_has_finance")||error?.message?.includes("crm_trip_discounts_trip_id_fkey")||error?.message?.includes("crm_commission_reviews_trip_id_fkey")) {
        return NextResponse.json({ code:"trip_has_finance",error: "Esta viagem tem dados financeiros. Podes arquivar ou confirmar a eliminação definitiva." }, { status: 409 });
      }
      console.error("CRM trip delete failed", response.status);
      return NextResponse.json({ error: "Não foi possível apagar a viagem." }, { status: 502 });
    }
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length === 0) return NextResponse.json({ error: "A viagem já não existe." }, { status: 404 });
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível ligar à base de dados." }, { status: 502 });
  }
}

