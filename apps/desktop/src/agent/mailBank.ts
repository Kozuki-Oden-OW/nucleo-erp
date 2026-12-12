// @ts-nocheck — Portado tal cual de la extensión «Correo Titan» (lib/bancos.js), donde se afinó contra
// avisos reales de cada banco; sus casos de prueba están en mailBank.test.ts. Se deja sin tipos para
// no alterar expresiones ya probadas: la entrada y la salida se tipan en `BankNotice` (abajo) y el
// resto de NÚCLEO lo usa solo a través de `readBankNotice`.
//
// Avisos de transferencia de los bancos chilenos: saca pagador, RUT, monto, fecha, n° de operación y glosa.
// Las reglas salen de avisos reales de BancoEstado, Banco de Chile, Santander, Scotiabank, Security, BCI,
// Itaú, BICE y Banco Falabella. Si un banco cambia su formato, los campos que no se encuentren quedan vacíos.
import { normalizar } from "./mailText";

/** Aviso de un banco ya leído. `tipo`: recibida · enviada (la hizo la empresa) · no realizada · pendiente · otro · sin clasificar. */
export interface BankNotice {
  banco: string; tipo: "recibida" | "enviada" | "no realizada" | "pendiente" | "otro" | "sin clasificar";
  pagador: string; rut_pagador: string; destinatario?: string; rut_destinatario?: string; banco_destino?: string;
  monto: number | null; fecha: string; hora: string; n_operacion: string; mensaje: string; cuenta_destino: string;
  nota_fecha?: string; faltan: string[];
}

/** Patrón (sobre texto sin tildes y en minúsculas) con los nombres del propio negocio: «Data Logger Chile SpA» → data\s*logger. */
export function patronPropio(nombres) {
  const SOBRA = /^(spa|s\.?a\.?|ltda\.?|limitada|eirl|e\.i\.r\.l\.?|y|de|del|la|el|los|las|cia\.?|compania|sociedad|comercial|chile)$/;
  const partes = [];
  for (const n of nombres || []) {
    const w = normalizar(n).replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((x) => x && !SOBRA.test(x)).slice(0, 2);
    if (!w.length || w.join("").length < 4) continue;
    partes.push(w.length === 1 ? `\\b${w[0]}\\b` : w.join("\\s*"));
  }
  return partes.length ? new RegExp(partes.join("|")) : /$^/;
}
let NOMBRE_PROPIO = /$^/;
const BANCOS = [
  [/bancoestado/, "BancoEstado"], [/bancochile|bancoedwards|bancodechile/, "Banco de Chile"], [/santander/, "Santander"],
  [/scotiabank/, "Scotiabank"], [/bancosecurity|(^|\.)security\.cl$/, "Banco Security"], [/(^|\.)bci\.cl$|machbank|somosmach/, "BCI"],
  [/itau/, "Itaú"], [/(^|\.)bice\.cl$/, "BICE"], [/bancofalabella/, "Banco Falabella"], [/bancoripley/, "Banco Ripley"],
  [/coopeuch/, "Coopeuch"], [/consorcio/, "Banco Consorcio"], [/bancointernacional|(^|\.)internacional\.cl$/, "Banco Internacional"],
  [/btgpactual/, "BTG Pactual"], [/tenpo/, "Tenpo"], [/mercadopago/, "Mercado Pago"], [/global66/, "Global66"],
  [/cajalosandes|tapp\.cl/, "Tapp"], [/bbva/, "BBVA"], [/hsbc/, "HSBC"], [/lapolar/, "La Polar"], [/prex\.cl|fintual|chek\.cl|dale\.cl/, "Billetera digital"],
];

// Banco según el dominio del remitente («notificaciones@correo.bancoestado.cl» -> BancoEstado).
export function bancoDe(direccion) {
  const dominio = String(direccion || "").toLowerCase().match(/@([a-z0-9.-]+)/)?.[1] || "";
  if (!dominio) return null;
  for (const [re, nombre] of BANCOS) if (re.test(dominio)) return nombre;
  return null;
}

const MESES = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };
const dos = (n) => String(n).padStart(2, "0");

