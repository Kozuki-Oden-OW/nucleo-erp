import { describe, expect, it } from "vitest";
import { waPhone } from "./notice";

describe("aviso por WhatsApp", () => {
  it("arma el número chileno con el 56 adelante", () => {
    expect(waPhone("956399355")).toBe("56956399355");
    expect(waPhone("+56 9 5639 9355")).toBe("56956399355");
    expect(waPhone("9 8187 5679")).toBe("56981875679");
    expect(waPhone(null)).toBeNull();
    expect(waPhone("123")).toBeNull();
  });
});
