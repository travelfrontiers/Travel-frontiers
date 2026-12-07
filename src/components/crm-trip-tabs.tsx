import { useEffect, useState, type ReactNode } from "react";


const groups = [
  { label: "Resumo", sections: [["summary", "Resumo"]] },
  { label: "Reserva", sections: [["travelers", "Viajantes"], ["flights", "Voos"], ["hotels", "Hotéis"], ["services", "Outros serviços"]] },
  { label: "Financeiro", sections: [["payments", "Pagamentos"], ["billing", "Faturação"], ["commission", "Comissão"], ["insurance", "Seguros"]] },
  { label: "Documentos", sections: [["documents", "Documentos"]] },
  { label: "Acompanhamento", sections: [["tasks", "Tarefas"], ["communications", "Comunicações e alertas"], ["posttrip", "Pós-viagem"], ["history", "Histórico"]] },
] as const;
export type TripTab = typeof groups[number]["sections"][number][0];
export type TripFinanceTab = Extract<TripTab, "payments" | "commission">;
const sections = groups.flatMap(group => [...group.sections] as readonly (readonly [TripTab, string])[]);
export function CrmTripTabs({ id, active, onChange }: { id: string; active: TripTab; onChange: (tab: TripTab) => void }) {
  const current = groups.find(group => group.sections.some(([tab]) => tab === active))!;
  return <nav aria-label="Navegação da viagem" className="mb-4 space-y-2 border-b border-slate-200 pb-3">
    <div className="flex flex-wrap gap-2">{groups.map(group =>
      <button type="button" key={group.label} aria-current={group === current ? "page" : undefined}
        onClick={() => onChange(group === current ? active : group.sections[0][0])}
        className={`min-h-11 rounded-lg border px-3 text-sm font-semibold ${group === current ? "bg-orange-800 text-white" : "border-slate-300 text-slate-700"}`}>
        {group.label}
      </button>)}</div>
    {current.sections.length > 1 && <div aria-label={current.label} className="flex flex-wrap gap-2">
      {current.sections.map(([tab, label]) => <button type="button" key={tab} aria-controls={id + "-panel-" + tab}
        aria-current={active === tab ? "page" : undefined} onClick={() => onChange(tab)}
        className="min-h-11 rounded-lg px-3 text-sm underline">{label}</button>)}
    </div>}
  </nav>;
}

// Keep mounted editors alive when switching sections of the same trip.
export function CrmTripPanel({ id, tab, active, children, pinned }: { id: string; tab: TripTab; active: TripTab; children: ReactNode; pinned?: ReactNode }) {
  const [visited,setVisited]=useState(active===tab||tab==="summary");
  useEffect(()=>{if(active===tab)setVisited(true);},[active,tab]);
  return <section id={id + "-panel-" + tab} aria-label={sections.find(([key]) => key === tab)?.[1]}
    hidden={active !== tab}>{pinned}{(visited||active===tab||tab==="summary")?children:null}</section>;
}
