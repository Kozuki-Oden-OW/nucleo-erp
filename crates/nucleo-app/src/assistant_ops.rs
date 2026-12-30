//! Asistente de NÚCLEO: la IA que administra el negocio desde dentro del programa (D-ASIST-01).
//!
//! NÚCLEO habla directo con la API del proveedor que eligió el dueño (Anthropic; DeepSeek, que
//! acepta el mismo formato de mensajes: D-ASIST-07; o Kimi, traducido en `kimi.rs`: D-ASIST-10)
//! usando la llave del negocio, que él pega en
//! Configuración → Asistente y queda en la base cifrada de la empresa: no vuelve a la interfaz, no
//! la ve el modelo y no se sincroniza. La conversación y las herramientas viven en la interfaz
//! (mismas herramientas y mismos permisos que usa Claude desde fuera); aquí vive lo que no puede
//! quedar en manos de la interfaz:
//!
//! - la llave y la llamada a la red (preparar → llamar → registrar, sin tener tomada la sesión);
//! - el **medidor de gasto**: cada llamada se anota con sus tokens y su costo, y el tope mensual
//!   se revisa antes de llamar;
//! - los **datos del día** que calcula NÚCLEO (lo que vence, lo que hay que cobrar, IVA, stock y
//!   compras sugeridas) y el resumen que el modelo escribe con ellos.
//!
//! Los precios por modelo son datos que el dueño puede corregir, no constantes del cálculo: se
//! guardan en milésimas de dólar por millón de tokens (USD/MTok × 1000), que es lo mismo que
//! nanodólares por token, y el costo queda en nanodólares.

use crate::budget::{BudgetOwner, estimate_nano};
use crate::company::CompanySession;
use crate::f29_ops::shift;
use crate::insight_ops::money;
use crate::inventory_ops::{date_ord, date_str};
use crate::sales_ops::{local_today, log};
use crate::{AppError, AppResult};
use nucleo_db::integrations::{self as idb, IntegrationRow};
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const PROVIDER: &str = "asistente";
/// Proveedor de siempre: los negocios que ya tenían llave siguen con él sin tocar nada.
pub const ANTHROPIC: &str = "anthropic";
pub const DEEPSEEK: &str = "deepseek";
/// Kimi (Moonshot AI): se le habla por su API de chat completions (`kimi.rs` traduce).
pub const KIMI: &str = "kimi";
/// Tokens de salida que se suman al tope cuando el modelo piensa antes de responder (lo pensado
/// cuenta como salida; sin este espacio una respuesta con herramientas puede quedar cortada).
const THINK_ROOM: i64 = 4096;
/// Tope de tokens de salida por llamada (lo que pide la interfaz se recorta a esto).
const MAX_OUTPUT: i64 = 8192;
const MAX_MESSAGES: usize = 400;
/// Días de venta que debe cubrir el stock antes de avisar, y para cuántos días sugerir la compra.
const COVER_ALERT_DAYS: i64 = 30;
const COVER_TARGET_DAYS: i64 = 60;
const STOCK_WINDOW_DAYS: i64 = 90;

/* ─────────────────────────────── Configuración ─────────────────────────────── */

/// Precio de un modelo en milésimas de dólar por millón de tokens (USD/MTok × 1000).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct ModelPrice {
    pub model: String,
    pub input: i64,
    pub output: i64,
    pub cache_write: i64,
    pub cache_read: i64,
    /// Precio por tramo: cuando la llamada manda más de esta cantidad de tokens de entrada
    /// (contando lo leído y lo escrito en caché), **toda** la llamada se cobra con los precios
    /// `*_above`. Cero = el modelo no tiene tramo.
    pub tier_tokens: i64,
    pub input_above: i64,
    pub output_above: i64,
    pub cache_write_above: i64,
    pub cache_read_above: i64,
}

fn default_prices() -> Vec<ModelPrice> {
    vec![
        ModelPrice {
            model: "claude-haiku-5-5".into(),
            input: 100,
            output: 500,
            cache_write: 125,
            cache_read: 10,
            tier_tokens: 100_000,
            input_above: 500,
            output_above: 2500,
            cache_write_above: 625,
            cache_read_above: 50,
        },
        ModelPrice {
            model: "claude-sonnet-5-5".into(),
            input: 2000,
            output: 10_000,
            cache_write: 2500,
            cache_read: 100,
            ..Default::default()
        },
        ModelPrice {
            model: "claude-sonnet-5-6".into(),
            input: 2000,
            output: 10_000,
            cache_write: 2500,
            cache_read: 100,
            ..Default::default()
        },
        ModelPrice {
            model: "claude-opus-5-6".into(),
            input: 4000,
            output: 20_000,
            cache_write: 5000,
            cache_read: 200,
            ..Default::default()
        },
    ]
}

/// Cuánto se esfuerza un modelo antes de responder, de menos a más.
pub const EFFORTS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];

fn effort_ok(s: &str) -> bool {
    EFFORTS.contains(&s)
}

/// Lo que sabe hacer un modelo de Anthropic, según su nombre («claude-opus-5-6»).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ClaudeCaps {
    /// Acepta `output_config.effort`.
    effort: bool,
    /// Acepta también «xhigh» y «max».
    effort_top: bool,
    /// Piensa por su cuenta: lo pensado cuenta dentro de `max_tokens`, así que necesita espacio.
    thinks: bool,
}

pub fn claude_caps(model: &str) -> ClaudeCaps {
    let mut it = model.strip_prefix("claude-").unwrap_or("").split('-');
    let family = it.next().unwrap_or("");
    let n = |v: Option<&str>| {
        v.filter(|x| x.len() <= 2)
            .and_then(|x| x.parse::<u32>().ok())
    };
    let major = n(it.next()).unwrap_or(0);
    let minor = n(it.next()).unwrap_or(0);
    let v = major * 10 + minor;
    let small = family == "haiku";
    ClaudeCaps {
        effort: if small { v >= 55 } else { v >= 46 },
        effort_top: if small { v >= 55 } else { v >= 47 },
        thinks: if small { v >= 55 } else { v >= 50 },
    }
}

/// Espacio de salida para lo que piensa, según el esfuerzo pedido.
fn think_room(effort: &str) -> i64 {
    match effort {
        "low" => 6_000,
        "medium" => 12_000,
        "high" => 24_000,
        _ => 56_000,
    }
}

/// Lo que cobra Anthropic por cada búsqueda en internet del modelo (US$10 las mil), en nanodólares.
const WEB_SEARCH_NANO: i64 = 10_000_000;

/// Saca de la conversación lo que el modelo pensó. Los modelos nuevos de Anthropic atan cada
/// pensamiento a todo lo que venía antes: si algo anterior cambió (una herramienta más, un resultado
/// resumido, las instrucciones), rechazan la llamada. Sin esos bloques la conversación vale igual.
pub fn strip_thinking(messages: &mut Value) -> bool {
    let mut changed = false;
    for m in messages.as_array_mut().into_iter().flatten() {
        let Some(blocks) = m["content"].as_array_mut() else {
            continue;
        };
        let before = blocks.len();
        blocks.retain(|b| !matches!(b["type"].as_str(), Some("thinking" | "redacted_thinking")));
        changed |= blocks.len() != before;
        if blocks.is_empty() {
            blocks.push(json!({ "type": "text", "text": "(sin texto)" }));
        }
    }
    changed
}

/// ¿El error es por un pensamiento que ya no calza con la conversación?
fn thinking_mismatch(status: u16, body: &Value) -> bool {
    let msg = body["error"]["message"]
        .as_str()
        .unwrap_or("")
        .to_lowercase();
    status == 400
        && msg.contains("thinking")
        && [
            "prefix",
            "bound",
            "binding",
            "signature",
            "modified",
            "conversation",
        ]
        .iter()
        .any(|k| msg.contains(k))
}

