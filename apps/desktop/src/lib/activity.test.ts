import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Las pruebas corren sin navegador: una «ventana» mínima con eventos y temporizadores basta.
const win = new EventTarget() as EventTarget & { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout };
win.setTimeout = ((fn: () => void, ms: number) => setTimeout(fn, ms)) as typeof setTimeout;
win.clearTimeout = ((t: number) => clearTimeout(t)) as typeof clearTimeout;
(globalThis as { window?: unknown }).window = win;

const { agentWork, markActivity, watchIdle } = await import("./activity");

describe("bloqueo por inactividad", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("se bloquea al cumplirse el plazo sin uso", () => {
    const idle = vi.fn();
    const stop = watchIdle(60_000, idle);
    vi.advanceTimersByTime(59_999);
    expect(idle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(idle).toHaveBeenCalledTimes(1);
    stop();
  });

  it("el trabajo de Claude y el navegador cuentan como uso", () => {
    const idle = vi.fn();
    const stop = watchIdle(60_000, idle, agentWork.busy);
    vi.advanceTimersByTime(50_000);
    markActivity(); // por ejemplo, una página que cargó en el Navegador de NÚCLEO
    vi.advanceTimersByTime(50_000);
    expect(idle).not.toHaveBeenCalled();

    // Una llamada larga de Claude: no se bloquea mientras está en curso.
    agentWork.start();
    vi.advanceTimersByTime(180_000);
    expect(idle).not.toHaveBeenCalled();
    agentWork.end();
    vi.advanceTimersByTime(59_000);
    expect(idle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(idle).toHaveBeenCalledTimes(1);
    stop();
  });

  it("al dejar de vigilar no queda nada pendiente", () => {
    const idle = vi.fn();
    watchIdle(1_000, idle)();
    vi.advanceTimersByTime(5_000);
    expect(idle).not.toHaveBeenCalled();
  });
});
