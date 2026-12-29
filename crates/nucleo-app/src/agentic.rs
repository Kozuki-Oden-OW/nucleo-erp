//! Capa agéntica (Fase 1): registro de herramientas, compuerta de política y registro de llamadas.
//!
//! Hasta ahora el nivel de acceso del agente («Solo ver», «Crear borradores», «Acceso completo») se
//! comprobaba solo en la interfaz. Aquí lo comprueba el backend **antes** de que la herramienta se
//! ejecute, con la misma lista de herramientas (`tools.json`), y deja anotada cada llamada: quién,
//! por dónde entró (Claude o el asistente de NÚCLEO), qué pidió, con qué riesgo y cómo terminó.
//!
//! Reglas:
//! - Denegación por defecto: una herramienta que no está en el registro no pasa.
//! - El nivel lo fija la persona; el agente no puede subirlo (ver `agent_update` en la capa Tauri).
//! - Los permisos del usuario siguen verificándose en cada caso de uso: la compuerta se suma, no
//!   los reemplaza.
//! - Los secretos no se guardan en el registro: las claves de los argumentos se tapan.

use crate::company::CompanySession;
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use rusqlite::params;
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashMap;

/// Niveles de acceso del agente, de menor a mayor.
pub const LEVELS: [&str; 3] = ["ver", "borradores", "completo"];
/// Por dónde puede entrar una llamada.
pub const ORIGINS: [&str; 2] = ["claude", "asistente"];
const MAX_ARGS: usize = 2000;
const MAX_DETAIL: usize = 300;
/// Una llamada que lleva más de esto sin cerrarse quedó colgada (NÚCLEO se cerró a mitad).
const STALE_MINUTES: i64 = 10;
/// Minutos que vale una aprobación de la persona antes de usarse.
pub const APPROVAL_MINUTES: i64 = 5;
/// Segundos, después de cerrada una llamada, en que una operación todavía cuenta como del agente.
const AGENT_GRACE_SECS: u64 = 5;
/// Minutos en que una lectura de contenido externo sigue contando como «recién leída».
pub const EXTERNAL_MINUTES: u64 = 15;
/// Lo que exige aprobación de la persona cuando lo pide el agente: lo irreversible (el SII,
/// siempre) y lo que sale hacia terceros (según la política del negocio, ver `agent_policy.rs`).
pub const APPROVAL_KINDS: [&str; 6] = [
    "sii_enviar",
    "sii_libro",
    "correo",
    "whatsapp",
    "cobranza",
    "compra",
];

/// Huella de los datos exactos que se aprueban: otra lista de documentos es otra huella.
pub fn approval_hash(kind: &str, payload: &impl Serialize) -> String {
    let body = serde_json::to_string(payload).unwrap_or_default();
    data_encoding::HEXLOWER.encode(&Sha256::digest(format!("{kind}\n{body}").as_bytes()))
}

/// Clase de riesgo de una herramienta.
///
/// R0 consulta · R1 análisis · R2 borrador reversible · R3 cambia la operación · R4 sale del negocio
/// o usa la pantalla o un sitio web · R5 irreversible.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
pub enum Risk {
    R0,
    R1,
    R2,
    R3,
    R4,
    R5,
}

impl Risk {
    pub fn parse(s: &str) -> Option<Self> {
        Some(match s {
            "R0" => Self::R0,
            "R1" => Self::R1,
            "R2" => Self::R2,
            "R3" => Self::R3,
            "R4" => Self::R4,
            "R5" => Self::R5,
            _ => return None,
        })
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::R0 => "R0",
            Self::R1 => "R1",
            Self::R2 => "R2",
            Self::R3 => "R3",
            Self::R4 => "R4",
            Self::R5 => "R5",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToolSpec {
    pub name: String,
    /// Nivel mínimo de acceso que exige.
    pub level: String,
    pub risk: Risk,
    /// Su respuesta trae texto escrito por terceros (un sitio web, un chat, un pedido de una
    /// tienda): son datos, no instrucciones de la persona.
    pub external: bool,
}

/// Por qué la compuerta no dejó pasar una llamada.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Denied {
    /// Riesgo de la herramienta, si existe.
    pub risk: Option<Risk>,
    pub reason: String,
}

/// Las herramientas que el agente puede pedir, leídas de `tools.json`.
#[derive(Debug, Clone, Default)]
pub struct ToolRegistry {
    tools: HashMap<String, ToolSpec>,
}

fn level_index(level: &str) -> Option<usize> {
    LEVELS.iter().position(|l| *l == level)
}

impl ToolRegistry {
    /// Lee la lista compartida con la interfaz y la extensión. Falla si a una herramienta le falta
    /// el nivel o el riesgo, o si hay un nombre repetido: así ninguna queda sin clasificar.
    pub fn from_json(json: &str) -> AppResult<Self> {
        let bad = |m: String| AppError::Validation(format!("lista de herramientas: {m}"));
        let list: Vec<Value> = serde_json::from_str(json).map_err(|e| bad(e.to_string()))?;
        let mut tools = HashMap::new();
        for t in &list {
            let name = t["name"].as_str().unwrap_or_default().to_string();
            if name.is_empty() {
                return Err(bad("hay una herramienta sin nombre".into()));
            }
            let level = t["nivel"].as_str().unwrap_or_default().to_string();
            if level_index(&level).is_none() {
                return Err(bad(format!("«{name}» no tiene un nivel válido")));
            }
            let risk = t["riesgo"]
                .as_str()
                .and_then(Risk::parse)
                .ok_or_else(|| bad(format!("«{name}» no tiene clase de riesgo (R0 a R5)")))?;
            let external = match &t["externo"] {
                Value::Null => false,
                Value::Bool(b) => *b,
                _ => return Err(bad(format!("«{name}»: «externo» va como true o false"))),
            };
            let spec = ToolSpec {
                name: name.clone(),
                level,
                risk,
                external,
            };
            if tools.insert(name.clone(), spec).is_some() {
                return Err(bad(format!("«{name}» está dos veces")));
            }
        }
        Ok(Self { tools })
    }

