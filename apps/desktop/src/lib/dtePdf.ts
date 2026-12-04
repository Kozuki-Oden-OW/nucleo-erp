// PDF de un documento tributario electrónico (muestras de impresión del SII y copia para el cliente),
// armado en el computador con los datos del XML firmado. Misma hoja que la vista de impresión
// (screens/config/SiiPrint.tsx): recuadro rojo con RUT, tipo y folio, unidad del SII, emisor,
// receptor, referencias, detalle, totales, timbre PDF417 con sus leyendas y, en la copia cedible, el
// acuse de recibo de la Ley 19.983. El timbre se dibuja como vectores (un rectángulo por barra), así
// se lee igual a cualquier tamaño de impresión.
//
// Sigue el «Manual de muestras impresas» del SII (versión 4.0): cada archivo trae UNA hoja con UN
// ejemplar (el cedible va en su propio archivo), el timbre queda abajo, a más de 2 cm del borde
// izquierdo y entre 2 × 5 cm y 4 × 9 cm, con «Timbre Electrónico SII» debajo; el acuse de recibo
// solo va en el ejemplar cedible.
import { jsPDF } from "jspdf";
import type { SiiPrintDoc } from "../data";
import { formatDate, formatRut } from "./format";

const ROJO: [number, number, number] = [192, 0, 0];
const miles = (n: number) => Math.round(n).toLocaleString("es-CL");
const cantidad = (n: number) => n.toLocaleString("es-CL", { maximumFractionDigits: 3 });
const FORMA_PAGO: Record<number, string> = { 1: "Contado", 2: "Crédito", 3: "Sin costo" };
const TRASLADO: Record<number, string> = { 1: "Operación constituye venta", 2: "Venta por efectuar", 3: "Consignación", 4: "Entrega gratuita", 5: "Traslado interno", 6: "Otros traslados no venta", 7: "Guía de devolución" };
const COD_REF: Record<number, string> = { 1: "Anula documento", 2: "Corrige texto", 3: "Corrige montos" };
const TITULO: Record<number, string> = { 33: "FACTURA ELECTRÓNICA", 34: "FACTURA NO AFECTA O EXENTA ELECTRÓNICA", 52: "GUÍA DE DESPACHO ELECTRÓNICA", 56: "NOTA DE DÉBITO ELECTRÓNICA", 61: "NOTA DE CRÉDITO ELECTRÓNICA", 39: "BOLETA ELECTRÓNICA", 41: "BOLETA NO AFECTA O EXENTA ELECTRÓNICA" };

/** Tamaño del timbre impreso, en milímetros. El SII pide entre 2 × 5 cm y 4 × 9 cm: se busca una
 *  barra de un cuarto de milímetro y se deja holgura respecto de esos límites. */
export function timbreSize(w: number, h: number): { ancho: number; alto: number } {
  if (!w || !h) return { ancho: 0, alto: 0 };
  const ancho = Math.min(86, Math.max(56, w * 0.25));
  const alto = Math.min(38, Math.max(23, (h * ancho) / w));
  return { ancho, alto };
}

/** Distancia del timbre al borde izquierdo de la hoja, en milímetros (el SII pide 2 cm o más). */
export const TIMBRE_IZQUIERDA = 25;

export type DteCopia = "tributario" | "cedible";

/** Nombre del archivo de un ejemplar: «33-17.pdf» y «33-17-cedible.pdf». */
export const dteFileName = (d: { tipo: number; folio: number }, copia: DteCopia = "tributario") => `${d.tipo}-${d.folio}${copia === "cedible" ? "-cedible" : ""}.pdf`;

/** Ejemplares que lleva un documento: el tributario y, en facturas y guías, el cedible. */
export const dteCopias = (d: { cedible: boolean }, conCedible = true): DteCopia[] => (d.cedible && conCedible ? ["tributario", "cedible"] : ["tributario"]);

