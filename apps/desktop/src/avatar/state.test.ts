import { describe, expect, it } from "vitest";
import { POSES, avatarState, blinkAmount, nextBlink, rng, talkLevel, type AvatarSignals, type AvatarState } from "./state";

const base: AvatarSignals = { configured: true, busy: false, doing: "", speaking: false, confirming: false, failed: false, troubled: false, justDone: false };
const st = (over: Partial<AvatarSignals>) => avatarState({ ...base, ...over });

describe("estado del avatar según lo que hace el asistente", () => {
  it("sin trabajo está disponible: no simula actividad", () => {
    expect(st({})).toBe("idle");
    expect(st({ configured: false, busy: true, speaking: true })).toBe("offline");
  });

  it("sigue el trabajo real: piensa, analiza, ejecuta y habla", () => {
    expect(st({ busy: true, doing: "pensando" })).toBe("thinking");
    expect(st({ busy: true, doing: "analizando" })).toBe("analyzing");
    expect(st({ busy: true, doing: "Revisando ventas" })).toBe("executing");
    expect(st({ speaking: true })).toBe("speaking");
    expect(st({ busy: true, doing: "Revisando ventas", speaking: true })).toBe("speaking");
  });

  it("lo que espera a la persona y lo que salió mal no se tapa con otra cosa", () => {
    expect(st({ busy: true, doing: "esperando tu confirmación", confirming: true, speaking: true })).toBe("waiting_approval");
    expect(st({ failed: true, speaking: true, justDone: true })).toBe("error");
    expect(st({ troubled: true, justDone: true })).toBe("warning");
    // «Listo» solo cuando el trabajo terminó bien.
    expect(st({ justDone: true })).toBe("success");
    expect(st({ justDone: true, failed: true })).not.toBe("success");
  });

  it("cada estado tiene su gesto y su texto; los de riesgo no usan el color de acento", () => {
    for (const k of Object.keys(POSES) as AvatarState[]) {
      expect(POSES[k].label.length).toBeGreaterThan(3);
      expect(POSES[k].eyeOpen).toBeGreaterThan(0);
    }
    expect([POSES.error.tone, POSES.warning.tone, POSES.waiting_approval.tone]).toEqual(["error", "warn", "warn"]);
    expect(POSES.idle.working || POSES.speaking.working || POSES.waiting_approval.working).toBe(false);
  });
});

describe("parpadeo y voz", () => {
  it("parpadea cada 3 a 7 segundos, de 120 a 250 ms, sin un ritmo fijo", () => {
    const rand = rng(42);
    let t = 0;
    const gaps = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const b = nextBlink(t, rand);
      const gap = b.at - t;
      // Uno de cada tanto es doble: viene pegado al anterior.
      expect(Math.abs(gap - 0.28) < 1e-9 || (gap >= 3 && gap <= 7.0001)).toBe(true);
      expect(b.dur).toBeGreaterThanOrEqual(0.12);
      expect(b.dur).toBeLessThanOrEqual(0.25);
      gaps.add(Math.round(gap * 10));
      t = b.at + b.dur;
    }
    expect(gaps.size).toBeGreaterThan(15);
    const b = { at: 10, dur: 0.2 };
    expect([blinkAmount(b, 9.9), blinkAmount(b, 10.3)]).toEqual([0, 0]);
    expect(blinkAmount(b, 10.1)).toBeCloseTo(1, 5);
  });

  it("la boca se mueve solo mientras habla, y vuelve a cero al terminar o cortar", () => {
    for (let t = 0; t < 5; t += 0.07) expect(talkLevel(t, false, t - 0.01)).toBe(0);
    const levels = Array.from({ length: 60 }, (_, i) => talkLevel(i * 0.05, true, -10));
    expect(Math.min(...levels)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...levels)).toBeLessThanOrEqual(1);
    expect(Math.max(...levels) - Math.min(...levels)).toBeGreaterThan(0.4);
    // Con el aviso de palabra de la voz: sube con cada palabra y se apaga después.
    expect(talkLevel(3.0, true, 3.0)).toBeCloseTo(1, 5);
    expect(talkLevel(3.3, true, 3.0)).toBeLessThan(0.35);
  });
});
