import { useState } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import type { AuthorizedFetch } from "@/lib/crm-office-types";

const partners = [
  { name: "Airmet", url: "https://intranet.airmet.pt/panel/" },
  { name: "Cotur", url: "https://gupitravel.paquetedinamico.com/home?agency=746" },
  { name: "Gupi", url: "https://gupitravel.genrh.pt/" },
];
const button = "flex w-full min-h-11 items-center justify-between gap-2 rounded-lg px-3 text-sm font-medium disabled:opacity-60";

export default function CrmHeaderShortcuts({ authorizedFetch, connected }: { authorizedFetch: AuthorizedFetch; connected: boolean }) {
  const [copying, setCopying] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function copyIban(bank: "CGD" | "ABANCA") {
    if (copying || !connected) return;
    setCopying(bank);
    setCopied(null);
    setError("");
    try {
      const clipboard = navigator.clipboard;
      if (!clipboard) throw new Error("O navegador não permite copiar neste ecrã.");
      const value = authorizedFetch("/api/crm/agency-iban?bank=" + bank).then(async response => {
        const data = await response.json();
        if (!response.ok || typeof data.iban !== "string" || !data.iban) {
          throw new Error(data.error || "O IBAN da GupiTravel está indisponível.");
        }
        return data.iban as string;
      });

      if (typeof ClipboardItem === "function" && typeof clipboard.write === "function") {
        // Start the write during the click so Safari keeps the clipboard permission.
        const text = value.then(iban => new Blob([iban], { type: "text/plain" }));
        await Promise.all([text, clipboard.write([new ClipboardItem({ "text/plain": text })])]);
      } else {
        await clipboard.writeText(await value);
      }
      setCopied(bank);
    } catch (cause) {
      setError(cause instanceof Error && cause.name === "Error" ? cause.message : "Não foi possível copiar o IBAN.");
    } finally {
      setCopying(null);
    }
  }

  return <div role="group" aria-label="Atalhos do CRM">
    {partners.map(partner => <a className={button} key={partner.name} href={partner.url}
      target="_blank" rel="noopener noreferrer" aria-label={partner.name + " (abre num novo separador)"}>
      {partner.name}<ArrowUpRight className="size-4" aria-hidden="true" />
    </a>)}
    <a className={button} href="/admin" target="_blank" rel="noopener noreferrer">
      Studio · Promoções<ArrowUpRight className="size-4" aria-hidden="true"/>
    </a>
    {(["CGD", "ABANCA"] as const).map(bank => {
      const Icon = copied === bank ? Check : Copy;
      return <button key={bank} type="button" className={button} disabled={!connected || Boolean(copying)} onClick={() => void copyIban(bank)}>
        {copying === bank ? "A copiar…" : "Copiar IBAN GupiTravel · " + bank}<Icon className="size-4" aria-hidden="true" />
      </button>;
    })}
    <span role="status" className={error ? "w-full text-sm text-red-700" : "sr-only"}>{error || (copied ? "IBAN " + copied + " copiado." : "")}</span>
    {copied && <span className="text-sm font-medium text-orange-800" aria-hidden="true">IBAN {copied} copiado</span>}
  </div>;
}
