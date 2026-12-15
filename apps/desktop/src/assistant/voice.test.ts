import { describe, expect, it } from "vitest";
import { chooseVoice, voiceGender } from "./voice";

// Las voces que trae un Windows en español, más una chilena para el caso en que está instalada.
const WINDOWS = [
  { name: "Microsoft David - English (United States)", lang: "en-US" },
  { name: "Microsoft Helena - Spanish (Spain)", lang: "es-ES" },
  { name: "Microsoft Pablo - Spanish (Spain)", lang: "es-ES" },
  { name: "Microsoft Sabina - Spanish (Mexico)", lang: "es-MX" },
  { name: "Microsoft Raul - Spanish (Mexico)", lang: "es-MX" },
];
const CHILE = [...WINDOWS, { name: "Microsoft Catalina Online (Natural) - Spanish (Chile)", lang: "es-CL" }, { name: "Microsoft Lorenzo Online (Natural) - Spanish (Chile)", lang: "es-CL" }];
const name = (voices: { name: string }[], i: number) => voices[i]?.name.split(" ")[1];

describe("voiceGender", () => {
  it("reconoce la voz por su nombre, sin confundir nombres parecidos", () => {
    expect(voiceGender("Microsoft Sabina - Spanish (Mexico)")).toBe("mujer");
    expect(voiceGender("Microsoft Raúl - Spanish (Mexico)")).toBe("hombre");
    expect(voiceGender("Spanish Female")).toBe("mujer");
    expect(voiceGender("Voz masculina 2")).toBe("hombre");
    expect(voiceGender("Juana")).toBeNull();
    expect(voiceGender("Google español")).toBeNull();
  });
});

describe("chooseVoice", () => {
  it("elige mujer, hombre y robot con el acento más cercano a Chile", () => {
    const mujer = chooseVoice(WINDOWS, "mujer");
    expect(name(WINDOWS, mujer.index)).toBe("Sabina");
    expect(mujer).toMatchObject({ pitch: 1, exact: true, chilean: false });
    const hombre = chooseVoice(WINDOWS, "hombre");
    expect(name(WINDOWS, hombre.index)).toBe("Raul");
    const robot = chooseVoice(WINDOWS, "robot");
    expect(name(WINDOWS, robot.index)).toBe("Raul");
    expect(robot.pitch).toBeLessThan(0.5);
    expect(robot.rate).toBeLessThan(1);
  });

  it("si hay una voz chilena, es la que usa", () => {
    expect(name(CHILE, chooseVoice(CHILE, "mujer").index)).toBe("Catalina");
    expect(name(CHILE, chooseVoice(CHILE, "hombre").index)).toBe("Lorenzo");
    expect(chooseVoice(CHILE, "robot").chilean).toBe(true);
  });

  it("sin una voz de ese tipo, cambia el tono de la que hay para que suenen distinto", () => {
    const solo = [{ name: "Microsoft Sabina - Spanish (Mexico)", lang: "es-MX" }];
    const hombre = chooseVoice(solo, "hombre");
    expect(hombre).toMatchObject({ index: 0, exact: false });
    expect(hombre.pitch).toBeLessThan(1);
    expect(chooseVoice(solo, "mujer").pitch).toBe(1);
    expect(chooseVoice(solo, "robot").pitch).toBeLessThan(hombre.pitch);
    // Sin voces en español: se usa la del sistema, con el tono de cada tipo.
    const none = chooseVoice([{ name: "Microsoft David", lang: "en-US" }], "mujer");
    expect(none.index).toBe(-1);
  });
});
