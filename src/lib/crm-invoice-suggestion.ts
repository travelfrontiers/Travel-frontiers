// Treat OCR as a hint only. Never assign a document or record payment on a match.
export function invoiceSuggestion(text:string,clients:{id:string;nif?:string|null}[]){
  const numbers=new Set(Array.from(text.matchAll(/\b(?:n\.?\s*i\.?\s*f\.?|contribuinte|vat(?: number)?)\s*[:#-]?\s*(?:PT\s*)?(\d{3}[ .-]?\d{3}[ .-]?\d{3})\b/gi),m=>m[1].replace(/\D/g,"")));
  const matches=clients.filter(c=>numbers.has((c.nif||"").replace(/\D/g,"")));
  const totals=new Set(Array.from(text.matchAll(/^\s*(?:total(?: a pagar| da fatura| com iva)?|grand total)\s*[:=]?\s*(?:EUR|€)?\s*(\d[\d. ]*,\d\d|\d+\.\d\d)\s*(?:EUR|€)?\s*$/gim),m=>m[1]));
  return {clientId:matches.length===1?matches[0].id:null,total:totals.size===1?[...totals][0]:null};
}
