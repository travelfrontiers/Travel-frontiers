import type { TicketTextItem } from "./crm-trip-pdf";
import {lisbonDay} from "./crm-calendar";
import {combineIdentityPages, isPortuguesePassportCoverLabel, missingIdentityFields, readIdentityPage, readPortuguesePassportCover, type DocumentReading} from "./crm-document-ocr";
import type {PSM as OcrPageMode, Worker as OcrWorker} from "tesseract.js";

const assets="/ocr-assets";
export const identityFileLimit=15*1024*1024;
export const identityFileTypes=["image/jpeg","image/png","image/webp","application/pdf"];

function canvas(width:number,height:number) {
  const result=document.createElement("canvas");
  result.width=Math.max(1,Math.round(width));
  result.height=Math.max(1,Math.round(height));
  const context=result.getContext("2d",{alpha:false});
  if(!context) throw new Error("O navegador não conseguiu preparar a imagem.");
  context.fillStyle="#fff";
  context.fillRect(0,0,result.width,result.height);
  return {result,context};
}

function rotatePage(page: HTMLCanvasElement, angle: number) {
  const {result,context} = Math.abs(angle) === 90 ? canvas(page.height,page.width) : canvas(page.width,page.height);
  context.translate(result.width / 2,result.height / 2);
  context.rotate(angle * Math.PI / 180);
  context.drawImage(page,-page.width / 2,-page.height / 2);
  return result;
}

function trimPageMargins(page: HTMLCanvasElement) {
  const scale = 256 / Math.max(page.width,page.height);
  const {result: thumbnail,context: preview} = canvas(page.width * scale,page.height * scale);
  const {width,height} = thumbnail;
  preview.drawImage(page,0,0,width,height);
  const {data} = preview.getImageData(0,0,width,height);
  const rows = new Uint16Array(height);
  const columns = new Uint16Array(width);
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const pixel = (y * width + x) * 4;
    if (Math.min(data[pixel],data[pixel+1],data[pixel+2]) >= 175) continue;
    rows[y]++;
    columns[x]++;
  }
  thumbnail.width = 0;
  thumbnail.height = 0;
  const rowMin = Math.max(3, Math.ceil(width * .014));
  const columnMin = Math.max(3, Math.ceil(height * .014));
  const left = Math.max(0, columns.findIndex(count => count >= columnMin) / width - .025);
  const right = Math.min(1, (columns.findLastIndex(count => count >= columnMin) + 1) / width + .025);
  const top = Math.max(0, rows.findIndex(count => count >= rowMin) / height - .025);
  const bottom = Math.min(1, (rows.findLastIndex(count => count >= rowMin) + 1) / height + .025);
  const widthRatio = right - left;
  const heightRatio = bottom - top;
  if (widthRatio < .28 || heightRatio < .25 || widthRatio * heightRatio > .82) return null;
  const cropWidth = page.width * widthRatio;
  const cropHeight = page.height * heightRatio;
  const zoom = Math.min(2, 2400 / Math.max(cropWidth,cropHeight));
  const {result,context} = canvas(cropWidth * zoom,cropHeight * zoom);
  context.drawImage(page,page.width * left,page.height * top,cropWidth,cropHeight,0,0,result.width,result.height);
  return result;
}

function cropRegion(page: HTMLCanvasElement, left: number, top: number, right: number, bottom: number, zoom = 1) {
  const x = Math.max(0, Math.floor(left)), y = Math.max(0, Math.floor(top));
  const width = Math.min(page.width, Math.ceil(right)) - x;
  const height = Math.min(page.height, Math.ceil(bottom)) - y;
  if (width < 1 || height < 1) return null;
  const {result, context} = canvas(width * zoom, height * zoom);
  context.drawImage(page,x,y,width,height,0,0,result.width,result.height);
  return result;
}

type RecognizedLine = { text: string; bbox: {x0: number; y0: number; x1: number; y1: number} };

