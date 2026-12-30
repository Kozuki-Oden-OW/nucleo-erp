//! IA de NÚCLEO: el cliente del servidor de IA propio (D-IA-01, contrato en `docs/ia/contrato_api.md`).
//!
//! NÚCLEO es quien llama. El servidor no puede llamar a NÚCLEO, no guarda nada de ningún negocio y
//! no decide: devuelve una **propuesta** y aquí se valida contra el contrato antes de que alguien la
//! vea. Lo que NÚCLEO garantiza por programa, diga lo que diga el modelo:
//!
//! - **apagada de fábrica**: sin IA todo sigue funcionando; un servidor caído, sin cupo o que
//!   responde mal es un «sin IA» y nunca detiene una tarea;
//! - **nunca precios**: los campos de precio, total, descuento o impuesto no existen en lo que se lee;
//!   en un borrador, toda cifra de dinero y todo enlace que no venga de los hechos que entregó NÚCLEO
//!   deja el borrador bloqueado hasta que la persona lo corrija;
//! - **nunca productos ni contrapartes inventados**: un código que no está en la ficha enviada o un
//!   candidato que no estaba en la lista se descartan;
//! - **lo mínimo sale del computador**: cada pedido lleva solo el texto a procesar y la ficha
//!   compacta, con tope de tamaño; números de tarjeta y claves se tapan antes de enviar;
//! - el modo **simulado** responde dentro del programa, sin red, para probar todo sin servidor.
//!
//! La llave del negocio la escribe la persona y queda en la base cifrada; no vuelve a la interfaz.

use crate::company::CompanySession;
use crate::ia_sim;
use crate::sales_ops::log;
use crate::{AppError, AppResult};
use nucleo_db::integrations::{self as idb, IntegrationRow};
use nucleo_db::now_utc;
use nucleo_domain::Rut;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::io::Read;
use std::time::{Duration, Instant};

pub const PROVIDER: &str = "ia";
/// Versión del contrato que habla este NÚCLEO.
pub const CONTRACT: u32 = 1;
/// Niveles que puede informar el servidor (0 = lo resolvió sin modelo … 6 = el más caro).
pub const MAX_LEVEL: u64 = 6;
pub const PROCESSES: u64 = 19;

pub const CATEGORIES: &[&str] = &[
    "cotizacion",
    "pedido",
    "pago",
    "estado_pedido",
    "consulta_producto",
    "factura",
    "soporte",
    "reclamo",
    "proveedor",
    "spam",
    "otro",
    "documento",
    "cierre",
];
pub const CHANNELS: &[&str] = &["correo", "whatsapp", "web", "otro"];
pub const EXTRACT_KINDS: &[&str] = &[
    "cotizacion",
    "pedido",
    "correccion",
    "datos_cliente",
    "despacho",
];
pub const CHANGE_FIELDS: &[&str] = &[
    "cantidad",
    "producto",
    "cliente",
    "direccion",
    "documento",
    "otro",
];
const URGENCIES: &[&str] = &["alta", "normal", "baja"];

const MAX_TEXT: usize = 8_000;
const MAX_TURNS: usize = 6;
const MAX_TURN_TEXT: usize = 1_500;
const MAX_FACTS: usize = 30;
const MAX_FACT_TEXT: usize = 500;
const MAX_APPROVED: usize = 5;
const MAX_CANDIDATES: usize = 20;
const MAX_SOURCES: usize = 20;
const MAX_SOURCES_TEXT: usize = 40_000;
const MAX_CONTEXT: usize = 12_000;
const MAX_BODY: usize = 96_000;
const MAX_REPLY: u64 = 1_000_000;
const MAX_LINES: usize = 100;
const MAX_DRAFT: usize = 4_000;

/* ─────────────────────────────── Configuración ─────────────────────────────── */

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum IaMode {
    /// Sin IA: nada sale del computador y nada cambia en el programa.
    #[default]
    Apagado,
    /// Responde NÚCLEO mismo con reglas fijas, sin red (para probar).
    Simulado,
    /// Llama al servidor de IA de NÚCLEO.
    Local,
}

/// Resultado de la última prueba de conexión.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct IaCheck {
    pub ok: bool,
    pub mode: IaMode,
    pub message: String,
    pub version: String,
    pub models: Vec<String>,
    pub ms: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct IaConfig {
    mode: IaMode,
    url: String,
    key: String,
    /// Quién aceptó que el texto de los mensajes viaje al servidor, cuándo y para qué dirección.
    consent_at: Option<String>,
    consent_by: Option<String>,
    consent_url: String,
    checked_at: Option<String>,
    check: Option<IaCheck>,
}

/// Lo que ve la interfaz: nunca la llave, solo sus últimos cuatro caracteres.
#[derive(Debug, Clone, Serialize)]
pub struct IaStatus {
    pub mode: IaMode,
    pub url: String,
    pub has_key: bool,
    pub key_hint: String,
    pub consent_at: Option<String>,
    pub consent_by: Option<String>,
    /// Falta aceptar el aviso para la dirección guardada (se pide otra vez si cambia el servidor).
    pub needs_consent: bool,
    pub checked_at: Option<String>,
    pub check: Option<IaCheck>,
    pub contract: u32,
}

/// Lo que guarda la persona. La llave vacía conserva la guardada.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct IaSetup {
    pub mode: IaMode,
    pub url: String,
    pub key: String,
    pub consent: bool,
}

fn bad(msg: impl Into<String>) -> AppError {
    AppError::Validation(msg.into())
}

/// `http://` solo dentro de este computador o de Tailscale (que ya cifra); lo demás, `https://`.
fn plain_http_ok(host: &str) -> bool {
    let h = host.trim_matches(|c| c == '[' || c == ']');
    if h == "localhost" || h == "::1" || h.ends_with(".localhost") || h.ends_with(".ts.net") {
        return true;
    }
    let parts: Vec<u8> = h.split('.').filter_map(|p| p.parse().ok()).collect();
    if parts.len() != 4 || h.split('.').count() != 4 {
        return false;
    }
    parts[0] == 127 || (parts[0] == 100 && (64..=127).contains(&parts[1]))
}

/// Dirección del servidor, sin barra final. No admite usuario, consulta ni fragmento.
pub fn server_url(input: &str) -> AppResult<String> {
    let url = input.trim().trim_end_matches('/');
    let (secure, rest) = if let Some(r) = url.strip_prefix("https://") {
        (true, r)
    } else if let Some(r) = url.strip_prefix("http://") {
        (false, r)
    } else {
        return Err(bad(
            "la dirección del servidor de IA empieza con https:// (por ejemplo https://ia.nucleoerp.cl)",
        ));
    };
    let authority = rest.split('/').next().unwrap_or("");
    let host = if let Some(end) = authority.find(']') {
        &authority[..=end]
    } else {
        authority.split(':').next().unwrap_or("")
    };
    let port = authority[host.len()..].strip_prefix(':');
    let host_ok = !host.is_empty()
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".-[]:".contains(c));
    let port_ok = port.is_none_or(|p| p.parse::<u16>().is_ok_and(|n| n > 0));
    if !host_ok
        || !port_ok
        || url.len() > 200
        || url
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || "@?#\\\"'<>".contains(c))
    {
        return Err(bad(
            "la dirección del servidor de IA no es válida: va solo el sitio, por ejemplo https://ia.nucleoerp.cl",
        ));
    }
    if !secure && !plain_http_ok(&host.to_ascii_lowercase()) {
        return Err(bad(
            "la dirección del servidor de IA debe empezar con https://; http:// solo se acepta en este mismo computador o dentro de Tailscale",
        ));
    }
    Ok(url.to_string())
}

