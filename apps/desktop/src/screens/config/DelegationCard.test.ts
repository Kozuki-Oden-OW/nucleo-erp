import { describe, expect, it } from "vitest";
import type { AgentDelegation } from "../../data";
import { delegationSummary, draftOf } from "./DelegationCard";

const base: AgentDelegation = {
  all_permissions: true,
  permissions: [
    { code: "clientes.ver", description: "Ver clientes", delegable: true, delegated: true },
    { code: "ventas.crear", description: "Crear ventas", delegable: true, delegated: true },
    { code: "usuarios.gestionar", description: "Gestionar usuarios", delegable: false, delegated: false },
  ],
  max_sale_minor: null, max_collect_minor: null, max_spend_minor: null,
  expires_on: null, expired: false, updated_by: null, updated_at: null,
};

describe("delegación al agente", () => {
  it("sin lista elegida se envía «todos» (null), no la lista de hoy", () => {
    expect(draftOf(base).permissions).toBeNull();
    expect(delegationSummary(base)).toBe("Todo lo que puede el usuario · sin topes · sin vencimiento");
  });

  it("con lista elegida se envían solo los prestados, y lo que nunca se delega no cuenta", () => {
    const v: AgentDelegation = {
      ...base, all_permissions: false,
      permissions: base.permissions.map((p) => (p.code === "ventas.crear" ? { ...p, delegated: false } : p)),
      max_sale_minor: 500_000, max_collect_minor: 0, expires_on: "2026-12-31",
    };
    expect(draftOf(v)).toEqual({ permissions: ["clientes.ver"], max_sale_minor: 500_000, max_collect_minor: 0, max_spend_minor: null, expires_on: "2026-12-31" });
    expect(delegationSummary(v)).toBe("1 de 2 permisos · 2 topes · hasta el 31-12-2026");
  });

  it("vencida: lo dice antes que nada", () => {
    expect(delegationSummary({ ...base, expires_on: "2026-01-01", expired: true })).toBe("Vencida: el agente no puede hacer nada");
  });
});
