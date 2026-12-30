import { describe, expect, it } from "vitest";
import type { InboxMail } from "../data/types";
import { Grounding, answeredBy, chatExamples, examplesFrom, reviewReply, sentByUs, wroteAfter } from "./replies";

const mail = (p: Partial<InboxMail>): InboxMail => ({ uid: 1, date: "2026-12-10T10:00:00-03:00", from_name: "Ana", from_email: "ana@clinica-ejemplo.cl", to: ["ventas@negocio.cl"], cc: [], subject: "Precio del registrador", text: "", html: "", seen: true, attachments: [], auto: false, is_reply: false, truncated: false, message_id: "p1@clinica-ejemplo.cl", ...p });

describe("lo que ya se respondió", () => {
  const asked = mail({ text: "Hola, ¿cuánto vale el registrador y viene con certificado?" });
  it("lo reconoce por el identificador, aunque cambie el asunto, y por asunto y destinatario", () => {
    const a = mail({ from_email: "ventas@negocio.cl", to: ["otra@clinica-ejemplo.cl"], subject: "Cotización", date: "2026-12-10T12:00:00-03:00", replies_to: ["p1@clinica-ejemplo.cl"], message_id: "r1@negocio.cl" });
    expect(answeredBy(asked, [a])?.message_id).toBe("r1@negocio.cl");
    const b = mail({ from_email: "ventas@negocio.cl", to: ["ana@clinica-ejemplo.cl"], subject: "RE: precio del Registrador", date: "2026-12-11T09:00:00-03:00", message_id: "r2@negocio.cl" });
    expect(answeredBy(asked, [b])?.message_id).toBe("r2@negocio.cl");
    // Lo que se le escribió antes de su correo no es una respuesta a ese correo.
    expect(answeredBy(asked, [{ ...b, date: "2026-12-01T09:00:00-03:00" }])).toBeNull();
    expect(answeredBy(asked, [{ ...b, to: ["luis@otra.cl"] }])).toBeNull();
  });

  it("lo busca en todas las casillas del negocio, sin repetirlo, y dice cuál no pudo leer", async () => {
    const r = mail({ from_email: "ventas@negocio.cl", to: ["ana@clinica-ejemplo.cl"], subject: "RE: Precio del registrador", date: "2026-12-10T12:00:00-03:00", replies_to: ["p1@clinica-ejemplo.cl"], message_id: "r1@negocio.cl" });
    const asks: unknown[] = [];
    const backend = { mailInbox: async (a: { account?: string | null }) => { asks.push(a); if (a.account === "rota@negocio.cl") throw new Error("clave"); return { account: "", mails: [r], exists: 1, more: false, previous_check: null }; } };
    const got = await sentByUs(backend as never, ["ventas@negocio.cl", "contacto@negocio.cl", "rota@negocio.cl"], { days: 3 });
    expect(got.failed).toEqual(["rota@negocio.cl"]);
    expect(got.mails).toHaveLength(1);
    expect(asks[0]).toEqual({ days: 3, sent: true, account: null });
    expect(answeredBy(asked, got.mails)?.message_id).toBe("r1@negocio.cl");
  });
  it("un correo no se contesta a sí mismo, y otro posterior con distinto asunto solo avisa", () => {
    const web = mail({ from_email: "ventas@negocio.cl", to: ["ventas@negocio.cl"], subject: "Consulta", message_id: "w1" });
    expect(answeredBy(web, [web])).toBeNull();
    const bill = mail({ from_email: "ventas@negocio.cl", to: ["Ana@clinica-ejemplo.cl"], subject: "Factura N° 700", date: "2026-12-10T12:00:00-03:00", message_id: "f1" });
    expect(answeredBy(asked, [bill])).toBeNull();
    expect(wroteAfter(asked, [bill], "ana@clinica-ejemplo.cl")?.subject).toBe("Factura N° 700");
    expect(wroteAfter({ ...asked, date: "2026-12-11T10:00:00-03:00" }, [bill], "ana@clinica-ejemplo.cl")).toBeNull();
  });

  it("aprende de las respuestas enviadas, con la pregunta citada y sin la firma", () => {
    const text = "Hola Ana:\n\nEl registrador vale $89.990 + IVA e incluye certificado de calibración.\n\nSaludos,\nPedro\n+56 9 1111 1111\n\nEl jue, 10 dic 2026 a las 10:00, Ana (<ana@clinica-ejemplo.cl>) escribió:\n> Hola, ¿cuánto vale el registrador y viene con certificado?\n";
    const s = mail({ from_email: "ventas@negocio.cl", to: ["ana@clinica-ejemplo.cl"], subject: "RE: Precio del registrador", is_reply: true, message_id: "r1@negocio.cl", text });
    const [e] = examplesFrom([s]);
    expect(e!.question).toBe("Hola, ¿cuánto vale el registrador y viene con certificado?");
    expect(e!.answer).toContain("incluye certificado");
    expect(e!.answer).not.toContain("1111");
    // Un correo que no responde a nadie no enseña a responder.
    expect(examplesFrom([{ ...s, subject: "Promoción", is_reply: false }])).toEqual([]);
    const w = chatExamples("Luis Soto", [{ who: "nosotros", text: "Buen día", time: "9:00" }, { who: "cliente", text: "¿Hacen envíos a Temuco?", time: "9:10" }, { who: "nosotros", text: "Sí, a Temuco demora dos días hábiles.", time: "9:12" }, { who: "cliente", text: "Gracias", time: "9:13" }]);
    expect(w).toHaveLength(1);
    expect(w[0]!.question).toContain("Temuco");
  });
});

