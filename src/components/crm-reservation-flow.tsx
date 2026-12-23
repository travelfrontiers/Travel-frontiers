"use client";

import { useState } from "react";
import { itineraryWorkspaceUrl } from "@/lib/itinerary-workspace";
import { CrmCancellationTerms } from "./crm-cancellation-terms";
import CrmEmailPanel from "./crm-email-panel";
import { officeSecondary, type AuthorizedFetch } from "@/lib/crm-office-types";

export type FlowEmail = { trip_id:string; template_key:string; state:string; recipient:string; occurred_at:string; proposal_version:number|null };

export function emailStatus(message?: FlowEmail) {
  if (!message) return "Por enviar";
  const state = message.state === "sent" ? "Enviado" : "A confirmar no correio";
  return [state, new Date(message.occurred_at).toLocaleDateString("pt-PT"), message.recipient,
    message.proposal_version && "v" + message.proposal_version].filter(Boolean).join(" · ");
}

export function ReservationFlow({id,paid,balance,delivered,messages,authorizedFetch,onUpdated,onPayment,onBilling,onProposals}:{
  id:string;paid:boolean|null;balance:string|null;delivered:boolean;messages:FlowEmail[]|null;authorizedFetch:AuthorizedFetch;
  onUpdated:()=>Promise<void>;onPayment:()=>void;onBilling:()=>void;onProposals:()=>void;
}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function act() {
    setBusy(true); setError("");
    try {
      const response=await authorizedFetch("/api/crm/reservation-flow",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"delivered",trip_id:id})});
      const result=await response.json();
      if(!response.ok) throw new Error(result.error);
      await onUpdated();
    } catch(e){setError(e instanceof Error?e.message:"Não foi possível concluir a ação.");}
    finally{setBusy(false);}
  }
  const pre=messages?.find(m=>m.template_key==="precontract");
  const post=messages?.find(m=>m.template_key==="booking");
  const quote=messages?.find(m=>m.template_key==="quote");
  return <section tabIndex={-1} id={"reservation-flow-" + id} className="mb-4 space-y-3 rounded-xl border border-slate-200 p-4">
    <h3 className="font-semibold">Acompanhar a reserva</h3>
    <button type="button" className={officeSecondary} onClick={onProposals}>{quote?"Acompanhar proposta":"Abrir propostas da viagem"}</button>
    {quote && <p className="text-sm">Orçamento · {emailStatus(quote)}</p>}
    <CrmCancellationTerms key={id} id={id} authorizedFetch={authorizedFetch} />
    <p className="text-sm font-semibold">Pré-contratual · {messages ? emailStatus(pre) : "Estado indisponível"}</p>
    <details id={"trip-precontract-"+id} open={pre?undefined:true}><summary className="cursor-pointer text-sm">{pre?"Consultar ou preparar novo pré-contratual":"Preparar pré-contratual"}</summary>
      <CrmEmailPanel scope="trip" id={id} authorizedFetch={authorizedFetch} shortcut="precontract" onSent={onUpdated} /></details>
    {paid ? <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Primeiro pagamento registado</p>
        <button type="button" className={officeSecondary} onClick={onBilling}>Ir para faturação</button>
      </div>
      <p className="text-sm">Pós-contratual · {messages ? emailStatus(post) : "Estado indisponível"}</p>
      <details id={"trip-booking-"+id} open={post?undefined:true}><summary className="cursor-pointer text-sm">{post?"Consultar ou preparar novo pós-contratual":"Preparar pós-contratual"}</summary>
        <CrmEmailPanel scope="trip" id={id} authorizedFetch={authorizedFetch} shortcut="booking" onSent={onUpdated} /></details>
      <p id={"trip-itinerary-"+id} tabIndex={-1} className="text-sm">Roteiro · {delivered?"Entregue ao cliente":"Por entregar"}</p>
      <CrmEmailPanel key={"travel-summary-"+id} scope="trip" id={id} authorizedFetch={authorizedFetch} shortcut="travel_summary" onSent={onUpdated} />
      <div className="flex flex-wrap gap-2">
        <a className={officeSecondary + " inline-flex items-center"} href={itineraryWorkspaceUrl({type:"trip",id})}>Abrir roteiro</a>
        {!delivered && <button type="button" className={officeSecondary} disabled={busy} onClick={()=>void act()}>Marcar roteiro como entregue</button>}
      </div>
    </> : <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm">{paid === null ? "Estado do pagamento por confirmar." : "A aguardar o primeiro pagamento."}{balance ? " Saldo em falta: " + balance + "." : ""}</p>
      <button type="button" className={officeSecondary} onClick={onPayment}>{paid === null ? "Ver pagamentos" : "Registar pagamento"}</button>
    </div>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
