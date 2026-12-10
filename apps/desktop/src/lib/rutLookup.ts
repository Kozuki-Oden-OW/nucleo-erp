/**
 * Datos de un contribuyente por su RUT, para completar la ficha de un cliente antes de facturarle.
 *
 * Fuente: la consulta pública «Situación tributaria de terceros» del SII (www2.sii.cl/stc/noauthz),
 * abierta en el Navegador de NÚCLEO (regla del negocio: las tareas en sitios web se hacen solo en
 * ese navegador). Entrega razón social, inicio de actividades, si es empresa de menor tamaño y las
 * actividades económicas vigentes (de ahí sale el giro). El SII no publica la dirección: esa la da
 * el cliente (su orden de compra, su correo) o el formulario de factura del SII con sesión iniciada.
 *
 * Solo lee: no hace clic en nada que emita, envíe o cambie datos en el sitio. Si el SII pone una
 * sala de espera, espera su turno; si apareciera un captcha, se detiene y lo dice (no se resuelve).
 */
import type { Backend, BrowserControl, BrowserPage } from "../data";

export const STC_URL = "https://www2.sii.cl/stc/noauthz";
/** Largo máximo del giro del receptor en el documento (GiroRecep). */
export const GIRO_MAX = 40;

export interface SiiActivity { code: string; name: string; category: string; vat: boolean; since: string }
export interface SiiTaxpayer {
  rut: string;
  name: string;
  /** Fecha de la consulta en el SII (dd-mm-aaaa hh:mm:ss). */
  consulted: string;
  started: boolean | null;
  started_on: string | null;
  small_business: boolean | null;
  activities: SiiActivity[];
  /** Observaciones que informa el SII (vacío si no hay). */
  observation: string;
  /** Giro propuesto para la factura, desde la actividad más antigua y en el largo que acepta el SII. */
  giro: string;
}

/* ───── RUT ───── */

