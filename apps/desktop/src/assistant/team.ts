/** Cómo se llama cada especialista en pantalla (los nombres del catálogo de `agents.rs`). */
const AGENT: Record<string, string> = { correo: "Correo", whatsapp: "WhatsApp", pedidos: "Pedidos", despacho: "Despacho", caja: "Caja y banco", impuestos: "Impuestos", reposicion: "Inventario", comercial: "Comercial", cobranza: "Cobranza" };
export const agentName = (id: string): string => AGENT[id] ?? id;
