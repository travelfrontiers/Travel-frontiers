export const insurancePlans = ["Classic", "Classic Plus", "Silver", "Silver Plus", "Gold", "Gold Plus", "Platinum", "Platinum Plus"];

export function readInsuranceCertificate(text: string) {
  const normalized = text.normalize("NFD").replace(/\p{M}/gu, "");
  const policy = /policy\s+number\s*:\s*([A-Z0-9-]{5,30})\b/i.exec(normalized)?.[1];
  const certificate = /(?:coverages\s+of\s+certificate\s+number|n[.º°o]*\s+do\s+certificado(?:\s+de\s+seguro)?)\s*:\s*(\d{4,20})\b/i.exec(normalized)?.[1];
  const planName = /^\s*(Classic|Silver|Gold|Platinum)(?:[ \t]+(Plus))?(?=[ \t]*(?:$|[A-Z]\d{2}\.))/im.exec(normalized);
  const plan = planName && insurancePlans.find(value => value.toLowerCase() === planName.slice(1, 3).filter(Boolean).join(" ").toLowerCase());
  return { plan: plan || "", reference: [policy, certificate].filter(Boolean).join(" / ") };
}
