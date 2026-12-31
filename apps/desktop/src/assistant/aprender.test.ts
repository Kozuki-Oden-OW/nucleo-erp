import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AssistantReply, InboxAsk, InboxMail, LibraryItem } from "../data";
import { DemoBackend } from "../data/demo/store";
import { runTool } from "../agent/tools";
import { distill, learnFromMail, repliesFrom, type LearnDeps } from "./aprender";

beforeAll(() => { vi.stubGlobal("setTimeout", (f: () => void) => { queueMicrotask(f); return 0; }); });
afterAll(() => { vi.unstubAllGlobals(); });
const deps = (b: DemoBackend, x: Partial<LearnDeps> = {}): LearnDeps => ({ backend: b, stopped: () => false, say: () => undefined, exec: async (t, a) => { const id = await b.agentCallBegin(t, a); try { return await runTool(b, "completo", t, a); } finally { await b.agentCallEnd(id, true, ""); } }, ...x });
const MAILBOX = { host: "smtp.correo.cl", port: 465, security: "tls", username: "v", password: "x", from_name: "Negocio", from_email: "ventas@negocio.cl", reply_to: "", bcc_self: false, agent_send: true, inbox_read: true };

describe("aprender de lo ya respondido", () => {
  it("recorre los enviados por tramos y guarda cada respuesta con su pregunta", async () => {
    const b = new DemoBackend();
    await b.mailSave(MAILBOX as never);
    const asks: InboxAsk[] = [];
    vi.spyOn(b, "mailInbox").mockImplementation(async (a) => {
      asks.push(a);
      const m = (p: Partial<InboxMail>): InboxMail => ({ uid: 1, date: `${a.until}T10:00:00-03:00`, from_name: "", from_email: "", to: [], cc: [], subject: "", text: "", html: "", seen: true, attachments: [], auto: false, is_reply: false, truncated: false, ...p });
      const id = `q-${a.until}@x`;
      return { account: "ventas@negocio.cl", exists: 1, more: false, previous_check: null, mails: a.sent ? [m({ from_email: "ventas@negocio.cl", to: ["ana@uno.cl"], subject: "RE: Retiro", text: "Hola Ana, se retira de lunes a viernes de 9 a 16 horas en bodega.", message_id: `r-${a.until}@x`, replies_to: [id], is_reply: true })] : [m({ from_email: "ana@uno.cl", subject: "Retiro", text: "¿A qué hora puedo retirar mi pedido?", message_id: id })] };
    });
    expect(await learnFromMail(deps(b), 28)).toEqual({ added: 2, failed: [] });
    expect(asks.filter((a) => a.sent)).toHaveLength(2);
    expect((await b.replyExamplesList(10))[0]).toMatchObject({ question: "¿A qué hora puedo retirar mi pedido?", contact: "ana@uno.cl" });
  });
  it("saca respuestas que valen para cualquiera y las deja por aprobar", async () => {
    const b = new DemoBackend();
    await b.replyExamplesAdd([{ channel: "correo", reference: "1", contact: "a@b.cl", subject: "", question: "¿Horario de retiro?", answer: "De lunes a viernes de 9 a 16 horas, con la factura.", at: "2026-12-01" }]);
    const send = vi.fn(async () => ({ content: [{ type: "text", text: "{\"respuestas\":[{\"nombre\":\"Retiro en bodega\",\"cuando\":\"Preguntan por el retiro\",\"texto\":\"Se retira de lunes a viernes de 9 a 16 horas, con la factura.\"},{\"nombre\":\"precio\",\"cuando\":\"\",\"texto\":\"El equipo vale $39.900 con IVA incluido.\"}]}" }], cost_nano: 5 }) as unknown as AssistantReply);
    expect(await distill(deps(b), send, "r")).toEqual({ added: 1, cost: 5 });
    expect((await b.libraryList("respuesta"))[0]).toMatchObject({ name: "retiro-en-bodega", body: { aprobado: false } });
  });
  it("descarta precios, stock, cuentas, correos y lo que ya tiene", () => {
    const have = [{ name: "horario" }] as LibraryItem[];
    const j = (texto: string, nombre = "x-y") => JSON.stringify({ respuestas: [{ nombre, cuando: "c", texto }] });
    for (const t of ["Tenemos stock de todos los modelos ahora.", "Hacemos un 5 % de descuento siempre.", "Transfiera a la cuenta 12345678 del banco.", "Escriba a ventas@negocio.cl por favor.", "Hola [nombre], gracias por escribir."]) expect(repliesFrom(j(t), have), t).toEqual([]);
    expect(repliesFrom(j("Atendemos de lunes a viernes de 9 a 18.", "horario"), have)).toEqual([]);
    expect(repliesFrom("no es json", have)).toEqual([]);
  });
});
