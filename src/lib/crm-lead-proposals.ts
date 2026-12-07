export type LeadProposalLink = {
  id: string;
  title: string;
  status: "draft" | "sent" | "accepted" | "declined" | "archived";
  current_version: number;
  trip_id: string | null;
  updated_at: string;
};

export function requestProposalAction(status: string, proposal: LeadProposalLink | undefined, tripId: string | undefined) {
  if (status === "won" && tripId) return { label: "Abrir viagem", type: "trip" as const, id: tripId };
  if (proposal) {
    return { label: proposal.status === "draft" ? "Retomar orçamento" : proposal.status === "sent" ? "Ver proposta enviada" : "Ver proposta", type: "proposal" as const, id: proposal.id };
  }
  return status === "lost" || status === "won" ? null : { label: "Preparar orçamento", type: "new" as const, id: "" };
}

export const requestProposalStatus = { draft: "Rascunho", sent: "Enviada", accepted: "Aceite", declined: "Recusada", archived: "Arquivada" } as const;