// When an OCR pass sees part of the large numbered passport panel, re-read
// that panel separately rather than relying solely on the tiny MRZ rows.
function locatePassportCover(page: HTMLCanvasElement, lines: RecognizedLine[]) {
  const numbered = lines.filter(line => isPortuguesePassportCoverLabel(line.text));
  if (numbered.length < 2) return null;
  const left = Math.min(...numbered.map(line => line.bbox.x0));
  const right = Math.max(...numbered.map(line => line.bbox.x1));
  const top = Math.min(...numbered.map(line => line.bbox.y0));
  const bottom = Math.max(...numbered.map(line => line.bbox.y1));
  const height = Math.max(...numbered.map(line => line.bbox.y1 - line.bbox.y0));
  if (height < 3 || bottom - top > page.height * .45) return null;
  // Include adjacent missed lines and enough width for long names, without
  // mixing the biographical page or the rest of the photograph into the crop.
  const width = Math.min(page.width, Math.max(right-left+height*3, page.width*.5));
  return cropRegion(page,left-height*2,top-height*3,left+width,bottom+height*3,Math.min(2,2000/width));
}

function locatePassportZone(page: HTMLCanvasElement, lines: RecognizedLine[]) {
  const compact = (line: RecognizedLine) => line.text.toUpperCase().replace(/\s/g, "");
  const top = lines.find(line => /^P[A-Z<]{1,3}PRT[A-Z<]{4}/.test(compact(line)));
  if (!top) return null;
  const bottom = lines.find(line => line.bbox.y0 > top.bbox.y0 &&
    line.bbox.y0 - top.bbox.y0 <= 0.08 * page.height &&
    Math.abs(line.bbox.x0 - top.bbox.x0) < 0.08 * page.width &&
    /^[A-Z0-9<]{6,12}PRT[A-Z0-9]{2}/.test(compact(line)));
  if (!bottom) return null;
  const left = Math.min(top.bbox.x0, bottom.bbox.x0);
  const gap = bottom.bbox.y0 - top.bbox.y0;
  const charWidth = Math.min(...[top, bottom].map(line => (line.bbox.x1 - line.bbox.x0) / compact(line).length));
  if (charWidth < 2) return null;
  // The sparse pass may capture only part of each TD3 row. Use that fragment
  // to estimate the full 44-character width and include room for camera tilt.
  const width = Math.min(page.width - left, 50 * charWidth);
  return cropRegion(page, left - 2 * charWidth, top.bbox.y0 - gap,
    left + width, bottom.bbox.y1 + gap / 2, Math.min(2, 2000 / width));
}

function balanceZoneLighting(zone: HTMLCanvasElement) {
  const {width, height} = zone;
  const {result, context} = canvas(width, height);
  context.drawImage(zone, 0, 0);
  const image = context.getImageData(0, 0, width, height);
  const {data} = image;
  const stride = width + 1;
  const sums = new Uint32Array(stride * (height + 1));
  const gray = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const pixel = index * 4;
      gray[index] = Math.round(0.299 * data[pixel] + 0.587 * data[pixel + 1] + 0.114 * data[pixel + 2]);
      row += gray[index];
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
    }
  }
  const radius = Math.max(8, Math.round(width / 55));
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius), bottom = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - radius), right = Math.min(width, x + radius + 1);
      const average = (sums[bottom * stride + right] - sums[top * stride + right] -
        sums[bottom * stride + left] + sums[top * stride + left]) / ((right - left) * (bottom - top));
      const index = y * width + x;
      const pixel = index * 4;
      const ink = gray[index] < average - 18 ? 0 : 255;
      data[pixel] = data[pixel + 1] = data[pixel + 2] = ink;
    }
  }
  context.putImageData(image, 0, 0);
  return result;
}

function trimScreenshotBars(page: HTMLCanvasElement) {
  if (page.height < page.width * 1.4) return null;
  const {result,context} = canvas(40,160);
  context.drawImage(page,0,0,result.width,result.height);
  const {data} = context.getImageData(0,0,result.width,result.height);
  const rows = Array.from({length: result.height}, (_, row) => {
    let bright = 0;
    for (let column = 0; column < result.width; column++) {
      const offset = (row * result.width + column) * 4;
      if (data[offset] + data[offset+1] + data[offset+2] >= 360) bright++;
    }
    return bright >= 22;
  });
  const top = rows.findIndex((_, row) => rows[row] && rows[row+1] && rows[row+2]);
  const bottom = rows.findLastIndex((_, row) => rows[row] && rows[row-1] && rows[row-2]) + 1;
  if (top < 8 || bottom > 152 || bottom - top < 64) return null;
  return cropRegion(page,0,page.height*(top-1)/160,page.width,page.height*(bottom+1)/160);
}