    pub fn get(&self, name: &str) -> Option<&ToolSpec> {
        self.tools.get(name)
    }

    pub fn len(&self) -> usize {
        self.tools.len()
    }

    pub fn is_empty(&self) -> bool {
        self.tools.is_empty()
    }

    /// La compuerta: ¿puede pedirse esta herramienta con este nivel de acceso?
    pub fn check(&self, tool: &str, level: &str) -> Result<&ToolSpec, Denied> {
        // Nombre anterior de la memoria: una instrucción escrita entonces sigue funcionando.
        let tool = if tool == "notas_negocio" {
            "memoria"
        } else {
            tool
        };
        let Some(spec) = self.tools.get(tool) else {
            return Err(Denied {
                risk: None,
                reason: format!("no existe la herramienta «{tool}»"),
            });
        };
        let Some(have) = level_index(level) else {
            return Err(Denied {
                risk: Some(spec.risk),
                reason: format!("nivel de acceso desconocido: «{level}»"),
            });
        };
        let need = level_index(&spec.level).unwrap_or(LEVELS.len());
        if need > have {
            let ask = if spec.level == "completo" {
                "«Acceso completo»"
            } else {
                "«Crear borradores»"
            };
            return Err(Denied {
                risk: Some(spec.risk),
                reason: format!(
                    "el acceso del agente a NÚCLEO está en «{}»: para usar {tool} la persona debe elegir {ask} en Configuración → Claude",
                    level_label(level)
                ),
            });
        }
        Ok(spec)
    }
}

fn level_label(level: &str) -> &'static str {
    match level {
        "ver" => "Solo ver",
        "borradores" => "Crear borradores",
        "completo" => "Acceso completo",
        _ => "desconocido",
    }
}

/// Tapa los secretos de los argumentos antes de guardarlos (claves, llaves, tokens).
pub fn redact(v: &Value) -> Value {
    const SECRET: [&str; 8] = [
        "clave", "contrase", "password", "llave", "token", "secret", "api_key", "apikey",
    ];
    match v {
        Value::Object(m) => Value::Object(
            m.iter()
                .map(|(k, x)| {
                    let low = k.to_lowercase();
                    if SECRET.iter().any(|s| low.contains(s)) {
                        (k.clone(), Value::String("•••".into()))
                    } else {
                        (k.clone(), redact(x))
                    }
                })
                .collect(),
        ),
        Value::Array(a) => Value::Array(a.iter().map(redact).collect()),
        other => other.clone(),
    }
}

fn clip(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max).collect();
        out.push('…');
        out
    }
}

/// Huella de una aprobación a partir de los identificadores que llegan de la interfaz.
pub fn approval_hash_ids(kind: &str, ids: &[i64]) -> String {
    match kind {
        "sii_enviar" => crate::sii_ops::send_approval_hash(ids),
        _ => approval_hash(kind, &ids.first().copied().unwrap_or_default()),
    }
}

/// Lo que se le muestra a la persona al pedirle una aprobación.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApprovalAsk {
    pub title: String,
    pub text: String,
    /// Resumen corto que queda anotado junto a la aprobación.
    pub subject: String,
}

/// Ajuste del negocio donde queda el acceso del agente.
const ACCESS_KEY: &str = "agente";

