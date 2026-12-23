import {invoiceMaxBytes} from "./crm-invoice-template";
type Optimizer=(file:File)=>Promise<{file:File;reduced:boolean}>;

export const invoiceOriginalLabel = (filename:string) => "Original de fatura - " + filename.slice(0,200);
export const invoiceCopyLabel = (filename:string) => "Cópia otimizada - " + filename.slice(0,200);

/** Never modify the source bytes or relax the existing per-invoice hash/recipient checks. */
export async function prepareInvoiceLightCopy(source:File, optimizer?:Optimizer) {
  if(source.size<=invoiceMaxBytes || source.size>20*1024*1024 || await source.slice(0,5).text()!=="%PDF-") {
    throw Error("Escolhe uma fatura PDF entre 3,8 MB e 20 MB.");
  }
  const optimize=optimizer??(await import("./crm-prepare-pdf")).optimizePdf;
  const result=await optimize(new File([source],source.name,{type:"application/pdf"}));
  if(!result.reduced||result.file.size>=source.size||result.file.size>invoiceMaxBytes||await result.file.slice(0,5).text()!=="%PDF-") {
    throw Error("A otimização sem perda não conseguiu reduzir o PDF para 3,8 MB. Guarda o original em Documentos e usa outro meio seguro para o entregar, sem alterar a fatura.");
  }
  return {source,copy:new File([result.file],invoiceCopyLabel(source.name),{type:"application/pdf"})};
}