async function readPrintedPortugueseNumber(worker: OcrWorker, mode: OcrPageMode, page: HTMLCanvasElement, boxes: {x0:number;y0:number;x1:number;y1:number}[], signal: AbortSignal) {
  await worker.setParameters({tessedit_pageseg_mode:mode,tessedit_char_whitelist:"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"});
  const numbers: string[] = [];
  for (const box of boxes.slice(0,3)) {
    const width = box.x1 - box.x0, height = box.y1 - box.y0;
    // On Portuguese passports the printed number is to the right of the country code.
    for (const [left, top, right, bottom] of [
      [2, .28, 7, .75], [1.5, 0, 7.7, .95],
    ]) {
      const cropped = cropRegion(page, box.x1 + width * left, box.y0 + height * top, box.x1 + width * right, box.y1 + height * bottom, 3);
      if (!cropped) continue;
      try {
        const {data} = await abortable(worker.recognize(cropped),signal);
        numbers.push(...(data.text.toUpperCase().match(/\b[A-Z]{2}[0-9OQILZSB]{6}\b/g) || []));
      } finally { cropped.width=0; cropped.height=0; }
    }
  }
  return numbers;
}

async function imagePage(file:File) {
  const image=await createImageBitmap(file);
  try {
    const scale=Math.min(1,2400/Math.max(image.width,image.height));
    const {result,context}=canvas(image.width*scale,image.height*scale);
    context.drawImage(image,0,0,result.width,result.height);
    return result;
  } finally { image.close(); }
}

type ScanPage = { image: HTMLCanvasElement; text: string };

async function openPdf(file: File) {
  const {getDocument,GlobalWorkerOptions}=await import("pdfjs-dist");
  GlobalWorkerOptions.workerSrc=assets+"/pdf/pdf.worker.min.mjs";
  return getDocument({
    data:new Uint8Array(await file.arrayBuffer()),enableXfa:false,
    wasmUrl:assets+"/pdf/wasm/",cMapUrl:assets+"/pdf/cmaps/",cMapPacked:true,
    standardFontDataUrl:assets+"/pdf/standard_fonts/",iccUrl:assets+"/pdf/iccs/",
  });
}

export async function readBookingPdfText(file: File, signal: AbortSignal) {
  if (!file.size || file.size > identityFileLimit) throw new Error("Seleciona um PDF com até 15 MB.");
  const task = await openPdf(file);
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let number = 1; number <= Math.min(pdf.numPages, 2); number++) {
      signal.throwIfAborted();
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const lines = new Map<number, { x: number; text: string }[]>();
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const [x, y] = item.transform.slice(4);
        const lineY = Math.round(y);
        const line = lines.get(lineY) ?? [];
        line.push({ x, text: item.str });
        lines.set(lineY, line);
      }
      pages.push([...lines.entries()].sort(([a], [b]) => b - a)
        .map(([, line]) => line.sort((a, b) => a.x - b.x).map(item => item.text).join(" ")).join("\n"));
      page.cleanup();
    }
    return pages.join("\n");
  } finally {
    await task.destroy();
  }
}

async function* pdfPages(file: File, available: number, limitMessage: string, signal: AbortSignal) {
  const task = await openPdf(file);
  try {
    const pdf=await task.promise;
    if(pdf.numPages>available) throw new Error(limitMessage);
    for(let number=1;number<=pdf.numPages;number++) {
      signal.throwIfAborted();
      const page=await pdf.getPage(number);
      const size=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:2400/Math.max(size.width,size.height)});
      const {result,context}=canvas(viewport.width,viewport.height);
      const render = page.render({canvas:result,canvasContext:context,viewport});
      try { await abortable(render.promise, signal); }
      catch (cause) { render.cancel(); throw cause; }
      const content = await page.getTextContent().catch(() => null);
      let lineY: number | undefined;
      const text = content?.items.map(item => {
        if (!("str" in item)) return "";
        const nextY = item.transform[5];
        const separator = lineY !== undefined && Math.abs(nextY - lineY) > 2 ? "\n" : "";
        lineY = item.hasEOL ? undefined : nextY;
        return separator + item.str + (item.hasEOL ? "\n" : " ");
      }).join("") ?? "";
      page.cleanup();
      yield { image: result, text, number, count: pdf.numPages };
    }
  } finally { await task.destroy(); }
}

