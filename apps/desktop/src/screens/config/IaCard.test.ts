import { describe, expect, it } from "vitest";
import { DemoBackend } from "../../data/demo/store";
import type { IaStatus } from "../../data";
import { iaPending } from "./IaCard";

const KEY = "nia_prueba_0123456789abcdefghijklmnop";
const off: IaStatus = { mode: "apagado", url: "", has_key: false, key_hint: "", consent_at: null, consent_by: null, needs_consent: true, checked_at: null, check: null, contract: 1 };

describe("IA de NÚCLEO en Configuración", () => {
  it("sin cambios no hay nada que guardar; encender el servidor pide el aviso", () => {
    expect(iaPending(off, "apagado", "", "")).toEqual({ dirty: false, askConsent: false });
    expect(iaPending(off, "simulado", "", "")).toEqual({ dirty: true, askConsent: false });
    expect(iaPending(off, "local", "https://ia.ejemplo.cl", KEY)).toEqual({ dirty: true, askConsent: true });
    const on: IaStatus = { ...off, mode: "local", url: "https://ia.ejemplo.cl", has_key: true, key_hint: "mnop", consent_at: "2026-12-12T12:00:00Z", consent_by: "dueño", needs_consent: false };
    expect(iaPending(on, "local", "https://ia.ejemplo.cl/", "")).toEqual({ dirty: false, askConsent: false });
    // Cambiar de servidor vuelve a pedir el aviso.
    expect(iaPending(on, "local", "https://otro.ejemplo.cl", "")).toEqual({ dirty: true, askConsent: true });
  });

  it("la demostración sigue las mismas reglas: apagada de fábrica, aviso para encender, llave oculta", async () => {
    const b = new DemoBackend();
    expect((await b.iaStatus()).mode).toBe("apagado");
    await expect(b.iaTest()).rejects.toThrow(/está apagada/);
    await expect(b.iaSave({ mode: "local", url: "http://ia.ejemplo.cl", key: KEY, consent: true })).rejects.toThrow(/https/);
    await expect(b.iaSave({ mode: "local", url: "https://ia.ejemplo.cl", key: "sk-ant-otra", consent: true })).rejects.toThrow(/nia_/);
    await expect(b.iaSave({ mode: "local", url: "https://ia.ejemplo.cl", key: KEY, consent: false })).rejects.toThrow(/aviso/);
    const st = await b.iaSave({ mode: "local", url: "https://ia.ejemplo.cl/", key: KEY, consent: true });
    expect(st).toMatchObject({ mode: "local", url: "https://ia.ejemplo.cl", has_key: true, key_hint: "mnop", needs_consent: false });
    expect(JSON.stringify(st)).not.toContain(KEY);
    await expect(b.iaSave({ mode: "local", url: "https://otro.ejemplo.cl", key: "", consent: false })).rejects.toThrow(/aviso/);
    const sim = await b.iaSave({ mode: "simulado", url: "https://ia.ejemplo.cl", key: "", consent: false });
    expect(sim.mode).toBe("simulado");
    expect((await b.iaTest()).check).toMatchObject({ ok: true, mode: "simulado" });
    expect(await b.iaDisconnect()).toMatchObject({ mode: "apagado", has_key: false });
  });
});