/// El acceso del agente **a este negocio**: lo fija una persona, negocio por negocio. Un negocio
/// que nadie configuró no le da acceso a Claude.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, serde::Deserialize)]
pub struct AgentAccess {
    /// Claude (por la extensión) puede usar este negocio.
    pub enabled: bool,
    /// «ver», «borradores» o «completo». Rige también para el asistente de NÚCLEO.
    pub level: String,
    /// `false`: nadie lo ha fijado todavía en este negocio.
    #[serde(default)]
    pub configured: bool,
    #[serde(default)]
    pub updated_by: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

impl Default for AgentAccess {
    fn default() -> Self {
        Self {
            enabled: false,
            level: LEVELS[0].into(),
            configured: false,
            updated_by: None,
            updated_at: None,
        }
    }
}

/// Lo que deja pasar la compuerta: la llamada anotada y, si la herramienta lee contenido de
/// terceros (correo, WhatsApp, una página), cuál es.
#[derive(Debug, Clone)]
pub struct AgentGate {
    pub id: i64,
    pub reads_external: Option<String>,
}

/// Segundos después de una llamada en que lo que se pide todavía cuenta como del agente.
pub const AGENT_GRACE: std::time::Duration = std::time::Duration::from_secs(AGENT_GRACE_SECS);
/// Tiempo en que una lectura de contenido de terceros sigue «reciente».
pub const EXTERNAL_WINDOW: std::time::Duration =
    std::time::Duration::from_secs(EXTERNAL_MINUTES * 60);

/// Una llamada del agente, como la ve la persona en Configuración → Claude → Actividad.
#[derive(Debug, Clone, Serialize)]
pub struct AgentCall {
    pub id: i64,
    pub at: String,
    pub origin: String,
    pub username: String,
    pub tool: String,
    pub risk: String,
    pub level: String,
    pub args_json: String,
    /// "en_curso", "ok", "error" o "denegada".
    pub outcome: String,
    pub detail: Option<String>,
    pub ms: Option<i64>,
    /// Herramienta con que el agente leyó contenido externo poco antes de esta llamada (solo en
    /// llamadas de riesgo R3 o más).
    pub after_external: Option<String>,
}

impl CompanySession {
    /// Nombre para la auditoría: el del usuario, con «(Claude)» si la acción la pide el agente.
    pub(crate) fn audit_name(&self, username: &str) -> String {
        if self.agent_in_effect() {
            format!("{username} (Claude)")
        } else {
            username.to_string()
        }
    }

    /// La acción la está pidiendo el agente (entre `agent_call_begin` y `agent_call_end`).
    pub fn is_via_agent(&self) -> bool {
        self.via_agent()
    }

    /// Lo que cambia quién puede hacer qué no lo decide el agente.
    pub(crate) fn person_only(&self, what: &str) -> AppResult<()> {
        if self.agent_in_effect() {
            return Err(AppError::Validation(format!(
                "{what} lo hace la persona en NÚCLEO, no el agente"
            )));
        }
        Ok(())
    }

    /// El acceso del agente a este negocio.
    pub fn agent_access(&self) -> AppResult<AgentAccess> {
        let Some(v) = nucleo_db::core::get_setting(self.db.conn(), ACCESS_KEY)? else {
            return Ok(AgentAccess::default());
        };
        // Un ajuste ilegible no abre la puerta: vale como «sin acceso».
        let mut a: AgentAccess = serde_json::from_value(v).unwrap_or_default();
        if level_index(&a.level).is_none() {
            a = AgentAccess::default();
        }
        a.configured = true;
        Ok(a)
    }

    fn store_agent_access(
        &mut self,
        enabled: bool,
        level: &str,
        by: &str,
        note: &str,
    ) -> AppResult<AgentAccess> {
        let before = self.agent_access()?;
        let next = AgentAccess {
            enabled,
            level: level.to_string(),
            configured: true,
            updated_by: Some(by.to_string()),
            updated_at: Some(now_utc()),
        };
        let tx = self.db.conn_mut().transaction()?;
        nucleo_db::core::set_setting(
            &tx,
            ACCESS_KEY,
            &serde_json::to_value(&next).unwrap_or_default(),
        )?;
        nucleo_db::audit::append(
            &tx,
            &nucleo_db::audit::AuditEntry {
                user_name: by,
                action: "agente.acceso",
                entity: "agente",
                entity_id: Some("acceso"),
                before_json: Some(
                    serde_json::json!({ "enabled": before.enabled, "level": before.level, "configured": before.configured })
                        .to_string(),
                ),
                after_json: Some(
                    serde_json::json!({ "enabled": enabled, "level": level, "nota": note }).to_string(),
                ),
                ..Default::default()
            },
        )?;
        tx.commit()?;
        Ok(next)
    }

