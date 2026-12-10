import { describe, expect, it, vi } from "vitest";
import type { Backend, BrowserControl, BrowserPage } from "../data";
import { fichaGaps, giroText, lookupSii, morePages, normalizeRut, parseActivities, parseTaxpayer, proposeGiro } from "./rutLookup";

// Texto tal como lo entrega el Navegador de NÚCLEO para la consulta del SII (10-12-2026).
const RESPUESTA = `CONSULTAR SITUACIÓN TRIBUTARIA DE TERCEROS
Nombre o Razón Social: VIVERO Y JARDIN PUMAHUIDA LTDA
RUT Contribuyente: 78883420-9

Fecha de realización de la consulta: 10-12-2026 11:45:25

Contribuyente presenta Inicio de Actividades: SI
Fecha de Inicio de Actividades: 29-07-1996

Contribuyente autorizado para declarar y pagar sus impuestos en moneda extranjera: NO

Contribuyente es Empresa de Menor Tamaño (según Ley N°20.416) : SI

VER ACTIVIDADES ECONÓMICAS VIGENTES

Observación:

Recomendación General

Como recomendación general…`;

const PAGINA_1 = `Buscar
# Actividades Económicas vigentes Código Categoría Afecta IVA Fecha
1 CULTIVO DE PLANTAS VIVAS INCLUIDA LA PRODUCCION EN VIVEROS (EXCEPTO VIVEROS FORESTALES) 013000 Primera Si 23-06-2020
2 VENTA AL POR MENOR DE LIBROS EN COMERCIOS ESPECIALIZADOS 476101 Primera Si 08-08-2011
3 VENTA AL POR MENOR DE FLORES, PLANTAS, ARBOLES, SEMILLAS Y ABONOS EN COMERCIOS ESPECIALIZADOS 477397 Primera Si 29-07-1996
Mostrando del 1 a 3 de 4 registros.
Anterior
1
2
Siguiente`;
const PAGINA_2 = `# Actividades Económicas vigentes Código Categoría Afecta IVA Fecha
4 ACTIVIDADES DE PAISAJISMO, SERVICIOS DE JARDINERIA Y SERVICIOS CONEXOS 813000 Primera Si 27-05-2021
Mostrando del 4 a 4 de 4 registros.`;

describe("RUT", () => {
  it("valida el dígito verificador y da formato con puntos", () => {
    expect(normalizeRut("65200331-1")).toBe("65.200.331-1");
    expect(normalizeRut("78.883.420-9")).toBe("78.883.420-9");
    expect(normalizeRut("77334963-0")).toBe("77.334.963-0");
    expect(normalizeRut("65200331-2")).toBeNull();
    expect(normalizeRut("hola")).toBeNull();
  });
});

describe("lectura de la consulta del SII", () => {
  it("saca razón social, inicio de actividades y tamaño", () => {
    const t = parseTaxpayer(RESPUESTA)!;
    expect(t.name).toBe("VIVERO Y JARDIN PUMAHUIDA LTDA");
    expect(t.rut).toBe("78.883.420-9");
    expect(t.started).toBe(true);
    expect(t.started_on).toBe("29-07-1996");
    expect(t.small_business).toBe(true);
    expect(t.observation).toBe("");
    expect(parseTaxpayer("Ingrese Rut del Contribuyente:")).toBeNull();
  });

  it("lee la tabla de actividades y sabe si hay otra página", () => {
    const a = parseActivities(PAGINA_1);
    expect(a).toHaveLength(3);
    expect(a[2]).toEqual({ name: "VENTA AL POR MENOR DE FLORES, PLANTAS, ARBOLES, SEMILLAS Y ABONOS EN COMERCIOS ESPECIALIZADOS", code: "477397", category: "Primera", vat: true, since: "29-07-1996" });
    expect(morePages(PAGINA_1)).toBe(true);
    expect(morePages(PAGINA_2)).toBe(false);
  });

  it("propone el giro desde la actividad más antigua, en 40 caracteres y sin cortar palabras", () => {
    expect(proposeGiro(parseActivities(PAGINA_1))).toBe("Venta al por menor de flores, plantas");
    expect(giroText("FUNDACIONES Y CORPORACIONES; ASOCIACIONES QUE PROMUEVEN ACTIVIDADES CULTURALES O RECREATIVAS")).toBe("Fundaciones y corporaciones");
    expect(giroText("HOSPITALES")).toBe("Hospitales");
    for (const a of parseActivities(PAGINA_1)) expect(giroText(a.name).length).toBeLessThanOrEqual(40);
  });

  it("dice qué le falta a la ficha", () => {
    const t = { ...parseTaxpayer(RESPUESTA)!, activities: [], giro: "Venta al por menor de flores, plantas" };
    const gaps = fichaGaps({ name: "Vivero y Jardín Pumahuida Ltda", business_activity: null, address: null, commune: null, city: null }, t);
    expect(gaps.map((g) => g.label)).toEqual(["giro", "dirección", "comuna", "ciudad"]);
  });
});

