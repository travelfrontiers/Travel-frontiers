const primary = [
  ["dashboard","Início"],["pipeline","Pedidos"],["trips","Viagens"],["clients","Clientes"],["payments","Pagamentos"],["commissions","Comissões"],["calendar","Calendário"],["proposals","Propostas"],
] as const;
const secondary = [
  ["email-templates","Modelos de email"],["activity","Histórico"],["templates","Templates e checklists"],["duplicates","Duplicados"],
] as const;
export type CrmView=(typeof primary|typeof secondary)[number][0];
export default function CrmWorkspaceNavigation({view,onNavigate}:{view:CrmView;onNavigate:(view:CrmView)=>void}){
 const secondaryActive=secondary.some(([id])=>id===view);
 const group=view==="proposals"?"pipeline":view==="commissions"?"payments":view;
 const children=group==="pipeline"?[["pipeline","Pedidos"],["proposals","Propostas"]] as const:
   group==="payments"?[["payments","Pagamentos"],["commissions","Comissões"]] as const:[];
 return <nav aria-label="Menu principal do CRM" className="mb-4 grid grid-cols-3 items-center gap-1.5 sm:flex sm:flex-wrap border-b border-slate-200 pb-3">
  {primary.filter(([id])=>id!=="commissions"&&id!=="proposals").map(([id,label])=><button key={id} type="button" onClick={()=>onNavigate(id)} aria-current={group===id?"page":undefined} className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-100">{id==="payments"?"Financeiro":label}</button>)}
  <label className="col-span-3 min-w-0"><span className="sr-only">Mais ferramentas</span><select aria-label="Mais ferramentas" value={secondaryActive?view:""} onChange={event=>{const id=secondary.find(([key])=>key===event.currentTarget.value)?.[0];if(id)onNavigate(id);}} className="min-h-10 max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium"><option value="">Mais ferramentas</option>{secondary.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
 {children.length>0&&<div className="col-span-3 flex w-full gap-2">{children.map(([id,label])=><button type="button" className="min-h-11 rounded-lg px-4 aria-pressed:bg-slate-800 aria-pressed:text-white" aria-pressed={view===id} key={id} onClick={()=>onNavigate(id)}>{label}</button>)}</div>}
 </nav>;
}
