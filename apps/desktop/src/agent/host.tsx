// Atiende en la ventana las llamadas que Claude hace a NÚCLEO (ver agent.rs): las ejecuta con la misma
// interfaz y el mismo Backend que usa la persona, muestra el cursor de Claude y responde.
import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useBackend, type Backend } from "../data";
import { isOfficeMode } from "../data/tauri";
import { activity } from "./cursor";
import { agentWork, markActivity, veil } from "../lib/activity";
import { runTool, TOOL_DEFS, type AgentLevel, type ToolResult } from "./tools";

export interface AgentView {
  /** Claude puede usar el negocio abierto. */
  enabled: boolean;
  /** Nivel de acceso en el negocio abierto. */
  level: AgentLevel;
  /** Negocio al que se refieren `enabled` y `level` (el acceso es de cada negocio). */
  company: string | null;
  running: boolean;
  calls: number;
  last_call: string | null;
  exe_path: string;
  claude_config_path: string | null;
  claude_configured: boolean;
  /** La app de Claude ya abrió la conexión directa con NÚCLEO (desde el último «Instalar en Claude»). */
  claude_seen?: boolean;
  /** Claude tiene la conexión directa y también la extensión: ve a NÚCLEO dos veces. */
  claude_twice?: boolean;
  /**
   * Solo en un computador conectado a la oficina: si el negocio (en el computador central) permite a
   * Claude, y si este computador tiene encendida su conexión con Claude. `enabled` pide las dos.
   */
  central_enabled?: boolean;
  local_enabled?: boolean;
  /**
   * Solo al pulsar «Instalar en Claude»: "conectado" (NÚCLEO quedó anotado en Claude y Claude se abrió),
   * "reiniciar" (quedó anotado, pero Claude está abierto y hay que reiniciarlo), "claude" (se abrió la
   * extensión en Claude) o "carpeta" (solo se pudo mostrar el archivo).
   */
  opened?: "conectado" | "reiniciar" | "claude" | "carpeta";
}

/** En la demostración no hay servidor local: el estado vive en memoria y sirve para probar las herramientas. */
let demoView: AgentView = {
  enabled: true, level: "completo", company: null, running: false, calls: 0, last_call: null, exe_path: "", claude_config_path: null, claude_configured: false,
};

export async function agentSettings(backend: Backend): Promise<AgentView> {
  if (backend.kind !== "tauri") return { ...demoView };
  // Conectado a la oficina, el acceso del negocio se le pregunta al computador central.
  return invoke<AgentView>(isOfficeMode() ? "office_agent_view" : "agent_settings");
}

/**
 * Enciende o apaga el acceso de Claude. En un computador conectado a la oficina solo cambia la
 * conexión de ese computador con su app de Claude: el acceso y el nivel del negocio se deciden en
 * el computador central.
 */
export async function updateAgent(backend: Backend, enabled: boolean, level: AgentLevel): Promise<AgentView> {
  if (backend.kind === "tauri") {
    return isOfficeMode() ? invoke<AgentView>("office_agent_set", { enabled }) : invoke<AgentView>("agent_update", { enabled, level });
  }
  demoView = { ...demoView, enabled, level };
  return { ...demoView };
}

export async function connectClaude(backend: Backend): Promise<AgentView> {
  if (backend.kind !== "tauri") throw new Error("La conexión con la app de Claude está en la versión instalada de NÚCLEO.");
  return invoke<AgentView>("agent_connect_claude");
}

/** Plan B: quita la conexión directa y abre la extensión «NÚCLEO ERP» en la app de Claude. */
export async function installExtension(): Promise<AgentView> {
  return invoke<AgentView>("agent_use_extension");
}

/**
 * Espera a que la app de Claude abra la conexión directa con NÚCLEO (NÚCLEO lo sabe porque el puente
 * saluda al partir). Devuelve el estado cuando llegó, o `null` si pasó el tiempo sin que llegara.
 */
export async function waitForClaude(
  read: () => Promise<AgentView>,
  tries = 30,
  pause: () => Promise<void> = () => new Promise((r) => setTimeout(r, 2000)),
): Promise<AgentView | null> {
  for (let i = 0; i < tries; i++) {
    await pause();
    try {
      const v = await read();
      if (v.claude_seen) return v;
    } catch { /* se vuelve a preguntar */ }
  }
  return null;
}

/** Cierra la app de Claude y la abre de nuevo, para que lea la conexión recién anotada. */
export async function restartClaude(): Promise<void> {
  await invoke<void>("agent_restart_claude");
}

