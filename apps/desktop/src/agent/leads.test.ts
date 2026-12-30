import { describe, expect, it } from "vitest";
import type { InboxMail } from "../data";
import { sortMail } from "./inbox";
import { formLead, leadSubject, leadText } from "./leads";

const OWN = ["contacto@equipos-frio.cl", "ventas@equipos-frio.cl"];
const mail = (p: Partial<InboxMail>): InboxMail => ({ uid: 1, date: "2026-12-24T13:53:00-03:00", from_name: "Equipos Frío", from_email: "contacto@equipos-frio.cl", to: ["ventas@equipos-frio.cl"], cc: [], subject: "Cotización – TK-6 Pro – Web", text: "", html: "", seen: false, attachments: [], auto: false, is_reply: false, truncated: false, message_id: "f1@equipos-frio.cl", ...p });
const FORM = "Nueva consulta desde equipos-frio.cl\n\nTipo: Cotización / compra de productos\nNombre: Paula Inventada\nEmpresa: Comercial Ficticia spa\nCorreo: paula.inventada@gmail.com\nTeléfono: +56911112222\nProducto: TK-6 Pro\n\nMensaje:\nQuiero cotizar 30 unidades,\ncon envío a Quilpué.\n\n--\nEnviado desde https://equipos-frio.cl/contacto/";

describe("consultas del formulario de la página", () => {
  it("la que manda la propia página es de quien la escribió, no una copia propia", () => {
    const l = formLead(mail({ text: FORM }), OWN)!;
    expect(l).toMatchObject({ name: "Paula Inventada", company: "Comercial Ficticia spa", email: "paula.inventada@gmail.com", product: "TK-6 Pro", message: "Quiero cotizar 30 unidades,\ncon envío a Quilpué." });
    expect(leadSubject(l)).toBe("Su consulta por TK-6 Pro");
    expect(leadText(l)).toContain("30 unidades");
    const s = sortMail(mail({ text: FORM }), { account: OWN[1]!, addresses: OWN, ruts: [], names: [] });
    expect(s).toMatchObject({ kind: "cliente", lead: { email: "paula.inventada@gmail.com" } });
  });
  it("sirve la dirección de respuesta, y otros formatos de formulario", () => {
    expect(formLead(mail({ from_email: "wordpress@equipos-frio.cl", reply_to: "juan@cliente.cl", text: "Nombre\nJuan\nMensaje: ¿Tienen stock?" }), OWN)?.email).toBe("juan@cliente.cl");
  });
  it("un correo propio de verdad, o la respuesta a un formulario, no es una consulta", () => {
    expect(formLead(mail({ text: "Nicolás, te mando la factura.\nSaludos" }), OWN)).toBeNull();
    expect(formLead(mail({ text: FORM, is_reply: true }), OWN)).toBeNull();
    expect(formLead(mail({ text: FORM.replace("paula.inventada@gmail.com", OWN[0]!) }), OWN)).toBeNull();
    expect(formLead(mail({ from_email: "alguien@otra.cl", text: FORM }), OWN)).toBeNull();
  });
  it("lo que escribe alguien del negocio desde otro correo no es de un cliente", () => {
    expect(sortMail(mail({ from_email: "sofi.negocio@gmail.com", text: "Estimados, va la guía" }), { account: OWN[0]!, addresses: OWN, ruts: [], names: [], team: ["Sofi.Negocio@gmail.com"] }).kind).toBe("propio");
  });
});
