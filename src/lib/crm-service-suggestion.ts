// Only use an explicit sale or cost with an unambiguous currency and decimal part.
export function serviceSuggestion(details?:string|null){
 const result:{sale_price?:string;net_cost?:string;currency?:string}={};
 for(const line of (details??"").split(/\r?\n/)){
   const match=/^\s*(preço de venda|pvp|sale price|custo líquido|net cost|net)\s*[:：]\s*(€|EUR|USD|GBP)?\s*(\d{1,9}[.,]\d{2})\s*(€|EUR|USD|GBP)?\s*$/i.exec(line);
   if(!match||(!match[2]&&!match[4]))continue;
   const currency=(match[2]||match[4]).toUpperCase().replace("€","EUR");
   if((match[2]&&match[4])||(result.currency&&result.currency!==currency))return {};
   const key=/^(net|custo)/i.test(match[1])?"net_cost":"sale_price";
   if(result[key])return {};
   result.currency=currency;
   result[key]=match[3].replace(",",".");
 }
 return result;
}