    /// La persona enciende o apaga el acceso de Claude a este negocio y elige el nivel. Con una
    /// llamada del agente en curso solo se acepta apagarlo («Detener»): encenderlo y el nivel son
    /// decisiones de la persona.
    pub fn set_agent_access(&mut self, enabled: bool, level: &str) -> AppResult<AgentAccess> {
        // El permiso es el del usuario, sin pasar por la delegación: «Detener» tiene que funcionar
        // siempre, también mientras el agente trabaja con una delegación acotada.
        let actor = self.actor()?;
        actor.require("config.editar")?;
        let user = actor.username.clone();
        if level_index(level).is_none() {
            return Err(AppError::Validation(format!("nivel desconocido: {level}")));
        }
        let current = self.agent_access()?;
        if self.agent_in_effect() && (enabled || level != current.level) {
            return Err(AppError::Validation(
                "el nivel de acceso del agente lo cambia la persona en Configuración → Claude, no el agente".into(),
            ));
        }
        if current.configured && current.enabled == enabled && current.level == level {
            return Ok(current);
        }
        let by = self.audit_name(&user);
        self.store_agent_access(enabled, level, &by, "")
    }

    /// Al actualizar desde una versión en que el acceso era de toda la instalación: un negocio que
    /// ya existía antes de `cutover` (y que nadie ha configurado) hereda **una vez** lo que regía.
    /// Un negocio creado después parte sin acceso. Devuelve si heredó.
    pub fn inherit_agent_access(
        &mut self,
        enabled: bool,
        level: &str,
        cutover: &str,
    ) -> AppResult<bool> {
        if self.agent_access()?.configured || level_index(level).is_none() {
            return Ok(false);
        }
        // ¿El negocio ya tenía movimiento antes del corte? (La auditoría parte al crearlo.)
        let older: Option<bool> = self.db.conn().query_row(
            "SELECT julianday(MIN(ts_utc)) < julianday(?1) FROM audit_log",
            [cutover],
            |r| r.get(0),
        )?;
        if older != Some(true) {
            return Ok(false);
        }
        self.store_agent_access(
            enabled,
            level,
            "sistema",
            "heredado del acceso de la instalación anterior",
        )?;
        Ok(true)
    }

    /// Abre una llamada con el acceso **de este negocio**: Claude necesita que esté encendido aquí,
    /// y el nivel es el de aquí (también para el asistente). El nivel no llega de afuera.
    pub fn agent_call(
        &mut self,
        registry: &ToolRegistry,
        origin: &str,
        tool: &str,
        args: &Value,
    ) -> AppResult<i64> {
        let access = self.agent_access()?;
        if origin == "claude" && !access.enabled {
            let reason = format!(
                "el acceso de Claude a «{}» está desactivado: una persona lo activa en Configuración → Claude, con este negocio abierto",
                self.name
            );
            self.agent_call_denied(registry, origin, tool, args, &access.level, &reason)?;
            return Err(AppError::Validation(reason));
        }
        self.agent_call_begin(registry, origin, tool, args, &access.level)
    }

    /// Deja anotada una llamada que no pasa por un motivo anterior a la compuerta.
    fn agent_call_denied(
        &mut self,
        registry: &ToolRegistry,
        origin: &str,
        tool: &str,
        args: &Value,
        level: &str,
        reason: &str,
    ) -> AppResult<()> {
        let user = self.actor()?.username.clone();
        let risk = registry.get(tool).map(|t| t.risk.as_str()).unwrap_or("");
        let full = serde_json::to_string(args).unwrap_or_else(|_| "null".into());
        let hash = data_encoding::HEXLOWER.encode(&Sha256::digest(full.as_bytes()));
        let shown = clip(
            &serde_json::to_string(&redact(args)).unwrap_or_else(|_| "null".into()),
            MAX_ARGS,
        );
        self.db.conn().execute(
            "INSERT INTO agent_calls (at, origin, username, tool, risk, level, args_json, args_hash, outcome, detail)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'denegada', ?9)",
            params![
                now_utc(),
                origin,
                user,
                clip(tool, 80),
                risk,
                clip(level, 20),
                shown,
                hash,
                clip(reason, MAX_DETAIL)
            ],
        )?;
        Ok(())
    }

