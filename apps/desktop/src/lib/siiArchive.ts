// Archivo automático de los documentos del SII: consulta solo el estado de lo enviado y, apenas el
// SII acepta un documento de producción, guarda su PDF (tributario y cedible) en la carpeta de
// facturas elegida en Configuración → Facturación SII. Corre en segundo plano mientras NÚCLEO está
// abierto; lo ya guardado (a mano o solo) no se vuelve a bajar.
import type { Backend, SiiDocument } from "../data";
import { buildDtePdf, dteCopias } from "./dtePdf";

export interface Archived { doc: SiiDocument; paths: string[] }

/** Consulta el estado de cada envío sin respuesta (un documento por envío). Los errores de red se callan: se reintenta en la próxima vuelta. */
export async function refreshSiiStatus(backend: Backend): Promise<number> {
  const waiting = await backend.siiAwaitingStatus();
  let n = 0;
  for (const d of waiting) {
    try { await backend.siiCheck(d.id); n++; } catch { /* el SII no respondió: otra vuelta */ }
  }
  return n;
}

/** Guarda el PDF de los documentos aceptados que aún no lo tienen. */
export async function archiveAccepted(backend: Backend): Promise<{ saved: Archived[]; failed: string[] }> {
  const pending = await backend.siiPdfPending();
  const saved: Archived[] = [];
  const failed: string[] = [];
  if (!pending.length) return { saved, failed };
  const logo = (await backend.business()).logo ?? null;
  for (const doc of pending) {
    try {
      const data = await backend.siiPrintData(doc.id);
      const paths: string[] = [];
      for (const copia of dteCopias(data, true)) {
        const f = await backend.siiSavePdf(doc.id, null, buildDtePdf(data, { copia, logo }), copia === "cedible");
        paths.push(f.path);
      }
      saved.push({ doc, paths });
    } catch (e) {
      failed.push(`${doc.tipo_nombre} N° ${doc.folio}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { saved, failed };
}

/** Cada cuánto se le pregunta al SII por los reclamos (NÚCLEO elige las facturas que toque revisar). */
const CLAIMS_EVERY = 60 * 60_000;
let claimsAt = 0;

/** Facturas que un cliente reclamó en el SII desde la última revisión. Si el SII no responde, se reintenta en la próxima hora. */
export async function newClaims(backend: Backend, now = Date.now()): Promise<SiiDocument[]> {
  if (now - claimsAt < CLAIMS_EVERY) return [];
  claimsAt = now;
  try { return await backend.siiClaims(); } catch { return []; }
}

/** Una vuelta completa: estado del SII, los PDF de lo aceptado y los reclamos de los clientes. El XML al cliente lo envía la vuelta de tareas automáticas. */
export async function siiArchiveRound(backend: Backend): Promise<{ saved: Archived[]; failed: string[]; checked: number; claimed: SiiDocument[] }> {
  const checked = await refreshSiiStatus(backend);
  const r = await archiveAccepted(backend);
  return { ...r, checked, claimed: await newClaims(backend) };
}

/** Carpeta donde quedó un archivo (para el aviso). */
export const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, "");
