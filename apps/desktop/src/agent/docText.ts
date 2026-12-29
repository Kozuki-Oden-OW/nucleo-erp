// Texto de un documento, leído en este computador (D-LECTURA-01). Un PDF se lee con pdf.js, que
// entiende las fuentes con tabla propia (las cotizaciones de NÚCLEO y casi todo PDF moderno). Una
// página sin texto —una orden de compra escaneada— se dibuja y se lee con OCR (Tesseract, español).
// Nada sale del computador: el motor y el idioma vienen con NÚCLEO y se cargan solo cuando se usan.
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

/** Con menos letras que esto, una página se trata como imagen. */
const MIN_CHARS = 12;
/** Páginas que se leen con OCR de una vez: cada una toma unos segundos. */
export const OCR_PAGES = 6;
/** Tope de tiempo del OCR en una llamada (ms): lo que falte se pide con «pagina». */
const OCR_BUDGET = 75_000;
/** Ancho en puntos al que se dibuja una página para el OCR (unos 200 puntos por pulgada). */
const OCR_WIDTH = 1700;

export interface DocText {
  text: string;
  pages: number;
  /** Páginas leídas con OCR (su texto puede traer errores). */
  ocr: number[];
  /** Primera página que quedó sin leer, si no alcanzó el tiempo. */
  next: number | null;
}

/** Lee la imagen de una página o de una foto. */
export type Recognizer = (image: HTMLCanvasElement | Blob) => Promise<string>;

/** Motores reemplazables: las pruebas ponen los suyos. */
export const engines = {
  async pdf(bytes: Uint8Array): Promise<PDFDocumentProxy> {
    const [lib, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib.getDocument({ data: bytes, wasmUrl: `${base()}lectura/`, isEvalSupported: false, enableXfa: false, verbosity: 0 } as Parameters<typeof lib.getDocument>[0]).promise;
  },
  /** Abre el OCR; se cierra al terminar para no ocupar memoria. */
  async ocr(): Promise<{ read: Recognizer; close: () => Promise<void> }> {
    const { createWorker, OEM } = await import("tesseract.js");
    const w = await createWorker("spa", OEM.LSTM_ONLY, {
      workerPath: `${base()}lectura/worker.min.js`, corePath: `${base()}lectura/tesseract-core-simd-lstm.wasm.js`, langPath: `${base()}lectura`,
      workerBlobURL: false, gzip: true, cacheMethod: "none",
    });
    return { read: async (img) => (await w.recognize(img)).data.text, close: async () => { await w.terminate(); } };
  },
};

function base(): string {
  const b = new URL(import.meta.env.BASE_URL || "/", window.location.href).href;
  return b.endsWith("/") ? b : `${b}/`;
}

/** Une los trozos de una página respetando los saltos de línea y los espacios entre columnas. */
async function pageText(page: PDFPageProxy): Promise<string> {
  const { items } = await page.getTextContent();
  let out = "";
  for (const it of items) if ("str" in it) out += it.str + (it.hasEOL ? "\n" : "");
  return tidy(out);
}

export function tidy(t: string): string {
  return t.replace(/\r/g, "").replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function drawn(page: PDFPageProxy): Promise<HTMLCanvasElement> {
  const one = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(4, OCR_WIDTH / Math.max(1, one.width)) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvas;
}

const letters = (t: string) => (t.match(/[\p{L}\p{N}]/gu) ?? []).length;

/** Lo ya leído: continuar un texto largo («desde») no repite el OCR. */
let last: { key: string; doc: DocText } | null = null;
const keyOf = (b: Uint8Array, from: number) => `${b.length}:${from}:${b.slice(0, 64).join()}:${b.slice(-64).join()}`;

/** Texto de un PDF desde la página `from`. Las páginas escaneadas se leen con OCR. */
export async function readPdf(bytes: Uint8Array, from = 1): Promise<DocText> {
  const key = keyOf(bytes, from);
  if (last?.key === key) return last.doc;
  // pdf.js se queda con los bytes: se le entrega una copia.
  const doc = await engines.pdf(bytes.slice());
  const out: DocText = { text: "", pages: doc.numPages, ocr: [], next: null };
  let ocr: Awaited<ReturnType<typeof engines.ocr>> | null = null;
  const parts: string[] = [];
  const started = Date.now();
  try {
    for (let i = Math.max(1, from); i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      let text = await pageText(page).catch(() => "");
      if (letters(text) < MIN_CHARS) {
        if (out.ocr.length >= OCR_PAGES || Date.now() - started > OCR_BUDGET) { out.next = i; break; }
        ocr ??= await engines.ocr();
        const seen = tidy(await ocr.read(await drawn(page)));
        if (letters(seen) > letters(text)) { text = seen; out.ocr.push(i); }
      }
      if (text) parts.push(doc.numPages > 1 ? `[Página ${i}]\n${text}` : text);
    }
  } finally {
    await ocr?.close().catch(() => {});
    await doc.loadingTask.destroy().catch(() => {});
  }
  out.text = parts.join("\n\n");
  last = { key, doc: out };
  return out;
}

/** Texto de una foto o un escaneo en JPG o PNG. */
export async function readImage(bytes: Uint8Array): Promise<DocText> {
  const key = keyOf(bytes, 0);
  if (last?.key === key) return last.doc;
  const ocr = await engines.ocr();
  try {
    const text = tidy(await ocr.read(new Blob([bytes as BlobPart])));
    const doc: DocText = { text, pages: 1, ocr: text ? [1] : [], next: null };
    last = { key, doc };
    return doc;
  } finally { await ocr.close().catch(() => {}); }
}

export function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Aviso para quien lee: qué páginas vienen de OCR y qué falta. */
export function readNotes(d: DocText): string[] {
  const list = (n: number[]) => (n.length > 1 ? `las páginas ${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}` : `la página ${n[0]}`);
  return [
    ...(d.ocr.length ? [`[Escaneado: ${d.pages > 1 ? `${list(d.ocr)} se ${d.ocr.length > 1 ? "leyeron" : "leyó"}` : "se leyó"} con reconocimiento de texto en este computador. Puede traer errores: revisa números, RUT y montos contra el documento antes de usarlos.]`] : []),
    ...(d.next ? [`[Falta leer desde la página ${d.next} de ${d.pages}: pídelo con pagina=${d.next}.]`] : []),
  ];
}

/** Archivo que entrega el backend: texto directo, un PDF o una imagen. */
export interface ReadableFile { text?: string | null; pdf_b64?: string | null; image_b64?: string | null }

/** Texto de cualquier archivo legible, con sus avisos. `null`: no hay nada que leer. */
export async function readFile(f: ReadableFile, page = 1): Promise<{ text: string; notes: string[] } | null> {
  if (typeof f.text === "string") return { text: f.text, notes: [] };
  const d = f.pdf_b64 ? await readPdf(fromBase64(f.pdf_b64), page) : f.image_b64 ? await readImage(fromBase64(f.image_b64)) : null;
  return d?.text.trim() ? { text: d.text, notes: readNotes(d) } : null;
}