/** Barras del timbre: lee el SVG que entrega NÚCLEO (un trazo «Mx yhAvBh-Az» por barra). */
export function timbreBars(svg: string): { w: number; h: number; bars: [number, number, number, number][] } {
  const box = /viewBox="0 0 (\d+) (\d+)"/.exec(svg);
  const bars: [number, number, number, number][] = [];
  for (const m of svg.matchAll(/M(\d+) (\d+)h(\d+)v(\d+)h-\d+z/g)) bars.push([Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]);
  return { w: box ? Number(box[1]) : 0, h: box ? Number(box[2]) : 0, bars };
}

/** Proporción ancho/alto hasta la cual el logo se considera cuadrado y va al lado de los datos del emisor. */
export const LOGO_AL_LADO = 1.6;

/** Tamaño del logo del emisor en la hoja (milímetros), sin deformarlo. `null` si la imagen no se puede leer. */
function logoBox(doc: jsPDF, logo: string, maxW: number, maxH: number): { w: number; h: number; fmt: string } | null {
  try {
    const p = doc.getImageProperties(logo);
    if (!p.width || !p.height) return null;
    const k = Math.min(maxW / p.width, maxH / p.height);
    return { w: p.width * k, h: p.height * k, fmt: /^data:image\/jpe?g/i.test(logo) ? "JPEG" : /^data:image\/webp/i.test(logo) ? "WEBP" : "PNG" };
  } catch { return null; }
}

