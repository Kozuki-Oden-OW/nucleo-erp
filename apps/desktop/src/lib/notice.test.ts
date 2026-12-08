import { describe, expect, it } from "vitest";
import { localToIso, tomorrowMorning, waPhone } from "./notice";

describe("aviso por WhatsApp", () => {
  it("arma el número chileno con el 56 adelante", () => {
    expect(waPhone("956399355")).toBe("56956399355");
    expect(waPhone("+56 9 5639 9355")).toBe("56956399355");
    expect(waPhone("9 8187 5679")).toBe("56981875679");
    expect(waPhone(null)).toBeNull();
    expect(waPhone("123")).toBeNull();
  });
});

describe("aviso programado", () => {
  it("la hora del computador pasa a ISO; una hora con zona queda igual", () => {
    expect(localToIso("2026-12-09T08:37:00-03:00")).toBe("2026-12-09T11:37:00.000Z");
    expect(localToIso("2026-12-09T08:37Z")).toBe("2026-12-09T08:37:00.000Z");
    const local = localToIso("2026-12-09T08:37");
    expect(local && new Date(local).getHours()).toBe(8);
    expect(localToIso("")).toBeNull();
    expect(localToIso("mañana")).toBeNull();
    expect(tomorrowMorning()).toMatch(/^\d{4}-\d{2}-\d{2}T09:00$/);
  });
});