describe("revisión antes de enviar", () => {
  const seen = new Grounding();
  seen.add("Registrador RC-51H · neto $89.990 · stock 12 unidades. Seguimiento 7001234567. Factura 629. Web https://negocio.cl/catalogo. Fono +56 9 2222 3333. Pide 3");
  const check = (t: string, channel: "correo" | "whatsapp" = "correo") => reviewReply(t, { channel, seen, ivaPpm: 190_000 });

  it("deja pasar lo que está respaldado, también con IVA o por cantidad", () => {
    expect(check("Hola Ana: vale $89.990 + IVA ($107.088 con IVA). Tres unidades son $269.970 netos.\nSu envío es el 7001234567 y la factura 629. Puede ver el catálogo en https://negocio.cl/catalogo. Saludos")).toEqual({ hard: [], soft: [] });
  });
  it("frena lo que tiene espacios por llenar, palabras internas o formato", () => {
    expect(check("Hola [nombre], le confirmo.").hard[0]).toContain("espacio por llenar");
    expect(check("Hola {cliente}").hard[0]).toContain("plantilla");
    expect(check("Tu número de seguimiento es XXXX").hard[0]).toContain("XXX");
    expect(check("La venta quedó en borrador en NÚCLEO.")).toMatchObject({ hard: [], soft: [expect.stringContaining("palabra interna")] });
    expect(reviewReply("Gracias por escribir a Núcleo Ferretero.", { channel: "correo", seen, own: ["Núcleo Ferretero SpA"] })).toEqual({ hard: [], soft: [] });
    expect(check("**Precio:** listo").hard[0]).toContain("Markdown");
    expect(check("a".repeat(1000), "whatsapp").hard[0]).toContain("muy largo");
  });
  it("marca los datos que nadie consultó", () => {
    const r = check("Vale $75.000, llega con el seguimiento 7009999999. Escríbame a otro@correo.cl o mire https://sitio-inventado.cl. Le adjunto la factura 700.");
    expect(r.hard).toEqual([]);
    expect(r.soft.join(" ")).toMatch(/75\.000/);
    expect(r.soft.join(" ")).toMatch(/7009999999/);
    expect(r.soft.join(" ")).toMatch(/otro@correo\.cl/);
    expect(r.soft.join(" ")).toMatch(/sitio-inventado/);
    expect(r.soft.join(" ")).toMatch(/factura 700/);
  });
});
