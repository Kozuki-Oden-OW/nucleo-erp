import { beforeEach, describe, expect, it } from "vitest";
import type { DuetNotice } from "./duet";
import { duetSnapshot, hideDuetNotice, setDuetNotices, shownNotices } from "./duetStore";

const notice = (id: string): DuetNotice => ({ id, severity: "media", title: id, detail: "", href: "/pedidos" });

describe("duetStore", () => {
  beforeEach(() => {
    const mem = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } } });
  });

  it("lo oculto por hoy no se muestra, y al día siguiente vuelve", () => {
    setDuetNotices([notice("a"), notice("b")], "2026-12-15");
    expect(shownNotices(duetSnapshot()).map((x) => x.id)).toEqual(["a", "b"]);
    hideDuetNotice("2026-12-15", "a");
    expect(shownNotices(duetSnapshot()).map((x) => x.id)).toEqual(["b"]);
    // Al volver a calcularlos el mismo día sigue oculto; otro día, lo oculto de ayer ya no rige.
    setDuetNotices([notice("a"), notice("b")], "2026-12-15");
    expect(shownNotices(duetSnapshot()).map((x) => x.id)).toEqual(["b"]);
    setDuetNotices([notice("a"), notice("b")], "2026-12-16");
    expect(shownNotices(duetSnapshot()).map((x) => x.id)).toEqual(["a", "b"]);
  });
});