function abortable<T>(work:Promise<T>,signal:AbortSignal):Promise<T> {
  if(signal.aborted) return Promise.reject(new DOMException("Leitura interrompida.","AbortError"));
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(new DOMException("Leitura interrompida.","AbortError"));
    signal.addEventListener("abort",abort,{once:true});
    work.then(resolve,reject).finally(()=>signal.removeEventListener("abort",abort));
  });
}

async function createDocumentWorker(signal: AbortSignal) {
  signal.throwIfAborted();
  const { createWorker, OEM } = await import("tesseract.js");
  signal.throwIfAborted();
  const initialization = createWorker(["por", "eng"], OEM.LSTM_ONLY, {
    workerPath: assets + "/worker.min.js", corePath: assets + "/core", langPath: assets + "/lang",
    workerBlobURL: false, cacheMethod: "none",
  });
  void initialization.then(worker => {
    if (signal.aborted) void worker.terminate().catch(() => {});
  }, () => {});
  return abortable(initialization, signal);
}

type TicketLine = RecognizedLine & { words: RecognizedLine[] };

// Use the printed headings as column boundaries. Tesseract's plain text loses
// the distinction between airport continuations, check-in and arrival times.
async function scanTicketTable(worker: OcrWorker, page: HTMLCanvasElement, signal: AbortSignal) {
  const {PSM} = await import("tesseract.js");
  const zoom = Math.min(3, 2400 / Math.max(page.width, page.height));
  const sample = cropRegion(page, 0, 0, page.width, page.height, zoom);
  if (!sample) return [];
  try {
    await worker.setParameters({tessedit_pageseg_mode: PSM.SINGLE_BLOCK});
    const reading = await abortable(worker.recognize(sample, {}, {blocks:true}), signal);
    const lines: TicketLine[] = (reading.data.blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines));
    const header = lines.findIndex(line => /\bFrom\s+To\s+Flight\s+Class\s+Date\b/i.test(line.text));
    if (header < 0) return [];
    const names = ["From","To","Flight","Class","Date","Departure","Arrival","Resa"];
    const starts = names.map(name => lines[header].words.find(w => w.text.toLowerCase().replace(/[^a-z].*$/, "") === name.toLowerCase())?.bbox.x0 ?? -1);
    if (starts.some((x,i) => x < 0 || i > 0 && x <= starts[i-1])) return [];
    const items: TicketTextItem[] = [];
    function add(str: string, col: number, row: number) {
      items.push({str, transform: [1,0,0,1,col*40,-row*10]});
    }
    names.forEach((name,i) => add(name,i,0));
    for (const [index,line] of lines.slice(header+1).entries()) {
      const offset = /\bArrival\s+Day\s*\+\s*([12])\b/i.exec(line.text);
      if (offset) {
        add("Arrival Day+" + offset[1],6,index+1);
        continue;
      }
      const cells = names.map(() => [] as RecognizedLine[]);
      for (const word of line.words) {
        const column = starts.findLastIndex(x => word.bbox.x0 >= x - sample.width * .004);
        if (column >= 0) cells[column].push(word);
      }
      const values = cells.map(words => words.map(w => w.text).join(" ").trim());
      if (/^\d{2}[:.]\d{2}/.test(values[5]) && /^\d{2}[:.]\d{2}/.test(values[6])) {
        for (const col of [5,6]) values[col] = values[col].slice(0,5).replace(".",":");
        values[4] = values[4].replace(/^O(?=\d)/i,"0");
        const normalize = (v: string) => v.toUpperCase().replace(/[\s.,]+/g,"").replace(/^([A-Z0-9]{2})([0-9O]{1,4})$/, (_,prefix:string,digits:string) => prefix + digits.replace(/O/g,"0"));
        let flight = normalize(values[2]);
        if (!/^[A-Z0-9]{2}\d{1,4}$/.test(flight) && cells[2].length) {
          const words = cells[2], first = words[0].bbox, last = words[words.length-1].bbox;
          const pad = Math.ceil((first.y1-first.y0)*.35);
          const crop = cropRegion(sample, first.x0-pad,first.y0-pad,last.x1+pad,last.y1+pad);
          if (crop) {
            const {result: padded, context} = canvas(crop.width+24,crop.height+24);
            context.drawImage(crop,12,12);
            try {
              await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_WORD,tessedit_char_whitelist:"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"});
              flight = normalize((await abortable(worker.recognize(padded),signal)).data.text);
            } finally { crop.width=crop.height=padded.width=padded.height=0; }
          }
        }
        values[2] = /^[A-Z0-9]{2}\d{1,4}$/.test(flight) ? flight : "Voo por confirmar";
        values[7] = values[7].split(/\s/)[0];
      }
      for (const col of [0,1]) values[col] = values[col].replace(/[!.|]+$/,"");
      values.forEach((value,col) => { if (value) add(value,col,index+1); });
    }
    return items;
  } finally {
    sample.width=sample.height=0;
    if (!signal.aborted) await worker.setParameters({tessedit_pageseg_mode:PSM.AUTO,tessedit_char_whitelist:""});
  }
}

