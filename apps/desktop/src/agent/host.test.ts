import { describe, expect, it } from "vitest";
import { waitForClaude, type AgentView } from "./host";

const view = (seen: boolean): AgentView => ({
  enabled: true, level: "completo", company: "Demo", running: true, calls: 0, last_call: null,
  exe_path: "", claude_config_path: null, claude_configured: true, claude_seen: seen,
});
const now = () => Promise.resolve();

describe("waitForClaude", () => {
  it("devuelve el estado apenas Claude abre la conexión", async () => {
    let n = 0;
    const got = await waitForClaude(() => Promise.resolve(view(++n >= 3)), 30, now);
    expect(got?.claude_seen).toBe(true);
    expect(n).toBe(3);
  });

  it("se rinde cuando pasa el tiempo, y un error al preguntar no corta la espera", async () => {
    let n = 0;
    const got = await waitForClaude(() => { n++; return n === 2 ? Promise.reject(new Error("x")) : Promise.resolve(view(false)); }, 5, now);
    expect(got).toBeNull();
    expect(n).toBe(5);
  });
});
