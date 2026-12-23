import { degrees, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { pdfPreparationLimits, type PageRotation } from "./crm-pdf-preparation-rules";
export { canPrepareStoredPdf, pdfPreparationLimits, type PageRotation } from "./crm-pdf-preparation-rules";
export type PdfPreparationInput = { file: File; pages?: string; rotation?: PageRotation };

/** One-based page numbers, in the requested order; empty means all pages. Invalid ranges fail closed. */
export function parsePdfPages(value: string, totalPages: number): number[] {
  if (!Number.isSafeInteger(totalPages) || totalPages < 1 || totalPages > pdfPreparationLimits.pages)
    throw Error("Documento sem páginas ou com mais de 150 páginas.");
  if (!value.trim()) return Array.from({ length: totalPages }, (_, index) => index);
  if (value.length > 1500) throw Error("Indica intervalos de páginas mais curtos.");
  const result: number[] = [];
  const seen = new Set<number>();
  for (const token of value.split(",")) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token.trim());
    if (!match) throw Error("Indica páginas válidas, por exemplo 1,3-5.");
    const start = Number(match[1]), end = Number(match[2] ?? match[1]);
    if (start < 1 || end < start || end > totalPages)
      throw Error("O intervalo de páginas não existe neste PDF.");
    for (let n = start; n <= end; n++) {
      if (seen.has(n)) throw Error("Uma página foi selecionada mais do que uma vez.");
      seen.add(n); result.push(n - 1);
    }
  }
  return result;
}

function hasProtectedStructure(doc: PDFDocument, bytes: Uint8Array) {
  // PDF dictionaries may be in compressed object streams; checking parsed objects,
  // not filenames or only raw text, catches these too. A direct-object traversal
  // checks nested dictionaries while indirect references are enumerated by the parser.
  const signatureNames = ["ByteRange", "DocMDP", "FieldMDP", "Perms"].map(PDFName.of);
  const sig = PDFName.of("Sig");
  const visited = new Set<object>();
  function visit(value: unknown): boolean {
    if (!value || typeof value !== "object" || visited.has(value)) return false;
    visited.add(value);
    if (value instanceof PDFDict) {
      if (signatureNames.some(key => value.has(key)) ||
        ["Type", "FT"].some(key => {
          const object = value.get(PDFName.of(key));
          return object === sig || object instanceof PDFName && object.asString() === sig.asString();
        })) return true;
      return value.entries().some(([, object]) => visit(object));
    }
    if (value instanceof PDFArray) return value.asArray().some(visit);
    if (value instanceof PDFRawStream) return visit(value.dict);
    return false;
  }
  return /\/(?:ByteRange|DocMDP|FieldMDP)\b|\/Type\s*\/Sig\b|\/FT\s*\/Sig\b/.test(new TextDecoder("latin1").decode(bytes))
    || doc.context.enumerateIndirectObjects().some(([, object]) => visit(object));
}

async function openEditablePdf(file: File) {
  if (file.type !== "application/pdf" || file.size < 5 || file.size > pdfPreparationLimits.outputBytes ||
    await file.slice(0, 5).text() !== "%PDF-") throw Error("Seleciona um PDF válido com até 20 MB: " + file.name);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false, throwOnInvalidObject: true });
  } catch {
    throw Error("PDF ilegível, protegido ou encriptado: " + file.name + ". O original não foi alterado.");
  }
  if (doc.isEncrypted || hasProtectedStructure(doc, bytes))
    throw Error("PDF com proteção ou possível assinatura digital: " + file.name + ". Usa o original sem alterações.");
  // Copying pages does not preserve the document-wide interactive form structure.
  // Reject forms instead of silently flattening or losing form entries.
  if (doc.catalog.has(PDFName.of("AcroForm")))
    throw Error("PDF com formulário interativo: " + file.name + ". Usa o original sem alterações.");
  parsePdfPages("", doc.getPageCount());
  return doc;
}

const safeName = (name: string) => {
  const clean = Array.from(name.replace(/\.pdf$/i, "").normalize("NFC").replace(/[\u0000-\u001f/\\]/g, "_").trim()).slice(0, 140).join("");
  return (clean || "Documento preparado") + ".pdf";
};
const asPdf = (bytes: Uint8Array, name: string) =>
  new File([new Uint8Array(bytes)], safeName(name), { type: "application/pdf" });

export async function pdfPageCount(file: File) { return (await openEditablePdf(file)).getPageCount(); }

/** Merge or extract to a new PDF. Rotation is relative to each source page's current orientation. */
export async function preparePdf(inputs: PdfPreparationInput[], outputName: string) {
  if (!inputs.length || inputs.length > pdfPreparationLimits.files ||
    inputs.reduce((sum, item) => sum + item.file.size, 0) > pdfPreparationLimits.inputBytes)
    throw Error("Seleciona até 10 documentos, com 40 MB no total.");
  const result = await PDFDocument.create();
  let pages = 0;
  for (const item of inputs) {
    if (![undefined, 0, 90, 180, 270].includes(item.rotation)) throw Error("Rotação não permitida.");
    const source = await openEditablePdf(item.file);
    const indices = parsePdfPages(item.pages ?? "", source.getPageCount());
    pages += indices.length;
    if (pages > pdfPreparationLimits.pages) throw Error("O PDF final não pode exceder 150 páginas.");
    for (const page of await result.copyPages(source, indices)) {
      if (item.rotation) page.setRotation(degrees((page.getRotation().angle + item.rotation) % 360));
      result.addPage(page);
    }
  }
  const bytes = await result.save({ useObjectStreams: true, updateFieldAppearances: false });
  if (bytes.length > pdfPreparationLimits.outputBytes) throw Error("O resultado excede os 20 MB aceites pelo NAS.");
  return asPdf(bytes, outputName);
}

/** Optimise PDF structure without any image resampling. Preserve the byte-identical input unless smaller. */
export async function optimizePdf(file: File): Promise<{ file: File; reduced: boolean }> {
  const doc = await openEditablePdf(file);
  const bytes = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
  if (bytes.length >= file.size) return { file, reduced: false };
  return { file: asPdf(bytes, file.name.replace(/\.pdf$/i, "") + " - copia leve"), reduced: true };
}