export async function scanBookingDocument(file: File, signal: AbortSignal, onProgress: (message: string) => void, ticketPages?: TicketTextItem[][]) {
  if (!file.size || file.size > identityFileLimit || !identityFileTypes.includes(file.type)) {
    throw new Error("Seleciona um PDF, JPG, PNG ou WebP com até 15 MB.");
  }
  let worker: OcrWorker | undefined;
  try {
    onProgress("A preparar o documento…");
    const pages = file.type === "application/pdf"
      ? pdfPages(file, 10, "Para usar OCR, divide o PDF em ficheiros de até 10 páginas.", signal)
      : [{ image: await imagePage(file), text: "", number: 1, count: 1 }];
    const text: string[] = [];
    for await (const page of pages) {
      try {
        signal.throwIfAborted();
        if (!worker) {
          onProgress("A carregar o leitor de documentos…");
          const { PSM } = await import("tesseract.js");
          worker = await createDocumentWorker(signal);
          await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
        }
        onProgress(`A ler página ${page.number} de ${page.count}…`);
        const reading = await abortable(worker.recognize(page.image, {}, { text: true, blocks: true }), signal);
        let pageText = reading.data.text;
        if (ticketPages && /Electronic\s+Ticket|\bFrom\s+To\s+Flight\b/i.test(pageText)) {
          ticketPages.push(await scanTicketTable(worker, page.image, signal));
        }
        if (/Departure\s+\d{1,2}\s*[A-Za-z]{3}/i.test(pageText) && reading.data.blocks) {
          const lines = reading.data.blocks.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines));
          for (const line of lines) {
            const match = /booking reference\s*:\s*([A-Z0-9]+)/i.exec(line.text);
            if (!match || match[1].length === 6) continue;
            const word = line.words.find(word => word.text === match[1]);
            if (!word) continue;
            const { x0, y0, x1, y1 } = word.bbox;
            const width = x1 - x0, height = y1 - y0;
            if (width <= 0 || height <= 0 || width > 500) continue;
            const { result, context } = canvas(width * 3 + 30, height * 3 + 30);
            const { PSM } = await import("tesseract.js");
            try {
              context.fillStyle = "white";
              context.fillRect(0, 0, result.width, result.height);
              context.drawImage(page.image, x0, y0, width, height, 15, 15, width * 3, height * 3);
              await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_WORD, tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789" });
              const retry = await abortable(worker.recognize(result), signal);
              const code = retry.data.text.trim();
              if (/^[A-Z0-9]{6}$/.test(code)) line.text = line.text.replace(match[0], "Booking reference: " + code);
            } finally {
              result.width = result.height = 0;
              if (!signal.aborted) await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, tessedit_char_whitelist: "" });
            }
          }
          const headers = lines.filter(line => /Departure\s+\d{1,2}\s*[A-Za-z]{3}/i.test(line.text))
            .sort((a, b) => a.bbox.y0 - b.bbox.y0);
          if (headers.length) {
            const groups = headers.map(() => [] as typeof lines);
            for (const line of lines) {
              const center = (line.bbox.y0 + line.bbox.y1) / 2;
              let index = headers.length - 1;
              while (index > 0 && center < headers[index].bbox.y0 - 6) index--;
              groups[index].push(line);
            }
            pageText = groups.map((group, i) => [headers[i], ...group.filter(line => line !== headers[i])
              .sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0)]
              .map(line => line.text.trim()).join("\n")).join("\n");
          }
        }
        text.push(pageText.trim() || page.text);
      } finally {
        page.image.width = page.image.height = 0;
      }
    }
    return text.join("\n");
  } finally {
    if (worker) await worker.terminate().catch(() => {});
  }
}