export function leerMonto(s) {
  let t = String(s || "").trim().replace(/[.,]+$/, "");
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(t)) return parseInt(t.replace(/[.,]/g, ""), 10);        // 5.000.000 o 55,850
  if (/^\d+$/.test(t)) return parseInt(t, 10);                                               // 1484942
  const m = t.match(/^(\d{1,3}(?:[.,]\d{3})*|\d+)[.,]\d{1,2}$/);                             // 350.000,00
  if (m) return parseInt(m[1].replace(/[.,]/g, ""), 10);
  const d = t.replace(/\D/g, "");
  return d ? parseInt(d, 10) : null;
}

export function rutValido(cuerpo, dv) {
  let s = 0, m = 2;
  for (const c of String(cuerpo).split("").reverse()) { s += +c * m; m = m === 7 ? 2 : m + 1; }
  const r = 11 - (s % 11);
  return (r === 11 ? "0" : r === 10 ? "K" : String(r)) === String(dv).toUpperCase();
}
const rutPlano = (s) => String(s || "").replace(/[.\s]/g, "").toUpperCase();
const rutConPuntos = (cuerpo, dv) => `${String(cuerpo).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${String(dv).toUpperCase()}`;

const ETIQUETA = /^(datos|nombre|rut|banco|cuenta|monto|fecha|hora|email|correo|n[°ºuú]|tipo|medio|destinatario|destino|origen|desde|hacia|detalle|mensaje|motivo|asunto|descripci|comentario|tu cuenta|enviad|operaci|titular|pago de)/i;
// Frases de relleno de los bancos que a veces quedan justo debajo de «Mensaje:» cuando el pagador no escribió nada.
const RELLENO = /^(?:por tu seguridad|te recomendamos|cont[aá]ctanos|antes de imprimir|nota\s*:|importante\s*:|este (?:e-?mail|correo)|inf[oó]rm[ae]|si tienes dudas|para (?:m[aá]s|mayor)|recuerda|atentamente|cordialmente|saludos|¿|-{3,}|@)/i;
const SIN_GLOSA = /^(?:sin (?:mensaje|comentarios?|asunto|glosa|descripci[oó]n|motivo)|transferencia(?: realizada| de fondos)?|ninguno?|n\/a|-+|\.+)$/i;

function limpiarNombre(s) {
  let n = String(s || "").replace(/\s+/g, " ").trim();
  n = n.replace(new RegExp("^[^,]*(?:" + NOMBRE_PROPIO.source + ")[^,]*,\\s*", "i"), "");                          // «Data Logger Chile SPA, EMPRESA X te ha emitido…»
  n = n.replace(/\s*,?\s*\brut\b.*$/i, "").replace(/^(?:el\s+|la\s+)?(?:sr\.?\s*\(a\)\.?|sra?\.?|don|doña)\s+/i, "").replace(/[\s.,:;]+$/, "").trim();
  if (n.length < 3 || n.length > 90 || !/[A-Za-zÁÉÍÓÚÑáéíóúñ]{2}/.test(n) || /^[$\d]/.test(n) || /^fondos\b/i.test(n) || NOMBRE_PROPIO.test(normalizar(n))) return "";
  return n;
}

