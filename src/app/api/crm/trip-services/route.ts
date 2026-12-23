import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedStudioUser, supabaseAdminConfig } from "@/lib/crm-api";

import { normalizeTripService } from "@/lib/crm-trip-services";
import { lisbonDay } from "@/lib/crm-calendar";

export const runtime = "nodejs";
const isUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

async function readPayload(request: NextRequest) {
  try { return await request.json() as Record<string, unknown>; } catch { return null; }
}

async function invalidSchedule(response: Response) {
  const failure = await response.json().catch(() => null) as { message?: string } | null;
  if (failure?.message?.includes("invalid_flight_schedule")) {
    return NextResponse.json({ error: "Confirma as horas locais, os fusos e a ordem da partida, chegada e abertura do check-in." }, { status: 400 });
  }
  return null;
}

export async function POST(request: NextRequest) {
  if (!await isAuthorizedStudioUser(request)) return NextResponse.json({ error: "Acesso não autorizado." }, { status: 401 });
  const config = supabaseAdminConfig();
  if (!config) return NextResponse.json({ error: "A ligação segura à base de dados não está configurada." }, { status: 503 });
  const body = await readPayload(request);
  const service = normalizeTripService(body);
  if (!body || !isUuid(body.trip_id) || !service) return NextResponse.json({ error: "Revê os dados do serviço e as datas." }, { status: 400 });
  try {
    const response = await fetch(`${config.url}/rest/v1/crm_trip_services?select=*`, { method: "POST", headers: { ...config.headers, Prefer: "return=representation" }, body: JSON.stringify({ trip_id: body.trip_id, ...service }), cache: "no-store" });
    if (!response.ok) return await invalidSchedule(response) ?? NextResponse.json({ error: "Não foi possível guardar o serviço." }, { status: 502 });
    const rows = await response.json();
    return NextResponse.json({ service: rows[0] }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch { return NextResponse.json({ error: "Não foi possível ligar à base de dados." }, { status: 502 }); }
}

// Confirm only the selected hotel, preserving every other service and booking field.
async function confirmHotel(config: NonNullable<ReturnType<typeof supabaseAdminConfig>>, body: Record<string, unknown>) {
  const headers = { "Cache-Control": "private, no-store" };
  if (!isUuid(body.id) || !isUuid(body.trip_id)) return NextResponse.json({ error: "Hotel inválido." }, { status: 400, headers });
  const query = new URLSearchParams({ id: "eq." + body.id, trip_id: "eq." + body.trip_id,
    service_type: "eq.accommodation", select: "*,crm_trips!inner(status,archived_at)" });
  type Hotel = { id: string; updated_at: string; booking: Record<string, unknown>; crm_trips: { status: string; archived_at: string | null } };
  try {
    const source = await fetch(config.url + "/rest/v1/crm_trip_services?" + query, { headers: config.headers, cache: "no-store" });
    if (!source.ok) throw new Error();
    const [hotel] = await source.json() as Hotel[];
    if (!hotel) return NextResponse.json({ error: "O hotel já não existe nesta viagem." }, { status: 404, headers });
    const { crm_trips: trip, ...service } = hotel;
    if (trip.archived_at || ["completed", "cancelled"].includes(trip.status) || service.booking.status === "cancelled") {
      return NextResponse.json({ error: "Esta reserva já não está ativa." }, { status: 409, headers });
    }
    if (service.booking.status === "confirmed") return NextResponse.json({ service }, { headers });
    const now = new Date().toISOString();
    query.set("select", "*");
    query.set("updated_at", "eq." + service.updated_at);
    const response = await fetch(config.url + "/rest/v1/crm_trip_services?" + query, {
      method: "PATCH", headers: { ...config.headers, Prefer: "return=representation" }, cache: "no-store",
      body: JSON.stringify({ booking: { ...service.booking, status: "confirmed", confirmed_on: lisbonDay(now) }, updated_at: now }),
    });
    if (!response.ok) throw new Error();
    const [saved] = await response.json();
    if (!saved) return NextResponse.json({ error: "O hotel foi alterado. Atualiza a ficha e tenta novamente." }, { status: 409, headers });
    return NextResponse.json({ service: saved }, { headers });
  } catch { return NextResponse.json({ error: "Não foi possível registar a confirmação do hotel." }, { status: 502, headers }); }
}

export async function PATCH(request: NextRequest) {
  if (!await isAuthorizedStudioUser(request)) return NextResponse.json({ error: "Acesso não autorizado." }, { status: 401 });
  const config = supabaseAdminConfig();
  if (!config) return NextResponse.json({ error: "A ligação segura à base de dados não está configurada." }, { status: 503 });
  const body = await readPayload(request);
  if (body?.action === "confirm-hotel") return confirmHotel(config, body);
  const service = normalizeTripService(body);
  if (!body || !isUuid(body.id) || !service) return NextResponse.json({ error: "Revê os dados do serviço e as datas." }, { status: 400 });
  try {
    const response = await fetch(`${config.url}/rest/v1/crm_trip_services?id=eq.${encodeURIComponent(body.id as string)}&select=*`, { method: "PATCH", headers: { ...config.headers, Prefer: "return=representation" }, body: JSON.stringify({ ...service, updated_at: new Date().toISOString() }), cache: "no-store" });
    if (!response.ok) return await invalidSchedule(response) ?? NextResponse.json({ error: "Não foi possível atualizar o serviço." }, { status: 502 });
    const rows = await response.json();
    if (!rows[0]) return NextResponse.json({ error: "O serviço já não existe." }, { status: 404 });
    return NextResponse.json({ service: rows[0] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return NextResponse.json({ error: "Não foi possível ligar à base de dados." }, { status: 502 }); }
}

export async function DELETE(request: NextRequest) {
  if (!await isAuthorizedStudioUser(request)) return NextResponse.json({ error: "Acesso não autorizado." }, { status: 401 });
  const config = supabaseAdminConfig();
  if (!config) return NextResponse.json({ error: "A ligação segura à base de dados não está configurada." }, { status: 503 });
  const body = await readPayload(request);
  if (!body || !isUuid(body.id)) return NextResponse.json({ error: "Serviço inválido." }, { status: 400 });
  try {
    const response = await fetch(`${config.url}/rest/v1/crm_trip_services?id=eq.${encodeURIComponent(body.id)}`, { method: "DELETE", headers: config.headers, cache: "no-store" });
    if (!response.ok) return NextResponse.json({ error: "Não foi possível remover o serviço." }, { status: 502 });
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return NextResponse.json({ error: "Não foi possível ligar à base de dados." }, { status: 502 }); }
}