function isCompleteReading(reading: DocumentReading) {
  return Boolean(reading.document_type && reading.full_name && reading.birth_date && reading.expires_on && reading.document_number);
}

export async function scanClientDocument(
  files: File[], signal: AbortSignal, onProgress: (message: string) => void, onPages: (pages: Blob[]) => void,
) {
  if(files.length<1||files.length>2||files.some(file=>!file.size||file.size>identityFileLimit||!identityFileTypes.includes(file.type))) {
    throw new Error("Escolhe até dois ficheiros JPG, PNG, WebP ou PDF, até 15 MB cada.");
  }
  const pages:ScanPage[]=[];
  let worker:OcrWorker|undefined;
  try {
    onProgress("A preparar o documento…");
    for(const file of files) {
      signal.throwIfAborted();
      if(pages.length>=2) throw new Error("Seleciona até duas páginas ou faces do mesmo documento.");
      if (file.type === "application/pdf") {
        for await (const page of pdfPages(file, 2-pages.length, "Seleciona até duas páginas ou faces do mesmo documento.", signal)) {
          pages.push(page);
        }
      } else pages.push({ image: await imagePage(file), text: "" });
    }
    signal.throwIfAborted();
    const previews = await Promise.all(pages.map(({ image }) => new Promise<Blob>((resolve, reject) => {
      image.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error("Não foi possível mostrar uma das páginas do documento."));
      }, "image/jpeg", 0.94);
    })));
    signal.throwIfAborted();
    onPages(previews);
    onProgress("A carregar o leitor de documentos…");
    const { PSM } = await import("tesseract.js");
    worker = await createDocumentWorker(signal);
    const readings: DocumentReading[] = [];
    const today=lisbonDay(new Date().toISOString());
    for(let index=0;index<pages.length;index++) {
      onProgress("A ler página "+(index+1)+" de "+pages.length+"…");
      await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT,tessedit_char_whitelist:""});
      const { image: page, text } = pages[index];
      const initial = await abortable(worker.recognize(page, {}, {text:true,blocks:true}),signal);
      const scans = [text, initial.data.text].filter(Boolean);
      let best = readIdentityPage(scans, today);
      let orientedPage = page;
      const initialLines = (initial.data.blocks || []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines));
      if ((!best.full_name || !best.expires_on) && best.document_type !== "identity_card") {
        const coverRegion = locatePassportCover(page, initialLines);
        if (coverRegion) {
          try {
            onProgress("A verificar o nome e as datas impressas…");
            // Sparse text preserves the numbering and line boundaries.
            scans.push((await abortable(worker.recognize(coverRegion),signal)).data.text);
            best = readIdentityPage(scans,today);
            if (!best.full_name || !best.expires_on) {
              const {result,context} = canvas(coverRegion.width,coverRegion.height);
              try {
                context.filter = "grayscale(1) contrast(1.4)";
                context.drawImage(coverRegion,0,0);
                scans.push((await abortable(worker.recognize(result),signal)).data.text);
                best = readIdentityPage(scans,today);
              } finally { result.width = result.height = 0; }
            }
          } finally { coverRegion.width = coverRegion.height = 0; }
        }
      }
      const zone = !isCompleteReading(best) && locatePassportZone(page, initialLines);
      try {
        if (zone) {
          onProgress("A ler a zona inferior do passaporte…");
          try {
            await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_BLOCK,tessedit_char_whitelist:"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<"});
            const balanced = balanceZoneLighting(zone);
            try {
              for (const angle of [0, 2, -2]) {
                const sample = angle === 0 ? balanced : rotatePage(balanced, angle);
                try {
                  scans.push((await abortable(worker.recognize(sample),signal)).data.text);
                  best = readIdentityPage(scans,today);
                } finally { if (sample !== balanced) sample.width = sample.height = 0; }
                if (isCompleteReading(best)) break;
              }
            } finally { balanced.width = balanced.height = 0; }
          } finally { zone.width = zone.height = 0; }
        }
        if (!best.full_name && !best.document_number && (!best.birth_date || !best.expires_on)) {
          if (zone) await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT,tessedit_char_whitelist:""});
          for (const angle of [90, -90, 180] as const) {
            onProgress("A verificar a orientação do documento…");
            const rotated = rotatePage(page,angle);
            try {
              const rotatedText = (await abortable(worker.recognize(rotated),signal)).data.text;
              const reading = readIdentityPage([text,rotatedText],today);
              if (missingIdentityFields(reading).length >= missingIdentityFields(best).length) continue;
              if (orientedPage !== page) {orientedPage.width=0;orientedPage.height=0;}
              orientedPage = rotated;
              best = reading;
              scans.splice(0,scans.length,...[text,rotatedText].filter(Boolean));
              if (isCompleteReading(best)) break;
            } finally {
              if (orientedPage !== rotated) {rotated.width=0;rotated.height=0;}
            }
          }
        }
        if (!isCompleteReading(best)) {
          onProgress("A verificar os campos do documento…");
          let passportNumbers: string[] = [];
          const screenshot = trimScreenshotBars(orientedPage);
          if (screenshot) {
            try {
              passportNumbers = orientedPage === page && readPortuguesePassportCover(scans)
                ? await readPrintedPortugueseNumber(worker, PSM.SPARSE_TEXT, page,
                    (initial.data.blocks || []).flatMap(block => block.paragraphs.flatMap(paragraph =>
                      paragraph.lines.filter(line => line.text.trim() === "PRT").map(line => line.bbox))), signal)
                : [];
              best = await readMachineZone(worker,PSM.SINGLE_BLOCK,screenshot,scans,best,today,signal,passportNumbers);
            } finally { screenshot.width=0; screenshot.height=0; }
          }
          await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT,tessedit_char_whitelist:""});
          const cropped = isCompleteReading(best) ? null : trimPageMargins(orientedPage);
          if (cropped) {
            try {
              const cropText = (await abortable(worker.recognize(cropped),signal)).data.text;
              scans.push(cropText);
              best = readIdentityPage(scans,today,passportNumbers);
              if (!isCompleteReading(best)) best = await readMachineZone(worker,PSM.SINGLE_BLOCK,cropped,scans,best,today,signal,passportNumbers);
            } finally { cropped.width=0; cropped.height=0; }
          }
          if (!isCompleteReading(best)) best = await readMachineZone(worker,PSM.SINGLE_BLOCK,orientedPage,scans,best,today,signal,passportNumbers);
        }
        // The text detector can miss every numbered line when glare or the
        // fold between passport pages dominates the initial image. Geometric
        // crops are a last resort independent of those detected bounding boxes.
        if (!isCompleteReading(best) && best.document_type !== "identity_card") {
          best = await recoverPassportRegions(worker, PSM, orientedPage, scans, best, today, signal, onProgress);
        }
        readings.push(best);
      } finally {
        if (orientedPage !== page) {orientedPage.width=0;orientedPage.height=0;}
      }
    }
    return combineIdentityPages(readings);
  } finally {
    if(worker) await worker.terminate().catch(()=>{});
    for(const { image } of pages) {image.width=0;image.height=0;}
  }
}