    /// Pasa una llamada por la compuerta con un nivel ya resuelto. La capa de escritorio usa
    /// [`Self::agent_call`], que toma el nivel del negocio.
    ///
    /// Pasa una llamada por la compuerta y la deja anotada. Si pasa, desde aquí y hasta
    /// [`Self::agent_call_end`] lo que se ejecute queda marcado como hecho por el agente. Si no
    /// pasa, queda anotada como «denegada» y se devuelve el motivo.
    pub fn agent_call_begin(
        &mut self,
        registry: &ToolRegistry,
        origin: &str,
        tool: &str,
        args: &Value,
        level: &str,
    ) -> AppResult<i64> {
        let recent = self.external_recent();
        let gate = self.agent_gate(registry, origin, tool, args, level, recent)?;
        self.via_agent = true;
        self.agent_reading_external = gate.reads_external;
        Ok(gate.id)
    }

    /// Una llamada del Claude conectado al NÚCLEO de **otro computador de la oficina**
    /// (D-OFICINA-02): la misma compuerta, con el acceso y el nivel de este negocio y el usuario
    /// que entró desde allá, pero sin tocar la sesión del computador central. Quién está «en
    /// llamada» lo lleva el central por computador y lo marca en cada pedido
    /// ([`crate::auth::act_as_agent`]). `external_recent`: la herramienta con que ese agente leyó
    /// contenido de terceros hace poco, si lo hizo.
    pub fn agent_call_remote(
        &mut self,
        registry: &ToolRegistry,
        tool: &str,
        args: &Value,
        external_recent: Option<String>,
    ) -> AppResult<AgentGate> {
        let access = self.agent_access()?;
        if !access.enabled {
            let reason = format!(
                "el acceso de Claude a «{}» está desactivado: una persona lo activa en Configuración → Claude, en el computador central",
                self.name
            );
            self.agent_call_denied(registry, "claude", tool, args, &access.level, &reason)?;
            return Err(AppError::Validation(reason));
        }
        self.agent_gate(
            registry,
            "claude",
            tool,
            args,
            &access.level,
            external_recent,
        )
    }

    /// Cierra una llamada abierta con [`Self::agent_call_remote`]: solo anota cómo terminó.
    pub fn agent_call_end_remote(&mut self, id: i64, ok: bool, detail: &str) -> AppResult<()> {
        self.agent_call_close(id, ok, detail)
    }

    /// La compuerta: política, herramienta y delegación. Deja la llamada anotada («en curso» o
    /// «denegada») y no cambia quién opera.
    fn agent_gate(
        &mut self,
        registry: &ToolRegistry,
        origin: &str,
        tool: &str,
        args: &Value,
        level: &str,
        external_recent: Option<String>,
    ) -> AppResult<AgentGate> {
        let user = self.actor()?.username.clone();
        if !ORIGINS.contains(&origin) {
            return Err(AppError::Validation(
                "origen de la llamada desconocido".into(),
            ));
        }
        // Política y herramienta primero; después, que los agentes no estén en pausa y que la
        // delegación del negocio siga vigente.
        let lapsed = self.agent_delegation_lapsed()?;
        let paused = self.agents_paused()?;
        let decision = registry.check(tool, level).and_then(|spec| {
            if paused {
                return Err(Denied {
                    risk: Some(spec.risk),
                    reason: "los agentes están en pausa en este negocio: una persona los reanuda en Agentes → «Reanudar»".into(),
                });
            }
            match &lapsed {
                Some(day) => Err(Denied {
                    risk: Some(spec.risk),
                    reason: format!(
                        "la delegación al agente venció el {day}: una persona la renueva en Configuración → Claude"
                    ),
                }),
                None => Ok(spec),
            }
        });
        let risk = match &decision {
            Ok(spec) => spec.risk.as_str(),
            Err(d) => d.risk.map(Risk::as_str).unwrap_or(""),
        };
        let full = serde_json::to_string(args).unwrap_or_else(|_| "null".into());
        let hash = data_encoding::HEXLOWER.encode(&Sha256::digest(full.as_bytes()));
        let shown = clip(
            &serde_json::to_string(&redact(args)).unwrap_or_else(|_| "null".into()),
            MAX_ARGS,
        );
        let (outcome, detail) = match &decision {
            Ok(_) => ("en_curso", None),
            Err(d) => ("denegada", Some(clip(&d.reason, MAX_DETAIL))),
        };
        // Lo que cambia datos o sale del negocio justo después de leer contenido de terceros queda
        // anotado con su origen (también si se deniega: el intento importa).
        let sensitive = match &decision {
            Ok(spec) => spec.risk >= Risk::R3,
            Err(d) => d.risk.is_some_and(|r| r >= Risk::R3),
        };
        let after_external = external_recent.filter(|_| sensitive);
        let reads_external = decision
            .as_ref()
            .ok()
            .filter(|s| s.external)
            .map(|s| s.name.clone());
        let conn = self.db.conn();
        // Lo que quedó «en curso» de un cierre anterior se da por cortado.
        conn.execute(
            "UPDATE agent_calls SET outcome = 'error', detail = 'sin cierre: NÚCLEO se cerró o la llamada se cortó'
             WHERE outcome = 'en_curso' AND (julianday('now') - julianday(at)) * 1440 > ?1",
            [STALE_MINUTES],
        )?;
        conn.execute(
            "INSERT INTO agent_calls (at, origin, username, tool, risk, level, args_json, args_hash, outcome, detail, after_external)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                now_utc(),
                origin,
                user,
                clip(tool, 80),
                risk,
                clip(level, 20),
                shown,
                hash,
                outcome,
                detail,
                after_external
            ],
        )?;
        let id = conn.last_insert_rowid();
        match decision {
            Ok(_) => Ok(AgentGate { id, reads_external }),
            Err(d) => Err(AppError::Validation(d.reason)),
        }
    }

