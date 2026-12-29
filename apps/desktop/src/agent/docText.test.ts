// Lectura de documentos (D-LECTURA-01) con motores de prueba: qué página se lee con OCR y qué se avisa.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { engines, OCR_PAGES, readFile } from "./docText";

const real = { ...engines };
const pdfOf = (pages: string[]) => (async () => ({
  numPages: pages.length, loadingTask: { destroy: async () => {} },
  getPage: async (i: number) => ({
    getTextContent: async () => ({ items: pages[i - 1]!.split("\n").filter(Boolean).map((str) => ({ str, hasEOL: true })) }),
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
    render: () => ({ promise: Promise.resolve() }),
  }),
})) as unknown as typeof engines.pdf;
let n = 0;
const b64 = () => btoa(`archivo ${n++}`);
let reads = 0, closed = 0;

beforeEach(() => {
  reads = 0; closed = 0;
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0 }) });
  engines.ocr = async () => ({ read: async () => { reads++; return `RUT 69.010.002-9\nPágina leída ${reads}`; }, close: async () => { closed++; } });
});
afterEach(() => { Object.assign(engines, real); vi.unstubAllGlobals(); });

describe("leer un documento", () => {
  it("un PDF con texto no usa el OCR", async () => {
    engines.pdf = pdfOf(["COTIZACIÓN N° 1623\nTotal $119.000"]);
    expect(await readFile({ pdf_b64: b64() })).toEqual({ text: "COTIZACIÓN N° 1623\nTotal $119.000", notes: [] });
    expect(reads).toBe(0);
  });

  it("solo las páginas escaneadas pasan por el OCR, y se avisa cuáles", async () => {
    engines.pdf = pdfOf(["Orden de compra con texto", "", "Condiciones generales"]);
    const r = (await readFile({ pdf_b64: b64() }))!;
    expect(r.text).toMatch(/\[Página 2\]\nRUT 69\.010\.002-9/);
    expect(r.notes.join()).toMatch(/la página 2 se leyó con/);
    expect([reads, closed]).toEqual([1, 1]);
  });

  it("un escaneo largo se lee por partes y dice desde dónde seguir", async () => {
    engines.pdf = pdfOf(Array.from({ length: OCR_PAGES + 2 }, () => ""));
    const file = { pdf_b64: b64() };
    const r = (await readFile(file))!;
    expect(r.notes.at(-1)).toContain(`pagina=${OCR_PAGES + 1}`);
    // Continuar el mismo texto no repite el OCR; seguir desde otra página, sí.
    await readFile(file);
    expect(reads).toBe(OCR_PAGES);
    expect((await readFile(file, OCR_PAGES + 1))!.notes.join()).not.toMatch(/Falta leer/);
  });

  it("una foto se lee, un texto pasa tal cual y lo que no trae nada es null", async () => {
    expect((await readFile({ image_b64: b64() }))!.notes[0]).toMatch(/Puede traer errores/);
    expect(await readFile({ text: "a;b\n1;2" })).toEqual({ text: "a;b\n1;2", notes: [] });
    expect(await readFile({})).toBeNull();
    engines.ocr = async () => ({ read: async () => "  ", close: async () => {} });
    expect(await readFile({ image_b64: b64() })).toBeNull();
  });
});
