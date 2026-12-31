// El lector de WhatsApp Web, probado con el texto que entregó la página real en el Navegador de
// NÚCLEO (11-12-2026), con los teléfonos cambiados. Si WhatsApp cambia su pantalla, estas pruebas
// dicen qué dejó de calzar.
import { beforeAll, describe, expect, it } from "vitest";
import type { Backend, BrowserControl } from "../data";
import { isGroup, chatMatches, isIgnored, newLines, parseChats, parseConversation, searchQueries, sendInChat, waits, type WaOpen } from "./whatsappWeb";

const LISTA = `Visualiza llamadas recientes o inicia una nueva con hasta 32 personas.
27
2
Todos
No leídos
29
Favoritos
Grupos
1
A
2 mensajes no leídos
+56 9 1111 0001
9:55 a.m.
Me manda la direccion
2
6 mensajes no leídos
Mercado Libre
8:43 a.m.
Tu horario de envío del 14/dic al 18/dic está disponible La próxima semana, lleva tus paquetes a una agencia Mercado Libre antes de las 15:15 hs.
6
+56 9 1111 0002
Ayer
Ok muchas gracias
M
+56 9 1111 0003
Ayer
Comprobante-TEF_IPE2612101410127109133810.pdf • 1 página
F
+56 9 1111 0004
Ayer
Estimados, igualmente me gustaría una cotización de este equipo con soporte de monitorización remota. https://elitechchile.cl/producto/rcw-360-plus/
1 mensaje no leído
+56 9 1111 0005
miércoles
Ya perfecto informo entonces gracias
1
1 mensaje no leído
Nicolas Mariangel
martes
2 fotos
1
+56 9 1111 0006
lunes
Cual es la diferencia?
Las llamadas y videollamadas ya están disponibles
Ahora puedes hacer llamadas y unirte a ellas en WhatsApp Web.
Ir a Llamadas
Enviar documento
Añadir contacto
Invitar a un amigo
Nueva llamada
Tus mensajes personales están cifrados de extremo a extremo`;

const BUSQUEDA = `Visualiza llamadas recientes o inicia una nueva con hasta 32 personas.
27
2
Todos
No leídos
29
Favoritos
Grupos
1
Chats
F
+56 9 1111 0004
Ayer
Estimados, igualmente me gustaría una cotización de este equipo con soporte de monitorización remota. https://elitechchile.cl/producto/rcw-360-plus/
Las llamadas y videollamadas ya están disponibles
Tus mensajes personales están cifrados de extremo a extremo`;

describe("lista de chats de WhatsApp Web", () => {
  it("saca cada chat con su hora, su último mensaje y lo que tiene sin leer", () => {
    const chats = parseChats(LISTA);
    expect(chats.map((c) => c.name)).toEqual(["+56 9 1111 0001", "Mercado Libre", "+56 9 1111 0002", "+56 9 1111 0003", "+56 9 1111 0004", "+56 9 1111 0005", "Nicolas Mariangel", "+56 9 1111 0006"]);
    expect(chats.map((c) => c.unread)).toEqual([2, 6, 0, 0, 0, 1, 1, 0]);
    expect(chats.map((c) => c.time)).toEqual(["9:55 a.m.", "8:43 a.m.", "Ayer", "Ayer", "Ayer", "miércoles", "martes", "lunes"]);
    expect(chats[0]!.preview).toBe("Me manda la direccion");
    expect(chats[3]!.preview).toContain("Comprobante-TEF");
    expect(chats[7]!.preview).toBe("Cual es la diferencia?");
  });

  it("con el buscador en uso cuentan solo los resultados bajo «Chats»", () => {
    expect(parseChats(BUSQUEDA, true)).toEqual([{ name: "+56 9 1111 0004", time: "Ayer", unread: 0, preview: expect.stringContaining("monitorización remota") }]);
    expect(parseChats(LISTA, true)).toEqual([]);
  });

  it("un chat sin último mensaje no se come el nombre del siguiente", () => {
    const chats = parseChats("Grupos\nCliente Uno\n10:01 a.m.\nCliente Dos\nAyer\nHola");
    expect(chats.map((c) => [c.name, c.preview])).toEqual([["Cliente Uno", ""], ["Cliente Dos", "Hola"]]);
  });
});