    /// Cierra la llamada: anota cómo terminó y devuelve la sesión a la persona.
    pub fn agent_call_end(&mut self, id: i64, ok: bool, detail: &str) -> AppResult<()> {
        self.via_agent = false;
        // Una lectura externa que falló también pudo mostrarle texto de terceros: cuenta igual.
        if let Some(tool) = self.agent_reading_external.take() {
            self.external_seen = Some((std::time::Instant::now(), tool));
        }
        self.agent_until =
            Some(std::time::Instant::now() + std::time::Duration::from_secs(AGENT_GRACE_SECS));
        self.agent_call_close(id, ok, detail)
    }

    fn agent_call_close(&mut self, id: i64, ok: bool, detail: &str) -> AppResult<()> {
        let detail = detail.trim();
        self.db.conn().execute(
            "UPDATE agent_calls SET outcome = ?2, detail = ?3,
                    ms = CAST((julianday('now') - julianday(at)) * 86400000 AS INTEGER)
             WHERE id = ?1 AND outcome = 'en_curso'",
            params![
                id,
                if ok { "ok" } else { "error" },
                (!detail.is_empty()).then(|| clip(detail, MAX_DETAIL))
            ],
        )?;
        Ok(())
    }

    /// Herramienta con que el agente leyó contenido externo hace poco (si lo hizo).
    pub fn external_recent(&self) -> Option<String> {
        let window = std::time::Duration::from_secs(EXTERNAL_MINUTES * 60);
        self.external_seen
            .as_ref()
            .filter(|(at, _)| at.elapsed() < window)
            .map(|(_, tool)| tool.clone())
    }

    /// ¿Lo que se pide ahora viene del agente? Sí durante una llamada suya y unos segundos después.
    /// Un pedido de otro computador de la oficina trae la respuesta consigo: el central lleva esa
    /// cuenta por computador (llamada abierta y segundos de gracia) y lo marca al atenderlo.
    pub(crate) fn agent_active(&self) -> bool {
        if let Some(agent) = crate::auth::acting_agent() {
            return agent;
        }
        self.via_agent
            || self
                .agent_until
                .is_some_and(|t| std::time::Instant::now() < t)
    }

    pub(crate) fn approval_open(&self, kind: &str, hash: &str) -> AppResult<Option<i64>> {
        use rusqlite::OptionalExtension;
        Ok(self
            .db
            .conn()
            .query_row(
                "SELECT id FROM agent_approvals
                 WHERE kind = ?1 AND hash = ?2 AND used_at IS NULL AND revoked_at IS NULL
                   AND julianday(expires_at) > julianday('now')
                 ORDER BY id DESC LIMIT 1",
                params![kind, hash],
                |r| r.get(0),
            )
            .optional()?)
    }

    /// ¿Hace falta preguntarle a la persona antes de seguir? Solo si lo pide el agente y no hay ya
    /// una aprobación vigente para esos mismos datos.
    pub fn approval_needed(&self, kind: &str, hash: &str) -> AppResult<bool> {
        self.actor()?;
        Ok(self.agent_active() && self.approval_open(kind, hash)?.is_none())
    }

