// El XML de la factura llega al cliente (D-SII-13): la herramienta, la casilla en su ficha y los
// avisos. Contra la demostración: nada sale.
import { describe, expect, it, vi } from "vitest";
import { duetNotices } from "../assistant/duet";
import { DemoBackend } from "../data/demo/store";
import { newClaims } from "../lib/siiArchive";
import { runTool } from "./tools";
import type { Backend, SiiDocument } from "../data";

const txt = (r: { content: { text: string }[] }) => r.content.map((c) => c.text).join("\n");

async function conFactura() {
  const b = new DemoBackend();
  await b.siiSaveSetup({ ambiente: "produccion", emisor: { giro: "Equipos", actecos: [465000], direccion: "Calle 1", comuna: "Santiago", ciudad: "Santiago", sucursal: null, rut_envia: "", unidad_sii: "" }, resolucion_fecha: "2026-12-01", resolucion_numero: 80 });
  await b.siiLoadCertificate("demo.pfx", "1234");
  await b.siiLoadCaf("demo.xml");
  await b.mailSave({ host: "smtp.correo.cl", port: 465, security: "tls", username: "ventas@negocio.cl", password: "x", from_name: "Negocio", from_email: "ventas@negocio.cl", reply_to: "", bcc_self: false, agent_send: true });
  const c = await b.addCustomer({ name: "Servicio de Salud Ejemplo", rut: "76.123.456-0", kind: "empresa" });
  const e = await runTool(b, "completo", "emitir_documento_sii", {
    tipo: 33, receptor: { rut: "76.123.456-0", razon_social: c.name, giro: "Salud", direccion: "Calle 2", comuna: "Curicó" },
    lineas: [{ nombre: "Registrador", cantidad: 2, precio: 33000 }], referencias: [{ tipo: "801", folio: "1000001-12-AG26" }], forma_pago: "credito", vencimiento: "2027-01-16",
  });
  expect(e.isError, txt(e)).toBeFalsy();
  return { b, c };
}

describe("el XML de la factura llega al cliente", () => {
  it("avisa que falta, lo envía, recuerda la casilla y no lo pide otra vez", async () => {
    const { b, c } = await conFactura();
    // Antes de que el SII la acepte no se le envía nada.
    const antes = await runTool(b, "completo", "enviar_xml_cliente", { documentos: ["33-1"], para: "dte@salud.cl" });
    expect(antes.isError).toBe(true);
    await runTool(b, "completo", "enviar_documentos_sii", { documentos: ["33-1"] });
    // Compra con orden de Mercado Público y no tiene casilla.
    expect(txt(await runTool(b, "ver", "consultar_estado_sii", { documento: "33-1" }))).toMatch(/FALTA enviar el XML \(el cliente no tiene casilla anotada\)/);
    const [d] = await b.siiDocuments();
    expect(duetNotices({ orders: [], sii: { ambiente: "produccion", folios: [], docs: [d!] } })[0]).toMatchObject({ severity: "alta", title: "1 factura del Estado sin enviar a su casilla" });
    const sin = await runTool(b, "completo", "enviar_xml_cliente", { documentos: ["33-1"] });
    expect(sin.isError).toBe(true);
    expect(txt(sin)).toMatch(/no tiene casilla anotada: búscala en su orden de compra/);

    const listo = txt(await runTool(b, "completo", "enviar_xml_cliente", { documentos: ["33-1"], para: "Recepcion@Salud.cl, dte@salud.cl" }));
    expect(listo).toMatch(/33-1: XML enviado a .*casilla anotada en su ficha/);
    expect((await b.customer(c.uid)).dte_email).toBe("recepcion@salud.cl, dte@salud.cl");
    const [ya] = await b.siiDocuments();
    expect(ya!.xml_needed).toBe(false);
    expect(txt(await runTool(b, "ver", "listar_documentos_sii", {}))).toMatch(/XML enviado el \d{4}-\d{2}-\d{2} a /);
    expect((await runTool(b, "borradores", "enviar_xml_cliente", { documentos: ["33-1"] })).isError).toBe(true);
  });

  it("la casilla se anota y se ve en la ficha con actualizar_cliente", async () => {
    const { b, c } = await conFactura();
    expect(txt(await runTool(b, "completo", "actualizar_cliente", { cliente: "76.123.456-0", casilla_xml: "dte@salud.cl" }))).toMatch(/casilla para el XML: «vacío» → «dte@salud.cl»/);
    expect((await b.customer(c.uid)).dte_email).toBe("dte@salud.cl");
    expect((await runTool(b, "completo", "actualizar_cliente", { cliente: "76.123.456-0", casilla_xml: "sin-arroba" })).isError).toBe(true);
  });

  it("una factura reclamada va primero, con el encargo de anularla y emitir otra sin timbrar nada", () => {
    const d = { id: 1, ambiente: "produccion", tipo: 33, tipo_nombre: "Factura electrónica", folio: 91, fecha: "2026-12-17", receptor_rut: "1-9", receptor: "SERVICIO DE SALUD", total_minor: 78540,
      estado: "aceptado", track_id: "1", glosa: null, created_at: "", claim: "reclamada", claim_text: "Reclamo al Contenido del Documento", claim_at: "25-12-2026 10:00:00" } as SiiDocument;
    const see = (x: SiiDocument) => duetNotices({ orders: [], sii: { ambiente: "produccion", folios: [], docs: [x] } });
    expect(see(d)[0]).toMatchObject({ severity: "alta", title: "1 factura reclamada por el cliente" });
    expect(see(d)[0]!.ask).toMatch(/No timbres nada sin mi «sí»/);
    // Ya anulada con su nota de crédito: no se vuelve a pedir.
    expect(see({ ...d, related: "ANULADA por la nota de crédito N° 30" })).toEqual([]);
  });

  it("los reclamos se preguntan al SII una vez por hora y un fallo no detiene la vuelta", async () => {
    const siiClaims = vi.fn(async () => [{ folio: 91 } as SiiDocument]);
    const t = Date.now() + 10 * 60 * 60_000;
    expect((await newClaims({ siiClaims } as unknown as Backend, t)).length).toBe(1);
    expect(await newClaims({ siiClaims } as unknown as Backend, t + 60_000)).toEqual([]);
    expect(siiClaims).toHaveBeenCalledTimes(1);
    expect(await newClaims({ siiClaims: async () => { throw new Error("sin conexión"); } } as unknown as Backend, t + 61 * 60_000)).toEqual([]);
  });
});