describe("a quién corresponde un chat", () => {
  it("por teléfono, con o sin código de país, y por nombre", () => {
    expect(chatMatches("+56 9 1111 0004", "+56911110004")).toBe(true);
    expect(chatMatches("+56 9 1111 0004", "1111 0004")).toBe(true);
    expect(chatMatches("+56 9 1111 0004", "+56 9 1111 0005")).toBe(false);
    expect(chatMatches("Laboratorio Alfa", "laboratorio")).toBe(true);
    expect(chatMatches("Laboratorio Alfa", "Clínica")).toBe(false);
    // Un nombre con números no se confunde con un teléfono.
    expect(chatMatches("Bodega 12345678", "12345678")).toBe(false);
  });

  it("el teléfono se busca como WhatsApp lo muestra", () => {
    expect(searchQueries("+56 9 1111 0004")[0]).toBe("1111 0004");
    expect(searchQueries("+56 9 1111 0004")).toContain("56911110004");
    expect(searchQueries("Laboratorio Alfa")).toEqual(["Laboratorio Alfa"]);
  });

  it("los chats excluidos calzan por número o por nombre de contacto", () => {
    const ig = ["56977777777", "Mamá"];
    expect(isIgnored("+56 9 7777 7777", ig)).toBe(true);
    expect(isIgnored("9 7777 7777", ig)).toBe(true);
    expect(isIgnored("mama", ig)).toBe(true);
    expect(isIgnored("Mamá Lab", ig)).toBe(false);
    expect(isIgnored("+56 9 7777 7778", ig)).toBe(false);
  });
});

describe("conversación abierta en WhatsApp Web", () => {
  const ABIERTO = `${BUSQUEDA.split("\nLas llamadas")[0]}
+56 9 1111 0006
haz clic aquí para ver la información de contacto
domingo
domingo
Los mensajes y las llamadas están cifrados de extremo a extremo. Solo las personas en este chat pueden leerlos, escucharlos o compartirlos. Más información
+56 9 1111 0006
~Lily 🥰
Hola, me interesa cotizar un data logger. ¿Pueden ayudarme?
12:25 a.m.
lunes
Hola buen día, si dime
1:14 p.m.
Buen día
3:31 p.m.
Necesito un data logger de temperatura con sonda. Quisiera saber sus opciones
3:31 p.m.
RC-5+ o TLog-10E
4:28 p.m.
Cual es la diferencia?
7:30 p.m.
Escribe un mensaje`;

  it("separa los mensajes y dice quién los escribió por las marcas de envío", () => {
    const lines = newLines(BUSQUEDA, ABIERTO);
    const msgs = parseConversation(lines, "+56 9 1111 0006", ["1:14 p.m.", "4:28 p.m."]);
    expect(msgs.map((m) => [m.who, m.time, m.text])).toEqual([
      ["cliente", "12:25 a.m.", "Hola, me interesa cotizar un data logger. ¿Pueden ayudarme?"],
      ["nosotros", "1:14 p.m.", "Hola buen día, si dime"],
      ["cliente", "3:31 p.m.", "Buen día"],
      ["cliente", "3:31 p.m.", "Necesito un data logger de temperatura con sonda. Quisiera saber sus opciones"],
      ["nosotros", "4:28 p.m.", "RC-5+ o TLog-10E"],
      ["cliente", "7:30 p.m.", "Cual es la diferencia?"],
    ]);
    expect(msgs[1]!.day).toBe("lunes");
  });

  it("un mensaje de varias líneas y uno editado quedan enteros", () => {
    const msgs = parseConversation(["Ayer", "Hola, quiero cotización del RC-5+ TE", "Favor incluir envío a Freirina, Atacama.", "Rut: 11111111-1", "Editado7:19 a.m.", "Estimados, igualmente me gustaría otra cotización.", "7:20 a.m."], "+56 9 1111 0004", []);
    expect(msgs).toHaveLength(2);
    expect(msgs[0]!.text).toBe("Hola, quiero cotización del RC-5+ TE\nFavor incluir envío a Freirina, Atacama.\nRut: 11111111-1");
    expect(msgs[0]!.time).toBe("7:19 a.m.");
    expect(msgs.every((m) => m.who === "cliente" && m.day === "Ayer")).toBe(true);
  });

  it("los contadores que cambian en la lista no se mezclan, y «Hoy» puede ser un mensaje", () => {
    const msgs = parseConversation(["1", "Laboratorio Alfa", "haz clic aquí para ver la información de contacto", "Hoy", "Hola, buenas tardes", "9:54 a.m.", "Hoy", "9:55 a.m.", "2", "9:56 a.m."], "Laboratorio Alfa", []);
    expect(msgs.map((m) => [m.day, m.time, m.text])).toEqual([["Hoy", "9:54 a.m.", "Hola, buenas tardes"], ["Hoy", "9:55 a.m.", "Hoy"], ["Hoy", "9:56 a.m.", "2"]]);
  });

  it("si a una misma hora hay mensajes de ambos lados, no adivina", () => {
    const msgs = parseConversation(["Hoy", "¿Tienen stock?", "10:05 a.m.", "Sí, tenemos.", "10:05 a.m."], "Cliente", ["10:05 a.m."]);
    expect(msgs.map((m) => m.who)).toEqual(["sin confirmar", "sin confirmar"]);
  });
});