/// Un proveedor del modelo del asistente. La dirección es fija por proveedor: no se acepta una
/// dirección escrita a mano, para que la llave y los datos no puedan salir hacia otro lado.
#[derive(Debug, Clone, Serialize)]
pub struct ProviderInfo {
    pub id: String,
    pub name: String,
    /// Sitio donde se crea la llave y se carga saldo.
    pub console: String,
    pub key_example: String,
    pub model_fast: String,
    pub model_smart: String,
    pub prices: Vec<ModelPrice>,
    /// El modelo puede pensar antes de responder y NÚCLEO lo puede apagar.
    pub can_think: bool,
    /// A dónde viaja lo que el asistente lee (se muestra antes de conectar).
    pub data_note: String,
    /// Aviso sobre los precios de este proveedor (vacío si no hay nada que advertir).
    pub price_note: String,
}

pub fn providers() -> Vec<ProviderInfo> {
    vec![
        ProviderInfo {
            id: ANTHROPIC.into(),
            name: "Anthropic".into(),
            console: "platform.claude.com".into(),
            key_example: "sk-ant-…".into(),
            model_fast: "claude-haiku-5-5".into(),
            model_smart: "claude-sonnet-5-6".into(),
            prices: default_prices(),
            can_think: false,
            data_note: "Lo que el asistente lee de tu negocio para responder viaja a los servidores de Anthropic y queda sujeto a su política de privacidad. Tus datos siguen guardados solo en este computador.".into(),
            price_note: String::new(),
        },
        ProviderInfo {
            id: DEEPSEEK.into(),
            name: "DeepSeek".into(),
            console: "platform.deepseek.com".into(),
            key_example: "sk-…".into(),
            model_fast: "deepseek-flash".into(),
            model_smart: "deepseek-flash".into(),
            // Precio fuera de horario punta, que es el del horario de trabajo en Chile. En punta
            // (madrugada de Chile, de lunes a viernes) DeepSeek cobra el doble.
            prices: vec![ModelPrice {
                model: "deepseek-flash".into(),
                input: 150,
                output: 600,
                cache_write: 150,
                cache_read: 3,
                ..Default::default()
            }],
            can_think: true,
            data_note: "Lo que el asistente lee de tu negocio para responder (clientes, ventas, correos) viaja a los servidores de DeepSeek, una empresa con sede en China, y queda sujeto a su política de privacidad. Tus datos siguen guardados solo en este computador.".into(),
            price_note: "DeepSeek cobra el doble en su horario punta (de 01:00 a 04:00 y de 06:00 a 10:00 UTC, de lunes a viernes: en Chile, la noche y la madrugada). Los valores de partida son los del resto del día.".into(),
        },
        ProviderInfo {
            id: KIMI.into(),
            name: "Kimi".into(),
            console: "platform.kimi.ai".into(),
            key_example: "sk-…".into(),
            model_fast: "kimi-k3.2-flash".into(),
            model_smart: "kimi-k3.2-flash".into(),
            // Precios publicados por Moonshot AI para Kimi K3.2 Flash (dic. 2026), sin tramos. La
            // escritura en caché (5 minutos) se cobra aparte; vale de partida lo mismo que la entrada.
            prices: vec![ModelPrice {
                model: "kimi-k3.2-flash".into(),
                input: 300,
                output: 1200,
                cache_write: 300,
                cache_read: 6,
                ..Default::default()
            }],
            // Siempre piensa: no se puede apagar (NÚCLEO le pide poco esfuerzo en lo rutinario).
            can_think: false,
            data_note: "Lo que el asistente lee de tu negocio para responder (clientes, ventas, correos) viaja a los servidores de Moonshot AI, una empresa con sede en Beijing, China, y queda sujeto a su política de privacidad. Tus datos siguen guardados solo en este computador.".into(),
            price_note: "Kimi K3.2 Flash siempre piensa antes de responder (lo pensado se cobra como salida): NÚCLEO le pide poco esfuerzo en lo rutinario y más en lo que pide criterio. Su caché es automática.".into(),
        },
    ]
}

/// El modelo piensa siempre, sin poder apagarlo: se reserva espacio para lo pensado y se le dice
/// cuánto esforzarse.
fn always_thinks(id: &str) -> bool {
    id == KIMI
}

fn provider(id: &str) -> ProviderInfo {
    let mut all = providers();
    let i = all.iter().position(|p| p.id == id).unwrap_or(0);
    all.swap_remove(i)
}

/// Dirección de mensajes de cada proveedor (DeepSeek publica una compatible con la de Anthropic;
/// Kimi K3.2 Flash, la de chat completions).
pub fn provider_url(id: &str) -> &'static str {
    match id {
        DEEPSEEK => "https://api.deepseek.com/anthropic/v1/messages",
        KIMI => "https://api.moonshot.ai/v1/chat/completions",
        _ => "https://api.anthropic.com/v1/messages",
    }
}

/// Cara y personalidad del asistente, que cada negocio arma a su gusto. Los rasgos de la cara son
/// una opción de 0 a 4 por característica; la personalidad va de 0 a 100 por rasgo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Persona {
    pub name: String,
    pub skin: u8,
    pub brows: u8,
    pub eyes: u8,
    pub hair_color: u8,
    pub hair_style: u8,
    pub lips: u8,
    pub nose: u8,
    pub beard: u8,
    pub sincerity: u8,
    pub enthusiasm: u8,
    pub humor: u8,
    pub directness: u8,
    /// Cómo se ve: "core" o "sentinel" (modelos 3D) o "clasico" (la cara dibujada con los rasgos).
    /// Es solo apariencia: no cambia permisos ni lo que el asistente puede hacer (D-AVATAR-01).
    pub model: String,
    /// Color de acento de los modelos 3D: 0 cian, 1 violeta, 2 azul, 3 blanco.
    pub accent: u8,
}

/// Modelos de avatar que el programa sabe dibujar.
pub const AVATAR_MODELS: &[&str] = &["core", "sentinel", "clasico"];

impl Default for Persona {
    fn default() -> Self {
        Self {
            name: "Núcleo".into(),
            skin: 1,
            brows: 0,
            eyes: 0,
            hair_color: 0,
            hair_style: 0,
            lips: 0,
            nose: 0,
            beard: 0,
            sincerity: 70,
            enthusiasm: 50,
            humor: 20,
            directness: 70,
            model: "core".into(),
            accent: 0,
        }
    }
}

/// Cómo habla el asistente según su personalidad. Cambia el tono, nunca los datos: una
/// «sinceridad» baja es más tacto al decir las cosas, no ocultar ni suavizar cifras o riesgos.
pub fn persona_tone(p: &Persona) -> String {
    let band = |v: u8, low: &'static str, mid: &'static str, high: &'static str| match v {
        0..=33 => low,
        34..=66 => mid,
        _ => high,
    };
    [
        format!("Te llamas {}.", p.name),
        band(
            p.sincerity,
            "Dices las cosas con mucho tacto, cuidando cómo caen.",
            "Dices las cosas con franqueza y respeto.",
            "Dices las cosas sin rodeos ni adornos, aunque incomoden.",
        )
        .into(),
        band(
            p.enthusiasm,
            "Tu tono es sobrio y calmado.",
            "Tu tono es cordial.",
            "Tu tono es animado y motivador: celebras los avances.",
        )
        .into(),
        band(
            p.humor,
            "No haces bromas.",
            "Usas una nota de humor liviano cuando calza.",
            "Tienes humor y chispa, sin perder la precisión.",
        )
        .into(),
        band(
            p.directness,
            "Das contexto y explicas el porqué antes de la conclusión.",
            "Equilibras la conclusión con algo de contexto.",
            "Vas al grano: la conclusión primero y solo el contexto necesario.",
        )
        .into(),
        "La personalidad cambia tu tono, nunca los datos: las cifras, las fechas y los riesgos se dicen completos y exactos.".into(),
    ]
    .join(" ")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AssistantConfig {
    /// Llave de Anthropic de las versiones anteriores (hoy las llaves van en `keys`).
    pub key: String,
    /// Proveedor en uso.
    pub provider: String,
    /// Llave de cada proveedor: cambiar de proveedor no obliga a pegar de nuevo la anterior.
    pub keys: std::collections::BTreeMap<String, String>,
    /// Que el modelo piense antes de responder, donde se puede apagar (DeepSeek).
    pub thinking: bool,
    /// Cuánto se esfuerza en lo rutinario y en lo que pide criterio (Anthropic).
    pub effort_fast: String,
    pub effort_smart: String,
    /// Modelo para lo rutinario (buscar, registrar, seguir una receta).
    pub model_fast: String,
    /// Modelo para lo que pide criterio (analizar, recomendar, el resumen del día).
    pub model_smart: String,
    pub api_version: String,
    /// Tope de gasto del mes en centavos de dólar (0 = sin tope).
    pub budget_cents: i64,
    /// Pesos por dólar, solo para mostrar el gasto en pesos.
    pub usd_clp: i64,
    pub prices: Vec<ModelPrice>,
    /// Escribir el resumen del día al abrir NÚCLEO (una llamada al día).
    pub auto_brief: bool,
    pub persona: Persona,
    /// Cuándo el asistente le pide permiso a la persona antes de actuar (D-ASIST-09):
    /// «minimo», «envios» o «todo». Ver `CONFIRM_LEVELS`.
    pub confirm: String,
}

