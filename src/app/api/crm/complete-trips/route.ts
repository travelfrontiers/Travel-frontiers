import type { NextRequest } from "next/server";
import { supabaseAdminConfig } from "@/lib/crm-api";
import { lisbonDay } from "@/lib/crm-calendar";
import { privateJson } from "@/lib/crm-office-api";

import { cleanupTravelShares } from "@/lib/crm-travel-document-shares";

export const runtime = "nodejs";

// Bound catch-up to returns covered by this rollout. Never backfill older records.
const firstReturn = "2026-12-19";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return privateJson({ error: "Acesso não autorizado." }, 401);
  }
  if (process.env.VERCEL_ENV !== "production") return privateJson({ skipped: true });
  const config = supabaseAdminConfig();
  if (!config) return privateJson({ error: "CRM indisponível." }, 503);

  const now = new Date().toISOString();
  const today = lisbonDay(now);
  if (today <= firstReturn) return privateJson({ completed: 0 });

  // Check eligibility in the update itself. A retry or concurrent cancellation,
  // archive or change of return date cannot complete the same trip twice.
  const filters = new URLSearchParams({
    status: "in.(confirmed,travelling)",
    archived_at: "is.null",
    return_date: "gte." + firstReturn,
  });
  filters.append("return_date", "lt." + today);
  try {
    const response = await fetch(config.url + "/rest/v1/crm_trips?" + filters, {
      method: "PATCH",
      cache: "no-store",
      headers: { ...config.headers, Prefer: "return=minimal,count=exact" },
      body: JSON.stringify({ status: "completed", updated_at: now }),
    });
    if (!response.ok) throw new Error("trip_update_failed");
    const count = response.headers.get("content-range")?.match(/\/(\d+)$/)?.[1];
    const sharesPurged=await cleanupTravelShares(config).catch(()=>null);
    return privateJson({ completed: count === undefined ? null : Number(count), sharesPurged });
  } catch {
    return privateJson({ error: "Falha na conclusão automática de viagens." }, 502);
  }
}
