// PDF de un documento tributario electrónico (muestras de impresión del SII y copia para el cliente),
// armado en el computador con los datos del XML firmado. Misma hoja que la vista de impresión
// (screens/config/SiiPrint.tsx): recuadro rojo con RUT, tipo y folio, unidad del SII, emisor,
// receptor, referencias, detalle, totales, timbre PDF417 con sus leyendas y, en la copia cedible, el
// acuse de recibo de la Ley 19.983. El timbre se dibuja como vectores (un rectángulo por barra), así
// se lee igual a cualquier tamaño de impresión.
import { jsPDF } from "jspdf";
import type { SiiPrintDoc } from "../data";
import { formatDate, formatRut } from "./format";

const ROJO: [number, number, number] = [192, 0, 0];
const miles = (n: number) => Math.round(n).toLocaleString("es-CL");
const cantidad = (n: number) => n.toLocaleString("es-CL", { maximumFractionDigits: 3 });
const FORMA_PAGO: Record<number, string> = { 1: "Contado", 2: "Crédito", 3: "Sin costo" };
const TRASLADO: Record<number, string> = { 1: "Operación constituye venta", 2: "Venta por efectuar", 3: "Consignación", 4: "Entrega gratuita", 5: "Traslado interno", 6: "Otros traslados no venta", 7: "Guía de devolución" };
const COD_REF: Record<number, string> = { 1: "Anula documento", 2: "Corrige texto", 3: "Corrige montos" };
const TITULO: Record<number, string> = { 33: "FACTURA ELECTRÓNICA", 34: "FACTURA NO AFECTA O EXENTA ELECTRÓNICA", 52: "GUÍA DE DESPACHO ELECTRÓNICA", 56: "NOTA DE DÉBITO ELECTRÓNICA", 61: "NOTA DE CRÉDITO ELECTRÓNICA" };

/** Tamaño del timbre impreso, en milímetros. El SII pide entre 2 × 5 cm y 4 × 9 cm: se busca una
 *  barra de un cuarto de milímetro y se ajusta para no salir de esos límites. */
export function timbreSize(w: number, h: number): { ancho: number; alto: number } {
  if (!w || !h) return { ancho: 0, alto: 0 };
  const ancho = Math.min(90, Math.max(50, w * 0.25));
  const alto = Math.min(40, Math.max(20, (h * ancho) / w));
  return { ancho, alto };
}

/** Nombre del archivo de un documento: «33-17.pdf». */
export const dteFileName = (d: { tipo: number; folio: number }) => `${d.tipo}-${d.folio}.pdf`;

/** Barras del timbre: lee el SVG que entrega NÚCLEO (un trazo «Mx yhAvBh-Az» por barra). */
export function timbreBars(svg: string): { w: number; h: number; bars: [number, number, number, number][] } {
  const box = /viewBox="0 0 (\d+) (\d+)"/.exec(svg);
  const bars: [number, number, number, number][] = [];
  for (const m of svg.matchAll(/M(\d+) (\d+)h(\d+)v(\d+)h-\d+z/g)) bars.push([Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]);
  return { w: box ? Number(box[1]) : 0, h: box ? Number(box[2]) : 0, bars };
}