fn key_ok(key: &str) -> bool {
    key.starts_with("nia_")
        && (24..=200).contains(&key.len())
        && key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/* ─────────────────────────────── Pedidos ─────────────────────────────── */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IaEndpoint {
    Salud,
    Clasificar,
    Extraer,
    Borrador,
    SugerirConciliacion,
    FichaEmpresa,
}

impl IaEndpoint {
    /// Nombre corto, el mismo del camino: «clasificar», «sugerir_conciliacion»…
    pub fn kind(self) -> &'static str {
        self.path().trim_start_matches("/ia/")
    }

    pub fn from_kind(kind: &str) -> Option<Self> {
        [
            Self::Salud,
            Self::Clasificar,
            Self::Extraer,
            Self::Borrador,
            Self::SugerirConciliacion,
            Self::FichaEmpresa,
        ]
        .into_iter()
        .find(|e| e.kind() == kind)
    }

    pub fn path(self) -> &'static str {
        match self {
            Self::Salud => "/ia/salud",
            Self::Clasificar => "/ia/clasificar",
            Self::Extraer => "/ia/extraer",
            Self::Borrador => "/ia/borrador",
            Self::SugerirConciliacion => "/ia/sugerir_conciliacion",
            Self::FichaEmpresa => "/ia/ficha_empresa",
        }
    }
}

/// Un mensaje de un cliente (o de quien sea) para saber de qué trata.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Clasificar {
    pub canal: String,
    pub asunto: String,
    pub texto: String,
    /// ¿NÚCLEO ya conoce a quien escribe como cliente? (lo sabe por su base, no lo decide la IA)
    pub es_cliente: Option<bool>,
    pub contexto: Value,
}

/// Texto libre → datos con forma (líneas de un pedido, datos de un cliente, un despacho, un cambio).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Extraer {
    pub tipo: String,
    pub texto: String,
    pub contexto: Value,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Turno {
    /// "cliente" o "negocio".
    pub de: String,
    pub texto: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Pregunta {
    pub pregunta: String,
    pub respuesta: String,
}

/// Una respuesta por escribir. `hechos` es lo único que la IA puede afirmar: precios, stock, plazos
/// y estados los calcula NÚCLEO y van ahí como frases.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Borrador {
    pub canal: String,
    pub mensaje: String,
    pub hilo: Vec<Turno>,
    pub intencion: String,
    pub hechos: Vec<String>,
    pub aprobadas: Vec<Pregunta>,
    pub tono: String,
    pub contexto: Value,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Movimiento {
    pub fecha: String,
    /// Pesos, siempre positivo; `tipo` dice si entró o salió.
    pub monto: i64,
    pub glosa: String,
    /// "abono" o "cargo".
    pub tipo: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Candidato {
    pub id: String,
    /// "venta", "compra", "gasto" u "otro".
    pub tipo: String,
    pub nombre: String,
    pub monto: i64,
    pub fecha: String,
    pub referencia: String,
}

/// Un movimiento del banco sin regla y los candidatos que NÚCLEO ya encontró: la IA solo elige.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Conciliacion {
    pub movimiento: Movimiento,
    pub candidatos: Vec<Candidato>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Fuente {
    /// "web", "correo", "whatsapp", "documento" o "nota".
    pub tipo: String,
    pub titulo: String,
    pub texto: String,
}

/// Material del negocio → su ficha (que se guarda en NÚCLEO, no en el servidor).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct FichaEmpresa {
    pub fuentes: Vec<Fuente>,
    pub ficha_actual: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "que", rename_all = "snake_case")]
pub enum IaAsk {
    Salud,
    Clasificar(Clasificar),
    Extraer(Extraer),
    Borrador(Borrador),
    SugerirConciliacion(Conciliacion),
    FichaEmpresa(FichaEmpresa),
}

impl IaAsk {
    pub fn endpoint(&self) -> IaEndpoint {
        match self {
            Self::Salud => IaEndpoint::Salud,
            Self::Clasificar(_) => IaEndpoint::Clasificar,
            Self::Extraer(_) => IaEndpoint::Extraer,
            Self::Borrador(_) => IaEndpoint::Borrador,
            Self::SugerirConciliacion(_) => IaEndpoint::SugerirConciliacion,
            Self::FichaEmpresa(_) => IaEndpoint::FichaEmpresa,
        }
    }
}

/// Un pedido listo para salir (se arma con la sesión; la red va fuera de ella).
#[derive(Debug, Clone)]
pub struct IaCall {
    pub mode: IaMode,
    pub endpoint: IaEndpoint,
    pub url: String,
    pub key: String,
    /// Identificador del pedido: el servidor lo devuelve tal cual. No dice nada del negocio.
    pub pedido: String,
    pub body: Value,
    pub timeout_s: u64,
    /// Cuántos datos sensibles se taparon antes de enviar.
    pub redacted: usize,
}

