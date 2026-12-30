//! Especialistas (Fase 8): el catálogo de agentes de NÚCLEO y lo que cada negocio decide de ellos.
//!
//! No son «cerebros» independientes: son **papeles** de un mismo motor. Cada especialista tiene un
//! fin, las herramientas que puede usar, la receta que sigue y los flujos (misiones) que sabe
//! hacer. El catálogo vive en el programa; cada negocio decide si lo enciende, con cuánta
//! autonomía y con qué tope de gasto de IA al mes (`agent_profiles`).
//!
//! Autonomía, de menos a más:
//! - `propone`: prepara y deja anotado lo que haría, sin ejecutarlo (modo sombra).
//! - `aprobacion`: hace el trabajo y espera el «sí» de la persona antes de lo que tiene efecto.
//! - `solo`: lo rutinario lo hace solo y avisa, dentro de la política y de la delegación del
//!   negocio. Solo se puede elegir en un especialista con su evaluación aprobada.

use crate::company::CompanySession;
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

pub const AUTONOMY: [&str; 3] = ["propone", "aprobacion", "solo"];
/// Aprobaciones seguidas sin rechazo desde las que NÚCLEO sugiere subir la autonomía.
pub const GRADUATION_STREAK: i64 = 10;

/// Un especialista del catálogo.
#[derive(Debug, Clone, Serialize)]
pub struct AgentSpec {
    pub id: &'static str,
    pub name: &'static str,
    /// Para qué existe, en una línea.
    pub purpose: &'static str,
    /// Misiones que sabe hacer de punta a punta (plantillas de `flows.rs`).
    pub flows: &'static [&'static str],
    /// Partes de la pasada que revisa en sus turnos con el modelo (`pass.ts`, `shift_ops.rs`).
    pub parts: &'static [&'static str],
    /// Herramientas que puede usar cuando trabaja con el modelo.
    pub tools: &'static [&'static str],
    /// Receta que sigue (documento del proyecto).
    pub recipe: &'static str,
    /// Tiene su evaluación aprobada: puede trabajar solo si el negocio lo decide.
    pub evaluated: bool,
    /// "operativo" (tiene un flujo completo o trabaja en turnos) o "en_preparacion".
    pub stage: &'static str,
}