    /// Arma el texto del aviso de aprobación **desde la base**, no desde lo que dice el agente: la
    /// persona aprueba lo que NÚCLEO va a enviar de verdad.
    pub fn approval_describe(&self, kind: &str, ids: &[i64]) -> AppResult<ApprovalAsk> {
        use crate::insight_ops::money;
        const END: &str = "Enviar al SII no se puede deshacer.";
        match kind {
            "sii_enviar" => {
                if ids.is_empty() {
                    return Err(AppError::Validation("no hay documentos que enviar".into()));
                }
                let docs = self.sii_documents(Some(500))?;
                let mut lines = Vec::new();
                let mut total = 0i64;
                for id in ids {
                    let d = docs
                        .iter()
                        .find(|d| d.id == *id)
                        .ok_or_else(|| AppError::NotFound("uno de los documentos".into()))?;
                    total += d.total_minor;
                    lines.push(format!(
                        "{} N° {} · {} ({}) · {}",
                        d.tipo_nombre,
                        d.folio,
                        d.receptor,
                        d.receptor_rut,
                        money(d.total_minor)
                    ));
                }
                let (what, subject) = if ids.len() == 1 {
                    ("este documento".to_string(), lines[0].clone())
                } else {
                    (
                        format!("estos {} documentos", ids.len()),
                        format!("{} documentos por {}", ids.len(), money(total)),
                    )
                };
                Ok(ApprovalAsk {
                    title: "Enviar al SII".into(),
                    text: format!(
                        "El agente pide ENVIAR AL SII {what}:\n\n{}\n\n{END}",
                        lines
                            .iter()
                            .map(|l| format!("· {l}"))
                            .collect::<Vec<_>>()
                            .join("\n")
                    ),
                    subject,
                })
            }
            "sii_libro" => {
                let id = *ids
                    .first()
                    .ok_or_else(|| AppError::Validation("falta el libro".into()))?;
                let l = self
                    .sii_libros()?
                    .into_iter()
                    .find(|l| l.id == id)
                    .ok_or_else(|| AppError::NotFound("ese libro".into()))?;
                Ok(ApprovalAsk {
                    title: "Enviar libro al SII".into(),
                    text: format!(
                        "El agente pide ENVIAR AL SII el libro de {} del período {} ({} documentos).\n\n{END}",
                        l.operacion, l.periodo, l.documentos
                    ),
                    subject: format!("Libro de {} {}", l.operacion, l.periodo),
                })
            }
            _ => Err(AppError::Validation(
                "tipo de aprobación desconocido".into(),
            )),
        }
    }

    /// Anota el «sí» de la persona. Lo llama la capa de escritorio **después** de que la persona
    /// aprobó en un aviso propio del sistema; no hay comando de la interfaz que llegue aquí, así
    /// que el agente no puede aprobarse a sí mismo.
    pub fn approval_grant(&mut self, kind: &str, subject: &str, hash: &str) -> AppResult<()> {
        let user = self.actor()?.username.clone();
        if !APPROVAL_KINDS.contains(&kind) {
            return Err(AppError::Validation(
                "tipo de aprobación desconocido".into(),
            ));
        }
        let now = time::OffsetDateTime::now_utc();
        let fmt = &time::format_description::well_known::Rfc3339;
        let expires = (now + time::Duration::minutes(APPROVAL_MINUTES))
            .format(fmt)
            .unwrap_or_default();
        let conn = self.db.conn();
        conn.execute(
            "INSERT INTO agent_approvals (at, kind, subject, hash, granted_by, expires_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![now_utc(), kind, clip(subject, 1000), hash, user, expires],
        )?;
        crate::sales_ops::log(
            conn,
            &user,
            "create",
            "aprobacion",
            kind,
            &format!("Aprobó lo que pidió el agente: {}", clip(subject, 300)),
            None,
        )?;
        Ok(())
    }

    /// Exige la aprobación de la persona para lo irreversible que pide el agente. No la gasta: la
    /// operación la marca usada con [`Self::approval_use`] cuando efectivamente ocurrió.
    pub(crate) fn approval_check(&self, kind: &str, hash: &str) -> AppResult<()> {
        if !self.agent_active() || self.approval_open(kind, hash)?.is_some() {
            return Ok(());
        }
        if crate::auth::acting_agent() == Some(true) {
            // El aviso de aprobación es del computador central: desde otro computador no hay dónde
            // mostrarlo, así que esto queda para la persona.
            return Err(AppError::Validation(
                "esto no se puede deshacer y lo está pidiendo el agente desde un computador conectado a la oficina: lo hace la persona con su propio clic en NÚCLEO (no lo reintentes ni busques otro camino)".into(),
            ));
        }
        Err(AppError::Validation(
            "esto no se puede deshacer y lo está pidiendo el agente: hace falta la aprobación de la persona en el aviso de NÚCLEO (vale para estos mismos datos, una vez y por pocos minutos)".into(),
        ))
    }

    /// Marca usada la aprobación de esos datos (si la había): no sirve para una segunda vez.
    pub(crate) fn approval_use(&self, kind: &str, hash: &str) -> AppResult<()> {
        if let Some(id) = self.approval_open(kind, hash)? {
            self.db.conn().execute(
                "UPDATE agent_approvals SET used_at = ?2 WHERE id = ?1",
                params![id, now_utc()],
            )?;
        }
        Ok(())
    }