// Dónde termina el nombre dentro de una frase («… ha instruido», «, rut», «, le informamos», «realizó», «hoy»…)
const FIN_NOMBRE = String.raw`(?:\s*,\s*rut\b|\s*,\s*operaci[oó]n\b|\s*,?\s+(?:le|te|les)\s+(?:ha|han|informamos|comunicamos)\b|\s*,?\s+ha\s+(?:instruido|efectuado|realizado|transferido|hecho|enviado|emitido)\b|\s+realiz[oó](?=\s|$)|\s+hoy\b|\s+con fecha\b)`;
const CLIENTE = String.raw`\bnuestr[oa](?:\(a\))?\s+client[ea](?:\s+el|\s+la)?(?:\s+sr\.?\s*\(a\)\.?|\s+sra?\.?)?\s+`;
const NOMBRE_CON_FIN = [
  new RegExp(CLIENTE + "(.+?)" + FIN_NOMBRE, "i"),
  /\b(?:te|le) informamos que\s+(.+?)\s+(?:(?:le|te)\s+)?ha\s+(?:instruido|transferido)\b/i,   // «Te informamos que X ha instruido», «Le informamos que X le ha transferido $…»
  /\btransferencia de fondos de\s+(.+?)\s+hacia\b/i,
  /^(.+?)\s+ha instruido realizar una transferencia\b/i,
  /^(.+?)\s+te ha emitido un pago\b/i,
];
// Frases donde el nombre llega hasta el final de la línea
const NOMBRE_AL_FINAL = [
  new RegExp(CLIENTE + String.raw`(.+?)[.:]?\s*$`, "i"),
  /\btransferencia(?: a terceros)? realizada por\s+(.+?)[.]?\s*$/i,
  /\b(?:te|le) ha(?:n)? transferido\s*:\s*(.+?)[.]?\s*$/i,
];
const ETIQUETAS_NOMBRE = /^(?:titular (?:de la )?cuenta (?:de )?origen|raz[oó]n social|enviad[ao] por|nombre (?:del )?(?:ordenante|origen|titular|remitente|pagador|emisor)|ordenante)\s*:?\s*(.*)$/i;
const ETIQUETAS_MENSAJE = /^(descripci[oó]n|motivo|mensaje|asunto|comentario|glosa|detalle|n[uú]mero de factura)\s*(:?)\s*(.*)$/i;
const MENSAJE_DE = /^(?:mensaje|comentario)\s+(?:de|para)\s+.{1,80}?:\s*(.*)$/i;            // «Mensaje de EMPRESA X:» y el texto en la línea siguiente
const MENSAJE_PARA = /^(?:mensaje|comentario)\s+para\s+(?:el\s+)?destinatario\s*:?\s*(.*)$/i;    // con o sin dos puntos
const ASUNTO_GENERICO = /aviso|transferencia|comprobante|orden de pago|notificaci[oó]n|dep[oó]sito|abono|recibiste|proveedores/i;

const RE_AVISO = /transferencia|transferid|orden de pago|abono|deposit|pago recibido|pago (?:de|a) proveedores|instruccion de pago|emitido un pago|firmaste/;
const RE_RECIBIDA = /recibid[oa]|recibiste|a (?:su|tu) cuenta|hacia (?:su|tu|la) cuenta|a su favor|(?:le|te) ha(?:n)? transferido|ha instruido|nuestr[oa](?:\(a\))? cliente|realizada por|te ha emitido un pago|instruccion de pago/;
const RE_ENVIADA = /realizaste|has realizado|hiciste una transferencia|tu transferencia (?:fue|ha sido|se)|transferiste|cargo en (?:su|tu) cuenta|desde (?:su|tu) cuenta|la transferencia se realizo con exito/;
const RE_FALLIDA = /firma con error|no se pudo (?:firmar|realizar|efectuar|completar|cursar)|(?:transferencia|operacion) (?:fue |ha sido )?(?:rechazada|fallida|no realizada|anulada)|no fue posible (?:realizar|cursar)/;
const RE_PENDIENTE = /pendientes? de (?:firma|autorizacion|aprobacion)|requiere (?:tu|su) (?:firma|autorizacion)|operaci(?:on|ones) por firmar|falta(?:n)? (?:la |las )?firmas?/;

const ES_FECHA = /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}(?:\s|$)/;
const conPeso = (s) => { const m = String(s).match(/\$\s*(\d[\d.,]*)/); return m ? leerMonto(m[1]) : null; };

// Monto: primero el valor con «$» junto a una etiqueta «Monto…» (en la misma línea o en las siguientes),
// para no confundirlo con una fecha o un número de cuenta que venga antes.
function buscarMonto(lineas, plano) {
  for (let i = 0; i < lineas.length; i++) {
    const p = lineas[i].search(/\bmonto\b|\bpor un total de\b|\bun pago por\b/i);
    if (p < 0 || /monto m[aá]ximo/i.test(lineas[i])) continue;
    let v = conPeso(lineas[i].slice(p));
    for (let k = i + 1; v == null && k <= i + 4 && k < lineas.length; k++) { if (/monto m[aá]ximo/i.test(lineas[k])) break; v = conPeso(lineas[k]); }
    if (v != null) return v;
  }
  let m = plano.match(/\bpor (?:el|un) monto(?: de)?\s*:?\s*\$?\s*(\d{1,3}(?:[.,]\d{3})+|\d{3,})(?![\d/-])/i)        // «por el monto 698.604»
    || plano.match(/\bmonto\b[^\d$]{0,40}?(\d{1,3}(?:[.,]\d{3})+)(?![\d/-])/i);                                       // «Monto: 197.992»
  if (m) return leerMonto(m[1]);
  for (const l of lineas) { if (/monto m[aá]ximo/i.test(l)) continue; const v = conPeso(l); if (v != null && v >= 100) return v; }
  m = plano.match(/\bmonto\b[^\d$]{0,40}?(\d{4,})(?![\d/.,-])/i);
  return m ? leerMonto(m[1]) : null;
}