function page(doc: jsPDF, d: SiiPrintDoc, cedible: boolean, nota: string, logo: string | null): void {
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const left = 13, right = W - 13, width = right - left;
  const e = d.emisor, r = d.receptor, t = d.totales;
  const font = (size: number, bold = false) => doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size);
  const black = () => doc.setTextColor(0, 0, 0).setDrawColor(0, 0, 0);

  // Recuadro rojo: RUT, tipo de documento y folio; debajo, la unidad del SII.
  const boxW = 72, boxH = 27, boxX = right - boxW, top = 12;
  doc.setDrawColor(...ROJO).setLineWidth(0.9).rect(boxX, top, boxW, boxH);
  doc.setTextColor(...ROJO);
  font(12, true);
  const titulo = doc.splitTextToSize(TITULO[d.tipo] ?? d.tipo_nombre.toUpperCase(), boxW - 6) as string[];
  const mid = boxX + boxW / 2;
  doc.text(`R.U.T.: ${formatRut(e.rut)}`, mid, top + 7.5, { align: "center" });
  doc.text(titulo, mid, top + (titulo.length > 1 ? 12.5 : 14.5), { align: "center" });
  doc.text(`N° ${d.folio}`, mid, top + boxH - 4, { align: "center" });
  font(10.5, true);
  doc.text(`S.I.I. ${d.unidad_sii ? `- ${d.unidad_sii}` : ""}`.trim(), mid, top + boxH + 5, { align: "center" });

  // Emisor.
  black();
  let y = top + 5;
  const emW = boxX - left - 6;
  // Logo del negocio. Es solo de la hoja impresa: el XML firmado no lo lleva. Un logo apaisado va
  // sobre la razón social; uno cuadrado (un isotipo) va a la izquierda, con los datos a su lado, así
  // se ve grande sin empujar el resto de la hoja.
  let emX = left, emW2 = emW;
  const probe = logo ? logoBox(doc, logo, 100, 100) : null;
  const alLado = !!probe && probe.w / probe.h <= LOGO_AL_LADO;
  const lg = logo && probe ? (alLado ? logoBox(doc, logo, 26, 26) : logoBox(doc, logo, Math.min(52, emW), 17)) : null;
  if (lg && logo) {
    try {
      doc.addImage(logo, lg.fmt, left, top, lg.w, lg.h);
      if (alLado) { emX = left + lg.w + 4; emW2 = emW - lg.w - 4; y = top + 7; } else y = top + lg.h + 6;
    } catch { /* imagen que jsPDF no admite: la hoja sale sin logo */ }
  }
  font(13, true);
  for (const line of doc.splitTextToSize(e.razon_social.toUpperCase(), emW2) as string[]) { doc.text(line, emX, y); y += 5.4; }
  font(9);
  const emisor = [e.giro, [e.direccion, e.comuna, e.ciudad].filter(Boolean).join(", "), [e.telefono && `Tel. ${e.telefono}`, e.correo].filter(Boolean).join(" · ")].filter(Boolean) as string[];
  for (const part of emisor) for (const line of doc.splitTextToSize(part, emW2) as string[]) { doc.text(line, emX, y); y += 4; }
  if (lg && alLado) y = Math.max(y, top + lg.h + 1);

  // Receptor.
  y = Math.max(y, top + boxH + 8) + 3;
  const rows: [string, string, string, string][] = [
    ["Señor(es):", r.razon_social, "Fecha de emisión:", formatDate(d.fecha)],
    ["R.U.T.:", formatRut(r.rut), d.forma_pago ? "Forma de pago:" : d.ind_traslado ? "Traslado:" : "", d.forma_pago ? (FORMA_PAGO[d.forma_pago] ?? String(d.forma_pago)) : d.ind_traslado ? (TRASLADO[d.ind_traslado] ?? String(d.ind_traslado)) : ""],
    ["Giro:", r.giro ?? "", d.vencimiento ? "Vencimiento:" : "", d.vencimiento ? formatDate(d.vencimiento) : ""],
    ["Dirección:", r.direccion ?? "", "", ""],
    ["Comuna:", [r.comuna ?? "", r.ciudad ? `Ciudad: ${r.ciudad}` : ""].filter(Boolean).join("     "), "", ""],
  ];
  if (r.contacto || r.correo) rows.push(["Contacto:", [r.contacto, r.correo].filter(Boolean).join(" · "), "", ""]);
  // Boleta sin cliente identificado (receptor genérico): solo la fecha.
  if (r.rut.replace(/[^0-9kK]/g, "") === "666666666") rows.splice(0, rows.length, ["Fecha de emisión:", formatDate(d.fecha), "", ""]);
  const rh = 4.6, recH = rows.length * rh + 3.4;
  doc.setLineWidth(0.25).rect(left, y, width, recH);
  let ry = y + 5;
  for (const [k1, v1, k2, v2] of rows) {
    font(9, true); doc.text(k1, left + 2.5, ry);
    font(9); doc.text((doc.splitTextToSize(v1, 98) as string[])[0] ?? "", left + 24, ry);
    if (k2) { font(9, true); doc.text(k2, left + 126, ry); font(9); doc.text(v2, left + 157, ry); }
    ry += rh;
  }
  y += recH + 5;

  // Referencias.
  if (d.referencias.length) {
    const cols = [left, left + 58, left + 88, left + 112];
    font(8.5, true);
    doc.setLineWidth(0.25).line(left, y - 3.6, right, y - 3.6);
    ["Documento de referencia", "Folio", "Fecha", "Razón de la referencia"].forEach((h, i) => doc.text(h, cols[i]!, y));
    doc.line(left, y + 1.4, right, y + 1.4);
    y += 5.2;
    font(8.5);
    for (const x of d.referencias) {
      const razon = doc.splitTextToSize([x.codigo ? COD_REF[x.codigo] : null, x.razon].filter(Boolean).join(": "), right - cols[3]!) as string[];
      doc.text(x.tipo_nombre, cols[0]!, y); doc.text(x.folio, cols[1]!, y); doc.text(formatDate(x.fecha), cols[2]!, y); doc.text(razon, cols[3]!, y);
      y += Math.max(1, razon.length) * 3.9 + 0.6;
    }
    y += 3;
  }

  // Detalle.
  const conDescuento = d.lineas.some((l) => l.descuento_monto || l.descuento_pct);
  const conUnidad = d.lineas.some((l) => l.unidad);
  const xValor = right, xDesc = right - 26, xPrecio = conDescuento ? xDesc - 30 : right - 28, xUnidad = xPrecio - 41, xCant = conUnidad ? xUnidad - 6 : xPrecio - 28;
  const nameW = xCant - 22 - left;
  font(9, true);
  doc.setLineWidth(0.5).line(left, y - 4, right, y - 4);
  doc.text("Detalle", left, y);
  doc.text("Cantidad", xCant, y, { align: "right" });
  if (conUnidad) doc.text("Unidad", xUnidad, y);
  doc.text("Precio unitario", xPrecio, y, { align: "right" });
  if (conDescuento) doc.text("Descuento", xDesc, y, { align: "right" });
  doc.text("Valor", xValor, y, { align: "right" });
  doc.line(left, y + 1.6, right, y + 1.6);
  y += 6;
  doc.setLineWidth(0.1).setDrawColor(170, 170, 170);
  for (const l of d.lineas) {
    font(9);
    const name = doc.splitTextToSize(`${l.nombre}${l.exento && d.tipo !== 34 ? " (exento)" : ""}`, nameW) as string[];
    doc.text(name, left, y);
    if (l.cantidad != null) doc.text(cantidad(l.cantidad), xCant, y, { align: "right" });
    if (conUnidad && l.unidad) doc.text(l.unidad, xUnidad, y);
    if (l.precio != null) doc.text(miles(l.precio), xPrecio, y, { align: "right" });
    if (conDescuento) {
      const pct = l.descuento_pct ? `${l.descuento_pct.toLocaleString("es-CL")}%` : "";
      const desc = l.descuento_monto ? `${pct ? `${pct} · ` : ""}${miles(l.descuento_monto)}` : pct;
      if (desc) doc.text(desc, xDesc, y, { align: "right" });
    }
    doc.text(miles(l.monto), xValor, y, { align: "right" });
    y += name.length * 4;
    if (l.descripcion) {
      font(8); doc.setTextColor(70, 70, 70);
      const extra = doc.splitTextToSize(l.descripcion, nameW + 20) as string[];
      doc.text(extra, left, y);
      y += extra.length * 3.5;
      doc.setTextColor(0, 0, 0);
    }
    doc.line(left, y - 2.4, right, y - 2.4);
    y += 1.6;
  }
  black();
  // Glosa del detalle: en una nota que corrige texto, «Donde dice… debe decir…».
  if (nota) {
    font(9);
    const lines = doc.splitTextToSize(nota, width) as string[];
    doc.text(lines, left, y + 0.6);
    y += lines.length * 4 + 1.6;
  }

  // Pie: el timbre abajo a la izquierda. En el ejemplar tributario los totales van a su derecha; en
  // el cedible, a la derecha del timbre va el acuse de recibo y los totales quedan encima.
  const totals: [string, string, boolean][] = [];
  if (d.globales.length) totals.push(["Subtotal", `$ ${miles(d.lineas.reduce((x, l) => x + l.monto, 0))}`, false]);
  for (const g of d.globales) {
    const base = d.lineas.filter((l) => l.exento === g.exento).reduce((x, l) => x + l.monto, 0);
    const monto = g.tipo_valor === "%" ? Math.round((base * g.valor) / 100) : g.valor;
    const scope = g.exento ? " (exentos)" : d.lineas.some((l) => l.exento) ? " (afectos)" : "";
    totals.push([`${g.recargo ? "Recargo" : "Descuento"} global${g.tipo_valor === "%" ? ` ${g.valor.toLocaleString("es-CL")}%` : ""}${scope}`, `${g.recargo ? "" : "-"}$ ${miles(monto)}`, false]);
  }
  if (t.neto != null) totals.push(["Monto neto", `$ ${miles(t.neto)}`, false]);
  if (t.exento != null && t.exento !== 0) totals.push(["Monto exento", `$ ${miles(t.exento)}`, false]);
  if (t.iva != null) totals.push([`I.V.A. ${t.tasa_iva != null ? `${t.tasa_iva.toLocaleString("es-CL")}%` : ""}`.trim(), `$ ${miles(t.iva)}`, false]);
  totals.push(["TOTAL", `$ ${miles(t.total)}`, true]);
  const totalsH = (totals.length - 1) * 5.2 + 8;

  const tb = timbreBars(d.timbre_svg);
  const TIMBRE_MM = tb.w && tb.h ? timbreSize(tb.w, tb.h) : { ancho: 80, alto: 30 };
  const ACUSE_ALTO = 34;
  const pie = Math.max(TIMBRE_MM.alto, cedible ? ACUSE_ALTO - 3 : 0);
  const footTop = H - 14 - (pie + 10);
  // Un detalle muy largo no se monta sobre el pie: el pie pasa a otra hoja.
  if (y > footTop - (cedible ? totalsH + 4 : 2)) doc.addPage();
  const tx = TIMBRE_IZQUIERDA;
  if (tb.w && tb.h) {
    const sx = TIMBRE_MM.ancho / tb.w, sy = TIMBRE_MM.alto / tb.h;
    doc.setFillColor(0, 0, 0);
    for (const [bx, by, bw, bh] of tb.bars) doc.rect(tx + bx * sx, footTop + by * sy, bw * sx, bh * sy, "F");
    font(8.5, true);
    doc.text("Timbre Electrónico SII", tx + TIMBRE_MM.ancho / 2, footTop + TIMBRE_MM.alto + 3.6, { align: "center" });
    font(8.5);
    doc.text(`Res. ${d.resolucion_numero} de ${d.resolucion_anio} - Verifique documento: www.sii.cl`, tx + TIMBRE_MM.ancho / 2, footTop + TIMBRE_MM.alto + 7.4, { align: "center" });
  }
  const tx0 = right - 70;
  let ty = (cedible ? footTop - 6.6 : footTop + TIMBRE_MM.alto + 5.8) - (totals.length - 1) * 5.2;
  for (const [k, v, bold] of totals) {
    if (bold) { ty += 1.6; doc.setLineWidth(0.5).line(tx0, ty - 4.8, right, ty - 4.8); }
    font(bold ? 11 : 10, bold);
    doc.text(k, tx0, ty); doc.text(v, right, ty, { align: "right" });
    ty += 5.2;
  }

  if (cedible) {
    // Acuse de recibo (Ley 19.983, Res. Ex. SII N° 51 de 2005): nombre, RUT, fecha, recinto y firma.
    const ax = tx + TIMBRE_MM.ancho + 7, aw = right - ax, ay = footTop - 1, mid = ax + aw * 0.52;
    doc.setDrawColor(0, 0, 0).setLineWidth(0.25).rect(ax, ay, aw, ACUSE_ALTO);
    font(8.5);
    const field = (label: string, x: number, fy: number, end: number) => { doc.text(label, x, fy); doc.line(x + doc.getTextWidth(label) + 1.5, fy + 0.6, end, fy + 0.6); };
    field("Nombre:", ax + 2.5, ay + 5.5, ax + aw - 2.5);
    field("R.U.T.:", ax + 2.5, ay + 11, mid - 2); field("Fecha:", mid, ay + 11, ax + aw - 2.5);
    field("Recinto:", ax + 2.5, ay + 16.5, mid - 2); field("Firma:", mid, ay + 16.5, ax + aw - 2.5);
    font(7);
    doc.text(doc.splitTextToSize("El acuse de recibo que se declara en este acto, de acuerdo a lo dispuesto en la letra b) del Art. 4°, y la letra c) del Art. 5° de la Ley 19.983, acredita que la entrega de mercaderías o servicio(s) prestado(s) ha(n) sido recibido(s).", aw - 5) as string[], ax + 2.5, ay + 21.4);
    font(11, true);
    doc.text(d.tipo === 52 ? "CEDIBLE CON SU FACTURA" : "CEDIBLE", right, ay + ACUSE_ALTO + 5.6, { align: "right" });
  }
}

/** Arma el PDF de UN ejemplar (una hoja): el tributario o, si el documento lo admite, el cedible.
 *  «nota» es una glosa que se imprime bajo el detalle; «logo» es la imagen `data:` del negocio. */
export function buildDtePdf(d: SiiPrintDoc, opts: { copia?: DteCopia; nota?: string; logo?: string | null } = {}): Uint8Array {
  const cedible = opts.copia === "cedible" && d.cedible;
  const doc = new jsPDF({ unit: "mm", format: "letter", compress: true });
  doc.setProperties({ title: `${TITULO[d.tipo] ?? d.tipo_nombre} N° ${d.folio}${cedible ? " (cedible)" : ""}`, author: d.emisor.razon_social, creator: "NÚCLEO ERP" });
  page(doc, d, cedible, (opts.nota ?? "").trim().slice(0, 400), opts.logo || null);
  return new Uint8Array(doc.output("arraybuffer"));
}
