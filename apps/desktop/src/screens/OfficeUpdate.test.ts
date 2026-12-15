import { describe, expect, it } from "vitest";
import { percent } from "./OfficeUpdate";

describe("percent", () => {
  it("muestra el avance sin pasarse de 100 ni dividir por cero", () => {
    expect(percent(0, 0)).toBe(0);
    expect(percent(1, 3)).toBe(33);
    expect(percent(3, 3)).toBe(100);
    expect(percent(5, 3)).toBe(100);
  });
});
