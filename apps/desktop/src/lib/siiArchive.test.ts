import { describe, expect, it, vi } from "vitest";
import type { Backend, SiiDocument } from "../data";
import { folderOf, siiArchiveRound } from "./siiArchive";
import * as dte from "./dtePdf";

const doc = (id: number, estado: SiiDocument["estado"]): SiiDocument => ({
  id, ambiente: "produccion", tipo: 33, tipo_nombre: "Factura electrónica", folio: 568 + id, fecha: "2026-12-09",
  receptor_rut: "78079504-2", receptor: "M&R", total_minor: 1, estado, track_id: estado === "firmado" ? null : `T${id}`, glosa: null, created_at: "",
});

describe("archivo automático de los PDF del SII", () => {
  it("consulta lo enviado y guarda tributario y cedible de lo aceptado", async () => {
    vi.spyOn(dte, "buildDtePdf").mockReturnValue(new Uint8Array([37, 80, 68, 70, 45]));
    const docs = [doc(1, "enviado")];
    const saved: string[] = [];
    const b = {
      siiAwaitingStatus: async () => docs.filter((d) => d.estado === "enviado"),
      siiCheck: async (id: number) => { docs.find((d) => d.id === id)!.estado = "aceptado"; return docs; },
      siiPdfPending: async () => docs.filter((d) => d.estado === "aceptado" && !saved.some((n) => n.startsWith(`33-${d.folio}`))),
      business: async () => ({ logo: null }),
      siiPrintData: async () => ({ cedible: true }),
      siiSavePdf: async (id: number, folder: string | null, _pdf: Uint8Array, cedible?: boolean) => {
        expect(folder).toBeNull();
        const name = `33-${568 + id}${cedible ? "-cedible" : ""}.pdf`;
        saved.push(name);
        return { name, path: `D:\\Facturas\\${name}`, bytes: 5 };
      },
    } as unknown as Backend;
    const r = await siiArchiveRound(b);
    expect(r.checked).toBe(1);
    expect(saved).toEqual(["33-569.pdf", "33-569-cedible.pdf"]);
    expect(folderOf(r.saved[0]!.paths[0]!)).toBe("D:\\Facturas");
    // La vuelta siguiente no repite nada.
    const r2 = await siiArchiveRound(b);
    expect(r2.saved).toEqual([]);
    expect(saved.length).toBe(2);
  });
});