/// Niveles de confirmación del asistente, de menos a más preguntas.
///
/// - `minimo`: solo lo que no se deshace: pagar, firmar, aceptar condiciones o borrar en un sitio,
///   y emitir documentos tributarios.
/// - `envios`: lo anterior y lo que sale hacia un tercero: correos, WhatsApp y cobranza.
/// - `todo`: además, cada clic que guarda o envía algo en un sitio, subir archivos, guardar
///   adjuntos, registrar ventas de Mercado Libre e importaciones.
///
/// Enviar al SII no depende de este ajuste: lo aprueba la persona en un aviso del sistema.
pub const CONFIRM_LEVELS: [&str; 3] = ["minimo", "envios", "todo"];
pub const CONFIRM_DEFAULT: &str = "envios";

impl Default for AssistantConfig {
    fn default() -> Self {
        Self {
            key: String::new(),
            provider: ANTHROPIC.into(),
            keys: Default::default(),
            thinking: true,
            effort_fast: "low".into(),
            effort_smart: "high".into(),
            model_fast: "claude-haiku-5-5".into(),
            model_smart: "claude-sonnet-5-6".into(),
            api_version: "2023-06-01".into(),
            budget_cents: 0,
            usd_clp: 950,
            prices: default_prices(),
            auto_brief: true,
            persona: Persona::default(),
            confirm: CONFIRM_DEFAULT.into(),
        }
    }
}

impl AssistantConfig {
    /// El nivel de confirmación vigente (uno guardado que ya no existe vale como el de fábrica).
    pub fn confirm_level(&self) -> &str {
        if CONFIRM_LEVELS.contains(&self.confirm.as_str()) {
            &self.confirm
        } else {
            CONFIRM_DEFAULT
        }
    }

    fn provider_id(&self) -> &str {
        match self.provider.as_str() {
            DEEPSEEK => DEEPSEEK,
            KIMI => KIMI,
            _ => ANTHROPIC,
        }
    }

    /// Los precios que cargó la persona y, para un modelo que no tiene, los de partida.
    fn all_prices(&self) -> Vec<ModelPrice> {
        let mut out = self.prices.clone();
        for p in provider(self.provider_id()).prices {
            if !out.iter().any(|q| q.model == p.model) {
                out.push(p);
            }
        }
        out
    }

    /// La llave del proveedor en uso.
    fn key_now(&self) -> &str {
        let id = self.provider_id();
        match self.keys.get(id) {
            Some(k) if !k.is_empty() => k,
            _ if id == ANTHROPIC => &self.key,
            _ => "",
        }
    }
}

/// Lo que ve la interfaz: nunca la llave, solo sus últimos cuatro caracteres.
#[derive(Debug, Clone, Serialize)]
pub struct AssistantStatus {
    pub configured: bool,
    pub key_hint: String,
    pub provider: String,
    pub provider_name: String,
    pub thinking: bool,
    pub effort_fast: String,
    pub effort_smart: String,
    /// Proveedores disponibles, con sus modelos y precios de partida.
    pub providers: Vec<ProviderInfo>,
    /// Proveedores que ya tienen una llave guardada.
    pub with_key: Vec<String>,
    pub model_fast: String,
    pub model_smart: String,
    pub api_version: String,
    pub budget_cents: i64,
    pub usd_clp: i64,
    pub prices: Vec<ModelPrice>,
    pub auto_brief: bool,
    pub persona: Persona,
    /// Instrucciones de tono que salen de la personalidad (las usa la conversación).
    pub tone: String,
    pub month: String,
    pub month_cost_nano: i64,
    pub month_calls: i64,
    /// Cuándo pide permiso antes de actuar: «minimo», «envios» o «todo» (D-ASIST-09).
    pub confirm: String,
    /// Lo que el asistente sabe del negocio: acompaña cada conversación (D-ASIST-08).
    pub notes: String,
    /// Notas propuestas por un agente que esperan a la persona.
    pub notes_pending: usize,
}

/// Lo que guarda la persona. La llave vacía conserva la guardada.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct AssistantSetup {
    pub key: String,
    /// Vacío = el proveedor que ya estaba.
    pub provider: String,
    /// Sin dato = como estaba.
    pub thinking: Option<bool>,
    /// Vacío = como estaba.
    pub effort_fast: String,
    pub effort_smart: String,
    pub model_fast: String,
    pub model_smart: String,
    pub api_version: String,
    pub budget_cents: i64,
    pub usd_clp: i64,
    pub prices: Vec<ModelPrice>,
    pub auto_brief: bool,
    /// Cuándo pide permiso: «minimo», «envios» o «todo». Vacío = como estaba.
    pub confirm: String,
}

/* ─────────────────────────────── Llamadas ─────────────────────────────── */

/// Una vuelta de conversación que arma la interfaz. `role`: "rapido" o "criterio".
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct AssistantRequest {
    pub task: String,
    pub run_id: String,
    pub role: String,
    pub system: String,
    pub messages: Value,
    pub tools: Value,
    pub max_tokens: i64,
    /// Especialista al que se le carga la llamada (vacío = el asistente de siempre).
    pub agent: String,
    /// Misión a la que pertenece, si la hay (su presupuesto también se respeta).
    pub mission_id: Option<i64>,
    /// Hasta cuántas búsquedas en internet puede hacer el modelo en esta llamada (0 = ninguna).
    /// Solo con Anthropic, que las hace en su lado.
    pub web_search: i64,
}

