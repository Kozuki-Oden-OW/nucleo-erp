const { chromium } = require("playwright");
const path = require("path");
const SCRIPT = path.join(__dirname, "..", "..", "apps", "desktop", "src-tauri", "src", "browser.js");
let n = 0;
async function cmd(page, c) {
  const id = String(++n);
  await page.evaluate((c) => window.__nucleoWeb.run(c), { ...c, id });
  let size = -1;
  for (let i = 0; i < 100 && size < 0; i++) { await page.waitForTimeout(50); size = await page.evaluate((id) => window.__nucleoWeb.size(id), id); }
  if (size < 0) throw new Error("sin respuesta a " + JSON.stringify(c));
  const body = await page.evaluate(([id, s]) => window.__nucleoWeb.part(id, 0, s), [id, size]);
  await page.evaluate((id) => window.__nucleoWeb.done(id), id);
  return JSON.parse(body);
}
const fails = [];
function check(name, ok, extra) { console.log((ok ? "PASA  " : "FALLA ") + name + (extra && !ok ? "  → " + JSON.stringify(extra) : "")); if (!ok) fails.push(name); }
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  await ctx.addInitScript({ path: SCRIPT });
  const page = await ctx.newPage();
  await page.goto("file://" + path.join(__dirname, "page.html"));
  await page.waitForTimeout(300);
  if (process.env.SIN_FOCO) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    const other = await ctx.newPage();
    await other.goto("about:blank");
    await other.bringToFront();
    await page.waitForTimeout(200);
    console.log("ventana sin foco: document.hasFocus() =", await page.evaluate(() => document.hasFocus()), "· visibilidad =", await page.evaluate(() => document.visibilityState));
  }
  if (process.env.SIN_EXEC) await page.evaluate(() => { document.execCommand = () => false; });
  let r = await cmd(page, { op: "leer" });
  const ctrls = () => r.frames.flatMap((f) => f.controls);
  const by = (re) => ctrls().find((c) => re.test(c.l));
  console.log(ctrls().map((c) => `[w${c.n}] ${c.k} «${c.l}»${c.v !== undefined ? ` = «${c.v}»` : ""}`).join("\n"));
  const plain = by(/Escribir un mensaje para/), rich = by(/^Escribe un mensaje$/), bare = by(/Nota libre/), outer = by(/Editor con partes/), send = by(/^Enviar$/);
  check("el cuadro de mensaje aparece como campo con su etiqueta", plain && plain.k === "campo");
  check("el cuadro con texto de ayuda aparece como campo", rich && rich.k === "campo");
  check("un editable simple aparece con lo que tiene escrito", bare && bare.k === "campo" && bare.v === "texto viejo", bare);
  check("de un editor anidado cuenta solo el de afuera", ctrls().filter((c) => /Editor con partes|anidado/.test(c.l + (c.v || ""))).length === 1, ctrls().filter((c) => /partes|anidado/.test(c.l)));
  check("lo no editable no es campo", !ctrls().some((c) => c.k === "campo" && /no editable/.test(c.v || "")));

  const T1 = "Hola, buenos días. Le envío la cotización COT-1584: RC-5+ con sonda $27.900 IVA incluido; ñandú, «comillas», ¿está bien? -40 a 85 °C.";
  let a = await cmd(page, { op: "escribir", ref: plain.n, texto: T1 });
  check("escribe en el editor de texto plano", !!a.ok, a);
  check("el editor (su estado interno) tiene el texto exacto", (await page.evaluate(() => window.__textOf("plain"))) === T1, await page.evaluate(() => window.__textOf("plain")));

  a = await cmd(page, { op: "escribir", ref: rich.n, texto: T1 });
  check("escribe en el editor enriquecido", !!a.ok, a);
  check("su estado interno tiene el texto exacto", (await page.evaluate(() => window.__textOf("rich"))) === T1);

  const T2 = "Segundo texto que reemplaza al primero.";
  a = await cmd(page, { op: "escribir", ref: rich.n, texto: T2 });
  check("volver a escribir reemplaza lo que había", !!a.ok && (await page.evaluate(() => window.__textOf("rich"))) === T2, await page.evaluate(() => window.__textOf("rich")));

  r = await cmd(page, { op: "leer" });
  check("la lectura muestra el valor escrito y conserva el número", by(/^Escribe un mensaje$/).n === rich.n && by(/^Escribe un mensaje$/).v === T2, by(/^Escribe un mensaje$/));

  a = await cmd(page, { op: "clic", ref: send.n });
  await page.waitForTimeout(400);
  let sent = await page.evaluate(() => window.__sent || []);
  check("el botón Enviar manda lo escrito", sent.length === 1 && sent[0].t === T2, sent);
  check("el cuadro queda vacío después de enviar", (await page.evaluate(() => window.__textOf("rich"))) === "");

  const T3 = "Línea uno\nLínea dos\n\nLínea cuatro";
  a = await cmd(page, { op: "escribir", ref: rich.n, texto: T3 });
  const got3 = await page.evaluate(() => window.__textOf("rich"));
  check("respeta los saltos de línea sin enviar", !!a.ok && got3.replace(/\n+/g, "\n") === T3.replace(/\n+/g, "\n") && (await page.evaluate(() => (window.__sent || []).length)) === 1, { a, got3 });
  a = await cmd(page, { op: "escribir", ref: plain.n, texto: T3 });
  const got3p = await page.evaluate(() => window.__textOf("plain"));
  check("saltos de línea en texto plano", !!a.ok && got3p.replace(/\n+/g, "\n") === T3.replace(/\n+/g, "\n"), { a, got3p });

  a = await cmd(page, { op: "escribir", ref: plain.n, texto: "Con Enter", enter: true });
  await page.waitForTimeout(500);
  sent = await page.evaluate(() => window.__sent || []);
  check("con enter=true el editor recibe la tecla y envía", sent.length === 2 && sent[1].t === "Con Enter", sent);

  a = await cmd(page, { op: "escribir", ref: bare.n, texto: "Nuevo contenido" });
  if (process.env.SIN_EXEC) check("un editable simple que no toma el texto lo dice (sin comandos de edición)", !!a.error && !a.ok, a);
  else check("escribe en un editable simple", !!a.ok && (await page.evaluate(() => document.getElementById("bare").innerText.trim())) === "Nuevo contenido", { a, t: await page.evaluate(() => document.getElementById("bare").innerText) });

  a = await cmd(page, { op: "escribir", ref: plain.n, texto: "" });
  check("escribir vacío limpia el cuadro", !!a.ok && (await page.evaluate(() => window.__textOf("plain"))) === "", { a, t: await page.evaluate(() => window.__textOf("plain")) });

  const inp = by(/Buscar un chat/);
  a = await cmd(page, { op: "escribir", ref: inp.n, texto: "7149 5789" });
  check("los campos normales siguen igual", !!a.ok && (await page.evaluate(() => document.getElementById("buscar").value)) === "7149 5789");

  // Un editor que rechaza todo: debe informar el error, no decir que escribió.
  await page.evaluate(() => { const d = document.createElement("div"); d.id = "terco"; d.contentEditable = "true"; d.setAttribute("aria-label", "Editor terco"); d.addEventListener("input", () => { d.textContent = ""; }); d.addEventListener("paste", (e) => e.preventDefault()); document.body.appendChild(d); });
  r = await cmd(page, { op: "leer" });
  a = await cmd(page, { op: "escribir", ref: by(/Editor terco/).n, texto: "x" });
  check("si la página no toma el texto, lo dice", !!a.error && !a.ok, a);
  check("sin errores del editor", !(await page.evaluate(() => (window.__errs || []).length)), await page.evaluate(() => window.__errs));
  await browser.close();
  console.log(fails.length ? `\n${fails.length} FALLARON` : "\nTODO PASA");
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
