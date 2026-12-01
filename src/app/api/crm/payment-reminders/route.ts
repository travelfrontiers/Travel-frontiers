import type { NextRequest } from "next/server";
import { supabaseAdminConfig } from "@/lib/crm-api";
import { addDays, lisbonDay } from "@/lib/crm-calendar";
import { privateJson, rows } from "@/lib/crm-office-api";
import {operationsConfigured,deliverOperations} from "@/lib/crm-operations";

export const runtime = "nodejs";

const bucket = "crm-payment-reminder-deliveries";
type Config = NonNullable<ReturnType<typeof supabaseAdminConfig>>;

async function responseError(response: Response) {
  const body = await response.json().catch(() => ({}));
  return String(body.error ?? "") + " " + String(body.message ?? "");
}

async function claimDelivery(config: Config, day: string) {
  const storage = config.url + "/storage/v1";
  const object = storage + "/object/" + bucket + "/" + day + ".json";
  const insert = () => fetch(object, {
    method: "POST",
    headers: {...config.headers, "x-upsert": "false"},
    body: JSON.stringify({day}),
  });
  let response = await insert();
  let error = response.ok ? "" : await responseError(response);
  if (/bucket.*not found|NoSuchBucket/i.test(error)) {
    const created = await fetch(storage + "/bucket", {
      method: "POST",
      headers: config.headers,
      body: JSON.stringify({id: bucket, name: bucket, public: false, allowed_mime_types: ["application/json"]}),
    });
    if (!created.ok && !/already exists|duplicate/i.test(await responseError(created))) {
      throw new Error("storage_bucket");
    }
    response = await insert();
    error = response.ok ? "" : await responseError(response);
  }
  if (response.ok) return object;
  if (response.status === 409 || /already exists|duplicate/i.test(error)) return null;
  throw new Error("storage_claim");
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return privateJson({error: "Acesso não autorizado."}, 401);
  }
  if (process.env.VERCEL_ENV !== "production") return privateJson({skipped: true});
  // Existing cron provides fallback delivery if the NAS is offline. No second payment digest once the new bot is enabled.
  if(operationsConfigured()){
    const db=supabaseAdminConfig();if(!db)return privateJson({error:"CRM indisponível."},503);
    try{return privateJson(await deliverOperations(db));}catch{return privateJson({error:"Entrega de operações não confirmada."},502);}
  }

  const token = process.env.CRM_TELEGRAM_BOT_TOKEN?.trim();
  const chat = process.env.CRM_TELEGRAM_CHAT_ID?.trim();
  if (!token || !chat) return privateJson({skipped: true, reason: "telegram_not_configured"});
  const config = supabaseAdminConfig();
  if (!config || !/^\d+:[A-Za-z0-9_-]+$/.test(token) || !/^[1-9]\d{0,15}$/.test(chat)) {
    return privateJson({error: "Configuração inválida para os avisos por Telegram."}, 503);
  }

  const today = lisbonDay(new Date().toISOString());
  const windows = [
    {date: addDays(today, 7), label: "A vencer daqui a 7 dias"},
    {date: today, label: "A vencer hoje"},
    {date: addDays(today, -1), label: "Em atraso desde ontem"},
  ];
  try {
    const deadlines = await rows<{due_on: string}>(config, "crm_payment_deadlines", new URLSearchParams({
      select: "due_on",
      due_on: "in.(" + windows.map(window => window.date).join(",") + ")",
      amount_remaining: "gt.0",
      status: "neq.cancelled",
      archived_at: "is.null",
      order: "id",
    }));
    if (!deadlines.length) return privateJson({sent: 0});
    const message = ["Travel Frontiers · Pagamentos a acompanhar"];
    for (const {date, label} of windows) {
      const count = deadlines.filter(item => item.due_on === date).length;
      if (count) message.push(label + " · " + count);
    }
    message.push("", "Consulta os montantes e as viagens no CRM.", "https://promo.travelfrontiers.pt/admin/crm");

    const claim = await claimDelivery(config, today);
    if (!claim) return privateJson({sent: 0, alreadyClaimed: true});
    // A timeout may happen after delivery. Keep the claim when the outcome is uncertain.
    const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({chat_id: chat, text: message.join("\n"), link_preview_options: {is_disabled: true}}),
      signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json() as {ok?: boolean};
    if (response.ok && result.ok === true) return privateJson({sent: 1});
    if (response.status >= 400 && response.status < 500 && result.ok === false) {
      await fetch(claim, {method: "DELETE", headers: config.headers});
    }
    return privateJson({error: "O Telegram não confirmou o envio."}, 502);
  } catch {
    return privateJson({error: "Não foi possível concluir os avisos de pagamento."}, 502);
  }
}