/// Llamada lista para salir a la red. Lleva la llave: no se serializa ni vuelve a la interfaz.
#[derive(Debug, Clone)]
pub struct AssistantCall {
    pub key: String,
    pub provider: String,
    pub url: String,
    pub version: String,
    pub model: String,
    pub task: String,
    pub run_id: String,
    pub user: String,
    pub body: Value,
    /// Reserva de presupuesto de esta llamada (`budget.rs`): se cobra al anotar la respuesta o
    /// se suelta si la llamada falla.
    pub hold_id: i64,
    pub agent: String,
    pub mission_id: Option<i64>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct AssistantReply {
    pub content: Value,
    pub stop_reason: String,
    pub model: String,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cache_write_tokens: i64,
    pub cache_read_tokens: i64,
    pub cost_nano: i64,
    pub month_cost_nano: i64,
    pub usd_clp: i64,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct UsageGroup {
    pub key: String,
    pub calls: i64,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cache_write_tokens: i64,
    pub cache_read_tokens: i64,
    pub cost_nano: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct UsageRun {
    pub run_id: String,
    pub task: String,
    pub at: String,
    pub calls: i64,
    pub models: String,
    pub cost_nano: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AssistantUsage {
    pub month: String,
    pub usd_clp: i64,
    pub budget_cents: i64,
    pub total: UsageGroup,
    pub by_day: Vec<UsageGroup>,
    pub by_model: Vec<UsageGroup>,
    pub by_task: Vec<UsageGroup>,
    pub runs: Vec<UsageRun>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AssistantBrief {
    pub day: String,
    pub text: String,
    pub model: String,
    pub cost_nano: i64,
    pub created_at: String,
}

/// Transporte hacia la API (detrás de un trait para probar sin red).
pub trait AssistantHttp {
    fn send(&self, call: &AssistantCall) -> Result<Value, String>;
}

pub struct UreqAssistant {
    agent: ureq::Agent,
}

impl Default for UreqAssistant {
    fn default() -> Self {
        Self {
            agent: ureq::AgentBuilder::new()
                .timeout(std::time::Duration::from_secs(600))
                .user_agent(concat!("NucleoERP/", env!("CARGO_PKG_VERSION")))
                .build(),
        }
    }
}

/// Traduce un error de la API a algo que el dueño pueda resolver.
pub fn api_error(provider_id: &str, status: u16, body: &Value, model: &str) -> String {
    let p = provider(provider_id);
    let (name, console) = (p.name, p.console);
    let msg = body["error"]["message"]
        .as_str()
        .or_else(|| body["message"].as_str())
        .unwrap_or("")
        .trim();
    let low = msg.to_lowercase();
    if status == 402
        || low.contains("credit balance")
        || low.contains("billing")
        || low.contains("insufficient balance")
    {
        return format!(
            "la cuenta de {name} no tiene saldo: cárgalo en {console} y vuelve a intentar"
        );
    }
    match status {
        401 | 403 => format!(
            "{name} rechazó la llave del asistente: revísala en Configuración → Asistente (se crea en {console} → API keys)"
        ),
        404 => format!(
            "{name} no reconoce el modelo «{model}»: revisa los nombres de modelo en Configuración → Asistente"
        ),
        429 => format!(
            "{name} está limitando las llamadas de esta cuenta: espera un minuto y vuelve a intentar"
        ),
        s if s >= 500 => {
            format!("{name} está con sobrecarga en este momento: vuelve a intentar en un rato")
        }
        s if msg.is_empty() => format!("{name} respondió con el error {s}"),
        s => format!("{name} respondió con el error {s}: {msg}"),
    }
}

impl AssistantHttp for UreqAssistant {
    fn send(&self, call: &AssistantCall) -> Result<Value, String> {
        let mut wait = [2u64, 6].into_iter();
        let mut retried = false;
        let chat = call.provider == KIMI;
        let mut body = if chat {
            crate::kimi::to_chat(&call.body)
        } else {
            call.body.clone()
        };
        loop {
            let req = self
                .agent
                .post(&call.url)
                .set("content-type", "application/json");
            let req = if chat {
                req.set("authorization", &format!("Bearer {}", call.key))
            } else {
                req.set("x-api-key", &call.key)
                    .set("anthropic-version", &call.version)
            };
            match req.send_json(body.clone()) {
                Ok(resp) => {
                    let read = resp.into_json::<Value>().map_err(|_| {
                        format!(
                            "{} respondió algo que NÚCLEO no pudo leer",
                            provider(&call.provider).name
                        )
                    })?;
                    return Ok(if chat {
                        crate::kimi::from_chat(&read, &call.model)
                    } else {
                        read
                    });
                }
                Err(ureq::Error::Status(code, resp)) => {
                    let answer: Value = resp.into_json().unwrap_or_default();
                    // Lo pensado antes ya no calza con la conversación: se envía sin eso, una vez.
                    if !retried
                        && call.provider == ANTHROPIC
                        && thinking_mismatch(code, &answer)
                        && strip_thinking(&mut body["messages"])
                    {
                        retried = true;
                        continue;
                    }
                    // Sobrecarga o límite momentáneo: dos reintentos con pausa antes de rendirse.
                    if (code == 429 || code >= 500)
                        && let Some(secs) = wait.next()
                    {
                        std::thread::sleep(std::time::Duration::from_secs(secs));
                        continue;
                    }
                    return Err(api_error(&call.provider, code, &answer, &call.model));
                }
                Err(_) => {
                    return Err(format!(
                        "no se pudo hablar con {}: revisa la conexión a internet de este computador",
                        provider(&call.provider).name
                    ));
                }
            }
        }
    }
}

/// Envía la llamada (fuera de la sesión).
pub fn send(http: &dyn AssistantHttp, call: &AssistantCall) -> Result<Value, String> {
    http.send(call)
}

fn ephemeral() -> Value {
    json!({ "type": "ephemeral" })
}

/// Marca el último bloque del último mensaje para que la conversación hasta ahí quede en caché
/// (en una tarea de muchos pasos, cada paso vuelve a enviar todo lo anterior).
fn mark_last_message(messages: &mut Value) {
    let Some(last) = messages.as_array_mut().and_then(|a| a.last_mut()) else {
        return;
    };
    match last.get_mut("content") {
        Some(Value::String(s)) if !s.trim().is_empty() => {
            let text = s.clone();
            last["content"] =
                json!([{ "type": "text", "text": text, "cache_control": ephemeral() }]);
        }
        Some(Value::Array(blocks)) => {
            if let Some(b) = blocks.last_mut()
                && b.is_object()
                && (b["type"].as_str() != Some("text")
                    || b["text"].as_str().is_some_and(|t| !t.trim().is_empty()))
            {
                b["cache_control"] = ephemeral();
            }
        }
        _ => {}
    }
}

/// El precio que le corresponde a un modelo. Primero el nombre exacto; si no, el precio cuyo
/// nombre es el comienzo más largo del modelo (el proveedor suele responder con una versión con
/// fecha); y recién al final un precio más específico que el nombre pedido.
pub fn price_for<'a>(prices: &'a [ModelPrice], model: &str) -> Option<&'a ModelPrice> {
    let named = || prices.iter().filter(|p| !p.model.is_empty());
    named()
        .find(|p| p.model == model)
        .or_else(|| {
            named()
                .filter(|p| model.starts_with(&p.model))
                .max_by_key(|p| p.model.len())
        })
        .or_else(|| {
            named()
                .filter(|p| p.model.starts_with(model))
                .min_by_key(|p| p.model.len())
        })
}

/// Costo en nanodólares de una respuesta, con el precio del modelo que respondió. Un modelo sin
/// precio cargado cuesta cero aquí (la pantalla lo avisa para que el dueño lo cargue). Si el
/// modelo tiene tramo y la entrada lo supera, toda la llamada va con el precio del tramo alto.
pub fn cost_nano(prices: &[ModelPrice], model: &str, u: &UsageGroup) -> i64 {
    let Some(p) = price_for(prices, model) else {
        return 0;
    };
    let entered = u.input_tokens + u.cache_write_tokens + u.cache_read_tokens;
    if p.tier_tokens > 0 && entered > p.tier_tokens {
        return u.input_tokens * p.input_above
            + u.output_tokens * p.output_above
            + u.cache_write_tokens * p.cache_write_above
            + u.cache_read_tokens * p.cache_read_above;
    }
    u.input_tokens * p.input
        + u.output_tokens * p.output
        + u.cache_write_tokens * p.cache_write
        + u.cache_read_tokens * p.cache_read
}

fn model_ok(m: &str) -> bool {
    let m = m.trim();
    (3..=80).contains(&m.len())
        && m.chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_' | ':' | '@'))
}

const BRIEF_SYSTEM: &str = "Eres el administrador de este negocio dentro de NÚCLEO ERP. Cada mañana le escribes al dueño el resumen del día, como lo haría un buen jefe de administración: directo, concreto y sin relleno.\n\nReglas:\n- Usa solo los datos que te entrego. No inventes cifras, nombres ni fechas. Si un dato no está, no lo menciones.\n- Escribe en español de Chile, tratando de tú. Montos en pesos con punto de miles. Fechas como «lunes 30» o «30-11».\n- Máximo 200 palabras. Texto simple, sin tablas, sin Markdown, sin asteriscos.\n- Estructura: primero «Hoy» con lo urgente (lo vencido, lo que vence hoy o en los próximos días, IVA si se acerca la fecha, y las órdenes de compra recibidas sin venta con su número y cliente). Después «Plata» (disponible, lo que te deben, lo que debes). Después «Stock y compras» solo si hay productos por agotarse, con la cantidad sugerida. Cierra con «Haría hoy:» y hasta tres acciones concretas en orden de importancia.\n- Si todo está en orden, dilo en una línea y no rellenes.";

impl CompanySession {
    fn assistant_row(&self) -> AppResult<IntegrationRow> {
        Ok(
            idb::get(self.db.conn(), PROVIDER)?.unwrap_or(IntegrationRow {
                provider: PROVIDER.into(),
                config_json: "{}".into(),
                ..Default::default()
            }),
        )
    }

    fn assistant_config(&self) -> AppResult<AssistantConfig> {
        Ok(serde_json::from_str(&self.assistant_row()?.config_json).unwrap_or_default())
    }

    fn assistant_month(&self) -> AppResult<(String, i64, i64)> {
        let conn = self.db.conn();
        let month = local_today(conn)?[..7].to_string();
        let (cost, calls): (i64, i64) = conn.query_row(
            "SELECT coalesce(sum(cost_nano), 0), count(*) FROM assistant_usage WHERE substr(day, 1, 7) = ?1",
            [&month],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        Ok((month, cost, calls))
    }

    fn assistant_view(&self, c: &AssistantConfig) -> AppResult<AssistantStatus> {
        let (month, month_cost_nano, month_calls) = self.assistant_month()?;
        let notes = self.business_notes()?;
        let key = c.key_now();
        let n = key.chars().count();
        let all = providers();
        let mut with_key: Vec<String> = Vec::new();
        for p in &all {
            let has = c.keys.get(&p.id).is_some_and(|k| !k.is_empty())
                || (p.id == ANTHROPIC && !c.key.is_empty());
            if has {
                with_key.push(p.id.clone());
            }
        }
        Ok(AssistantStatus {
            configured: !key.is_empty(),
            key_hint: if n >= 12 {
                key.chars().skip(n - 4).collect()
            } else {
                String::new()
            },
            provider: c.provider_id().to_string(),
            provider_name: provider(c.provider_id()).name,
            thinking: c.thinking,
            effort_fast: c.effort_fast.clone(),
            effort_smart: c.effort_smart.clone(),
            providers: all,
            with_key,
            model_fast: c.model_fast.clone(),
            model_smart: c.model_smart.clone(),
            api_version: c.api_version.clone(),
            budget_cents: c.budget_cents,
            usd_clp: c.usd_clp,
            prices: c.prices.clone(),
            auto_brief: c.auto_brief,
            persona: c.persona.clone(),
            tone: persona_tone(&c.persona),
            month,
            month_cost_nano,
            month_calls,
            confirm: c.confirm_level().to_string(),
            notes: notes.text,
            notes_pending: notes.pending.len(),
        })
    }

    pub fn assistant_status(&self) -> AppResult<AssistantStatus> {
        self.actor()?;
        self.assistant_view(&self.assistant_config()?)
    }

    /// Guarda la conexión del asistente. Solo la persona: la llave no pasa por el modelo.
    pub fn assistant_save(&mut self, s: &AssistantSetup) -> AppResult<AssistantStatus> {
        let user = self.require("config.editar")?.username.clone();
        let user_audit = self.audit_name(&user);
        if self.via_agent() {
            return Err(AppError::Validation(
                "la conexión del asistente (llave, modelos, tope y precios) la guarda la persona en Configuración → Asistente".into(),
            ));
        }
        let mut c = self.assistant_config()?;
        let before = c.provider_id().to_string();
        let wanted = s.provider.trim();
        let now = if wanted.is_empty() {
            before.clone()
        } else if providers().iter().any(|p| p.id == wanted) {
            wanted.to_string()
        } else {
            return Err(AppError::Validation(
                "ese proveedor del asistente no existe: elige Anthropic, DeepSeek o Kimi".into(),
            ));
        };
        let info = provider(&now);
        let key = s.key.trim();
        if !key.is_empty() {
            let shape =
                !key.chars().any(|ch| ch.is_whitespace() || ch.is_control()) && key.is_ascii();
            let ok = match now.as_str() {
                ANTHROPIC => key.starts_with("sk-ant-") && (40..=300).contains(&key.len()),
                // Una llave de Anthropic pegada por error no debe salir hacia otro proveedor.
                _ => !key.starts_with("sk-ant-") && (20..=300).contains(&key.len()),
            };
            if !shape || !ok {
                return Err(AppError::Validation(format!(
                    "la llave no parece una llave de {}: es como «{}» y se copia completa desde {} → API keys",
                    info.name, info.key_example, info.console
                )));
            }
            // La llave de las versiones anteriores pasa al lugar de las llaves por proveedor.
            if !c.key.is_empty() {
                let old = std::mem::take(&mut c.key);
                c.keys.entry(ANTHROPIC.to_string()).or_insert(old);
            }
            c.keys.insert(now.clone(), key.to_string());
        }
        c.provider = now.clone();
        if let Some(t) = s.thinking {
            c.thinking = t;
        }
        for (wanted, slot) in [
            (s.effort_fast.trim(), &mut c.effort_fast),
            (s.effort_smart.trim(), &mut c.effort_smart),
        ] {
            if wanted.is_empty() {
                continue;
            }
            if !effort_ok(wanted) {
                return Err(AppError::Validation(
                    "el esfuerzo del modelo va de «low» a «max»".into(),
                ));
            }
            *slot = wanted.to_string();
        }
        for (label, m) in [
            ("rutinario", &s.model_fast),
            ("de criterio", &s.model_smart),
        ] {
            if !model_ok(m) {
                return Err(AppError::Validation(format!(
                    "el nombre del modelo {label} no es válido (ejemplo: {})",
                    info.model_fast
                )));
            }
        }
        let version = s.api_version.trim();
        if version.len() != 10 || !version.chars().all(|ch| ch.is_ascii_digit() || ch == '-') {
            return Err(AppError::Validation(
                "la versión de la API se escribe como fecha, por ejemplo 2023-06-01".into(),
            ));
        }
        if !(0..=100_000_000).contains(&s.budget_cents) {
            return Err(AppError::Validation("el tope mensual no es válido".into()));
        }
        if !(100..=100_000).contains(&s.usd_clp) {
            return Err(AppError::Validation(
                "el valor del dólar se escribe en pesos, por ejemplo 950".into(),
            ));
        }
        let mut prices: Vec<ModelPrice> = Vec::new();
        for p in &s.prices {
            let model = p.model.trim().to_string();
            if model.is_empty() {
                continue;
            }
            let all = [p.input, p.output, p.cache_write, p.cache_read];
            if !model_ok(&model) || all.iter().any(|v| !(0..=1_000_000_000).contains(v)) {
                return Err(AppError::Validation(format!(
                    "revisa el precio del modelo «{model}»"
                )));
            }
            if prices.iter().any(|q| q.model == model) {
                return Err(AppError::Validation(format!(
                    "el modelo «{model}» está dos veces en los precios"
                )));
            }
            prices.push(ModelPrice { model, ..p.clone() });
        }
        c.model_fast = s.model_fast.trim().to_string();
        c.model_smart = s.model_smart.trim().to_string();
        c.api_version = version.to_string();
        c.budget_cents = s.budget_cents;
        c.usd_clp = s.usd_clp;
        c.prices = prices;
        c.auto_brief = s.auto_brief;
        let wanted_confirm = s.confirm.trim();
        let confirm_before = c.confirm_level().to_string();
        if !wanted_confirm.is_empty() {
            if !CONFIRM_LEVELS.contains(&wanted_confirm) {
                return Err(AppError::Validation(
                    "elige cuándo pide permiso el asistente: solo lo que no se deshace, también lo que envía, o todo".into(),
                ));
            }
            c.confirm = wanted_confirm.to_string();
        }
        let confirm_changed = c.confirm_level() != confirm_before;
        let mut row = self.assistant_row()?;
        row.config_json = serde_json::to_string(&c).unwrap_or_else(|_| "{}".into());
        if row.connected_at.is_none() && !c.key_now().is_empty() {
            row.connected_at = Some(now_utc());
        }
        idb::upsert(self.db.conn(), &row, &now_utc())?;
        let what = if now != before {
            format!(
                "Cambió el proveedor del asistente a {} y guardó su configuración",
                info.name
            )
        } else {
            "Guardó la configuración del asistente".to_string()
        };
        let what = if confirm_changed {
            format!(
                "{what}. Ahora el asistente pide permiso: {}",
                match c.confirm_level() {
                    "minimo" => "solo para lo que no se deshace",
                    "todo" => "para todo lo que sale o cambia algo",
                    _ => "para lo que no se deshace y lo que envía a terceros",
                }
            )
        } else {
            what
        };
        log(
            self.db.conn(),
            &user_audit,
            "update",
            "integracion",
            PROVIDER,
            &what,
            None,
        )?;
        self.assistant_view(&c)
    }

    /// Guarda la cara y la personalidad del asistente (solo la persona: el modelo no se cambia a
    /// sí mismo).
    pub fn assistant_save_persona(&mut self, p: &Persona) -> AppResult<AssistantStatus> {
        let user = self.require("config.editar")?.username.clone();
        let user_audit = self.audit_name(&user);
        if self.via_agent() {
            return Err(AppError::Validation(
                "la cara y la personalidad del asistente las elige la persona en Configuración → Asistente".into(),
            ));
        }
        let name = p.name.trim();
        let n = name.chars().count();
        if !(2..=24).contains(&n) || name.chars().any(|c| c.is_control() || "<>{}".contains(c)) {
            return Err(AppError::Validation(
                "el nombre del asistente lleva entre 2 y 24 caracteres".into(),
            ));
        }
        let face = [
            p.skin,
            p.brows,
            p.eyes,
            p.hair_color,
            p.hair_style,
            p.lips,
            p.nose,
            p.beard,
        ];
        let traits = [p.sincerity, p.enthusiasm, p.humor, p.directness];
        if face.iter().any(|v| *v > 4) || traits.iter().any(|v| *v > 100) {
            return Err(AppError::Validation(
                "revisa las opciones de la cara (5 por característica) y la personalidad (0 a 100)"
                    .into(),
            ));
        }
        if !AVATAR_MODELS.contains(&p.model.as_str()) || p.accent > 3 {
            return Err(AppError::Validation(
                "el modelo del avatar es Core, Sentinel o Clásico, y el color de acento es uno de los cuatro".into(),
            ));
        }
        let mut c = self.assistant_config()?;
        c.persona = Persona {
            name: name.to_string(),
            ..p.clone()
        };
        let mut row = self.assistant_row()?;
        row.config_json = serde_json::to_string(&c).unwrap_or_else(|_| "{}".into());
        idb::upsert(self.db.conn(), &row, &now_utc())?;
        log(
            self.db.conn(),
            &user_audit,
            "update",
            "integracion",
            PROVIDER,
            "Cambió la cara o la personalidad del asistente",
            None,
        )?;
        self.assistant_view(&c)
    }

    pub fn assistant_disconnect(&mut self) -> AppResult<AssistantStatus> {
        let user = self.require("config.editar")?.username.clone();
        let user_audit = self.audit_name(&user);
        if self.via_agent() {
            return Err(AppError::Validation(
                "quitar la llave del asistente lo hace la persona".into(),
            ));
        }
        let mut c = self.assistant_config()?;
        // Se quita la llave del proveedor en uso; la de otro proveedor queda guardada.
        let id = c.provider_id().to_string();
        c.keys.remove(&id);
        if id == ANTHROPIC {
            c.key.clear();
        }
        let mut row = self.assistant_row()?;
        row.config_json = serde_json::to_string(&c).unwrap_or_else(|_| "{}".into());
        row.connected_at = None;
        idb::upsert(self.db.conn(), &row, &now_utc())?;
        log(
            self.db.conn(),
            &user_audit,
            "delete",
            "integracion",
            PROVIDER,
            &format!("Quitó la llave de {} del asistente", provider(&id).name),
            None,
        )?;
        self.assistant_view(&c)
    }

    /// Prepara una llamada: revisa llave y tope, elige el modelo según el papel y arma el cuerpo
    /// con los puntos de caché (herramientas, instrucciones y conversación).
    pub fn assistant_plan(&self, req: &AssistantRequest) -> AppResult<AssistantCall> {
        let user = self.actor()?.username.clone();
        let c = self.assistant_config()?;
        let id = c.provider_id().to_string();
        let key = c.key_now().to_string();
        if key.is_empty() {
            return Err(AppError::Validation(format!(
                "el asistente no está conectado: la persona pega la llave de {} en Configuración → Asistente",
                provider(&id).name
            )));
        }
        // Los puntos de caché son de Anthropic; DeepSeek guarda en caché por su cuenta.
        let mark = id == ANTHROPIC;
        let model = match req.role.as_str() {
            "criterio" => c.model_smart.clone(),
            _ => c.model_fast.clone(),
        };
        let mut messages = req.messages.clone();
        let count = messages.as_array().map(Vec::len).unwrap_or(0);
        if count == 0 || count > MAX_MESSAGES {
            return Err(AppError::Validation(
                "la conversación está vacía o es demasiado larga: empieza una nueva".into(),
            ));
        }
        if mark {
            mark_last_message(&mut messages);
        }
        let caps = (id == ANTHROPIC).then(|| claude_caps(&model));
        let thinks = (provider(&id).can_think && c.thinking) || always_thinks(&id);
        let effort = {
            let e = if req.role == "criterio" {
                &c.effort_smart
            } else {
                &c.effort_fast
            };
            match caps {
                _ if !effort_ok(e) => "low",
                Some(x) if !x.effort_top && matches!(e.as_str(), "xhigh" | "max") => "high",
                _ => e.as_str(),
            }
        };
        let room = match caps {
            Some(x) if x.thinks => think_room(effort),
            _ if thinks => THINK_ROOM,
            _ => 0,
        };
        let visible = req.max_tokens.clamp(256, MAX_OUTPUT);
        let mut body = json!({
            "model": model,
            "max_tokens": visible + room,
            "messages": messages,
        });
        if caps.is_some_and(|x| x.effort) {
            body["output_config"] = json!({ "effort": effort });
        }
        if provider(&id).can_think {
            if thinks {
                // Lo rutinario piensa poco; lo que pide criterio, más.
                let effort = if req.role == "criterio" {
                    "high"
                } else {
                    "low"
                };
                body["thinking"] = json!({ "type": "enabled" });
                body["output_config"] = json!({ "effort": effort });
            } else {
                body["thinking"] = json!({ "type": "disabled" });
            }
        } else if always_thinks(&id) {
            let effort = if req.role == "criterio" {
                "high"
            } else {
                "low"
            };
            body["output_config"] = json!({ "effort": effort });
        }
        if !req.system.trim().is_empty() {
            let mut block = json!({ "type": "text", "text": req.system });
            if mark {
                block["cache_control"] = ephemeral();
            }
            body["system"] = json!([block]);
        }
        let search = (id == ANTHROPIC && req.web_search > 0).then(|| {
            // La búsqueda la hace el proveedor; con el país salen antes las empresas de Chile.
            json!({
                "type": "web_search_20250305", "name": "web_search", "max_uses": req.web_search.min(12),
                "user_location": { "type": "approximate", "country": "CL", "timezone": "America/Santiago" },
            })
        });
        let own = req.tools.as_array().cloned().unwrap_or_default();
        if !own.is_empty() || search.is_some() {
            let mut tools: Vec<Value> = search.into_iter().chain(own).collect();
            if mark
                && let Some(last) = tools.last_mut()
                && last.is_object()
            {
                last["cache_control"] = ephemeral();
            }
            body["tools"] = Value::Array(tools);
        }
        let short = |s: &str, n: usize| s.trim().chars().take(n).collect::<String>();
        let run_id = {
            let r = short(&req.run_id, 40);
            if r.is_empty() { now_utc() } else { r }
        };
        // Con los agentes en pausa, las misiones no gastan: la conversación con la persona sigue.
        let agent = short(&req.agent, 40);
        if (!agent.is_empty() || req.mission_id.is_some()) && self.agents_paused()? {
            return Err(AppError::Validation(
                "los agentes están en pausa en este negocio: una persona los reanuda en Agentes → «Reanudar»".into(),
            ));
        }
        // Reserva el costo máximo de esta llamada: lo gastado más lo reservado no pasa el tope
        // aunque haya varias tareas a la vez (`budget.rs`).
        let owner = BudgetOwner {
            agent: agent.clone(),
            mission_id: req.mission_id,
        };
        // Se reserva lo que suele ocupar: con el tope entero, una sola llamada parecería gastar el mes.
        let mut likely = body.clone();
        likely["max_tokens"] = json!(visible + room / 3);
        let hold_id = self.budget_reserve(
            estimate_nano(&c.all_prices(), &model, &likely),
            c.budget_cents,
            &owner,
            &run_id,
        )?;
        Ok(AssistantCall {
            key,
            provider: id.clone(),
            url: provider_url(&id).to_string(),
            version: c.api_version,
            model,
            task: {
                let t = short(&req.task, 80);
                if t.is_empty() {
                    "conversación".into()
                } else {
                    t
                }
            },
            run_id,
            user,
            body,
            hold_id,
            agent,
            mission_id: req.mission_id,
        })
    }

    /// La llamada no salió o falló: suelta su reserva de presupuesto (no costó nada).
    pub fn assistant_release(&self, call: &AssistantCall) -> AppResult<()> {
        self.budget_release(call.hold_id)
    }

    /// Anota el gasto de la respuesta y la devuelve a la interfaz.
    pub fn assistant_record(
        &mut self,
        call: &AssistantCall,
        resp: &Value,
    ) -> AppResult<AssistantReply> {
        let c = self.assistant_config()?;
        let n = |k: &str| resp["usage"][k].as_i64().unwrap_or(0).max(0);
        let u = UsageGroup {
            input_tokens: n("input_tokens"),
            output_tokens: n("output_tokens"),
            cache_write_tokens: n("cache_creation_input_tokens"),
            cache_read_tokens: n("cache_read_input_tokens"),
            ..Default::default()
        };
        let model = resp["model"].as_str().unwrap_or(&call.model).to_string();
        let prices = c.all_prices();
        // Si el proveedor responde con otro nombre (una versión con fecha), vale el precio del
        // modelo que se pidió.
        let priced = |m: &str| {
            prices
                .iter()
                .any(|p| !p.model.is_empty() && (m.starts_with(&p.model) || p.model.starts_with(m)))
        };
        let cost = if priced(&model) {
            cost_nano(&prices, &model, &u)
        } else {
            cost_nano(&prices, &call.model, &u)
        };
        let searches = resp["usage"]["server_tool_use"]["web_search_requests"]
            .as_i64()
            .unwrap_or(0)
            .max(0);
        let cost = cost + searches * WEB_SEARCH_NANO;
        let conn = self.db.conn();
        conn.execute(
            "INSERT INTO assistant_usage (at, day, run_id, task, model, input_tokens, output_tokens,
                cache_write_tokens, cache_read_tokens, cost_nano, username, agent, mission_id)
             VALUES (strftime('%Y-%m-%d %H:%M:%S', 'now', 'localtime'), date('now', 'localtime'),
                ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                call.run_id,
                call.task,
                model,
                u.input_tokens,
                u.output_tokens,
                u.cache_write_tokens,
                u.cache_read_tokens,
                cost,
                call.user,
                if call.agent.is_empty() {
                    None
                } else {
                    Some(call.agent.as_str())
                },
                call.mission_id
            ],
        )?;
        // La reserva se cambia por lo que costó de verdad.
        self.budget_settle(call.hold_id, cost)?;
        let (_, month_cost_nano, _) = self.assistant_month()?;
        Ok(AssistantReply {
            content: resp["content"].clone(),
            stop_reason: resp["stop_reason"].as_str().unwrap_or("").to_string(),
            model,
            input_tokens: u.input_tokens,
            output_tokens: u.output_tokens,
            cache_write_tokens: u.cache_write_tokens,
            cache_read_tokens: u.cache_read_tokens,
            cost_nano: cost,
            month_cost_nano,
            usd_clp: c.usd_clp,
        })
    }

    /// Gasto del asistente en un mes («AAAA-MM»; vacío = el mes en curso).
    pub fn assistant_usage(&self, month: &str) -> AppResult<AssistantUsage> {
        self.require("config.ver")?;
        let conn = self.db.conn();
        let month = if month.len() == 7 && month.as_bytes()[4] == b'-' {
            month.to_string()
        } else {
            local_today(conn)?[..7].to_string()
        };
        let c = self.assistant_config()?;
        let group = |expr: &str, order: &str| -> AppResult<Vec<UsageGroup>> {
            let mut st = conn.prepare(&format!(
                "SELECT {expr}, count(*), sum(input_tokens), sum(output_tokens), sum(cache_write_tokens),
                        sum(cache_read_tokens), sum(cost_nano)
                 FROM assistant_usage WHERE substr(day, 1, 7) = ?1 GROUP BY 1 ORDER BY {order}"
            ))?;
            let rows = st
                .query_map([&month], |r| {
                    Ok(UsageGroup {
                        key: r.get(0)?,
                        calls: r.get(1)?,
                        input_tokens: r.get(2)?,
                        output_tokens: r.get(3)?,
                        cache_write_tokens: r.get(4)?,
                        cache_read_tokens: r.get(5)?,
                        cost_nano: r.get(6)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        };
        let total = group("'total'", "1")?
            .into_iter()
            .next()
            .unwrap_or_default();
        let mut st = conn.prepare(
            "SELECT run_id, max(task), min(at), count(*), group_concat(DISTINCT model), sum(cost_nano)
             FROM assistant_usage WHERE substr(day, 1, 7) = ?1
             GROUP BY run_id ORDER BY min(at) DESC LIMIT 80",
        )?;
        let runs = st
            .query_map([&month], |r| {
                Ok(UsageRun {
                    run_id: r.get(0)?,
                    task: r.get(1)?,
                    at: r.get(2)?,
                    calls: r.get(3)?,
                    models: r.get::<_, Option<String>>(4)?.unwrap_or_default(),
                    cost_nano: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(AssistantUsage {
            usd_clp: c.usd_clp,
            budget_cents: c.budget_cents,
            total: UsageGroup {
                key: month.clone(),
                ..total
            },
            by_day: group("day", "1 DESC")?,
            by_model: group("model", "7 DESC")?,
            by_task: group("task", "7 DESC")?,
            runs,
            month,
        })
    }

    /* ───────────────────────── Datos del día y resumen ───────────────────────── */

    /// Lo que NÚCLEO sabe hoy del negocio, ya calculado: ventas, plata, lo que vence, alertas,
    /// IVA y stock con compra sugerida. Es lo que el asistente lee para administrar; no gasta
    /// tokens calcularlo. Cada bloque aparece solo si quien opera tiene permiso para verlo.
    pub fn assistant_facts(&self) -> AppResult<String> {
        self.actor()?;
        let conn = self.db.conn();
        let today = local_today(conn)?;
        let t = date_ord(&today).unwrap_or(0);
        let mut out: Vec<String> = vec![format!("FECHA DE HOY: {today}"), String::new()];

        if self.can("ventas.ver")
            && self.can("dinero.ver")
            && let Ok(p) = self.digest_preview()
        {
            out.push(p.body);
            out.push(String::new());
        }

        if self.can("dinero.ver") {
            let o = self.money_overview()?;
            let horizon = date_str(t + 14);
            let line = |d: &nucleo_db::finance::DueRow| {
                let late = t - date_ord(&d.due_date).unwrap_or(t);
                format!(
                    "- {} · {} · {} · {}{}",
                    d.due_date,
                    d.party,
                    d.document,
                    money(d.pending_minor),
                    match late {
                        n if n > 0 => format!(" · VENCIDO hace {n} días"),
                        0 => " · vence HOY".into(),
                        n => format!(" · faltan {} días", -n),
                    }
                )
            };
            for (title, rows) in [
                (
                    "PAGOS QUE VENCEN (atrasados y próximos 14 días)",
                    &o.payables,
                ),
                (
                    "COBROS QUE VENCEN (atrasados y próximos 14 días)",
                    &o.receivables,
                ),
            ] {
                let near: Vec<_> = rows.iter().filter(|d| d.due_date <= horizon).collect();
                out.push(format!("{title}: {}", near.len()));
                out.extend(near.iter().take(15).map(|d| line(d)));
                if near.len() > 15 {
                    out.push(format!("- … y {} más", near.len() - 15));
                }
                out.push(String::new());
            }
        }

        // Pedidos que esperan: OC recibidas por correo sin venta y ventas detenidas (sin IA: lo
        // anota el especialista de pedidos al leer la bandeja y la revisión del día).
        if self.can("ventas.ver")
            && let Ok(r) = self.orders_report()
            && !r.is_empty()
        {
            out.push("PEDIDOS QUE ESPERAN".into());
            let lines = r.lines();
            out.extend(lines.iter().take(12).cloned());
            if lines.len() > 12 {
                out.push(format!(
                    "- … y {} más (Agentes → Centro de control)",
                    lines.len() - 12
                ));
            }
            out.push(String::new());
        }

        if self.can("contabilidad.ver") {
            let this = today[..7].to_string();
            let mut lines: Vec<String> = Vec::new();
            for period in [shift(&this, -1), this] {
                let Ok(v) = self.f29(&period) else { continue };
                let code = |c: u32| v.result.codes.get(&c).copied().unwrap_or(0);
                let due = v.due_date.clone().unwrap_or_default();
                let left = date_ord(&due).map(|d| d - t);
                lines.push(format!(
                    "- F29 de {period}: {}{}{}{}",
                    v.status,
                    match (&v.declared, code(91), code(77)) {
                        (Some(d), _, _) => format!(" · declarado, pagó {}", money(d.declared_91)),
                        (None, p, _) if p > 0 => format!(" · a pagar estimado {}", money(p)),
                        (None, _, r) if r > 0 => format!(" · queda remanente de {}", money(r)),
                        _ => String::new(),
                    },
                    if due.is_empty() {
                        String::new()
                    } else {
                        format!(" · vence el {due}")
                    },
                    match left {
                        Some(n) if v.declared.is_none() && n >= 0 => format!(" (faltan {n} días)"),
                        Some(n) if v.declared.is_none() => format!(" (VENCIDO hace {} días)", -n),
                        _ => String::new(),
                    }
                ));
            }
            if !lines.is_empty() {
                out.push("IVA Y F29".into());
                out.extend(lines);
                out.push(String::new());
            }
        }

        if let Ok(alerts) = self.alerts()
            && !alerts.is_empty()
        {
            out.push(format!("ALERTAS DE NÚCLEO: {}", alerts.len()));
            for a in &alerts {
                out.push(format!("- [{}] {} — {}", a.severity, a.title, a.detail));
                out.extend(
                    a.lines
                        .iter()
                        .map(|l| format!("    · {}: {}", l.label, l.value)),
                );
            }
            out.push(String::new());
        }

        if self.can("reportes.ver")
            && self.can("ventas.ver")
            && let Ok(pi) = self.product_insights(STOCK_WINDOW_DAYS)
        {
            // Días de venta que cubre el stock, según lo vendido en la ventana.
            let mut low: Vec<(i64, String)> = pi
                .rows
                .iter()
                .filter(|p| !p.is_service && p.qty_milli > 0)
                .filter_map(|p| {
                    let cover = p.on_hand_milli.max(0) * STOCK_WINDOW_DAYS / p.qty_milli;
                    if cover >= COVER_ALERT_DAYS {
                        return None;
                    }
                    let need = p.qty_milli * COVER_TARGET_DAYS / STOCK_WINDOW_DAYS - p.on_hand_milli.max(0);
                    let units = |m: i64| (m as f64 / 1000.0).ceil() as i64;
                    Some((
                        cover,
                        format!(
                            "- {} {} · quedan {} · se venden cerca de {} al mes · alcanza para {} días · comprar al menos {} para cubrir {} días",
                            p.sku,
                            p.name,
                            if p.on_hand_milli <= 0 { "0 (SIN STOCK)".to_string() } else { units(p.on_hand_milli).to_string() },
                            units(p.qty_milli * 30 / STOCK_WINDOW_DAYS),
                            cover,
                            units(need).max(1),
                            COVER_TARGET_DAYS
                        ),
                    ))
                })
                .collect();
            low.sort();
            if !low.is_empty() {
                out.push(format!(
                    "STOCK POR AGOTARSE (menos de {COVER_ALERT_DAYS} días de venta, según los últimos {STOCK_WINDOW_DAYS} días): {}",
                    low.len()
                ));
                out.extend(low.into_iter().take(15).map(|(_, l)| l));
                out.push(String::new());
            }
        }
        Ok(out.join("\n").trim_end().to_string())
    }

    pub fn assistant_brief_today(&self) -> AppResult<Option<AssistantBrief>> {
        self.actor()?;
        let conn = self.db.conn();
        let today = local_today(conn)?;
        Ok(conn
            .query_row(
                "SELECT day, text, model, cost_nano, created_at FROM assistant_briefs WHERE day = ?1",
                [&today],
                |r| {
                    Ok(AssistantBrief {
                        day: r.get(0)?,
                        text: r.get(1)?,
                        model: r.get(2)?,
                        cost_nano: r.get(3)?,
                        created_at: r.get(4)?,
                    })
                },
            )
            .optional()?)
    }

    /// Prepara la llamada del resumen del día: los datos los calcula NÚCLEO y el modelo de
    /// criterio solo los redacta.
    pub fn assistant_brief_plan(&self) -> AppResult<AssistantCall> {
        let b = self.business()?;
        let facts = self.assistant_facts()?;
        let today = local_today(self.db.conn())?;
        self.assistant_plan(&AssistantRequest {
            task: "Resumen del día".into(),
            run_id: format!("resumen-{today}-{}", now_utc()),
            role: "criterio".into(),
            system: format!(
                "{BRIEF_SYSTEM}\n\nTu personalidad: {}",
                persona_tone(&self.assistant_config()?.persona)
            ),
            messages: json!([{ "role": "user", "content": format!("Negocio: {}\n\nDatos de hoy calculados por NÚCLEO:\n\n{facts}\n\nEscribe el resumen del día.", b.name) }]),
            tools: Value::Null,
            max_tokens: 900,
            ..Default::default()
        })
    }

    pub fn assistant_brief_finish(
        &mut self,
        call: &AssistantCall,
        resp: &Value,
    ) -> AppResult<AssistantBrief> {
        let reply = self.assistant_record(call, resp)?;
        let text: String = reply
            .content
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|b| b["text"].as_str())
                    .collect::<Vec<_>>()
                    .join("\n")
            })
            .unwrap_or_default()
            .trim()
            .to_string();
        if text.is_empty() {
            return Err(AppError::Validation(
                "el asistente no devolvió el resumen: inténtalo de nuevo".into(),
            ));
        }
        let conn = self.db.conn();
        let today = local_today(conn)?;
        conn.execute(
            "INSERT INTO assistant_briefs (day, text, model, cost_nano, created_at)
             VALUES (?1, ?2, ?3, ?4, strftime('%Y-%m-%d %H:%M', 'now', 'localtime'))
             ON CONFLICT (day) DO UPDATE SET text = excluded.text, model = excluded.model,
                cost_nano = assistant_briefs.cost_nano + excluded.cost_nano, created_at = excluded.created_at",
            params![today, text, reply.model, reply.cost_nano],
        )?;
        self.assistant_brief_today()?
            .ok_or_else(|| AppError::Validation("no se pudo guardar el resumen".into()))
    }
}
