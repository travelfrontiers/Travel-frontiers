import {useState} from "react";
import {matchesPlan,type PricePlan,type Shares} from "@/lib/crm-payment-split";
import {officeInput,officeSecondary,officeButton} from "@/lib/crm-office-types";

const cents=(value:string)=>/^\d+(?:[.,]\d{1,2})?$/.test(value)?Math.round(Number(value.replace(",","."))*100):NaN;
const amount=(n?:number)=>n==null?"":(n/100).toFixed(2);
export function TravellerPrices({ids,name,money,total,saved,plan,busy,onSave,review}:{review?:boolean;
 ids:string[];name:(id:string)=>string;money:(n:number)=>string;total:number;saved:Shares|null;
 plan?:PricePlan;busy:boolean;onSave:(shares:Shares,plan:PricePlan)=>Promise<boolean>
}){
 const initial=()=>Object.fromEntries(ids.map(id=>[id,{
   base:amount(plan?.[id]?.base??saved?.[id]),deadline:plan?.[id]?.deadline??"",
   extras:plan?.[id]?.extras.map(x=>({label:x.label,value:amount(x.amount)}))??[]
 }]));
 const [draft,setDraft]=useState(initial);
 const [open,setOpen]=useState(false);
 const prices:PricePlan={}, shares:Shares={};
 for(const id of ids){
   const {base,extras,deadline}=draft[id];
   prices[id]={base:cents(base),deadline:deadline||undefined,extras:extras.map(x=>({label:x.label.trim(),amount:cents(x.value)}))};
   shares[id]=prices[id].extras.reduce((n,x)=>n+x.amount,prices[id].base);
 }
 const delta=total-Object.values(shares).reduce((a,b)=>a+b,0);
 if(!open)return <button type="button" className={officeSecondary} disabled={busy} onClick={()=>{setDraft(initial());setOpen(true)}}>{review?"Rever diferença · preços e extras":"Definir preços e extras por viajante"}</button>;
 return <form className="space-y-3 rounded-xl border p-3" onSubmit={async e=>{
   e.preventDefault();
   if(!busy && delta===0 && matchesPlan(prices,shares,ids) && await onSave(shares,prices)) setOpen(false);
 }}>
 <p className="text-sm">Indica a base de cada pessoa já com descontos. Separa os extras incluídos no total da reserva. O prazo individual é informativo. Os alertas usam as prestações agendadas.</p>
 {ids.map(id=>{
   const row=draft[id];
   const patch=(changes:Partial<typeof row>)=>setDraft({...draft,[id]:{...row,...changes}});
   return <fieldset key={id} disabled={busy} className="space-y-2 border-t pt-2">
     <legend className="font-semibold">{name(id)} · {Number.isFinite(shares[id])?money(shares[id]):"Por definir"}</legend>
     <div className="grid gap-2 sm:grid-cols-2">
       <label>Preço base<input className={officeInput} inputMode="decimal" required value={row.base} onChange={e=>patch({base:e.target.value})}/></label>
       <label>Prazo individual<input type="date" className={officeInput} value={row.deadline} onChange={e=>patch({deadline:e.target.value})}/></label>
     </div>
     {row.extras.map((x,i)=><div key={i} className="grid grid-cols-[2fr_1fr_auto] items-end gap-2">
       <label>Extra<input className={officeInput} maxLength={100} required placeholder="eSIM, bagagem…" value={x.label} onChange={e=>patch({extras:row.extras.map((a,j)=>i===j?{...a,label:e.target.value}:a)})}/></label>
       <label>Valor<input className={officeInput} inputMode="decimal" required value={x.value} onChange={e=>patch({extras:row.extras.map((a,j)=>i===j?{...a,value:e.target.value}:a)})}/></label>
       <button type="button" className={officeSecondary} onClick={()=>patch({extras:row.extras.filter((_,j)=>j!==i)})}>Retirar</button>
     </div>)}
     <button type="button" disabled={row.extras.length>=50} className={officeSecondary} onClick={()=>patch({extras:[...row.extras,{label:"",value:""}]})}>+ Extra</button>
   </fieldset>;
 })}
 <p role="status">{!Number.isFinite(delta)?"Preenche os preços com até duas casas decimais.":delta===0?"Total conferido · "+money(total):(delta>0?"Por atribuir · ":"Acima do total · ")+money(Math.abs(delta))}</p>
 <button className={officeButton} disabled={busy||delta!==0||!matchesPlan(prices,shares,ids)}>Guardar preços</button>
 <button type="button" disabled={busy} className={officeSecondary} onClick={()=>setOpen(false)}>Cancelar</button>
 </form>
}