// texto: cuerpo ya limpio (una celda o frase por línea). de: dirección del remitente. fecha: Date del correo.
// Devuelve además «tipo»: recibida · enviada (la hizo la empresa) · no realizada · pendiente · otro · sin clasificar.
export function leerAviso({ de, asunto = "", texto = "", fecha = null }, { rutPropios = [], nombresPropios = [] } = {}) {
  NOMBRE_PROPIO = patronPropio(nombresPropios);
  const banco = bancoDe(de);
  const lineas = String(texto).split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const plano = lineas.join(" ");
  const cuerpoNorm = normalizar(lineas.join("\n"));
  const todoNorm = normalizar(asunto) + "\n" + cuerpoNorm;
  const propios = new Set(rutPropios.map((r) => rutPlano(r).replace(/-/g, "")));
  const esPropio = (cuerpo, dv) => propios.has(`${cuerpo}${String(dv).toUpperCase()}`);
  const sigue = (i, arr = lineas) => { for (let k = i + 1; k < Math.min(i + 4, arr.length); k++) { const v = arr[k].replace(/^[:\s]+/, ""); if (v) return v; } return ""; };
  const valorDe = (arr, re) => { for (let i = 0; i < arr.length; i++) { const m = arr[i].match(re); if (m) return ((m[1] || "").replace(/^[:\s]+/, "").trim() || sigue(i, arr)).replace(/\s+(?:monto|n[°ºo]\.?|rut|banco|cuenta|fecha)\b.*$/i, "").trim(); } return ""; };
  const rutsDe = (txt) => {
    const out = [];
    for (const m of String(txt).matchAll(/\b(\d{1,2}\.?\d{3}\.?\d{3})\s*-\s*([\dkK])(?![\dA-Za-z])/g)) {
      const cuerpo = m[1].replace(/\./g, "");
      if (rutValido(cuerpo, m[2])) out.push({ rut: rutConPuntos(cuerpo, m[2]), pos: m.index, propio: esPropio(cuerpo, m[2]) });
    }
    return out;
  };

  // Bloques «Origen» y «Destino» (BCI, Banco de Chile, Itaú)
  const idx = (re) => lineas.findIndex((l) => re.test(l));
  const iOrigen = idx(/^(?:datos (?:de|del) )?origen:?$|^desde:?$/i), iDestino = idx(/^(?:datos (?:de|del) )?destino:?$|^hacia:?$/i);
  const bloque = (ini, otro) => (ini < 0 ? [] : lineas.slice(ini + 1, otro > ini ? otro : Math.min(lineas.length, ini + 14)));
  const bOrigen = bloque(iOrigen, iDestino), bDestino = bloque(iDestino, iOrigen);
  const esNuestro = (arr) => arr.some((l) => NOMBRE_PROPIO.test(normalizar(l))) || rutsDe(arr.join(" ")).some((r) => r.propio);

  // ¿Quién hizo la transferencia? Si el origen es la empresa, o es la confirmación de una firma propia, es una salida.
  const origenPropio = bOrigen.length > 0 && esNuestro(bOrigen.slice(0, 6)) && !/has recibido|recibiste/.test(cuerpoNorm);
  const clienteCrudo = plano.match(new RegExp(CLIENTE + "(.+?)" + FIN_NOMBRE, "i"))?.[1] || "";
  const clientePropio = !!clienteCrudo && NOMBRE_PROPIO.test(normalizar(clienteCrudo));
  const firmada = /firmaste con exito/.test(cuerpoNorm);
  let tipo;
  if (RE_FALLIDA.test(cuerpoNorm)) tipo = "no realizada";
  else if (firmada || origenPropio || clientePropio) tipo = "enviada";
  else if (RE_PENDIENTE.test(cuerpoNorm)) tipo = "pendiente";
  else if (!RE_AVISO.test(todoNorm)) tipo = "otro";
  else {
    const rec = RE_RECIBIDA.test(todoNorm), env = RE_ENVIADA.test(cuerpoNorm);
    tipo = env && !rec ? "enviada" : rec ? "recibida" : "sin clasificar";
  }
  const enviada = tipo === "enviada";

  // Pagador (solo si la transferencia no es nuestra)
  let pagador = "";
  if (!enviada) {
    const probar = (lista, conSiguiente) => {
      for (let i = 0; i < lineas.length && !pagador; i++) {
        const candidatos = conSiguiente ? [lineas[i], lineas[i] + " " + (lineas[i + 1] || "")] : [lineas[i]];
        for (const c of candidatos) {
          for (const re of lista) { const m = c.match(re); if (m) { pagador = limpiarNombre(m[1]); if (pagador) break; } }
          if (pagador) break;
        }
      }
    };
    probar(NOMBRE_CON_FIN, true);
    if (!pagador) probar(NOMBRE_AL_FINAL, false);
    if (!pagador) probar([NOMBRE_AL_FINAL[1]], true);            // «…la transferencia realizada / por EMPRESA.» cortado en dos líneas
    if (!pagador && bOrigen.length) pagador = limpiarNombre(valorDe(bOrigen, /^(?:raz[oó]n social|nombre|titular)\s*:?\s*(.*)$/i));
    if (!pagador) {
      for (let i = 0; i < lineas.length && !pagador; i++) {
        const m = lineas[i].match(ETIQUETAS_NOMBRE);
        if (m) pagador = limpiarNombre(m[1].replace(/^[:\s]+/, "") || sigue(i));
      }
    }
    if (pagador && tipo === "sin clasificar") tipo = "recibida";
  }

  // Destinatario (solo en las transferencias que hizo la empresa)
  let destinatario = "", rut_destinatario = "", banco_destino = "";
  if (enviada) {
    const zona = bDestino.length ? bDestino : lineas;
    const nombre = valorDe(zona, /^(?:nombre(?: (?:del )?(?:destinatario|beneficiario))?|destinatario|beneficiario)\s*:?\s*(.*)$/i);
    destinatario = ETIQUETA.test(nombre) ? "" : nombre.replace(/[\s.,:;]+$/, "");
    banco_destino = bDestino.length ? valorDe(bDestino, /^banco\s*:?\s*(.*)$/i) : "";
    const rotulado = rutsDe(valorDe(lineas, /^rut (?:del )?(?:destinatario|beneficiario)\s*:?\s*(.*)$/i)).find((r) => !r.propio);
    rut_destinatario = (rotulado || rutsDe(bDestino.join(" ")).find((r) => !r.propio) || rutsDe(plano).find((r) => !r.propio))?.rut || "";
  }

  const monto = buscarMonto(lineas, plano);

  // N° de operación
  let n_operacion = "";
  let m = plano.match(/(?:\bn[°ºo]\.?|\bn[uú]mero|\bnro\.?|\bid|\bc[oó]digo)\s*(?:de\s+(?:la\s+)?)?(?:operaci[oó]n|comprobante|transacci[oó]n)\s*:?\s*([A-Za-z0-9_-]*\d[A-Za-z0-9_-]{3,})/i)
    || plano.match(/\boperaci[oó]n\s+n[°ºo]\.?\s*:?\s*([A-Za-z0-9_-]*\d[A-Za-z0-9_-]{3,})/i)
    || plano.match(/\boperaci[oó]n\s+referencia\s+(\d{4,})/i);
  if (m && !ES_FECHA.test(m[1])) n_operacion = m[1];
  if (!n_operacion) {       // tabla de dos columnas: la etiqueta en una línea y el valor una o dos líneas más abajo
    const i = idx(/^(?:n[°ºo]\.?|n[uú]mero|nro\.?|id|c[oó]digo)\s*(?:de\s+(?:la\s+)?)?(?:operaci[oó]n|comprobante|transacci[oó]n)\s*:?$/i);
    for (let k = i + 1; i >= 0 && k <= i + 3 && k < lineas.length && !n_operacion; k++) if (/^[A-Za-z0-9_-]*\d[A-Za-z0-9_-]{5,}$/.test(lineas[k]) && !ES_FECHA.test(lineas[k])) n_operacion = lineas[k];
  }
  if (!n_operacion) {       // «ID» o «Folio» solo en una línea y el valor en la siguiente
    const i = idx(/^(?:id|folio|n[°ºo]\.? de folio)\s*:?$/i);
    if (i >= 0 && /^[A-Za-z0-9_-]*\d[A-Za-z0-9_-]{5,}$/.test(lineas[i + 1] || "") && !ES_FECHA.test(lineas[i + 1])) n_operacion = lineas[i + 1];
  }
  if (!n_operacion) { m = String(asunto).match(/\bnro\.?\s*(\d{8,})/i); if (m) n_operacion = m[1]; }

  // Fecha y hora
  let f = "", hora = "";
  const f1 = plano.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s*(?:-|a las)?\s*(\d{1,2}):(\d{2}))?/);
  const f2 = plano.match(/\b(\d{1,2})\s+(?:de\s+)?(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*\.?\s+(?:de\s+)?(\d{4})(?:\D{0,6}(\d{1,2}):(\d{2}))?/i);
  if (f1 && (!f2 || f1.index <= f2.index)) { f = `${f1[3]}-${dos(f1[2])}-${dos(f1[1])}`; if (f1[4]) hora = `${dos(f1[4])}:${f1[5]}`; }
  else if (f2) { f = `${f2[3]}-${dos(MESES[f2[2].toLowerCase()])}-${dos(f2[1])}`; if (f2[4]) hora = `${dos(f2[4])}:${f2[5]}`; }
  if (!hora) {
    const h = plano.match(/\bhora\s*:?\s*(\d{1,2}):(\d{2})/i) || (f2 && f2[4] ? [0, f2[4], f2[5]] : null)
      || (f1 ? plano.match(new RegExp(f1[0].slice(0, 10).replace(/[/-]/g, "[/-]") + String.raw`\s*(?:-|a las)?\s*(\d{1,2}):(\d{2})`)) : null);     // la misma fecha, repetida más abajo con su hora
    if (h) hora = `${dos(h[1])}:${h[2]}`;
  }
  let fecha_del_correo = false;
  if (!f && fecha) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(fecha));
    fecha_del_correo = true;
  }

  // Glosa o mensaje de quien paga
  const valida = (v, deOtraLinea) => {
    v = String(v || "").replace(/\s+Importante\s*:.*$/i, "").trim();
    if (!v || v.length > 200 || RELLENO.test(v) || SIN_GLOSA.test(v) || (deOtraLinea && ETIQUETA.test(v))) return "";
    return v;
  };
  let mensaje = "";
  for (let i = 0; i < lineas.length && !mensaje; i++) {
    const l = lineas[i];
    let x = l.match(/informaci[oó]n provista por nuestro cliente\s*:\s*(.+?)(?:\s+Atentamente\b.*)?$/i);
    if (x) { mensaje = valida(x[1]); break; }
    x = l.match(/\bsiguiente comentario\s*:\s*(.*)$/i) || l.match(MENSAJE_PARA) || l.match(MENSAJE_DE);
    if (x) { mensaje = valida(x[1]) || valida(sigue(i), true); break; }
    const e = l.match(ETIQUETAS_MENSAJE);
    if (!e) continue;
    const etiqueta = normalizar(e[1]);
    const v = e[3].trim();
    if (etiqueta === "detalle" && !(e[2] && v)) continue;            // «Detalle de la transferencia» es un título
    if (/^(de|del|de la)\b/i.test(v) && !e[2]) continue;              // «Descripción de…» sin valor
    const valor = v ? valida(v) : valida(sigue(i), true);
    if (valor) mensaje = etiqueta.startsWith("numero de factura") ? `Factura ${valor}` : valor;
    else if (!v) break;                                                // la etiqueta venía vacía: no hay glosa
  }
  if (!mensaje && /te ha emitido un pago/.test(cuerpoNorm)) {          // Itaú pago de proveedores: la glosa va sin etiqueta, bajo la fecha de pago
    const a = idx(/^fecha de pago\b/i), b = idx(/^fecha de transacci[oó]n\b/i);
    if (a >= 0 && b > a) mensaje = lineas.slice(a + 1, b).filter((l) => !ES_FECHA.test(l) && !ETIQUETA.test(l)).map((l) => valida(l)).filter(Boolean).join(" · ");
  }
  if (!mensaje) {                                                      // pago a proveedores: documentos que se pagan
    const docs = [];
    for (let i = 0; i < lineas.length - 1; i++) if (/^(?:factura|boleta|nota de cr[eé]dito|orden de compra)\b/i.test(lineas[i]) && /^\d{1,12}$/.test(lineas[i + 1])) docs.push(`${lineas[i]} N° ${lineas[i + 1].replace(/^0+/, "")}`);
    if (docs.length) mensaje = docs.slice(0, 4).join(" · ");
  }
  if (!mensaje && banco === "Banco de Chile" && asunto && !ASUNTO_GENERICO.test(asunto)) mensaje = valida(asunto);   // Banco de Chile empresas pone la glosa en el asunto

  // RUT de quien paga: el del bloque de origen o el que acompaña al nombre; nunca el nuestro, el del destinatario ni uno escrito en la glosa.
  let rut_pagador = "";
  if (!enviada) {
    const deOrigen = rutsDe(bOrigen.join(" ")).find((r) => !r.propio);
    const todos = rutsDe(plano).filter((r) => !r.propio
      && !(mensaje && mensaje.includes(plano.slice(r.pos, r.pos + 6)))
      && !/(?:destinatario|beneficiario)\s*:?\s*$/i.test(plano.slice(Math.max(0, r.pos - 30), r.pos)));
    if (deOrigen) rut_pagador = deOrigen.rut;
    else if (todos.length) {
      const posNombre = pagador ? plano.toLowerCase().lastIndexOf(pagador.toLowerCase(), todos[todos.length - 1].pos) : -1;
      const cerca = posNombre >= 0 ? todos.find((r) => r.pos > posNombre && r.pos - posNombre < pagador.length + 60) : null;
      rut_pagador = (cerca || todos[0]).rut;
    }
  }

  // Cuenta de destino (en lo recibido, a cuál de las nuestras llegó; en lo enviado, la del destinatario)
  let cuenta_destino = "";
  const aCuenta = (v) => String(v || "").replace(/\D/g, "").replace(/^0+/, "");
  if (bDestino.length) cuenta_destino = aCuenta(bDestino.join(" ").match(/(?:cuenta[^\d$]{0,25}?|^\s*)(\d[\d-]{5,26})/i)?.[1]);
  if (!cuenta_destino) {
    m = plano.match(/(?:\bn[°ºo]\.?\s*(?:de\s+)?cuenta|\bnro\.?\s*cuenta|\bn[uú]mero (?:de )?cuenta|\bcuenta\s+(?:de\s+)?(?:destino|abono|destinatario)|(?:\ba|\bhacia)\s+(?:su|la|tu)\s+cuenta)[^\d$]{0,45}?(\d[\d-]{5,26})/i)
      || plano.match(/\bcuenta\b[^\d$]{0,70}?\bnro\.?\s*(\d[\d-]{5,26})/i)                 // «hacia su cuenta del banco X nro. 000…»
      || plano.match(/\bcuenta\s+(?:corriente|vista)[^\d$]{0,30}?(\d[\d-]{5,26})/i);
    if (m) cuenta_destino = aCuenta(m[1]);
  }
  if (!cuenta_destino) {      // «Cuenta» sola en una línea y el número en la siguiente
    const i = idx(/^(?:cuenta|n[°ºo]\.? (?:de )?cuenta|n[uú]mero (?:de )?cuenta)\s*:?$/i);
    if (i >= 0 && /^\d[\d-]{5,26}$/.test(lineas[i + 1] || "")) cuenta_destino = aCuenta(lineas[i + 1]);
  }

  const faltan = [];
  if (monto == null) faltan.push("monto");
  if (enviada) { if (!destinatario) faltan.push("destinatario"); }
  else { if (!pagador) faltan.push("pagador"); if (!rut_pagador) faltan.push("rut_pagador"); if (!n_operacion) faltan.push("n_operacion"); }
  return {
    banco: banco || "", tipo, pagador, rut_pagador,
    ...(enviada ? { destinatario, rut_destinatario, banco_destino } : {}),
    monto, fecha: f, hora, n_operacion, mensaje, cuenta_destino,
    ...(fecha_del_correo ? { nota_fecha: "El aviso no indica fecha: se usa la del correo." } : {}),
    faltan,
  };
}

/** Lee un aviso de banco. `ownRuts` y `ownNames`: RUT y nombres del propio negocio (para saber si la transferencia entró o salió). */
export function readBankNotice(mail: { from: string; subject: string; text: string; date?: string | null }, own: { ruts: string[]; names: string[] }): BankNotice {
  return leerAviso({ de: mail.from, asunto: mail.subject, texto: mail.text, fecha: mail.date ? new Date(mail.date) : null }, { rutPropios: own.ruts, nombresPropios: own.names });
}