/// El catálogo. Un especialista es «operativo» cuando su flujo corre de punta a punta con pruebas o
/// cuando tiene su parte de la pasada. Los que solo trabajan en turnos parten sin evaluación: proponen
/// y esperan, hasta que el negocio les apruebe [`GRADUATION_STREAK`] propuestas seguidas sin corregir.
pub const CATALOG: &[AgentSpec] = &[
    AgentSpec {
        id: "cobranza",
        name: "Cobranza",
        purpose: "Recuerda los documentos vencidos a cada cliente, con tope por ronda y sin repetir antes de los días de espera.",
        flows: &["cobranza"],
        parts: &[],
        tools: &[
            "ronda_cobranza",
            "enviar_cobranza",
            "correos_enviados",
            "buscar_clientes",
            "listar_ventas",
            "ver_venta",
        ],
        recipe: "docs/recetas/cobranza-y-banco.md",
        evaluated: true,
        stage: "operativo",
    },
    AgentSpec {
        id: "comercial",
        name: "Comercial",
        purpose: "Hace seguimiento a las cotizaciones sin respuesta, avisa qué clientes dejaron de comprar y busca clientes nuevos.",
        flows: &["seguimiento"],
        parts: &["clientes"],
        tools: &[
            "listar_cotizaciones",
            "crear_cotizacion",
            "emitir_cotizacion",
            "enviar_correo",
            "buscar_clientes",
            "buscar_productos",
            "oportunidades",
            "posibles_clientes",
            "guardar_posible_cliente",
        ],
        recipe: "docs/recetas/clientes-nuevos.md",
        evaluated: true,
        stage: "operativo",
    },
    AgentSpec {
        id: "reposicion",
        name: "Inventario",
        purpose: "Avisa qué productos se agotan, cuánto comprar y a quién, deja las órdenes de compra en borrador y revisa el stock que no cuadra.",
        flows: &["reposicion"],
        parts: &["inventario"],
        tools: &[
            "buscar_productos",
            "buscar_proveedores",
            "crear_proveedor",
            "inventario",
            "ordenes_compra",
            "crear_orden_compra",
            "recibir_orden_compra",
            "ajustar_stock",
        ],
        recipe: "docs/recetas/misiones-y-agentes.md",
        evaluated: true,
        stage: "operativo",
    },
    AgentSpec {
        id: "correo",
        name: "Correo",
        purpose: "Ordena la bandeja de entrada, propone respuestas y envía facturas y seguimientos en horario hábil.",
        flows: &[],
        parts: &["correos"],
        tools: &[
            "correo_bandeja",
            "correo_leer",
            "correo_responder",
            "enviar_correo",
            "enviar_xml_cliente",
            "correo_adjunto",
            "contexto_cliente",
            "respuestas",
            "firmas_correo",
        ],
        recipe: "docs/recetas/operador-diario-datalogger.md",
        evaluated: false,
        stage: "operativo",
    },
    AgentSpec {
        id: "whatsapp",
        name: "WhatsApp",
        purpose: "Lee los chats del negocio, responde corto y deriva lo que no sabe.",
        flows: &[],
        parts: &["whatsapp"],
        tools: &[
            "whatsapp_chats",
            "whatsapp_leer",
            "whatsapp_enviar",
            "contexto_cliente",
            "respuestas",
        ],
        recipe: "docs/recetas/whatsapp-consultas-y-respuestas.md",
        evaluated: false,
        stage: "operativo",
    },
    AgentSpec {
        id: "pedidos",
        name: "Pedidos",
        purpose: "Vigila que ningún pedido se quede esperando: órdenes de compra que llegan por correo sin venta, pedidos de la tienda o de Mercado Libre en borrador y ventas detenidas en la Mesa de pedidos. Entrega la siguiente acción de cada uno; no crea ventas ni factura.",
        flows: &["pedidos"],
        parts: &["tiendas", "pedidos"],
        tools: &[
            "pasada_del_dia",
            "mesa_pedidos",
            "sincronizar_woocommerce",
            "pedidos_woocommerce",
            "pedidos_mercadolibre",
            "registrar_series",
            "ver_venta",
        ],
        recipe: "docs/recetas/mesa-de-pedidos.md",
        evaluated: true,
        stage: "operativo",
    },
    AgentSpec {
        id: "despacho",
        name: "Despacho",
        purpose: "Arma el envío en el courier, guarda la etiqueta y sigue el paquete hasta la entrega.",
        flows: &[],
        parts: &["envios"],
        tools: &[
            "despachar_venta",
            "registrar_envio",
            "listar_envios",
            "aviso_pedido",
            "avisar_pedido",
            "ejecutar_flujo_web",
        ],
        recipe: "docs/recetas/despachar-una-venta.md",
        evaluated: false,
        stage: "operativo",
    },
    AgentSpec {
        id: "caja",
        name: "Caja y banco",
        purpose: "Cuadra la cartola con las ventas, detecta abonos sin dueño y avisa de los saldos.",
        flows: &[],
        parts: &["banco", "tarjetas"],
        tools: &[
            "registrar_movimientos_banco",
            "conciliacion_banco",
            "conciliar_movimiento_banco",
            "conciliar_lote",
            "cuadre_banco",
            "cuentas_dinero",
            "registrar_cobro",
        ],
        recipe: "docs/recetas/cobranza-y-banco.md",
        evaluated: false,
        stage: "operativo",
    },
    AgentSpec {
        id: "impuestos",
        name: "Impuestos",
        purpose: "Prepara el F29, revisa el registro de compras y ventas, cuida los folios y avisa antes del vencimiento.",
        flows: &[],
        parts: &["sii"],
        tools: &[
            "listar_documentos_sii",
            "crear_libro_sii",
            "consultar_libro_sii",
            "cargar_folios_sii",
        ],
        recipe: "docs/PROCEDIMIENTOS_FACTURACION_ELECTRONICA.md",
        evaluated: false,
        stage: "operativo",
    },
];

/// El especialista del catálogo con ese identificador.
pub fn spec(id: &str) -> Option<&'static AgentSpec> {
    CATALOG.iter().find(|a| a.id == id)
}

