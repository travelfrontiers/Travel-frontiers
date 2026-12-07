import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { crmConfig, CrmError, failure, payload, privateJson, rows, uuid } from "@/lib/crm-office-api";
import { savePrivateSource } from "@/lib/itinerary-source";
import { crmItineraryFacts, type ItineraryService } from "@/lib/crm-itinerary-facts";

import { deliveryTaskId } from "@/lib/crm-reservation-flow";

export async function GET(request: NextRequest) {
  try {
    const config = await crmConfig(request);
    const params = new URL(request.url).searchParams;
    if (params.get("archive_trips")==="1") {
      const query = new URLSearchParams({select:"id,destination,reference,departure_date",archived_at:"is.null",
        status:"neq.cancelled",order:"departure_date.desc.nullslast,id",limit:"250"});
      const result = await fetch(config.url+"/rest/v1/crm_trips?"+query,{headers:config.headers,cache:"no-store"});
      if (!result.ok) throw new CrmError("Não foi possível consultar as viagens.",502);
      const trips = await result.json() as {id:string;destination:string|null;reference:string|null;departure_date:string|null}[];
      return privateJson({trips:trips.map(trip=>({id:trip.id,title:[trip.destination || "Viagem",trip.reference,trip.departure_date].filter(Boolean).join(" · ")}))});
    }
    const tripId = params.get("trip_id");
    if (params.get("view") === "cancellation") {
      if (!uuid(tripId)) throw new CrmError("Viagem inválida.");
      const query = new URLSearchParams({ select: "cancellation_terms", trip_id: "eq." + tripId, limit: "1" });
      const result = await fetch(config.url + "/rest/v1/crm_trip_precontract?" + query, { headers: config.headers, cache: "no-store" });
      if (!result.ok) throw new CrmError("Não foi possível carregar as condições de cancelamento.", 502);
      const [saved] = await result.json() as { cancellation_terms: string | null }[];
      return privateJson({ cancellationTerms: saved?.cancellation_terms ?? "" });
    }
    if (tripId !== null) {
      if (!uuid(tripId)) throw new CrmError("Viagem inválida.");
      const [trip] = await rows<{destination:string|null;reference:string|null;customer_received:number;status:string;archived_at:string|null}>(
        config,"crm_commission_overview",new URLSearchParams({select:"destination,reference,customer_received,status,archived_at",trip_id:"eq."+tripId}));
      if (!trip) throw new CrmError("Viagem não encontrada.",404);
      const title = [trip.destination || "Roteiro da viagem", trip.reference].filter(Boolean).join(" · ").slice(0,150);
      return privateJson({trip:{title,canPrepare:!trip.archived_at && trip.status!=="cancelled" && trip.customer_received>0}});
    }
    const messages = await rows<{trip_id:string;template_key:string;state:string;occurred_at:string;recipient:string;proposal_version:number|null}>(config,"crm_emails",
      new URLSearchParams({select:"trip_id,template_key,state,occurred_at,recipient,proposal_version",trip_id:"not.is.null",direction:"eq.out",
        template_key:"in.(quote,precontract,booking)",state:"in.(sent,uncertain,sending)",order:"occurred_at.desc,id.desc"}));
    return privateJson({messages});
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  try {
    const config = await crmConfig(request);
    const {trip_id:id,action,cancellation_terms:rawTerms} = await payload(request);
    if (action === "save-cancellation") {
      if (!uuid(id) || typeof rawTerms !== "string" || rawTerms.length > 6000 || rawTerms.includes("\0")) {
        throw new CrmError("Indica um texto de cancelamento com até 6 000 caracteres.");
      }
      const [active] = await rows<{ id: string }>(config, "crm_trips", new URLSearchParams({
        select: "id", id: "eq." + id, archived_at: "is.null", status: "neq.cancelled",
      }));
      if (!active) throw new CrmError("A viagem já não está disponível para edição.", 409);
      const cancellationTerms = rawTerms.replace(/\r\n?/g, "\n").trim();
      const result = await fetch(config.url + "/rest/v1/crm_trip_precontract?on_conflict=trip_id", {
        method: "POST", cache: "no-store", headers: { ...config.headers, Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ trip_id: id, cancellation_terms: cancellationTerms || null, updated_at: new Date().toISOString() }),
      });
      if (!result.ok) throw new CrmError("Não foi possível guardar as condições de cancelamento.", 502);
      return privateJson({ cancellationTerms });
    }
    if (!uuid(id) || !["prepare","delivered","itinerary-facts"].includes(String(action))) throw new CrmError("Ação inválida.");
    const [trip] = await rows<{destination:string;departure_date:string;return_date:string;customer_received:number;status:string;archived_at:string|null}>(
      config,"crm_commission_overview",new URLSearchParams({select:"destination,departure_date,return_date,customer_received,status,archived_at",trip_id:"eq."+id}));
    if (!trip || trip.archived_at || trip.status==="cancelled" || !(trip.customer_received>0)) throw new CrmError("É necessário um primeiro pagamento do cliente numa viagem ativa.",409);
    if (action==="delivered") {
      const response=await fetch(config.url+"/rest/v1/crm_trip_tasks?on_conflict=id",{method:"POST",headers:{...config.headers,Prefer:"resolution=merge-duplicates,return=minimal"},
        body:JSON.stringify({id:deliveryTaskId(id),trip_id:id,title:"Roteiro entregue ao cliente",completed:true,sort_order:100}),cache:"no-store"});
      if(!response.ok) throw new CrmError("Não foi possível registar a entrega.",502);
      return privateJson({ok:true});
    }
    const services=await rows<ItineraryService>(config,"crm_trip_services",
      new URLSearchParams({trip_id:"eq."+id,select:"title,service_type,provider,starts_on,ends_on,booking",order:"starts_on.asc.nullslast,sort_order,id"}));
    if (action==="itinerary-facts") return privateJson({facts:crmItineraryFacts(trip,services)});
    const source=JSON.stringify({destino:trip.destination,partida:trip.departure_date,regresso:trip.return_date,
      servicos:services.filter(s=>s.booking?.status!=="cancelled").map(s=>{
        const b=s.booking??{};
        return {tipo:s.service_type,nome:s.title,fornecedor:s.provider,inicio:s.starts_on,fim:s.ends_on,estado:b.status??"pending",
          cidade:b.city,origem:b.origin,destino:b.destination_airport??b.destination,voo:b.flight_number,partida:b.departure_time,
          chegada:b.arrival_time,fuso_partida:b.departure_zone,fuso_chegada:b.arrival_zone,regime:b.board};
      })},null,2);
    const key=createHash("sha256").update(id).update(source).digest("hex")+".txt";
    await savePrivateSource(key,Buffer.from(source));
    return privateJson({key});
  } catch(error){return failure(error);}
}