/* ─────────────────────────────── Respuestas ─────────────────────────────── */

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct IaMeta {
    /// Nivel que informa el servidor: 0 si no usó modelo.
    pub nivel: u8,
    pub tokens_entrada: i64,
    pub tokens_salida: i64,
    /// Lo que el servidor dice que tardó y lo que midió NÚCLEO (incluye la red).
    pub latencia_ms: i64,
    pub total_ms: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Salud {
    pub estado: String,
    pub contratos: Vec<u32>,
    pub version: String,
    pub modelos: Vec<String>,
    pub cola_vivo: i64,
    pub cola_lote: i64,
    /// "valida", "invalida" o "ausente".
    pub llave: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Clasificado {
    pub categoria: String,
    pub confianza: f64,
    pub urgencia: String,
    /// Proceso de NÚCLEO que corresponde (1 a 19), si la IA lo propone.
    pub proceso: Option<u8>,
    pub motivo: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Linea {
    pub descripcion: String,
    pub cantidad: f64,
    /// Solo si está en los productos que NÚCLEO envió en la ficha.
    pub sku: Option<String>,
    pub unidad: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct ClienteDatos {
    pub nombre: String,
    pub rut: String,
    pub giro: String,
    pub direccion: String,
    pub comuna: String,
    pub correo: String,
    pub telefono: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Despacho {
    pub destinatario: String,
    pub telefono: String,
    pub direccion: String,
    pub comuna: String,
    pub region: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Cambio {
    pub campo: String,
    pub linea: Option<u32>,
    pub de: String,
    pub a: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Extraido {
    pub lineas: Vec<Linea>,
    pub cliente: ClienteDatos,
    pub despacho: Despacho,
    pub cambios: Vec<Cambio>,
    pub notas: String,
    pub faltantes: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct BorradorListo {
    pub texto: String,
    pub asunto: String,
    pub falta: Vec<String>,
    pub confianza: f64,
    /// Cifras de dinero o porcentajes y enlaces que no están en lo que entregó NÚCLEO.
    pub cifras_sin_respaldo: Vec<String>,
    pub enlaces_sin_respaldo: Vec<String>,
    /// Con algo sin respaldo el borrador no se puede enviar tal cual: la persona lo corrige.
    pub bloqueado: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Sugerencia {
    pub candidato: Option<String>,
    pub confianza: f64,
    pub motivo: String,
    /// El monto del candidato es igual al del movimiento.
    pub exacto: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Ficha {
    pub rubro: String,
    pub descripcion: String,
    pub productos_clave: Vec<String>,
    pub clientes_tipo: Vec<String>,
    pub tono: String,
    pub horario: String,
    pub despacho: String,
    pub pagos: String,
    pub politicas: Vec<String>,
    pub preguntas_frecuentes: Vec<Pregunta>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct FichaLista {
    pub ficha: Ficha,
    pub pendientes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "que", rename_all = "snake_case")]
pub enum IaResult {
    Salud(Salud),
    Clasificar(Clasificado),
    Extraer(Extraido),
    Borrador(BorradorListo),
    SugerirConciliacion(Sugerencia),
    FichaEmpresa(FichaLista),
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct IaReply {
    pub meta: IaMeta,
    pub result: IaResult,
    /// Lo que NÚCLEO descartó o corrigió de la respuesta (para el registro y para afinar la IA).
    pub avisos: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum IaFailKind {
    /// El servidor no reconoce la llave del negocio.
    Llave,
    /// El negocio agotó su cupo.
    Cupo,
    /// El servidor está atendiendo a otros: se puede reintentar más tarde.
    Ocupado,
    /// No hubo conexión o no respondió a tiempo.
    Red,
    /// Respondió algo que no cumple el contrato.
    Contrato,
    /// El servidor rechazó el pedido por su forma.
    Pedido,
    Servidor,
}

/// Una falla de la IA nunca es un error del programa: la tarea sigue sin IA.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct IaFail {
    pub kind: IaFailKind,
    pub message: String,
}

impl std::fmt::Display for IaFail {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

fn fail(kind: IaFailKind, message: impl Into<String>) -> IaFail {
    IaFail {
        kind,
        message: message.into(),
    }
}

fn off_contract(what: impl std::fmt::Display) -> IaFail {
    fail(
        IaFailKind::Contrato,
        format!("la IA respondió algo fuera del contrato ({what}); NÚCLEO lo descartó"),
    )
}

/* ─────────────────────────────── Privacidad ─────────────────────────────── */

fn luhn(digits: &[u8]) -> bool {
    let mut sum = 0u32;
    for (i, d) in digits.iter().rev().enumerate() {
        let mut n = u32::from(*d);
        if i % 2 == 1 {
            n *= 2;
            if n > 9 {
                n -= 9;
            }
        }
        sum += n;
    }
    sum.is_multiple_of(10)
}

const SECRET_WORDS: &[&str] = &[
    "clave",
    "contraseña",
    "contrasena",
    "password",
    "pin",
    "cvv",
    "cvc",
];

/// Tapa lo que ninguna tarea necesita y nunca debe salir del computador: números de tarjeta y
/// claves escritas en el texto. Devuelve el texto y cuántas cosas tapó.
pub fn redact(text: &str) -> (String, usize) {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut hidden = 0;
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let at_start = i == 0 || !chars[i - 1].is_alphanumeric();
        // Número de tarjeta: 13 a 19 dígitos (con espacios o guiones) que cumplen la suma de control.
        if c.is_ascii_digit() && at_start {
            let mut j = i;
            let mut digits: Vec<u8> = Vec::new();
            while j < chars.len()
                && (chars[j].is_ascii_digit()
                    || ((chars[j] == ' ' || chars[j] == '-')
                        && chars.get(j + 1).is_some_and(char::is_ascii_digit)))
            {
                if let Some(d) = chars[j].to_digit(10) {
                    digits.push(d as u8);
                }
                j += 1;
            }
            let ends = chars.get(j).is_none_or(|n| !n.is_alphanumeric());
            if ends && (13..=19).contains(&digits.len()) && luhn(&digits) {
                out.push_str("[tarjeta]");
                hidden += 1;
                i = j;
                continue;
            }
        }
        // «clave: abc123», «contraseña = …», «pin es 1234».
        if c.is_alphabetic() && at_start {
            let mut j = i;
            while j < chars.len() && chars[j].is_alphabetic() {
                j += 1;
            }
            let word: String = chars[i..j].iter().collect::<String>().to_lowercase();
            if SECRET_WORDS.contains(&word.as_str()) {
                let mut k = j;
                while chars.get(k) == Some(&' ') {
                    k += 1;
                }
                let rest: String = chars[k..chars.len().min(k + 4)].iter().collect();
                let skip = if rest.starts_with(':') || rest.starts_with('=') {
                    1
                } else if rest.to_lowercase().starts_with("es ") {
                    3
                } else {
                    0
                };
                if skip > 0 {
                    k += skip;
                    while matches!(chars.get(k), Some(' ' | ':')) {
                        k += 1;
                    }
                    let mut e = k;
                    while e < chars.len() && !chars[e].is_whitespace() && e - k < 64 {
                        e += 1;
                    }
                    if e > k {
                        out.extend(&chars[i..k]);
                        out.push_str("[oculto]");
                        hidden += 1;
                        i = e;
                        continue;
                    }
                }
            }
            out.extend(&chars[i..j]);
            i = j;
            continue;
        }
        out.push(c);
        i += 1;
    }
    (out, hidden)
}

/// Recorta a `max` caracteres y avisa si recortó.
fn clip(text: &str, max: usize) -> (String, bool) {
    let t = text.trim();
    if t.chars().count() <= max {
        (t.to_string(), false)
    } else {
        (t.chars().take(max).collect(), true)
    }
}

/// Tapa secretos dentro de un valor JSON completo (las fichas también pasan por aquí).
fn redact_value(v: &Value, hidden: &mut usize) -> Value {
    match v {
        Value::String(s) => {
            let (t, n) = redact(s);
            *hidden += n;
            Value::String(t)
        }
        Value::Array(a) => Value::Array(a.iter().map(|x| redact_value(x, hidden)).collect()),
        Value::Object(o) => Value::Object(
            o.iter()
                .map(|(k, x)| (k.clone(), redact_value(x, hidden)))
                .collect(),
        ),
        other => other.clone(),
    }
}

fn context(v: &Value, hidden: &mut usize) -> AppResult<Value> {
    match v {
        Value::Null => Ok(json!({})),
        Value::Object(_) => {
            let c = redact_value(v, hidden);
            if c.to_string().chars().count() > MAX_CONTEXT {
                return Err(bad(
                    "la ficha que acompaña al pedido de IA es demasiado grande: las fichas van resumidas",
                ));
            }
            Ok(c)
        }
        _ => Err(bad("la ficha que acompaña al pedido de IA no es válida")),
    }
}

fn one_of(value: &str, options: &[&str], what: &str) -> AppResult<String> {
    let v = value.trim().to_lowercase();
    if options.contains(&v.as_str()) {
        Ok(v)
    } else {
        Err(bad(format!(
            "{what} «{value}» no existe: puede ser {}",
            options.join(", ")
        )))
    }
}

/// Arma el cuerpo del pedido: valida, recorta, tapa secretos y aplica los topes de tamaño.
pub fn body(ask: &IaAsk, pedido: &str) -> AppResult<(Value, usize)> {
    fn text(s: &str, max: usize, hidden: &mut usize) -> (String, bool) {
        let (t, n) = redact(s);
        *hidden += n;
        clip(&t, max)
    }
    let mut hidden = 0usize;
    let mut b = match ask {
        IaAsk::Salud => json!({}),
        IaAsk::Clasificar(a) => {
            let canal = one_of(&a.canal, CHANNELS, "el canal")?;
            let (texto, cut) = text(&a.texto, MAX_TEXT, &mut hidden);
            let (asunto, _) = text(&a.asunto, 300, &mut hidden);
            if texto.is_empty() && asunto.is_empty() {
                return Err(bad("no hay texto que clasificar"));
            }
            json!({
                "canal": canal, "asunto": asunto, "texto": texto, "truncado": cut,
                "es_cliente": a.es_cliente, "categorias": CATEGORIES,
                "contexto": context(&a.contexto, &mut hidden)?,
            })
        }
        IaAsk::Extraer(a) => {
            let tipo = one_of(&a.tipo, EXTRACT_KINDS, "el tipo de extracción")?;
            let (texto, cut) = text(&a.texto, MAX_TEXT, &mut hidden);
            if texto.is_empty() {
                return Err(bad("no hay texto del que extraer datos"));
            }
            json!({
                "tipo": tipo, "texto": texto, "truncado": cut,
                "contexto": context(&a.contexto, &mut hidden)?,
            })
        }
        IaAsk::Borrador(a) => {
            let canal = one_of(&a.canal, &["correo", "whatsapp"], "el canal")?;
            let (mensaje, cut) = text(&a.mensaje, MAX_TEXT, &mut hidden);
            if mensaje.is_empty() && a.intencion.trim().is_empty() {
                return Err(bad(
                    "para un borrador hace falta el mensaje del cliente o lo que se quiere decir",
                ));
            }
            let from = a.hilo.len().saturating_sub(MAX_TURNS);
            let mut hilo = Vec::new();
            for t in &a.hilo[from..] {
                let de = one_of(&t.de, &["cliente", "negocio"], "quien habla en el hilo")?;
                let (texto, _) = text(&t.texto, MAX_TURN_TEXT, &mut hidden);
                if !texto.is_empty() {
                    hilo.push(json!({ "de": de, "texto": texto }));
                }
            }
            if a.hechos.len() > MAX_FACTS {
                return Err(bad(format!(
                    "un borrador lleva a lo más {MAX_FACTS} hechos"
                )));
            }
            let hechos: Vec<String> = a
                .hechos
                .iter()
                .map(|h| text(h, MAX_FACT_TEXT, &mut hidden).0)
                .filter(|h| !h.is_empty())
                .collect();
            let aprobadas: Vec<Value> = a
                .aprobadas
                .iter()
                .take(MAX_APPROVED)
                .map(|q| {
                    json!({
                        "pregunta": text(&q.pregunta, 500, &mut hidden).0,
                        "respuesta": text(&q.respuesta, MAX_TURN_TEXT, &mut hidden).0,
                    })
                })
                .collect();
            json!({
                "canal": canal, "mensaje": mensaje, "truncado": cut, "hilo": hilo,
                "intencion": text(&a.intencion, 500, &mut hidden).0,
                "hechos": hechos, "aprobadas": aprobadas,
                "tono": text(&a.tono, 500, &mut hidden).0,
                "contexto": context(&a.contexto, &mut hidden)?,
            })
        }
        IaAsk::SugerirConciliacion(a) => {
            let m = &a.movimiento;
            let tipo = one_of(&m.tipo, &["abono", "cargo"], "el tipo de movimiento")?;
            if m.monto <= 0 {
                return Err(bad(
                    "el monto del movimiento va en pesos y es mayor que cero",
                ));
            }
            if a.candidatos.is_empty() || a.candidatos.len() > MAX_CANDIDATES {
                return Err(bad(format!(
                    "una sugerencia de conciliación lleva entre 1 y {MAX_CANDIDATES} candidatos"
                )));
            }
            let mut seen = BTreeSet::new();
            let mut candidatos = Vec::new();
            for c in &a.candidatos {
                let id = c.id.trim();
                if id.is_empty() || id.len() > 80 || !seen.insert(id.to_string()) {
                    return Err(bad(
                        "cada candidato lleva un identificador propio, sin repetir",
                    ));
                }
                candidatos.push(json!({
                    "id": id, "tipo": clip(&c.tipo, 20).0,
                    "nombre": text(&c.nombre, 120, &mut hidden).0, "monto": c.monto,
                    "fecha": clip(&c.fecha, 10).0,
                    "referencia": text(&c.referencia, 120, &mut hidden).0,
                }));
            }
            json!({
                "movimiento": {
                    "fecha": clip(&m.fecha, 10).0, "monto": m.monto,
                    "glosa": text(&m.glosa, 300, &mut hidden).0, "tipo": tipo,
                },
                "candidatos": candidatos,
            })
        }
        IaAsk::FichaEmpresa(a) => {
            if a.fuentes.is_empty() || a.fuentes.len() > MAX_SOURCES {
                return Err(bad(format!(
                    "la ficha del negocio se arma con entre 1 y {MAX_SOURCES} fuentes"
                )));
            }
            let mut total = 0usize;
            let mut fuentes = Vec::new();
            for f in &a.fuentes {
                let tipo = one_of(
                    &f.tipo,
                    &["web", "correo", "whatsapp", "documento", "nota"],
                    "el tipo de fuente",
                )?;
                let left = MAX_SOURCES_TEXT.saturating_sub(total);
                let (texto, _) = text(&f.texto, MAX_TEXT.min(left), &mut hidden);
                if texto.is_empty() {
                    continue;
                }
                total += texto.chars().count();
                fuentes.push(json!({
                    "tipo": tipo, "titulo": text(&f.titulo, 200, &mut hidden).0, "texto": texto,
                }));
            }
            if fuentes.is_empty() {
                return Err(bad("las fuentes de la ficha del negocio están vacías"));
            }
            json!({
                "fuentes": fuentes,
                "ficha_actual": context(&a.ficha_actual, &mut hidden)?,
            })
        }
    };
    if let Some(o) = b.as_object_mut() {
        o.insert("contrato".into(), json!(CONTRACT));
        o.insert("pedido".into(), json!(pedido));
    }
    if b.to_string().len() > MAX_BODY {
        return Err(bad(
            "el pedido de IA es demasiado grande: se envía solo lo necesario para la tarea",
        ));
    }
    Ok((b, hidden))
}

/// Un pedido listo para salir, con su identificador propio.
pub fn call(mode: IaMode, url: &str, key: &str, ask: &IaAsk) -> AppResult<IaCall> {
    let pedido = uuid::Uuid::now_v7().to_string();
    let (body, redacted) = body(ask, &pedido)?;
    let endpoint = ask.endpoint();
    Ok(IaCall {
        mode,
        endpoint,
        url: url.to_string(),
        key: key.to_string(),
        pedido,
        body,
        timeout_s: timeout(endpoint),
        redacted,
    })
}

fn timeout(endpoint: IaEndpoint) -> u64 {
    match endpoint {
        IaEndpoint::Salud => 8,
        IaEndpoint::FichaEmpresa => 300,
        IaEndpoint::Borrador => 60,
        _ => 30,
    }
}

/* ─────────────────────────────── Transporte ─────────────────────────────── */

/// Transporte hacia el servidor (detrás de un trait para probar sin red).
pub trait IaHttp {
    /// Devuelve el código HTTP y el cuerpo JSON, o la falla de red.
    fn send(&self, call: &IaCall) -> Result<(u16, Value), IaFail>;
}

pub struct UreqIa {
    agent: ureq::Agent,
}

impl Default for UreqIa {
    fn default() -> Self {
        Self {
            // Sin redirecciones: la llave del negocio no se entrega a otro sitio.
            agent: ureq::AgentBuilder::new()
                .redirects(0)
                .user_agent(concat!("NucleoERP/", env!("CARGO_PKG_VERSION")))
                .build(),
        }
    }
}

fn read_json(resp: ureq::Response) -> Option<Value> {
    let mut raw = Vec::new();
    resp.into_reader()
        .take(MAX_REPLY + 1)
        .read_to_end(&mut raw)
        .ok()?;
    if raw.len() as u64 > MAX_REPLY {
        return None;
    }
    serde_json::from_slice(&raw).ok()
}

impl IaHttp for UreqIa {
    fn send(&self, call: &IaCall) -> Result<(u16, Value), IaFail> {
        let url = format!("{}{}", call.url, call.endpoint.path());
        let get = call.endpoint == IaEndpoint::Salud;
        let mut req = self
            .agent
            .request(if get { "GET" } else { "POST" }, &url)
            .timeout(Duration::from_secs(call.timeout_s))
            .set("x-nucleo-contrato", &CONTRACT.to_string())
            .set("x-nucleo-pedido", &call.pedido);
        if !call.key.is_empty() {
            req = req.set("authorization", &format!("Bearer {}", call.key));
        }
        let sent = if get {
            req.call()
        } else {
            req.send_json(call.body.clone())
        };
        match sent {
            Ok(resp) => {
                let status = resp.status();
                read_json(resp).map(|v| (status, v)).ok_or_else(|| {
                    fail(
                        IaFailKind::Contrato,
                        "el servidor de IA respondió algo que NÚCLEO no pudo leer",
                    )
                })
            }
            Err(ureq::Error::Status(code, resp)) => Ok((code, read_json(resp).unwrap_or_default())),
            Err(_) => Err(fail(
                IaFailKind::Red,
                "no se pudo hablar con el servidor de IA (sin conexión o no respondió a tiempo); NÚCLEO sigue sin IA",
            )),
        }
    }
}

/// Traduce una respuesta con error a algo que el dueño pueda resolver.
pub fn http_fail(status: u16, body: &Value) -> IaFail {
    let code = body["error"]["codigo"].as_str().unwrap_or("");
    let msg: String = body["error"]["mensaje"]
        .as_str()
        .unwrap_or("")
        .trim()
        .chars()
        .take(200)
        .collect();
    match (status, code) {
        (_, "contrato_no_soportado") | (426, _) => fail(
            IaFailKind::Contrato,
            "el servidor de IA no habla esta versión del contrato: actualiza NÚCLEO",
        ),
        (401 | 403, _) => fail(
            IaFailKind::Llave,
            "el servidor de IA no reconoce la llave de este negocio: revísala en Configuración → Asistente → IA de NÚCLEO",
        ),
        (402, _) | (_, "sin_cupo") => fail(
            IaFailKind::Cupo,
            "este negocio agotó su cupo de IA por ahora; NÚCLEO sigue funcionando sin IA",
        ),
        (429 | 503, _) => fail(
            IaFailKind::Ocupado,
            "el servidor de IA está ocupado; NÚCLEO sigue sin IA y vuelve a intentar más tarde",
        ),
        (400 | 413 | 422, _) => fail(
            IaFailKind::Pedido,
            if msg.is_empty() {
                "el servidor de IA rechazó el pedido".to_string()
            } else {
                format!("el servidor de IA rechazó el pedido: {msg}")
            },
        ),
        (300..=399, _) => fail(
            IaFailKind::Servidor,
            "el servidor de IA respondió con una redirección: revisa la dirección en Configuración → Asistente → IA de NÚCLEO",
        ),
        _ => fail(
            IaFailKind::Servidor,
            format!("el servidor de IA respondió con el error {status}"),
        ),
    }
}

/// Envía el pedido y valida la respuesta. En modo simulado responde NÚCLEO mismo, sin red.
pub fn run(http: &dyn IaHttp, call: &IaCall) -> Result<IaReply, IaFail> {
    let started = Instant::now();
    let (status, value) = match call.mode {
        IaMode::Apagado => {
            return Err(fail(IaFailKind::Servidor, "la IA de NÚCLEO está apagada"));
        }
        IaMode::Simulado => ia_sim::answer(call.endpoint.path(), &call.body),
        IaMode::Local => http.send(call)?,
    };
    if status != 200 {
        return Err(http_fail(status, &value));
    }
    let mut reply = check(call, &value)?;
    reply.meta.total_ms = i64::try_from(started.elapsed().as_millis()).unwrap_or(i64::MAX);
    Ok(reply)
}

/* ─────────────────────────────── Validación ─────────────────────────────── */

fn s(v: &Value, key: &str, max: usize) -> String {
    v[key].as_str().map(|t| clip(t, max).0).unwrap_or_default()
}

fn strings(v: &Value, key: &str, max_items: usize, max: usize) -> Vec<String> {
    v[key]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .map(|t| clip(t, max).0)
                .filter(|t| !t.is_empty())
                .take(max_items)
                .collect()
        })
        .unwrap_or_default()
}

fn confidence(v: &Value) -> Result<f64, IaFail> {
    match v["confianza"].as_f64() {
        Some(c) if (0.0..=1.0).contains(&c) => Ok(c),
        _ => Err(off_contract("«confianza» va entre 0 y 1")),
    }
}

const PRICE_KEYS: &[&str] = &[
    "precio",
    "precios",
    "price",
    "total",
    "neto",
    "iva",
    "descuento",
    "impuesto",
    "valor",
    "monto",
    "costo",
];

/// ¿La respuesta trae campos de precio? (no se leen; se avisa para corregir el servidor)
fn has_price_keys(v: &Value) -> bool {
    match v {
        Value::Object(o) => o.iter().any(|(k, x)| {
            let k = k.to_lowercase();
            PRICE_KEYS
                .iter()
                .any(|p| k == *p || k.starts_with(&format!("{p}_")))
                || has_price_keys(x)
        }),
        Value::Array(a) => a.iter().any(has_price_keys),
        _ => false,
    }
}

/// Números de un texto, normalizados: «$ 12.990» → 12990, «25,98» → 25.98, «10%» → 10.
/// `money` indica si el número está escrito como dinero o porcentaje.
fn numbers(text: &str) -> Vec<(String, bool, String)> {
    let chars: Vec<char> = text.chars().collect();
    // Minúsculas letra por letra, para que las posiciones coincidan con `chars`.
    let low: Vec<char> = chars
        .iter()
        .map(|c| c.to_lowercase().next().unwrap_or(*c))
        .collect();
    let word_after = |from: usize| -> String {
        let mut k = from;
        while low.get(k) == Some(&' ') {
            k += 1;
        }
        low[k.min(low.len())..]
            .iter()
            .take_while(|c| c.is_alphabetic() || **c == '/' || **c == '+')
            .collect()
    };
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        if !chars[i].is_ascii_digit() {
            i += 1;
            continue;
        }
        let mut j = i;
        while j < chars.len()
            && (chars[j].is_ascii_digit()
                || ((chars[j] == '.' || chars[j] == ',')
                    && chars.get(j + 1).is_some_and(char::is_ascii_digit)))
        {
            j += 1;
        }
        let raw: String = chars[i..j].iter().collect();
        let (int, dec) = match raw.rsplit_once(',') {
            Some((a, b)) => (a.replace('.', ""), b.to_string()),
            None => {
                let groups: Vec<&str> = raw.split('.').collect();
                let thousands = groups.len() > 1
                    && groups[0].len() <= 3
                    && groups[1..].iter().all(|g| g.len() == 3);
                if thousands || groups.len() == 1 {
                    (raw.replace('.', ""), String::new())
                } else {
                    (groups[0].to_string(), groups[1..].concat())
                }
            }
        };
        let int = int.trim_start_matches('0');
        let dec = dec.trim_end_matches('0');
        let mut norm = if int.is_empty() {
            "0".to_string()
        } else {
            int.to_string()
        };
        if !dec.is_empty() {
            norm = format!("{norm}.{dec}");
        }
        let before: String = low[i.saturating_sub(6)..i]
            .iter()
            .filter(|c| !c.is_whitespace())
            .collect();
        let next = word_after(j);
        let mut money = before.ends_with('$')
            || ["usd", "clp", "uf", "us$"]
                .iter()
                .any(|p| before.ends_with(p))
            || chars[j..].iter().find(|c| **c != ' ') == Some(&'%')
            || [
                "pesos", "peso", "usd", "clp", "uf", "dolares", "dólares", "lucas", "luca", "+iva",
                "+", "neto", "c/u",
            ]
            .contains(&next.as_str());
        if next == "mil" || next == "millones" || next == "millon" || next == "millón" {
            let factor = if next == "mil" { 1_000.0 } else { 1_000_000.0 };
            if let Ok(n) = norm.parse::<f64>() {
                norm = format!("{}", (n * factor).round());
                money = true;
            }
        }
        out.push((norm, money, raw));
        i = j;
    }
    out
}

fn links(text: &str) -> Vec<String> {
    text.split(|c: char| c.is_whitespace() || "()[]<>«»\"'".contains(c))
        .map(|w| w.trim_matches(|c: char| ".,;:!?".contains(c)))
        .filter(|w| {
            let l = w.to_lowercase();
            l.starts_with("http://") || l.starts_with("https://") || l.starts_with("www.")
        })
        .map(str::to_string)
        .collect()
}

fn host_of(link: &str) -> String {
    let l = link.to_lowercase();
    let rest = l
        .strip_prefix("https://")
        .or_else(|| l.strip_prefix("http://"))
        .unwrap_or(&l);
    rest.trim_start_matches("www.")
        .split(['/', '?', '#', ':'])
        .next()
        .unwrap_or("")
        .to_string()
}

/// Todo lo que NÚCLEO puso en el pedido de un borrador: de ahí puede salir una cifra o un enlace.
fn backing(body: &Value) -> String {
    let mut all = String::new();
    for key in [
        "mensaje",
        "intencion",
        "hilo",
        "hechos",
        "aprobadas",
        "contexto",
    ] {
        match &body[key] {
            Value::String(t) => all.push_str(t),
            Value::Null => {}
            other => all.push_str(&other.to_string()),
        }
        all.push('\n');
    }
    all
}

fn check_meta(call: &IaCall, v: &Value) -> Result<IaMeta, IaFail> {
    if v["contrato"].as_u64() != Some(u64::from(CONTRACT)) {
        return Err(off_contract("falta «contrato» o no es 1"));
    }
    if v["pedido"].as_str() != Some(call.pedido.as_str()) {
        return Err(off_contract("la respuesta no corresponde a este pedido"));
    }
    let nivel = v["nivel"]
        .as_u64()
        .filter(|n| *n <= MAX_LEVEL)
        .ok_or_else(|| off_contract("«nivel» va de 0 a 6"))?;
    let count = |x: &Value, what: &str| {
        x.as_i64()
            .filter(|n| *n >= 0)
            .ok_or_else(|| off_contract(format!("«{what}» es un número desde 0")))
    };
    Ok(IaMeta {
        nivel: nivel as u8,
        tokens_entrada: count(&v["tokens"]["entrada"], "tokens.entrada")?,
        tokens_salida: count(&v["tokens"]["salida"], "tokens.salida")?,
        latencia_ms: count(&v["latencia_ms"], "latencia_ms")?,
        total_ms: 0,
    })
}

fn check_health(r: &Value) -> Result<Salud, IaFail> {
    let estado = s(r, "estado", 20);
    if estado != "ok" && estado != "degradado" {
        return Err(off_contract("«estado» es ok o degradado"));
    }
    let contratos: Vec<u32> = r["contratos"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|n| n.as_u64().and_then(|n| u32::try_from(n).ok()))
                .collect()
        })
        .unwrap_or_default();
    if !contratos.contains(&CONTRACT) {
        return Err(fail(
            IaFailKind::Contrato,
            "el servidor de IA no habla esta versión del contrato: actualiza NÚCLEO",
        ));
    }
    let llave = s(r, "llave", 20);
    if !["valida", "invalida", "ausente"].contains(&llave.as_str()) {
        return Err(off_contract("«llave» es valida, invalida o ausente"));
    }
    Ok(Salud {
        estado,
        contratos,
        version: s(r, "version", 60),
        modelos: strings(r, "modelos", 20, 80),
        cola_vivo: r["cola"]["vivo"].as_i64().unwrap_or(0).max(0),
        cola_lote: r["cola"]["lote"].as_i64().unwrap_or(0).max(0),
        llave,
    })
}

fn check_classified(r: &Value) -> Result<Clasificado, IaFail> {
    let categoria = s(r, "categoria", 40);
    if !CATEGORIES.contains(&categoria.as_str()) {
        return Err(off_contract("«categoria» no es una de las del contrato"));
    }
    let urgencia = match s(r, "urgencia", 20) {
        u if u.is_empty() => "normal".to_string(),
        u if URGENCIES.contains(&u.as_str()) => u,
        _ => return Err(off_contract("«urgencia» es alta, normal o baja")),
    };
    let proceso = match &r["proceso"] {
        Value::Null => None,
        p => Some(
            p.as_u64()
                .filter(|n| (1..=PROCESSES).contains(n))
                .ok_or_else(|| off_contract("«proceso» va de 1 a 19 o es nulo"))? as u8,
        ),
    };
    Ok(Clasificado {
        categoria,
        confianza: confidence(r)?,
        urgencia,
        proceso,
        motivo: s(r, "motivo", 300),
    })
}

fn check_extracted(call: &IaCall, r: &Value, avisos: &mut Vec<String>) -> Result<Extraido, IaFail> {
    // Códigos que NÚCLEO envió en la ficha: la IA no puede inventar otro.
    let known: BTreeSet<String> = call.body["contexto"]["productos"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|p| p["sku"].as_str())
                .map(|k| k.trim().to_lowercase())
                .collect()
        })
        .unwrap_or_default();
    let mut lineas = Vec::new();
    match &r["lineas"] {
        Value::Null => {}
        Value::Array(a) => {
            if a.len() > MAX_LINES {
                return Err(off_contract("demasiadas líneas"));
            }
            for l in a {
                let descripcion = s(l, "descripcion", 200);
                let cantidad = l["cantidad"].as_f64().unwrap_or(0.0);
                if descripcion.is_empty() || !(cantidad > 0.0 && cantidad <= 1_000_000.0) {
                    avisos.push(
                        "se descartó una línea sin descripción o con cantidad no válida".into(),
                    );
                    continue;
                }
                let mut sku = Some(s(l, "sku", 60)).filter(|k| !k.is_empty());
                if let Some(k) = &sku
                    && !known.contains(&k.to_lowercase())
                {
                    avisos.push(format!(
                        "se quitó el código «{k}»: no está entre los productos enviados"
                    ));
                    sku = None;
                }
                lineas.push(Linea {
                    descripcion,
                    cantidad,
                    sku,
                    unidad: s(l, "unidad", 20),
                });
            }
        }
        _ => return Err(off_contract("«lineas» es una lista")),
    }
    let c = &r["cliente"];
    let mut cliente = ClienteDatos {
        nombre: s(c, "nombre", 120),
        rut: s(c, "rut", 20),
        giro: s(c, "giro", 120),
        direccion: s(c, "direccion", 200),
        comuna: s(c, "comuna", 60),
        correo: s(c, "correo", 120),
        telefono: s(c, "telefono", 30),
    };
    if !cliente.rut.is_empty() {
        match Rut::parse(&cliente.rut) {
            Ok(rut) => cliente.rut = rut.to_string(),
            Err(_) => {
                avisos.push(format!(
                    "se quitó el RUT «{}»: el dígito verificador no corresponde",
                    cliente.rut
                ));
                cliente.rut.clear();
            }
        }
    }
    if !cliente.correo.is_empty() {
        let ok = cliente.correo.split_once('@').is_some_and(|(a, b)| {
            !a.is_empty() && b.contains('.') && !cliente.correo.contains(char::is_whitespace)
        });
        if !ok {
            avisos.push(format!(
                "se quitó el correo «{}»: no es válido",
                cliente.correo
            ));
            cliente.correo.clear();
        }
    }
    let d = &r["despacho"];
    let mut cambios = Vec::new();
    for ch in r["cambios"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
        let campo = s(ch, "campo", 20);
        let a = s(ch, "a", 300);
        if !CHANGE_FIELDS.contains(&campo.as_str()) || a.is_empty() {
            avisos.push("se descartó un cambio que no cumple el contrato".into());
            continue;
        }
        cambios.push(Cambio {
            campo,
            linea: ch["linea"].as_u64().and_then(|n| u32::try_from(n).ok()),
            de: s(ch, "de", 300),
            a,
        });
    }
    Ok(Extraido {
        lineas,
        cliente,
        despacho: Despacho {
            destinatario: s(d, "destinatario", 120),
            telefono: s(d, "telefono", 30),
            direccion: s(d, "direccion", 200),
            comuna: s(d, "comuna", 60),
            region: s(d, "region", 60),
        },
        cambios,
        notas: s(r, "notas", 1_000),
        faltantes: strings(r, "faltantes", 20, 120),
    })
}

fn check_draft(call: &IaCall, r: &Value) -> Result<BorradorListo, IaFail> {
    let texto = r["texto"].as_str().unwrap_or("").trim().to_string();
    if texto.is_empty() || texto.chars().count() > MAX_DRAFT {
        return Err(off_contract(
            "«texto» va con contenido y hasta 4.000 caracteres",
        ));
    }
    let asunto = s(r, "asunto", 200);
    let source = backing(&call.body);
    let allowed: BTreeSet<String> = numbers(&source).into_iter().map(|n| n.0).collect();
    let mut cifras: Vec<String> = Vec::new();
    for (norm, money, raw) in numbers(&format!("{asunto}\n{texto}")) {
        if money && !allowed.contains(&norm) && !cifras.contains(&raw) {
            cifras.push(raw);
        }
    }
    let hosts: BTreeSet<String> = links(&source).iter().map(|l| host_of(l)).collect();
    let mut enlaces: Vec<String> = Vec::new();
    for l in links(&texto) {
        if !hosts.contains(&host_of(&l)) && !enlaces.contains(&l) {
            enlaces.push(l);
        }
    }
    Ok(BorradorListo {
        bloqueado: !cifras.is_empty() || !enlaces.is_empty(),
        texto,
        asunto,
        falta: strings(r, "falta", 20, 200),
        confianza: confidence(r)?,
        cifras_sin_respaldo: cifras,
        enlaces_sin_respaldo: enlaces,
    })
}

fn check_suggested(
    call: &IaCall,
    r: &Value,
    avisos: &mut Vec<String>,
) -> Result<Sugerencia, IaFail> {
    let confianza = confidence(r)?;
    let sent = call.body["candidatos"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let (candidato, exacto) = match &r["candidato"] {
        Value::Null => (None, false),
        Value::String(id) => {
            let found = sent
                .iter()
                .find(|c| c["id"].as_str() == Some(id.as_str()))
                .ok_or_else(|| off_contract("«candidato» no estaba entre los enviados"))?;
            let exacto = found["monto"].as_i64() == call.body["movimiento"]["monto"].as_i64();
            if !exacto {
                avisos.push("el monto del candidato sugerido no es igual al del movimiento".into());
            }
            (Some(id.clone()), exacto)
        }
        _ => return Err(off_contract("«candidato» es un identificador o nulo")),
    };
    Ok(Sugerencia {
        candidato,
        confianza,
        motivo: s(r, "motivo", 300),
        exacto,
    })
}

fn check_profile(r: &Value) -> Result<FichaLista, IaFail> {
    let f = &r["ficha"];
    if !f.is_object() {
        return Err(off_contract("falta «ficha»"));
    }
    let preguntas = f["preguntas_frecuentes"]
        .as_array()
        .map(|a| {
            a.iter()
                .map(|q| Pregunta {
                    pregunta: s(q, "pregunta", 300),
                    respuesta: s(q, "respuesta", 800),
                })
                .filter(|q| !q.pregunta.is_empty() && !q.respuesta.is_empty())
                .take(30)
                .collect()
        })
        .unwrap_or_default();
    Ok(FichaLista {
        ficha: Ficha {
            rubro: s(f, "rubro", 120),
            descripcion: s(f, "descripcion", 800),
            productos_clave: strings(f, "productos_clave", 30, 120),
            clientes_tipo: strings(f, "clientes_tipo", 20, 120),
            tono: s(f, "tono", 300),
            horario: s(f, "horario", 300),
            despacho: s(f, "despacho", 500),
            pagos: s(f, "pagos", 500),
            politicas: strings(f, "politicas", 20, 300),
            preguntas_frecuentes: preguntas,
        },
        pendientes: strings(r, "pendientes", 20, 200),
    })
}

/// Valida una respuesta contra el contrato y contra lo que se pidió. Lo que no cumple se rechaza
/// entero; lo que la IA no puede decidir (precios, códigos, RUT) se descarta y queda en `avisos`.
pub fn check(call: &IaCall, v: &Value) -> Result<IaReply, IaFail> {
    let meta = check_meta(call, v)?;
    let r = &v["resultado"];
    if !r.is_object() {
        return Err(off_contract("falta «resultado»"));
    }
    let mut avisos = Vec::new();
    if call.endpoint != IaEndpoint::SugerirConciliacion && has_price_keys(r) {
        avisos.push("la IA envió campos de precio o total; NÚCLEO no los lee".to_string());
    }
    let result = match call.endpoint {
        IaEndpoint::Salud => IaResult::Salud(check_health(r)?),
        IaEndpoint::Clasificar => IaResult::Clasificar(check_classified(r)?),
        IaEndpoint::Extraer => IaResult::Extraer(check_extracted(call, r, &mut avisos)?),
        IaEndpoint::Borrador => IaResult::Borrador(check_draft(call, r)?),
        IaEndpoint::SugerirConciliacion => {
            IaResult::SugerirConciliacion(check_suggested(call, r, &mut avisos)?)
        }
        IaEndpoint::FichaEmpresa => IaResult::FichaEmpresa(check_profile(r)?),
    };
    Ok(IaReply {
        meta,
        result,
        avisos,
    })
}

/// Vuelve a pasar por la misma revisión un resultado que la persona editó en la bandeja: `body` es
/// el pedido original y `edited` el resultado corregido.
pub fn recheck(endpoint: IaEndpoint, body: &Value, edited: &Value) -> Result<IaReply, IaFail> {
    let pedido = body["pedido"].as_str().unwrap_or("").to_string();
    let call = IaCall {
        mode: IaMode::Simulado,
        endpoint,
        url: String::new(),
        key: String::new(),
        pedido: pedido.clone(),
        body: body.clone(),
        timeout_s: 0,
        redacted: 0,
    };
    let envelope = json!({
        "contrato": CONTRACT, "pedido": pedido, "nivel": 0,
        "tokens": { "entrada": 0, "salida": 0 }, "latencia_ms": 0, "resultado": edited,
    });
    check(&call, &envelope)
}

/* ─────────────────────────────── Prueba de conexión ─────────────────────────────── */

/// Mensaje inventado para la prueba: en una prueba no sale ningún dato real del negocio.
pub const PROBE_TEXT: &str =
    "Hola, necesito cotizar 10 registradores de temperatura para una bodega. ¿Tienen stock?";

/// Recorre los pedidos de prueba (salud y una clasificación) y resume el resultado.
pub fn probe(http: &dyn IaHttp, calls: &[IaCall]) -> IaCheck {
    let mut check = IaCheck {
        ok: true,
        mode: calls.first().map(|c| c.mode).unwrap_or_default(),
        ..Default::default()
    };
    for call in calls {
        match run(http, call) {
            Ok(reply) => {
                check.ms += reply.meta.total_ms;
                match reply.result {
                    IaResult::Salud(h) => {
                        if call.mode == IaMode::Local && h.llave != "valida" {
                            check.ok = false;
                            check.message = "el servidor de IA responde, pero no reconoce la llave de este negocio".into();
                            return check;
                        }
                        check.version = h.version;
                        check.models = h.modelos;
                        if h.estado == "degradado" {
                            check.message =
                                "el servidor de IA responde, pero avisa que está degradado".into();
                        }
                    }
                    IaResult::Clasificar(c) if check.message.is_empty() => {
                        check.message = format!(
                            "Responde bien: clasificó el mensaje de prueba como «{}» (nivel {}).",
                            c.categoria, reply.meta.nivel
                        );
                    }
                    _ => {}
                }
            }
            Err(e) => {
                check.ok = false;
                check.message = e.message;
                return check;
            }
        }
    }
    check
}

/* ─────────────────────────────── Sesión ─────────────────────────────── */

impl CompanySession {
    fn ia_row(&self) -> AppResult<IntegrationRow> {
        Ok(
            idb::get(self.db.conn(), PROVIDER)?.unwrap_or(IntegrationRow {
                provider: PROVIDER.into(),
                config_json: "{}".into(),
                ..Default::default()
            }),
        )
    }

    pub(crate) fn ia_mode(&self) -> AppResult<IaMode> {
        Ok(self.ia_config()?.mode)
    }

    fn ia_config(&self) -> AppResult<IaConfig> {
        Ok(serde_json::from_str(&self.ia_row()?.config_json).unwrap_or_default())
    }

    fn ia_store(&self, c: &IaConfig) -> AppResult<()> {
        let mut row = self.ia_row()?;
        row.config_json = serde_json::to_string(c).unwrap_or_else(|_| "{}".into());
        row.connected_at = match (&row.connected_at, c.key.is_empty()) {
            (_, true) => None,
            (Some(at), false) => Some(at.clone()),
            (None, false) => Some(now_utc()),
        };
        idb::upsert(self.db.conn(), &row, &now_utc())?;
        Ok(())
    }

    fn ia_view(c: &IaConfig) -> IaStatus {
        let n = c.key.chars().count();
        IaStatus {
            mode: c.mode,
            url: c.url.clone(),
            has_key: !c.key.is_empty(),
            key_hint: if n >= 12 {
                c.key.chars().skip(n - 4).collect()
            } else {
                String::new()
            },
            consent_at: c.consent_at.clone(),
            consent_by: c.consent_by.clone(),
            needs_consent: c.consent_at.is_none() || c.consent_url != c.url,
            checked_at: c.checked_at.clone(),
            check: c.check.clone(),
            contract: CONTRACT,
        }
    }

    pub fn ia_status(&self) -> AppResult<IaStatus> {
        self.actor()?;
        Ok(Self::ia_view(&self.ia_config()?))
    }

    /// Guarda el modo, la dirección y la llave. Solo la persona: encender la IA es decidir que el
    /// texto de los mensajes viaje al servidor, y eso se acepta leyendo el aviso.
    pub fn ia_save(&mut self, setup: &IaSetup) -> AppResult<IaStatus> {
        let user = self.require("config.editar")?.username.clone();
        if self.via_agent() {
            return Err(bad(
                "la IA de NÚCLEO (modo, dirección y llave) la configura la persona en Configuración → Asistente",
            ));
        }
        let mut c = self.ia_config()?;
        let before = c.mode;
        let url = if setup.url.trim().is_empty() {
            String::new()
        } else {
            server_url(&setup.url)?
        };
        let key = setup.key.trim();
        if !key.is_empty() {
            if !key_ok(key) {
                return Err(bad(
                    "la llave no parece una llave de la IA de NÚCLEO: empieza con «nia_» y se copia completa",
                ));
            }
            c.key = key.to_string();
        }
        if url != c.url {
            c.check = None;
            c.checked_at = None;
        }
        c.url = url;
        if setup.mode == IaMode::Local {
            if c.url.is_empty() {
                return Err(bad("escribe la dirección del servidor de IA"));
            }
            if c.key.is_empty() {
                return Err(bad("escribe la llave de este negocio para la IA de NÚCLEO"));
            }
            let agreed = c.consent_at.is_some() && c.consent_url == c.url;
            if !agreed {
                if !setup.consent {
                    return Err(bad(
                        "para encender la IA marca que leíste el aviso: el texto de los mensajes viaja al servidor solo para procesarse",
                    ));
                }
                c.consent_at = Some(now_utc());
                c.consent_by = Some(user.clone());
                c.consent_url = c.url.clone();
            }
        }
        c.mode = setup.mode;
        self.ia_store(&c)?;
        let text = match (before, c.mode) {
            (a, b) if a == b => "Guardó la configuración de la IA de NÚCLEO".to_string(),
            (_, IaMode::Apagado) => "Apagó la IA de NÚCLEO".to_string(),
            (_, IaMode::Simulado) => {
                "Dejó la IA de NÚCLEO en modo de prueba (simulada, sin red)".to_string()
            }
            (_, IaMode::Local) => format!(
                "Encendió la IA de NÚCLEO contra {} (aceptó el aviso de privacidad)",
                c.url
            ),
        };
        log(
            self.db.conn(),
            &user,
            "update",
            "integracion",
            PROVIDER,
            &text,
            None,
        )?;
        Ok(Self::ia_view(&c))
    }

    /// Quita la llave y apaga la IA.
    pub fn ia_disconnect(&mut self) -> AppResult<IaStatus> {
        let user = self.require("config.editar")?.username.clone();
        if self.via_agent() {
            return Err(bad("quitar la llave de la IA de NÚCLEO lo hace la persona"));
        }
        let mut c = self.ia_config()?;
        c.key.clear();
        c.mode = IaMode::Apagado;
        c.check = None;
        c.checked_at = None;
        self.ia_store(&c)?;
        log(
            self.db.conn(),
            &user,
            "delete",
            "integracion",
            PROVIDER,
            "Quitó la llave de la IA de NÚCLEO",
            None,
        )?;
        Ok(Self::ia_view(&c))
    }

    /// Prepara un pedido. `None` con la IA apagada: quien llama sigue por el camino sin IA.
    pub fn ia_plan(&self, ask: &IaAsk) -> AppResult<Option<IaCall>> {
        self.actor()?;
        let c = self.ia_config()?;
        if c.mode == IaMode::Apagado {
            return Ok(None);
        }
        call(c.mode, &c.url, &c.key, ask).map(Some)
    }

    /// Pedidos de la prueba de conexión (solo datos inventados).
    pub fn ia_probe_plan(&self) -> AppResult<Vec<IaCall>> {
        self.require("config.editar")?;
        let c = self.ia_config()?;
        if c.mode == IaMode::Apagado {
            return Err(bad(
                "la IA de NÚCLEO está apagada: elige «De prueba» o «Servidor» y guarda antes de probar",
            ));
        }
        let sample = IaAsk::Clasificar(Clasificar {
            canal: "correo".into(),
            asunto: "Cotización".into(),
            texto: PROBE_TEXT.into(),
            ..Default::default()
        });
        Ok(vec![
            call(c.mode, &c.url, &c.key, &IaAsk::Salud)?,
            call(c.mode, &c.url, &c.key, &sample)?,
        ])
    }

    /// Guarda el resultado de la prueba de conexión.
    pub fn ia_checked(&mut self, check: &IaCheck) -> AppResult<IaStatus> {
        self.require("config.editar")?;
        let mut c = self.ia_config()?;
        c.check = Some(check.clone());
        c.checked_at = Some(now_utc());
        self.ia_store(&c)?;
        Ok(Self::ia_view(&c))
    }
}
