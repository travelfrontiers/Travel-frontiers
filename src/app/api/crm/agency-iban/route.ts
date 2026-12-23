import { isAuthorizedStudioUser } from "@/lib/crm-api";
import { privateJson } from "@/lib/crm-office-api";
import { agencyIban } from "@/lib/crm-agency-payment";

export async function GET(request: Request) {
  if (!await isAuthorizedStudioUser(request)) {
    return privateJson({ error: "A sessão já não está disponível. Atualiza o CRM." }, 401);
  }
  const bank = new URL(request.url).searchParams.get("bank") ?? "CGD";
  if (bank !== "CGD" && bank !== "ABANCA") return privateJson({ error: "Banco inválido." }, 400);
  const iban = agencyIban(bank);
  if (!iban) return privateJson({ error: "O IBAN " + bank + " da GupiTravel está indisponível." }, 503);
  return privateJson({ iban });
}