/// Lo que el negocio decidió de un especialista, más lo que NÚCLEO sabe de cómo le ha ido.
#[derive(Debug, Clone, Serialize)]
pub struct AgentProfile {
    #[serde(flatten)]
    pub spec: AgentSpec,
    /// El Director le encarga misiones cuando detecta trabajo para él.
    pub enabled: bool,
    pub autonomy: String,
    /// Tope de gasto de IA del mes en centavos de dólar (0 = sin tope propio).
    pub budget_cents: i64,
    pub configured: bool,
    pub missions_done: i64,
    /// Solicitudes aprobadas y rechazadas por la persona.
    pub approved: i64,
    pub rejected: i64,
    /// Aprobaciones seguidas desde el último rechazo.
    pub streak: i64,
    /// Horas de sus turnos («08:45,13:00»); vacío = sin turnos.
    pub hours: String,
    /// Puede elegirse «solo»: evaluación aprobada o confianza ganada en este negocio.
    pub can_go_alone: bool,
    /// Sugerencia de NÚCLEO sobre la autonomía, cuando la evidencia la respalda.
    pub suggestion: Option<String>,
}

/// Lo que la persona puede cambiar de un especialista.
#[derive(Debug, Clone, Deserialize)]
pub struct AgentProfileInput {
    pub agent: String,
    pub enabled: bool,
    pub autonomy: String,
    #[serde(default)]
    pub budget_cents: i64,
    /// Horas de sus turnos. Sin dato = como estaban.
    #[serde(default)]
    pub hours: Option<String>,
}

