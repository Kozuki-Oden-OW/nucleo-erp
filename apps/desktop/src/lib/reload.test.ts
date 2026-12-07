import { describe, expect, it } from "vitest";

// Sin navegador: un sessionStorage mínimo basta.
const store = new Map<string, string>();
(globalThis as { window?: unknown }).window = {
  sessionStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  },
};

const { rememberWorkMode, workModeBeforeReload } = await import("./reload");

describe("F5 retoma la sesión", () => {
  it("recuerda si se trabajaba en este computador o en la oficina", () => {
    expect(workModeBeforeReload()).toBeNull();
    rememberWorkMode("local");
    expect(workModeBeforeReload()).toBe("local");
    rememberWorkMode("oficina");
    expect(workModeBeforeReload()).toBe("oficina");
  });

  it("un valor desconocido no se retoma", () => {
    store.set("nucleo:trabajando", "otra-cosa");
    expect(workModeBeforeReload()).toBeNull();
  });
});