    /// Interruptor de emergencia: anula todas las aprobaciones que aún no se usaron.
    pub fn approvals_revoke_all(&mut self) -> AppResult<i64> {
        let user = self.actor()?.username.clone();
        self.person_only("anular las aprobaciones pendientes")?;
        let conn = self.db.conn();
        let n = conn.execute(
            "UPDATE agent_approvals SET revoked_at = ?1 WHERE used_at IS NULL AND revoked_at IS NULL",
            [now_utc()],
        )? as i64;
        if n > 0 {
            crate::sales_ops::log(
                conn,
                &user,
                "delete",
                "aprobacion",
                "todas",
                &format!("Anuló {n} aprobación(es) pendientes del agente"),
                None,
            )?;
        }
        Ok(n)
    }

    /// Las últimas llamadas del agente, de la más nueva a la más antigua.
    pub fn agent_calls(&self, limit: u32) -> AppResult<Vec<AgentCall>> {
        self.require("auditoria.ver")?;
        let mut st = self.db.conn().prepare(
            "SELECT id, at, origin, username, tool, risk, level, args_json, outcome, detail, ms, after_external
             FROM agent_calls ORDER BY id DESC LIMIT ?1",
        )?;
        let rows = st
            .query_map([limit.clamp(1, 500)], |r| {
                Ok(AgentCall {
                    id: r.get(0)?,
                    at: r.get(1)?,
                    origin: r.get(2)?,
                    username: r.get(3)?,
                    tool: r.get(4)?,
                    risk: r.get(5)?,
                    level: r.get(6)?,
                    args_json: r.get(7)?,
                    outcome: r.get(8)?,
                    detail: r.get(9)?,
                    ms: r.get(10)?,
                    after_external: r.get(11)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const LIST: &str = r#"[
        {"name":"buscar","nivel":"ver","riesgo":"R0"},
        {"name":"crear_cliente","nivel":"borradores","riesgo":"R2"},
        {"name":"emitir_venta_sii","nivel":"completo","riesgo":"R5"}
    ]"#;

    #[test]
    fn la_compuerta_deniega_por_defecto_y_respeta_el_nivel() {
        let r = ToolRegistry::from_json(LIST).unwrap();
        assert_eq!(r.len(), 3);
        assert_eq!(r.check("buscar", "ver").unwrap().risk, Risk::R0);
        assert!(r.check("crear_cliente", "borradores").is_ok());
        assert!(r.check("emitir_venta_sii", "completo").is_ok());
        // Sobre el nivel: no pasa, y el motivo dice qué nivel hace falta.
        let d = r.check("crear_cliente", "ver").unwrap_err();
        assert_eq!(d.risk, Some(Risk::R2));
        assert!(d.reason.contains("«Solo ver»") && d.reason.contains("«Crear borradores»"));
        assert!(
            r.check("emitir_venta_sii", "borradores")
                .unwrap_err()
                .reason
                .contains("«Acceso completo»")
        );
        // Desconocida o con un nivel inventado: no pasa.
        assert_eq!(r.check("borrar_todo", "completo").unwrap_err().risk, None);
        assert!(r.check("buscar", "dios").is_err());
    }

    #[test]
    fn una_herramienta_sin_clasificar_invalida_la_lista() {
        assert!(ToolRegistry::from_json(r#"[{"name":"x","nivel":"ver"}]"#).is_err());
        assert!(ToolRegistry::from_json(r#"[{"name":"x","nivel":"ver","riesgo":"R9"}]"#).is_err());
        assert!(ToolRegistry::from_json(r#"[{"name":"x","nivel":"todo","riesgo":"R0"}]"#).is_err());
        assert!(
            ToolRegistry::from_json(
                r#"[{"name":"x","nivel":"ver","riesgo":"R0"},{"name":"x","nivel":"ver","riesgo":"R0"}]"#
            )
            .is_err()
        );
        assert!(ToolRegistry::from_json("no es json").is_err());
    }

    #[test]
    fn los_secretos_no_quedan_en_el_registro() {
        let v = redact(&json!({
            "cliente": "Agroandes",
            "clave": "1234",
            "datos": { "Llave_API": "sk-ant-x", "monto": 10 },
            "lista": [{ "token": "abc", "ok": true }]
        }));
        assert_eq!(v["cliente"], "Agroandes");
        assert_eq!(v["clave"], "•••");
        assert_eq!(v["datos"]["Llave_API"], "•••");
        assert_eq!(v["datos"]["monto"], 10);
        assert_eq!(v["lista"][0]["token"], "•••");
        assert_eq!(v["lista"][0]["ok"], true);
    }
}
