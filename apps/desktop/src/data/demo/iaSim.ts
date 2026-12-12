// IA simulada de la demostración: responde con reglas fijas, igual que el modo «De prueba» del
// programa (crates/nucleo-app/src/ia_sim.rs), en versión corta. No usa red ni modelo.
import type { IaAsk } from "../types";

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const RULES: [string, number | null, string[]][] = [
  ["reclamo", null, ["reclamo", "devolucion", "garantia", "llego danado", "pesimo"]],
  ["pago", 16, ["transferencia", "transferi", "comprobante", "pague", "deposito"]],
  ["pedido", 4, ["orden de compra", "quiero comprar", "confirmo el pedido", "necesito comprar"]],
  ["cotizacion", 6, ["cotiza", "presupuesto", "precio", "cuanto cuesta", "cuanto vale", "cuanto sale"]],
  ["estado_pedido", 4, ["seguimiento", "cuando llega", "estado de mi pedido", "aun no llega", "no ha llegado"]],
  ["factura", 10, ["factura", "boleta", "nota de credito", "razon social"]],
  ["soporte", 7, ["no funciona", "no enciende", "manual", "configurar", "calibracion", "certificado"]],
  ["consulta_producto", 7, ["tienen stock", "disponible", "ficha tecnica", "sirve para", "tienen el", "tienen la"]],
  ["proveedor", null, ["somos proveedores", "ofrecemos", "nuestros servicios", "somos fabricantes"]],
  ["spam", null, ["unsubscribe", "darse de baja", "ganaste", "prestamo"]],
];
const FILLERS = new Set(["necesito", "cotizar", "quiero", "favor", "por", "hola", "unidades", "unidad", "de", "x", "un", "y", "tambien", "ademas"]);

function classify(text: string) {
  const t = fold(text);
  let best: [string, number | null, number, string] | null = null;
  for (const [cat, proc, words] of RULES) {
    const hits = words.filter((w) => t.includes(w));
    if (hits.length && (!best || hits.length > best[2])) best = [cat, proc, hits.length, hits[0]!];
  }
  const urgent = ["urgente", "hoy mismo", "lo antes posible", "cuanto antes"].some((w) => t.includes(w));
  if (!best) return { categoria: "otro", confianza: 0.3, urgencia: urgent ? "alta" : "normal", proceso: null, motivo: "ninguna frase conocida" };
  return { categoria: best[0], confianza: best[2] >= 2 ? 0.9 : 0.75, urgencia: urgent ? "alta" : "normal", proceso: best[1], motivo: `menciona «${best[3]}»` };
}

function lines(text: string, products: { sku: string; nombre: string }[]) {
  const out: { descripcion: string; cantidad: number; sku: string | null; unidad: string }[] = [];
  for (const seg of text.replace(/ y /g, "\n").split(/[\n;,]/)) {
    const words = seg.trim().split(/\s+/).filter(Boolean);
    const i = words.findIndex((w) => /^x?\d{1,5}x?$/i.test(w.replace(/[.,;:()]/g, "")));
    if (i < 0) continue;
    const rest = words.slice(i + 1);
    while (rest.length && FILLERS.has(fold(rest[0]!))) rest.shift();
    const descripcion = rest.join(" ").replace(/[?.!,;:]+$/, "");
    if (descripcion.length < 3) continue;
    const d = ` ${fold(descripcion)} `;
    const match = products.find((p) => {
      const ws = fold(p.nombre).split(" ").filter((w) => w.length > 2);
      return d.includes(` ${fold(p.sku)} `) || (ws.length > 0 && ws.filter((w) => d.includes(` ${w}`)).length * 10 >= ws.length * 6);
    });
    out.push({ descripcion, cantidad: Number(words[i]!.replace(/\D/g, "")), sku: match?.sku ?? null, unidad: "un" });
  }
  return out;
}

const emptyClient = { nombre: "", rut: "", giro: "", direccion: "", comuna: "", correo: "", telefono: "" };
const emptyShip = { destinatario: "", telefono: "", direccion: "", comuna: "", region: "" };