// La vista previa de un archivo, con los controles que entregó la página real el 14-12-2026: el botón
// que envía ya no dice «Enviar» sino «Enviar 1 seleccionado», y «Cerrar» pregunta si se descarta.
describe("adjuntar un archivo en WhatsApp Web", () => {
  beforeAll(() => { Object.assign(waits, { step: 0, open: 0, sent: 0, file: 0, load: 0 }); });
  const b = (n: number, l: string): BrowserControl => ({ n, k: "botón", l });
  const CHAT: BrowserControl[] = [b(57, "Reenviar archivo multimedia"), b(67, "7:14 p.m."), { n: 69, k: "botón", l: "Adjuntar", v: "cerrado" },
    { n: 71, k: "campo", l: "Escribir un mensaje para Nicolas Mariangel", v: "" }, b(72, "Mensaje de voz"), { n: 74, k: "archivo", l: "campo de archivo", h: 1 }];
  const PDF = "COT-1587 Laboratorio Clínico Veterinario.pdf";
  /** WhatsApp Web de mentira: chat → vista previa (al entregar el archivo) → enviado o descartado. */
  function page(sendLabel: string | null, sends = true) {
    let state: "chat" | "vista" | "duda" | "enviado" = "chat";
    const clicks: string[] = [];
    const controls = (): BrowserControl[] => state === "chat" || state === "enviado" ? [...CHAT, ...(state === "enviado" ? [b(110, "7:20 p.m.")] : [])]
      : [b(86, "Cerrar"), { n: 88, k: "campo", l: "Añade un comentario", v: "" }, b(92, "Quitar archivo adjunto"), ...(sendLabel ? [b(93, sendLabel)] : []), { n: 94, k: "archivo", l: "campo de archivo", h: 1 }, ...CHAT,
        ...(state === "duda" ? [b(99, "Descartar"), b(100, "Cancelar")] : [])];
    const text = () => ["Nicolas Mariangel", "Hoy", ...(state === "vista" || state === "duda" ? [PDF, "1 página", "Añade un comentario"] : []), ...(state === "enviado" ? ["PDF", PDF, "1 página•PDF•455 kB", "7:20 p.m."] : []), "Escribe un mensaje"].join("\n");
    const backend = {
      browserRead: async () => ({ page: { url: "https://web.whatsapp.com/", title: "WhatsApp", frames: [{ path: "", href: "", title: "", type: "text/html", text: text(), controls: controls() }] } }),
      browserUpload: async (n: number) => { if (n === 74 && state === "chat") state = "vista"; return { result: { ok: "puesto" } }; },
      browserAct: async (_op: string, n: number) => {
        const c = controls().find((x) => x.n === n);
        if (!c) return { result: { error: `no conozco «w${n}»` } };
        clicks.push(c.l);
        if (n === 93 && sends) state = "enviado";
        else if (n === 86) state = "duda";
        else if (n === 99) state = "chat";
        return { result: { ok: "clic" } };
      },
    } as unknown as Backend;
    return { backend, clicks, state: () => state };
  }
  const OPEN = { chat: { name: "Nicolas Mariangel" }, search: 13, composer: CHAT[3]! } as unknown as WaOpen;

  it("pulsa el botón de la vista previa aunque no diga solo «Enviar»", async () => {
    for (const label of ["Enviar 1 seleccionado", "Enviar", "Send 1 selected", "Enviar documento"]) {
      const p = page(label);
      const out = await sendInChat(p.backend, OPEN, "", [PDF], [{ folder: "cotizaciones", file: PDF }]);
      expect(out, label).toMatchObject({ files: [PDF], failed: [] });
      expect(p.clicks).toEqual([label]);
    }
  });

  it("un botón que ya estaba en el chat no se toma por el de la vista previa", async () => {
    const p = page(null);
    const out = await sendInChat(p.backend, OPEN, "", [PDF]);
    expect(out.files).toEqual([]);
    expect(out.failed[0]).toMatch(/no mostró el botón que envía el archivo \(botones nuevos en la página: «Cerrar», «Quitar archivo adjunto»\)\. Cerré la vista previa sin enviar/);
    // No pulsó «Reenviar archivo multimedia» ni nada del chat: solo cerró y descartó.
    expect(p.clicks).toEqual(["Cerrar", "Descartar"]);
    expect(p.state()).toBe("chat");
  });

  it("si el archivo no sale, cierra la vista previa para que no se pegue al mensaje siguiente", async () => {
    const p = page("Enviar 1 seleccionado", false);
    const out = await sendInChat(p.backend, OPEN, "", [PDF]);
    expect(out.files).toEqual([]);
    expect(out.failed[0]).toMatch(/el archivo no salió\. Cerré la vista previa sin enviar/);
    expect(p.state()).toBe("chat");
  });
});