impl CompanySession {
    fn profile_of(&self, a: &'static AgentSpec) -> AppResult<AgentProfile> {
        let conn = self.db.conn();
        let row: Option<(bool, String, i64, String)> = conn
            .query_row(
                "SELECT enabled, autonomy, budget_cents, hours FROM agent_profiles WHERE agent = ?1",
                [a.id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;
        let missions_done: i64 = conn.query_row(
            "SELECT count(*) FROM agent_missions WHERE agent = ?1 AND status = 'terminada' AND shadow = 0",
            [a.id],
            |r| r.get(0),
        )?;
        let mut st = conn.prepare(
            "SELECT status FROM agent_approval_requests
             WHERE agent = ?1 AND status IN ('aprobada', 'rechazada') ORDER BY id DESC LIMIT 200",
        )?;
        let decided: Vec<String> = st
            .query_map([a.id], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        // Lo decidido de sus misiones y de lo que propuso en sus turnos.
        let (kept, dropped, in_row) = self.proposal_record(a.id)?;
        let approved = decided.iter().filter(|s| *s == "aprobada").count() as i64 + kept;
        let rejected = decided.iter().filter(|s| *s == "rechazada").count() as i64 + dropped;
        let streak = if a.flows.is_empty() {
            in_row
        } else {
            decided.iter().take_while(|s| *s == "aprobada").count() as i64
        };
        let (enabled, autonomy, budget_cents, hours, configured) = match row {
            Some((e, au, b, h)) => (e, au, b, h, true),
            None => (false, "aprobacion".to_string(), 0, String::new(), false),
        };
        let can_go_alone = self.can_go_alone(a.id)?;
        let suggestion = if autonomy == "aprobacion" && can_go_alone && streak >= GRADUATION_STREAK
        {
            Some(format!(
                "Llevas {streak} aprobaciones seguidas sin rechazar nada de {}: podrías dejarlo trabajar solo en lo rutinario.",
                a.name
            ))
        } else if enabled && hours.is_empty() && !a.parts.is_empty() && a.flows.is_empty() {
            Some("Está encendido pero sin horas: elige a qué hora trabaja, por ejemplo 08:45 y 14:00.".to_string())
        } else if autonomy == "propone" && missions_done == 0 && !a.flows.is_empty() {
            Some("Está en modo sombra: anota lo que haría sin hacerlo. Cuando te convenza, pásalo a «con tu aprobación».".to_string())
        } else {
            None
        };
        Ok(AgentProfile {
            spec: a.clone(),
            enabled,
            autonomy,
            budget_cents,
            configured,
            missions_done,
            approved,
            rejected,
            streak,
            hours,
            can_go_alone,
            suggestion,
        })
    }

    /// Los especialistas, con lo que este negocio decidió de cada uno.
    pub fn agent_profiles(&self) -> AppResult<Vec<AgentProfile>> {
        self.actor()?;
        CATALOG.iter().map(|a| self.profile_of(a)).collect()
    }

    /// Un especialista.
    pub fn agent_profile(&self, id: &str) -> AppResult<AgentProfile> {
        self.actor()?;
        let a = spec(id).ok_or_else(|| AppError::NotFound(format!("el especialista «{id}»")))?;
        self.profile_of(a)
    }

    /// La persona enciende o apaga un especialista y elige su autonomía. El agente no puede.
    pub fn set_agent_profile(&mut self, input: &AgentProfileInput) -> AppResult<AgentProfile> {
        let actor = self.actor()?;
        actor.require("config.editar")?;
        self.person_only("cambiar la autonomía de un especialista")?;
        let a = spec(&input.agent)
            .ok_or_else(|| AppError::NotFound(format!("el especialista «{}»", input.agent)))?;
        if !AUTONOMY.contains(&input.autonomy.as_str()) {
            return Err(AppError::Validation(format!(
                "autonomía desconocida: {}",
                input.autonomy
            )));
        }
        if input.enabled && a.flows.is_empty() && a.parts.is_empty() {
            return Err(AppError::Validation(format!(
                "{} todavía no tiene un flujo propio: por ahora ese trabajo lo hace el asistente cuando se lo pides",
                a.name
            )));
        }
        if input.autonomy == "solo" && !self.can_go_alone(a.id)? {
            return Err(AppError::Validation(format!(
                "{} todavía no se gana trabajar solo: necesita {GRADUATION_STREAK} propuestas seguidas aprobadas sin corregir. Mientras tanto puede proponer o trabajar con tu aprobación",
                a.name
            )));
        }
        if !(0..=1_000_000).contains(&input.budget_cents) {
            return Err(AppError::Validation(
                "el tope de gasto va de 0 (sin tope propio) a US$10.000".into(),
            ));
        }
        let before = self.profile_of(a)?;
        let hours = match &input.hours {
            Some(h) if a.parts.is_empty() && !h.trim().is_empty() => {
                return Err(AppError::Validation(format!(
                    "{} no trabaja en turnos: actúa cuando hay algo vencido",
                    a.name
                )));
            }
            Some(h) => crate::shift_ops::parse_hours(h)?.join(","),
            None => before.hours.clone(),
        };
        let user = actor.username.clone();
        let tx = self.db.conn_mut().transaction()?;
        tx.execute(
            "INSERT INTO agent_profiles (agent, enabled, autonomy, budget_cents, updated_by, updated_at, hours)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(agent) DO UPDATE SET enabled = excluded.enabled, autonomy = excluded.autonomy,
                budget_cents = excluded.budget_cents, updated_by = excluded.updated_by, updated_at = excluded.updated_at,
                hours = excluded.hours",
            params![a.id, input.enabled, input.autonomy, input.budget_cents, user, now_utc(), hours],
        )?;
        nucleo_db::audit::append(
            &tx,
            &nucleo_db::audit::AuditEntry {
                user_name: &user,
                action: "agente.especialista",
                entity: "agente",
                entity_id: Some(a.id),
                before_json: Some(
                    serde_json::json!({ "enabled": before.enabled, "autonomy": before.autonomy, "budget_cents": before.budget_cents, "hours": before.hours })
                        .to_string(),
                ),
                after_json: Some(
                    serde_json::json!({ "enabled": input.enabled, "autonomy": input.autonomy, "budget_cents": input.budget_cents, "hours": hours })
                        .to_string(),
                ),
                ..Default::default()
            },
        )?;
        tx.commit()?;
        self.profile_of(a)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_catalogo_no_repite_y_lo_operativo_tiene_flujo_y_evaluacion() {
        let mut ids: Vec<&str> = CATALOG.iter().map(|a| a.id).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), CATALOG.len());
        for a in CATALOG {
            assert_eq!(
                a.stage == "operativo",
                !a.flows.is_empty() || !a.parts.is_empty(),
                "{}",
                a.id
            );
            // Con un flujo propio tiene su evaluación; en turnos se la gana en cada negocio.
            assert_eq!(!a.flows.is_empty(), a.evaluated, "{}", a.id);
            assert!(!a.tools.is_empty() && !a.recipe.is_empty(), "{}", a.id);
        }
    }
}
