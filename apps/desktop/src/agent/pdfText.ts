// Texto de un PDF sencillo (una orden de compra, un documento del SII): descomprime cada flujo de
// contenido y junta lo que se dibuja con Tj/TJ, una línea por salto. Es el mismo lector que usa el
// Navegador de NÚCLEO dentro de las páginas (browser.js). Si el PDF usa otra codificación (texto
// como imagen, fuentes con tabla propia), no sale texto: el archivo queda guardado igual.

const dec = (t: string) => t.replace(/\\([0-7]{1,3})/g, (_, o: string) => String.fromCharCode(parseInt(o, 8))).replace(/\\([()\\])/g, "$1");
const OPS = /\((?:\\.|[^\\)])*\)\s*Tj|\[(?:[^\]\\]|\\.)*\]\s*TJ|T\*|-?[\d.]+\s+-?[\d.]+\s+T[dD]|(?:-?[\d.]+\s+){6}Tm|ET/g;

function latin1(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
}

export async function pdfText(bytes: Uint8Array, max = 12000): Promise<string | null> {
  if (typeof DecompressionStream === "undefined") return null;
  const s = latin1(bytes);
  const lines: string[] = [];
  let pos = 0;
  for (let guard = 0; guard < 400; guard++) {
    const a = s.indexOf("stream", pos);
    if (a < 0) break;
    let st = a + 6;
    if (s[st] === "\r") st++;
    if (s[st] === "\n") st++;
    const e = s.indexOf("endstream", st);
    if (e < 0) break;
    pos = e + 9;
    const dict = s.slice(Math.max(0, a - 300), a);
    if (/\/Subtype\s*\/Image/.test(dict) || !/FlateDecode/.test(dict) || /ASCII85Decode|ASCIIHexDecode/.test(dict)) continue;
    let txt = "";
    try {
      const ds = new DecompressionStream("deflate");
      const w = ds.writable.getWriter();
      void w.write(bytes.slice(st, e));
      void w.close();
      txt = latin1(new Uint8Array(await new Response(ds.readable).arrayBuffer()));
    } catch { continue; }
    if (!/BT[\s\S]*ET/.test(txt)) continue;
    let cur = "";
    OPS.lastIndex = 0;
    for (let m = OPS.exec(txt); m; m = OPS.exec(txt)) {
      const t = m[0];
      if (/Tj$/.test(t)) cur += dec(t.slice(1, t.lastIndexOf(")")));
      else if (/TJ$/.test(t)) for (const q of t.slice(1, t.lastIndexOf("]")).matchAll(/\((?:\\.|[^\\)])*\)/g)) cur += dec(q[0].slice(1, -1));
      else { if (cur.trim()) lines.push(cur.trim()); cur = ""; }
    }
    if (cur.trim()) lines.push(cur.trim());
  }
  const text = lines.join("\n");
  return text.length > max ? `${text.slice(0, max)}\n[…recortado…]` : text;
}

export function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