// A contrast-normalized grayscale copy helps with the shadow across the
// printed passport and MRZ. No image leaves the browser.
function normalizePassportCrop(sample: HTMLCanvasElement) {
  const {result, context} = canvas(sample.width, sample.height);
  context.drawImage(sample, 0, 0);
  const image = context.getImageData(0, 0, result.width, result.height);
  const histogram = new Uint32Array(256);
  const data = image.data;
  for (let pixel = 0; pixel < data.length; pixel += 4) {
    const gray = Math.round(.299 * data[pixel] + .587 * data[pixel+1] + .114 * data[pixel+2]);
    data[pixel] = data[pixel+1] = data[pixel+2] = gray;
    histogram[gray]++;
  }
  const total = data.length / 4;
  let low = 0, high = 255, count = 0;
  while (low < 255 && (count += histogram[low]) < total * .02) low++;
  count = 0;
  while (high > 0 && (count += histogram[high]) < total * .02) high--;
  if (high - low > 10) for (let pixel = 0; pixel < data.length; pixel += 4) {
    const gray = Math.round((data[pixel] - low) * 255 / (high - low));
    data[pixel] = data[pixel+1] = data[pixel+2] = gray;
  }
  context.putImageData(image, 0, 0);
  return result;
}

async function recoverPassportRegions(worker: OcrWorker, modes: typeof import("tesseract.js").PSM,
  page: HTMLCanvasElement, scans: string[], reading: DocumentReading, today: string,
  signal: AbortSignal, onProgress: (message: string) => void) {
  let best = reading;
  // Retain every original reading; only adopt a fallback which adds evidence
  // without deleting or contradicting previously recognized fields.
  function consider(text: string) {
    const candidate = readIdentityPage([...scans, text], today);
    const keys = Object.keys(best) as (keyof DocumentReading)[];
    const compatible = keys.every(key => !best[key] || (key === "full_name"
      ? String(best[key]).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase() === String(candidate[key]).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
      : best[key] === candidate[key]));
    // Keep agreeing scans even if they do not yet add a field, since the
    // cover and the machine-readable zone establish evidence together.
    if (compatible) {
      scans.push(text);
      best = candidate;
    }
  }
  const samples = [
    {box:[.12,.015,.77,.275], mode:modes.SPARSE_TEXT, machine:false, normalize:false},
    {box:[.10,0,.80,.36], mode:modes.SPARSE_TEXT, machine:false, normalize:true},
    {box:[.10,.06,.80,.38], mode:modes.SPARSE_TEXT, machine:false, normalize:true},
    {box:[.06,.73,.96,.96], mode:modes.SINGLE_BLOCK, machine:true, normalize:true},
    {box:[.06,.77,.96,.96], mode:modes.SINGLE_BLOCK, machine:true, normalize:true},
    {box:[.06,.68,.96,.98], mode:modes.SINGLE_BLOCK, machine:true, normalize:true},
  ];
  for (const {box:[left,top,right,bottom], mode,machine,normalize} of samples) {
    signal.throwIfAborted();
    if (isCompleteReading(best)) break;
    if (!machine && best.full_name && best.birth_date && best.expires_on) continue;
    if (machine && best.document_number && best.document_type) continue;
    onProgress(machine ? "A verificar os dígitos de controlo do passaporte…" : "A ler os campos impressos separadamente…");
    const width = page.width * (right-left);
    const cropped = cropRegion(page,page.width*left,page.height*top,page.width*right,page.height*bottom,Math.min(2,2000/width));
    if (!cropped) continue;
    const sample = normalize ? normalizePassportCrop(cropped) : cropped;
    try {
      await worker.setParameters({tessedit_pageseg_mode:mode,tessedit_char_whitelist:machine?"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<":""});
      consider((await abortable(worker.recognize(sample),signal)).data.text);
    } finally { cropped.width=cropped.height=sample.width=sample.height=0; }
  }
  return best;
}