/** Resultado y nivel de un pedido, con la forma del contrato ya validada. */
export function simulate(ask: IaAsk, products: { sku: string; nombre: string }[]): { level: number; result: Record<string, unknown> } {
  switch (ask.que) {
    case "clasificar":
      return { level: 0, result: classify(`${ask.asunto ?? ""} ${ask.texto}`) };
    case "extraer": {
      const l = ask.tipo === "cotizacion" || ask.tipo === "pedido" ? lines(ask.texto, products) : [];
      return { level: 0, result: { lineas: l, cliente: { ...emptyClient }, despacho: { ...emptyShip }, cambios: [], notas: "", faltantes: l.length ? [] : ["productos y cantidades"] } };
    }
    case "borrador": {
      const said = new Set(fold(ask.mensaje).split(" ").filter((w) => w.length > 3));
      for (const qa of ask.aprobadas ?? []) {
        const q = fold(qa.pregunta).split(" ").filter((w) => w.length > 3);
        if (q.length && q.filter((w) => said.has(w)).length * 2 >= q.length) return { level: 1, result: draft(qa.respuesta, "", [], 0.9) };
      }
      const facts = (ask.hechos ?? []).map((h) => h.trim()).filter(Boolean).map((h) => (/[.!?]$/.test(h) ? h : `${h}.`));
      const text = facts.length ? `Hola, gracias por escribirnos. ${facts.join(" ")} Quedamos atentos.` : "Hola, gracias por escribirnos. Revisamos tu consulta y te respondemos a la brevedad.";
      return { level: 2, result: draft(text, ask.canal === "correo" ? "Re: tu consulta" : "", facts.length ? [] : ["datos para responder (precio, stock o plazo)"], facts.length ? 0.6 : 0.3) };
    }
    case "sugerir_conciliacion": {
      const same = ask.candidatos.filter((c) => c.monto === ask.movimiento.monto);
      return { level: 0, result: same.length === 1
        ? { candidato: same[0]!.id, confianza: 0.8, motivo: "es el único candidato con el mismo monto", exacto: true }
        : { candidato: null, confianza: 0.3, motivo: same.length ? "hay varios candidatos con el mismo monto" : "ningún candidato tiene el mismo monto", exacto: false } };
    }
    case "ficha_empresa": {
      const sentences = ask.fuentes.flatMap((f) => f.texto.split(/[.\n]/)).map((s) => s.trim()).filter((s) => s.length >= 12);
      const about = (...w: string[]) => sentences.find((s) => w.some((x) => fold(s).includes(x))) ?? "";
      const cur = (ask.ficha_actual ?? {}) as Record<string, unknown>;
      const keep = (k: string, found: string) => (typeof cur[k] === "string" && cur[k] ? (cur[k] as string) : found);
      const list = (k: string) => (Array.isArray(cur[k]) ? cur[k] : []);
      const ficha = {
        rubro: keep("rubro", ""), descripcion: keep("descripcion", (ask.fuentes[0]?.texto ?? "").replace(/\s+/g, " ").slice(0, 300)),
        productos_clave: list("productos_clave"), clientes_tipo: list("clientes_tipo"), tono: keep("tono", ""),
        horario: keep("horario", about("horario", "lunes", "atendemos")), despacho: keep("despacho", about("despacho", "envio", "retiro")),
        pagos: keep("pagos", about("transferencia", "webpay", "tarjeta", "pago")), politicas: list("politicas"), preguntas_frecuentes: list("preguntas_frecuentes"),
      };
      return { level: 0, result: { ficha, pendientes: (["rubro", "tono", "horario", "despacho", "pagos"] as const).filter((k) => !ficha[k]) } };
    }
  }
}

function draft(texto: string, asunto: string, falta: string[], confianza: number) {
  return { texto, asunto, falta, confianza, cifras_sin_respaldo: [], enlaces_sin_respaldo: [], bloqueado: false };
}