/** Dígito verificador (módulo 11). */
export function rutDv(body: string): string {
  let sum = 0;
  let mul = 2;
  for (let i = body.length - 1; i >= 0; i--) {
    sum += Number(body[i]) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const r = 11 - (sum % 11);
  return r === 11 ? "0" : r === 10 ? "K" : String(r);
}

/** «65200331-1», «65.200.331-1» o «652003311» → «65.200.331-1». null si no es un RUT válido. */
export function normalizeRut(input: string): string | null {
  const s = input.replace(/[.\s-]/g, "").toUpperCase();
  const m = /^(\d{1,8})([\dK])$/.exec(s);
  if (!m || rutDv(m[1]!) !== m[2]) return null;
  return `${m[1]!.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${m[2]}`;
}

/* ───── Lectura de la página ───── */

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const pageText = (p: BrowserPage) => (p.frames ?? []).map((f) => f.text).join("\n");
const pageControls = (p: BrowserPage) => (p.frames ?? []).flatMap((f) => f.controls);
const findControl = (p: BrowserPage, label: string, kind?: string): BrowserControl | undefined =>
  pageControls(p).find((c) => (!kind || c.k === kind) && fold(c.l).includes(fold(label)));

function after(text: string, label: string): string | null {
  const line = text.split("\n").find((l) => fold(l).startsWith(fold(label)));
  if (!line) return null;
  const i = line.indexOf(":");
  return i < 0 ? null : line.slice(i + 1).trim();
}
const yesNo = (v: string | null) => (v === null ? null : /^s[ií]/i.test(v) ? true : /^no/i.test(v) ? false : null);

/** Datos generales de la respuesta de la consulta (sin las actividades). */
export function parseTaxpayer(text: string): Omit<SiiTaxpayer, "activities" | "giro"> | null {
  const name = after(text, "Nombre o Razón Social");
  const rut = after(text, "RUT Contribuyente");
  if (!name || !rut) return null;
  // Lo que viene entre «Observación:» y «Recomendación General» (vacío si no hay observaciones).
  const lines = text.split("\n");
  const o = lines.findIndex((l) => fold(l).startsWith("observacion"));
  const r = lines.findIndex((l, i) => i > o && fold(l).startsWith("recomendacion general"));
  const observation = o < 0 ? "" : [lines[o]!.slice(lines[o]!.indexOf(":") + 1), ...lines.slice(o + 1, r < 0 ? o + 1 : r)].join(" ").replace(/\s+/g, " ").trim();
  return {
    rut: normalizeRut(rut) ?? rut,
    name,
    consulted: after(text, "Fecha de realización de la consulta") ?? "",
    started: yesNo(after(text, "Contribuyente presenta Inicio de Actividades")),
    started_on: after(text, "Fecha de Inicio de Actividades"),
    small_business: yesNo(after(text, "Contribuyente es Empresa de Menor Tamaño")),
    observation,
  };
}

const ACT_ROW = /^\s*\d+\s+(.+?)\s+(\d{6})\s+(\S+)\s+(Si|No)\s+(\d{2}-\d{2}-\d{4})\s*$/i;

/** Filas de la tabla «Actividades Económicas vigentes». */
export function parseActivities(text: string): SiiActivity[] {
  return text.split("\n").flatMap((l) => {
    const m = ACT_ROW.exec(l);
    return m ? [{ name: m[1]!.trim(), code: m[2]!, category: m[3]!, vat: /^s/i.test(m[4]!), since: m[5]! }] : [];
  });
}

/** «Mostrando del 1 a 5 de 6 registros» → quedan más páginas. */
export function morePages(text: string): boolean {
  const m = /mostrando del \d+ a (\d+) de (\d+)/i.exec(fold(text));
  return !!m && Number(m[1]) < Number(m[2]);
}

const SMALL = new Set(["a", "al", "de", "del", "el", "en", "la", "las", "los", "o", "por", "y", "e", "u", "n.c.p."]);

/** «VENTA AL POR MENOR DE FLORES, PLANTAS…» → «Venta al por menor de flores, plantas» (≤ 40 caracteres, sin cortar palabras). */
export function giroText(activity: string, max = GIRO_MAX): string {
  const lower = activity.trim().replace(/\s+/g, " ").toLowerCase();
  const sentence = lower.charAt(0).toUpperCase() + lower.slice(1);
  if (sentence.length <= max) return sentence;
  const words = sentence.split(" ");
  let out = "";
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > max) break;
    out = next;
  }
  // Sin conectores ni comas colgando al final.
  let parts = out.replace(/[,;:(]+$/, "").split(" ");
  while (parts.length > 1 && SMALL.has(parts[parts.length - 1]!.replace(/[,;]$/, ""))) parts = parts.slice(0, -1);
  return parts.join(" ").replace(/[,;:(]+$/, "") || sentence.slice(0, max).trim();
}

const toOrd = (d: string) => { const [dd, mm, yy] = d.split("-"); return `${yy}${mm}${dd}`; };

/** El giro de la factura: la actividad más antigua (con la que inició), en el largo que acepta el SII. */
export function proposeGiro(acts: SiiActivity[]): string {
  if (!acts.length) return "";
  const first = [...acts].sort((a, b) => toOrd(a.since).localeCompare(toOrd(b.since)))[0]!;
  return giroText(first.name);
}

/* ───── Consulta en el Navegador de NÚCLEO ───── */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface LookupOptions {
  /** Tiempo máximo esperando la sala de espera y las respuestas del SII. */
  timeoutMs?: number;
  onStep?: (step: string) => void;
}

/** Consulta el RUT en «Situación tributaria de terceros» del SII, en el Navegador de NÚCLEO. */
export async function lookupSii(backend: Backend, rutInput: string, opts: LookupOptions = {}): Promise<SiiTaxpayer> {
  const rut = normalizeRut(rutInput);
  if (!rut) throw new Error(`«${rutInput}» no es un RUT válido (revisa el dígito verificador).`);
  const deadline = Date.now() + (opts.timeoutMs ?? 120_000);
  const step = opts.onStep ?? (() => {});
  const read = async () => (await backend.browserRead()).page;
  const wait = async (until: (p: BrowserPage) => boolean, what: string): Promise<BrowserPage> => {
    for (;;) {
      const p = await read();
      if (/captcha/i.test(pageText(p)) || pageControls(p).some((c) => /captcha/i.test(c.l))) {
        throw new Error("El SII pidió resolver un captcha: NÚCLEO no los resuelve. Abre la consulta tú en el Navegador de NÚCLEO o inténtalo más tarde.");
      }
      if (!p.navego && until(p)) return p;
      if (Date.now() > deadline) throw new Error(`El SII no respondió a tiempo (${what}). Inténtalo de nuevo en unos minutos.`);
      if (/salaespera/i.test(p.url ?? "")) step("El SII tiene sala de espera: esperando el turno…");
      await sleep(1500);
    }
  };

  step("Abriendo la consulta del SII…");
  const st = await backend.browserOpen(STC_URL, null);
  if (!st.open) throw new Error("No se pudo abrir el Navegador de NÚCLEO.");
  if (st.blocked) throw new Error(`El Navegador de NÚCLEO no tiene permitido ${st.blocked}: agrégalo en Configuración → Integraciones → Navegador.`);
  const form = await wait((p) => !!findControl(p, "12.345.678", "campo"), "la página de consulta");
  const field = findControl(form, "12.345.678", "campo")!;
  const go = findControl(form, "Consultar Situación Tributaria");
  if (!go) throw new Error("La página del SII cambió: no encontré el botón «Consultar Situación Tributaria».");

  step(`Consultando ${rut}…`);
  let r = await backend.browserAct("escribir", field.n, rut, false, null);
  if (r.result.error) throw new Error(`No pude escribir el RUT en la página del SII: ${r.result.error}.`);
  r = await backend.browserAct("clic", go.n, null, false, null);
  if (r.result.error) throw new Error(`No pude pulsar «Consultar Situación Tributaria»: ${r.result.error}.`);
  const res = await wait((p) => !!parseTaxpayer(pageText(p)) || !!p.alerts?.length || /no (es )?v[aá]lido|no existe|no registra/i.test(pageText(p)), "la respuesta de la consulta");
  const base = parseTaxpayer(pageText(res));
  if (!base) {
    const why = res.alerts?.join(" ") || pageText(res).split("\n").find((l) => /no (es )?v[aá]lido|no existe|no registra/i.test(l)) || "la respuesta no trae los datos";
    throw new Error(`El SII no entregó datos para ${rut}: ${why.trim()}`);
  }

  // Actividades económicas vigentes: un botón que despliega una tabla paginada.
  const acts = new Map<string, SiiActivity>();
  const open = findControl(res, "ACTIVIDADES ECONÓMICAS VIGENTES");
  if (open) {
    step("Leyendo las actividades económicas…");
    await backend.browserAct("clic", open.n, null, false, null);
    let p = await wait((x) => parseActivities(pageText(x)).length > 0 || /0 registros|ningun dato/i.test(fold(pageText(x))), "las actividades económicas");
    for (let guard = 0; guard < 10; guard++) {
      for (const a of parseActivities(pageText(p))) acts.set(a.code, a);
      const next = pageControls(p).find((c) => c.k === "enlace" && fold(c.l) === "siguiente" && !c.d);
      if (!morePages(pageText(p)) || !next) break;
      const seen = acts.size;
      await backend.browserAct("clic", next.n, null, false, null);
      p = await wait((x) => parseActivities(pageText(x)).some((a) => !acts.has(a.code)) || !morePages(pageText(x)), "la página siguiente de actividades");
      if (acts.size === seen && !parseActivities(pageText(p)).some((a) => !acts.has(a.code))) break;
    }
  }
  const activities = [...acts.values()];
  return { ...base, activities, giro: proposeGiro(activities) };
}

/* ───── Comparación con la ficha ───── */

export interface FichaGap { field: "name" | "business_activity" | "address" | "commune" | "city"; label: string; current: string | null; sii: string | null }

/** Qué le falta (o difiere) a la ficha frente a lo que dice el SII. La dirección no la publica el SII. */
export function fichaGaps(c: { name: string; business_activity: string | null; address: string | null; commune: string | null; city: string | null }, t: SiiTaxpayer): FichaGap[] {
  const out: FichaGap[] = [];
  if (!c.business_activity?.trim()) out.push({ field: "business_activity", label: "giro", current: null, sii: t.giro || null });
  if (fold(c.name).replace(/[^a-z0-9]/g, "") !== fold(t.name).replace(/[^a-z0-9]/g, "")) out.push({ field: "name", label: "razón social", current: c.name, sii: t.name });
  if (!c.address?.trim()) out.push({ field: "address", label: "dirección", current: null, sii: null });
  if (!c.commune?.trim()) out.push({ field: "commune", label: "comuna", current: null, sii: null });
  if (!c.city?.trim()) out.push({ field: "city", label: "ciudad", current: null, sii: null });
  return out;
}

/** Resumen en texto (para el agente y para copiar). */
export function taxpayerLines(t: SiiTaxpayer): string[] {
  return [
    `${t.name} · RUT ${t.rut} (SII, consultado ${t.consulted || "hoy"})`,
    `- Inicio de actividades: ${t.started === null ? "—" : t.started ? `sí${t.started_on ? `, desde el ${t.started_on}` : ""}` : "NO"}`,
    `- Empresa de menor tamaño: ${t.small_business === null ? "—" : t.small_business ? "sí" : "no"}`,
    ...(t.observation ? [`- Observación del SII: ${t.observation}`] : []),
    `- Actividades económicas vigentes (${t.activities.length}):`,
    ...t.activities.map((a) => `    · ${a.name} (${a.code}, ${a.category} categoría, ${a.vat ? "afecta a IVA" : "no afecta a IVA"}, desde ${a.since})`),
    `- Giro propuesto para la factura: ${t.giro || "—"}`,
    "- Dirección: el SII no la publica; viene en la orden de compra o se le pide al cliente.",
  ];
}