export const LABEL: Record<string, string> = {
  contexto_cliente: "juntando lo de un cliente", cuadre_banco: "cuadrando el banco", conciliar_lote: "conciliando varios movimientos", inventario: "revisando el inventario", ajustar_stock: "ajustando el stock",
  ordenes_compra: "revisando las órdenes de compra", crear_orden_compra: "preparando una orden de compra", recibir_orden_compra: "recibiendo una orden de compra", oportunidades: "buscando oportunidades",
  posibles_clientes: "revisando los posibles clientes", guardar_posible_cliente: "anotando un posible cliente", recados: "leyendo los recados", dejar_recado: "dejando un recado",
  ver_pantalla: "mirando la pantalla", ir_a: "abriendo una sección", desplazar: "desplazando", clic: "haciendo clic", escribir: "escribiendo",
  elegir: "eligiendo una opción", tecla: "usando el teclado", resumen_negocio: "revisando el resumen", buscar: "buscando",
  buscar_clientes: "buscando clientes", buscar_productos: "buscando productos", buscar_proveedores: "buscando proveedores",
  listar_ventas: "revisando ventas", mesa_pedidos: "revisando la mesa de pedidos", aviso_pedido: "armando el aviso al cliente", avisar_pedido: "enviando el aviso al cliente", marcar_avisado: "anotando el aviso", retira_en_bodega: "anotando el retiro en bodega", anular_envio: "anulando un envío", saldos_cliente: "revisando los saldos de clientes", usar_saldo_cliente: "usando el saldo de un cliente", borrador_venta_sii: "armando el borrador de la factura", correos_programados: "revisando los correos programados", cancelar_correo_programado: "cancelando un correo programado", firmas_correo: "revisando las firmas de correo", guardar_firma_correo: "guardando una firma de correo", listar_gastos: "revisando gastos", datos_de_apoyo: "revisando categorías y cuentas",
  crear_cliente: "creando un cliente", crear_proveedor: "creando un proveedor", crear_producto: "creando un producto",
  crear_venta_borrador: "preparando una venta", registrar_gasto: "registrando un gasto", confirmar_venta: "confirmando una venta", corregir_venta: "corrigiendo una venta", consultar_rut: "consultando un RUT en el SII",
  registrar_cobro: "registrando un cobro",
  pasada_del_dia: "revisando lo pendiente del día", estado_permisos: "revisando los permisos", correo_bandeja: "revisando la bandeja de entrada", correo_leer: "leyendo un correo", correo_responder: "respondiendo un correo", correo_adjunto: "guardando un adjunto",
  flujos_web: "revisando los flujos web", guardar_flujo_web: "guardando un flujo web", ejecutar_flujo_web: "recorriendo un flujo en la página", respuestas: "revisando las respuestas guardadas", guardar_respuesta: "guardando una respuesta",
};

declare global {
  interface Window {
    /** Acceso de prueba a las herramientas (demostración y pruebas automáticas). */
    __nucleoAgent?: { tools: typeof TOOL_DEFS; call: (name: string, args?: Record<string, unknown>) => Promise<ToolResult> };
  }
}

export function AgentHost() {
  const backend = useBackend();
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    const run = async (name: string, args: Record<string, unknown>): Promise<ToolResult> => {
      if (veil.on()) return { content: [{ type: "text", text: "La pantalla de NÚCLEO está bloqueada. La persona entra con su clave para que Claude pueda seguir." }], isError: true };
      const view = await agentSettings(backend).catch(() => null);
      if (!view?.enabled) return { content: [{ type: "text", text: `El acceso de Claude a ${view?.company ? `«${view.company}»` : "este negocio"} está desactivado. La persona lo activa en Configuración → Claude.` }], isError: true };
      activity(`Claude está usando NÚCLEO · ${LABEL[name] ?? name}`, () => { void updateAgent(backend, false, view.level); });
      return runTool(backend, view.level, name, args);
    };
    // Una llamada a la vez, en orden.
    // Cada llamada de Claude cuenta como uso de NÚCLEO: la pantalla no se bloquea mientras trabaja.
    const serial = (name: string, args: Record<string, unknown>) => {
      agentWork.start();
      const p = queue.current.then(() => run(name, args)).finally(() => agentWork.end());
      queue.current = p.catch(() => {});
      return p;
    };

    if (backend.kind !== "tauri") {
      window.__nucleoAgent = { tools: TOOL_DEFS, call: (name, args = {}) => serial(name, args) };
      return () => { delete window.__nucleoAgent; };
    }
    let off: (() => void) | undefined;
    let offUse: (() => void) | undefined;
    let alive = true;
    // La persona usando el Navegador de NÚCLEO (otra ventana) también es uso de NÚCLEO (browser.rs).
    void listen("nucleo://actividad", () => markActivity()).then((u) => { if (alive) offUse = u; else u(); });
    void listen<{ id: number; name: string; arguments: Record<string, unknown> }>("agent://call", async (e) => {
      const { id, name, arguments: args } = e.payload;
      let result: ToolResult;
      try { result = await serial(name, args ?? {}); } catch (err) { result = { content: [{ type: "text", text: String(err) }], isError: true }; }
      await invoke("agent_reply", { id, result: JSON.stringify(result) }).catch(() => {});
    }).then((u) => { if (alive) off = u; else u(); });
    return () => { alive = false; off?.(); offUse?.(); };
  }, [backend]);

  return null;
}
