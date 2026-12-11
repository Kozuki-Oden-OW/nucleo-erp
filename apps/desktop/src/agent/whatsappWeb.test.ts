// El lector de WhatsApp Web, probado con el texto que entregó la página real en el Navegador de
// NÚCLEO (11-12-2026), con los teléfonos cambiados. Si WhatsApp cambia su pantalla, estas pruebas
// dicen qué dejó de calzar.
import { describe, expect, it } from "vitest";
import { chatMatches, isIgnored, newLines, parseChats, parseConversation, searchQueries } from "./whatsappWeb";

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