describe("grupos", () => {
  const open = (name: string, label: string, after: string) => ({ chat: { name, time: "9:00", preview: "", unread: 1 }, before: { text: name } as never, after: { text: `${name}\n${after}` } as never, composer: { n: 1, k: "campo", l: label, v: "" } as never });
  it("los reconoce por el cuadro de mensaje, los participantes o varios nombres con «~»", () => {
    expect(isGroup(open("Bodega", "Escribir un mensaje al grupo Bodega", "Hola\n9:00"))).toBe(true);
    expect(isGroup(open("Bodega", "Escribe un mensaje", "Bodega\nAna, Luis, Tú\nHola\n9:00"))).toBe(true);
    expect(isGroup(open("Bodega", "Escribe un mensaje", "Bodega\n+56 9 1111 0001\n~ Ana\nHola\n9:00\n+56 9 1111 0002\n~ Luis\nHola\n9:01"))).toBe(true);
  });
  it("una empresa que se llama «Grupo» no lo es", () => {
    expect(isGroup(open("Grupo Andes SpA", "Escribir un mensaje para Grupo Andes SpA", "Grupo Andes SpA\nHola, somos tres, tú dirás\n9:00"))).toBe(false);
    expect(isGroup(open("+56 9 1111 0001", "Escribir un mensaje para +56 9 1111 0001", "+56 9 1111 0001\n~Ana\nHola\n9:00"))).toBe(false);
  });
});