async function readMachineZone(worker: OcrWorker, mode: OcrPageMode, page: HTMLCanvasElement, scans: string[], reading: DocumentReading, today: string, signal: AbortSignal, passportNumbers: string[] = []) {
  let best = reading;
  // Start with the MRZ itself so the printed fields above it do not interfere.
  // The wider crop also covers photos with extra space beneath the document.
  await worker.setParameters({tessedit_pageseg_mode:mode,tessedit_char_whitelist:"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<"});
  const zoom = Math.min(2, 2400 / page.width);
  const crops = [
    { start: 0.85, scale: zoom },
    { start: 0.85, scale: zoom, contrast: true },
    { start: 0.85, scale: 1 },
    { start: 0.88, scale: zoom },
    { start: 0.82, scale: zoom, contrast: true },
    { start: 0.55, scale: 1 },
  ];
  for (const { start, scale, contrast } of crops) {
    const top = Math.floor(page.height * start);
    const height = page.height - top;
    const {result,context} = canvas(page.width * scale, height * scale);
    try {
      if (contrast) context.filter = "grayscale(1) contrast(1.6)";
      context.drawImage(page,0,top,page.width,height,0,0,result.width,result.height);
      scans.push((await abortable(worker.recognize(result),signal)).data.text);
      best = readIdentityPage(scans, today, passportNumbers);
    } finally {result.width=0;result.height=0;}
    if (isCompleteReading(best)) break;
  }
  return best;
}
