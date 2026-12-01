const primary = [
  ["dashboard","Início"],["pipeline","Pedidos"],["trips","Viagens"],["clients","Clientes"],["payments","Pagamentos"],["commissions","Comissões"],["calendar","Calendário"],["proposals","Propostas"],
] as const;
const secondary = [
  ["email-templates","Modelos de email"],["activity","Histórico"],["templates","Templates e checklists"],["duplicates","Duplicados"],
] as const;
export type CrmView=(typeof primary|typeof secondary)[number][0];
export default function CrmWorkspaceNavigation({view,onNavigate}:{view:CrmView;onNavigate:(view:CrmView)=>void}){
 const secondaryActive=secondary.some(([id])=>id===view);
 return <nav aria-label="Menu principal do CRM" className="mb-4 flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-3">
  {primary.map(([id,label])=><button key={id} type="button" onClick={()=>onNavigate(id)} aria-current={view===id?"page":undefined} className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-100">{label}</button>)}
  <label className="min-w-0"><span className="sr-only">Mais ferramentas</span><select aria-label="Mais ferramentas" value={secondaryActive?view:""} onChange={event=>{const id=secondary.find(([key])=>key===event.currentTarget.value)?.[0];if(id)onNavigate(id);}} className="min-h-10 max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium"><option value="">Mais ferramentas</option>{secondary.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
 </nav>;
}