/** Un Navegador de NÚCLEO falso que recorre la consulta como lo hace el SII. */
function fakeBrowser() {
  let page = "espera";
  const frame = (text: string, controls: BrowserControl[]): BrowserPage => ({ url: "", frames: [{ path: "", href: "", title: "", type: "", text, controls }] });
  const pages: Record<string, () => BrowserPage> = {
    espera: () => ({ ...frame("Pronto será tu turno", [{ n: 1, k: "botón", l: "Identificador de fila" }]), url: "https://salaespera.sii.cl/" }),
    form: () => frame("Ingrese Rut del Contribuyente:", [{ n: 8, k: "campo", l: "12.345.678-9" }, { n: 10, k: "botón", l: "Consultar Situación Tributaria" }]),
    res: () => frame(RESPUESTA, [{ n: 45, k: "botón", l: "VER ACTIVIDADES ECONÓMICAS VIGENTES", v: "cerrado" }]),
    act1: () => frame(`${RESPUESTA}\n${PAGINA_1}`, [{ n: 55, k: "enlace", l: "Siguiente" }]),
    act2: () => frame(`${RESPUESTA}\n${PAGINA_2}`, [{ n: 55, k: "enlace", l: "Siguiente", d: 1 }]),
  };
  let reads = 0;
  const written: string[] = [];
  const backend = {
    browserOpen: vi.fn(async () => ({ open: true, url: "", loading: false, blocked: null, downloads: [], folder: "" })),
    browserRead: vi.fn(async () => {
      if (page === "espera" && ++reads > 1) page = "form";
      return { state: { open: true, url: "", loading: false, blocked: null, downloads: [], folder: "" }, page: pages[page]!() };
    }),
    browserAct: vi.fn(async (op: string, n: number | null, text?: string | null) => {
      if (op === "escribir") written.push(text ?? "");
      if (op === "clic" && n === 10) page = "res";
      if (op === "clic" && n === 45) page = "act1";
      if (op === "clic" && n === 55) page = "act2";
      return { state: { open: true, url: "", loading: false, blocked: null, downloads: [], folder: "" }, result: { ok: "listo" } };
    }),
  } as unknown as Backend;
  return { backend, written };
}

describe("consulta en el Navegador de NÚCLEO", () => {
  it("espera la sala de espera, consulta el RUT y junta las actividades de todas las páginas", async () => {
    vi.useFakeTimers();
    const { backend, written } = fakeBrowser();
    const done = lookupSii(backend, "788834209", { timeoutMs: 60_000 });
    await vi.runAllTimersAsync();
    const t = await done;
    vi.useRealTimers();
    expect(written).toEqual(["78.883.420-9"]);
    expect(t.name).toBe("VIVERO Y JARDIN PUMAHUIDA LTDA");
    expect(t.activities.map((a) => a.code)).toEqual(["013000", "476101", "477397", "813000"]);
    expect(t.giro).toBe("Venta al por menor de flores, plantas");
  });

  it("rechaza un RUT con el dígito equivocado sin abrir el navegador", async () => {
    const { backend } = fakeBrowser();
    await expect(lookupSii(backend, "78883420-1")).rejects.toThrow(/no es un RUT válido/);
    expect(backend.browserOpen).not.toHaveBeenCalled();
  });
});