function page(doc: jsPDF, d: SiiPrintDoc, cedible: boolean): void {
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
  font(13, true);
  for (const line of doc.splitTextToSize(e.razon_social.toUpperCase(), emW) as string[]) { doc.text(line, left, y); y += 5.4; }
  font(9);
  const emisor = [e.giro, [e.direccion, e.comuna, e.ciudad].filter(Boolean).join(", "), [e.telefono && `Tel. ${e.telefono}`, e.correo].filter(Boolean).join(" · ")].filter(Boolean) as string[];
  for (const part of emisor) for (const line of doc.splitTextToSize(part, emW) as string[]) { doc.text(line, left, y); y += 4; }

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

  // Pie: timbre a la izquierda, totales a la derecha; en la copia cedible, el acuse debajo.
  const acuseH = cedible ? 34 : 0;
  const tb = timbreBars(d.timbre_svg);
  const TIMBRE_MM = tb.w && tb.h ? timbreSize(tb.w, tb.h) : { ancho: 80, alto: 30 };
  const footTop = H - 14 - acuseH - (TIMBRE_MM.alto + 10);
  // Un detalle muy largo no se monta sobre el timbre: el pie pasa a otra hoja.
  if (y > footTop - 2) doc.addPage();
  if (tb.w && tb.h) {
    const sx = TIMBRE_MM.ancho / tb.w, sy = TIMBRE_MM.alto / tb.h, tx = left + 7;
    doc.setFillColor(0, 0, 0);
    for (const [bx, by, bw, bh] of tb.bars) doc.rect(tx + bx * sx, footTop + by * sy, bw * sx, bh * sy, "F");
    font(8.5, true);
    doc.text("Timbre Electrónico SII", tx + TIMBRE_MM.ancho / 2, footTop + TIMBRE_MM.alto + 3.6, { align: "center" });
    font(8.5);
    doc.text(`Res. ${d.resolucion_numero} de ${d.resolucion_anio} - Verifique documento: www.sii.cl`, tx + TIMBRE_MM.ancho / 2, footTop + TIMBRE_MM.alto + 7.4, { align: "center" });
  }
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
  const tx0 = right - 70;
  let ty = footTop + TIMBRE_MM.alto + 5.8 - (totals.length - 1) * 5.2;
  for (const [k, v, bold] of totals) {
    if (bold) { ty += 1.6; doc.setLineWidth(0.5).line(tx0, ty - 4.8, right, ty - 4.8); }
    font(bold ? 11 : 10, bold);
    doc.text(k, tx0, ty); doc.text(v, right, ty, { align: "right" });
    ty += 5.2;
  }

  if (cedible) {
    const ay = H - 14 - acuseH + 2;
    doc.setLineWidth(0.25).rect(left, ay, width, 24);
    font(8.5);
    const field = (label: string, x: number, fy: number, w: number) => { doc.text(label, x, fy); const lw = doc.getTextWidth(label) + 1.5; doc.line(x + lw, fy + 0.6, x + w, fy + 0.6); };
    field("Nombre:", left + 3, ay + 5.5, 100); field("R.U.T.:", left + 112, ay + 5.5, 70);
    field("Recinto:", left + 3, ay + 11, 100); field("Fecha:", left + 112, ay + 11, 70);
    field("Firma:", left + 3, ay + 16.5, 70);
    font(7.4);
    doc.text(doc.splitTextToSize("El acuse de recibo que se declara en este acto, de acuerdo a lo dispuesto en la letra b) del Art. 4°, y la letra c) del Art. 5° de la Ley 19.983, acredita que la entrega de mercaderías o servicio(s) prestado(s) ha(n) sido recibido(s).", width - 6) as string[], left + 3, ay + 20.4);
    font(11, true);
    doc.text(d.tipo === 52 ? "CEDIBLE CON SU FACTURA" : "CEDIBLE", right, ay + 29.5, { align: "right" });
  }
}

/** Arma el PDF: ejemplar tributario y, si se pide y el documento lo admite, la copia cedible. */
export function buildDtePdf(d: SiiPrintDoc, opts: { cedible?: boolean } = {}): Uint8Array {
  const doc = new jsPDF({ unit: "mm", format: "letter", compress: true });
  doc.setProperties({ title: `${TITULO[d.tipo] ?? d.tipo_nombre} N° ${d.folio}`, author: d.emisor.razon_social, creator: "NÚCLEO ERP" });
  page(doc, d, false);
  if (opts.cedible !== false && d.cedible) { doc.addPage(); page(doc, d, true); }
  return new Uint8Array(doc.output("arraybuffer"));
}
