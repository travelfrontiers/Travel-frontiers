import type { CrmStoredFile } from "./crm-nas-client";
import { isNasFile } from "./crm-nas-client";

export const pdfPreparationLimits = { files: 10, inputBytes: 40 * 1024 * 1024, outputBytes: 20 * 1024 * 1024, pages: 150 } as const;

export type PageRotation = 0 | 90 | 180 | 270;
export function canPrepareStoredPdf(file: CrmStoredFile) {
  const name = file.file_name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  // Never offer a derivative of a CRM invoice (including obvious unclassified invoice names).
  return file.mime_type === "application/pdf" && isNasFile(file.drive_file_id) && !file.invoice_client_id &&
    !/(?:fatura|factura|invoice|\bfacture\b|\brechnung\b|\bpassaporte\b|\bpassport\b|cartao.de.cidadao)/i.test(name);
}

