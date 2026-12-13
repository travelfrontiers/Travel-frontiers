import {useState,type FormEvent} from "react";
import {officeInput,officeSecondary,type AuthorizedFetch} from "@/lib/crm-office-types";
import {formatMoney} from "@/lib/crm-finance";
import type {TripTab} from "./crm-trip-tabs";

type Props={
  id:string;currency:string;travelers:{id:string;full_name:string}[];
  services:{id:string;title:string;starts_on:string|null}[];
  open:(tab:TripTab)=>void;authorizedFetch:AuthorizedFetch;
};

export function CancellationReview({id,currency,travelers,services,open,authorizedFetch}:Props){
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(busy)return;
    const data=new FormData(e.currentTarget);
    const people=travelers.filter(t=>data.getAll("people").includes(t.id));
    const affected=services.filter(s=>data.getAll("services").includes(s.id));
    if(!people.length&&!affected.length){setNotice("Seleciona os viajantes ou serviços afetados.");return;}
    const amount=(key:string)=>data.get(key)?formatMoney(Number(data.get(key)),currency):"por confirmar";
    const note=[
      "Revisão de cancelamento parcial",
      "Viajantes · "+(people.map(t=>t.full_name).join(", ")||"a confirmar"),
      "Serviços · "+(affected.map(s=>[s.starts_on,s.title].filter(Boolean).join(" ")).join(", ")||"a confirmar"),
      "Penalização · "+amount("fee"),"Reembolso previsto · "+amount("refund"),String(data.get("notes")||"")
    ].join("\n");
    if(note.length>2000){setNotice("Reduz a nota ou divide a revisão por serviço.");return;}
    setBusy(true);setNotice("");
    try{
      const response=await authorizedFetch("/api/crm/activity",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({entity_type:"trip",entity_id:id,note})});
      if(!response.ok)throw Error();
      setNotice("Nota guardada no histórico. Confirma os ajustes com o fornecedor e regista os movimentos em separado.");
    }catch{setNotice("Não foi possível confirmar o registo. Verifica o histórico antes de repetir.");}
    finally{setBusy(false);}
  }
  return <details className="mb-4 rounded-xl border p-3 text-sm">
    <summary className="cursor-pointer font-semibold">Rever cancelamento parcial</summary>
    <p className="my-2">Guarda apenas uma nota interna. A reserva, os viajantes, os serviços e os valores mantêm-se até confirmares cada alteração.</p>
    <form className="space-y-3" onSubmit={save}>
      <div className="grid gap-3 sm:grid-cols-2">
        <fieldset><legend className="font-semibold">Viajantes afetados</legend>{travelers.map(t=><label key={t.id} className="block py-2"><input type="checkbox" name="people" value={t.id}/> {t.full_name}</label>)}</fieldset>
        <fieldset><legend className="font-semibold">Serviços afetados</legend>{services.map(s=><label key={s.id} className="block py-2"><input type="checkbox" name="services" value={s.id}/> {s.starts_on} {s.title}</label>)}</fieldset>
        <label>Penalização ({currency})<input type="number" step=".01" min="0" max="9999999999" className={officeInput} name="fee"/></label>
        <label>Reembolso previsto ({currency})<input type="number" step=".01" min="0" max="9999999999" className={officeInput} name="refund"/></label>
      </div>
      <label className="block">Confirmação do fornecedor e condições<textarea name="notes" maxLength={1000} className={officeInput}/></label>
      <button className={officeSecondary} disabled={busy}>Guardar nota de revisão</button>
      <p role="status">{notice}</p>
    </form>
    <div className="flex flex-wrap gap-2">{([["communications","Condições"],["services","Serviços"],["payments","Quotas e reembolsos"],["billing","Faturação"],["commission","Comissão"],["tasks","Tarefas"]] as const).map(([key,title])=><button type="button" className={officeSecondary} key={key} onClick={()=>open(key)}>{title}</button>)}</div>
  </details>;
}
