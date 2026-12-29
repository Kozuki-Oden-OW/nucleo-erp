//! Acceso para Claude (agentes): NÚCLEO abre un servidor local, solo en 127.0.0.1 y con una llave al
//! azar, que recibe pedidos de herramientas y los pasa a la ventana para que los ejecute con la misma
//! interfaz y las mismas reglas que usa la persona. El servidor solo existe mientras la persona lo
//! tiene activado en Configuración → Claude.
//!
//! La app de Claude del computador se conecta lanzando `nucleo-erp.exe --mcp` (ver [`bridge`]): ese
//! proceso habla MCP por la entrada y salida estándar, entrega la lista de herramientas y reenvía cada
//! llamada al servidor local.

use crate::commands::AppState;
use nucleo_app::agentic::ToolRegistry;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

/// Lista de herramientas compartida con la interfaz (`src/agent/tools.json`).
pub const TOOLS_JSON: &str = include_str!("../../src/agent/tools.json");
pub const SERVER_NAME: &str = "nucleo-erp";
const CONFIG_FILE: &str = "claude.json";
const ENDPOINT_FILE: &str = "agent-endpoint.json";
const CALL_TIMEOUT: Duration = Duration::from_secs(120);
const LEVELS: [&str; 3] = ["ver", "borradores", "completo"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentConfig {
    /// El puente local está encendido en esta instalación. Qué negocio puede usarlo y con qué
    /// nivel lo decide cada negocio (`CompanySession::agent_access`).
    pub enabled: bool,
    /// Nivel de la instalación anterior a los accesos por negocio: solo se usa para que los
    /// negocios que ya existían lo hereden una vez.
    pub level: String,
    /// Desde cuándo el acceso es por negocio (UTC). Los negocios creados después parten sin acceso.
    #[serde(default)]
    pub per_company_since: Option<String>,
}

impl Default for AgentConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            level: "ver".into(),
            per_company_since: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Endpoint {
    pub port: u16,
    pub token: String,
}

struct Server {
    stop: Arc<AtomicBool>,
    endpoint: Endpoint,
}

pub struct AgentState {
    data_dir: PathBuf,
    config: Mutex<AgentConfig>,
    server: Mutex<Option<Server>>,
    pending: Mutex<HashMap<u64, Sender<String>>>,
    next: AtomicU64,
    calls: AtomicU64,
    last_call: Mutex<Option<String>>,
    /// La app de Claude lanzó el puente de NÚCLEO (`--mcp`) y este saludó, desde el último
    /// «Instalar en Claude». Es la prueba de que la conexión directa funciona en este computador.
    seen: AtomicBool,
}

/// Lo que muestra la pantalla Configuración → Claude.
#[derive(Debug, Serialize)]
pub struct AgentView {
    /// Claude puede usar el negocio abierto (si no hay uno abierto, `false`).
    pub enabled: bool,
    /// Nivel de acceso en el negocio abierto.
    pub level: String,
    /// Negocio al que se refieren `enabled` y `level`.
    pub company: Option<String>,
    pub running: bool,
    pub calls: u64,
    pub last_call: Option<String>,
    pub exe_path: String,
    pub claude_config_path: Option<String>,
    pub claude_configured: bool,
    /// Claude ya abrió la conexión directa con NÚCLEO (ver `AgentState::seen`).
    pub claude_seen: bool,
    /// Claude tiene la conexión directa y además la extensión: ve a NÚCLEO dos veces, y la extensión
    /// se queda en la versión en que se instaló.
    pub claude_twice: bool,
    /// Solo en un computador conectado a la oficina (D-OFICINA-02): si el negocio, en el computador
    /// central, permite a Claude, y si este computador tiene encendida su conexión con Claude.
    /// `enabled` es verdadero cuando se dan las dos cosas.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub central_enabled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local_enabled: Option<bool>,
    /// Solo al pulsar «Instalar en Claude»: qué pasó. "conectado": NÚCLEO quedó anotado en Claude y
    /// Claude se abrió; "reiniciar": quedó anotado, pero Claude está abierto y hay que reiniciarlo;
    /// "claude": se abrió la extensión en Claude; "carpeta": solo se pudo mostrar el archivo.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub opened: Option<&'static str>,
}

impl AgentState {
    pub fn load(data_dir: &Path) -> Self {
        let config = std::fs::read(data_dir.join(CONFIG_FILE))
            .ok()
            .and_then(|b| serde_json::from_slice::<AgentConfig>(&b).ok())
            .unwrap_or_default();
        // Un archivo de un cierre anterior ya no sirve: el puerto y la llave cambian cada vez.
        let _ = std::fs::remove_file(data_dir.join(ENDPOINT_FILE));
        let first_run = config.per_company_since.is_none();
        let config = AgentConfig {
            per_company_since: config
                .per_company_since
                .or_else(|| Some(nucleo_app::now_utc())),
            ..config
        };
        if first_run {
            // Se anota de inmediato: lo que se cree de aquí en adelante ya no hereda.
            let _ = std::fs::create_dir_all(data_dir);
            if let Ok(b) = serde_json::to_vec_pretty(&config) {
                let _ = std::fs::write(data_dir.join(CONFIG_FILE), b);
            }
        }
        Self {
            data_dir: data_dir.to_path_buf(),
            config: Mutex::new(config),
            server: Mutex::new(None),
            pending: Mutex::new(HashMap::new()),
            next: AtomicU64::new(1),
            calls: AtomicU64::new(0),
            last_call: Mutex::new(None),
            seen: AtomicBool::new(false),
        }
    }

    pub fn config(&self) -> AgentConfig {
        self.config.lock().map(|c| c.clone()).unwrap_or_default()
    }

    fn view<R: tauri::Runtime>(&self, app: &AppHandle<R>) -> AgentView {
        let c = self.config();
        let exe = current_exe();
        let paths = claude_config_paths();
        // El acceso es el del negocio abierto; sin negocio abierto no hay acceso que mostrar.
        let (access, company) = app
            .try_state::<AppState>()
            .and_then(|s| {
                let mut g = s.session.lock().ok()?;
                let sess = g.as_mut()?;
                if sess.login_required() {
                    return None;
                }
                inherit(sess, &c);
                Some((sess.agent_access().ok()?, sess.name().to_string()))
            })
            .map(|(a, n)| (a, Some(n)))
            .unwrap_or_default();
        let extension = extension_installed(&paths);
        let direct = paths.iter().any(|p| claude_has_entry(p, &exe));
        AgentView {
            // Para Claude hacen falta las dos cosas: el puente encendido y el negocio permitido.
            enabled: c.enabled && access.enabled,
            level: access.level,
            company,
            running: self.server.lock().map(|s| s.is_some()).unwrap_or(false),
            calls: self.calls.load(Ordering::Relaxed),
            last_call: self.last_call.lock().ok().and_then(|l| l.clone()),
            claude_configured: extension || direct,
            claude_twice: extension && direct,
            claude_config_path: paths.first().map(|p| p.display().to_string()),
            claude_seen: self.seen.load(Ordering::Relaxed),
            central_enabled: None,
            local_enabled: None,
            exe_path: exe,
            opened: None,
        }
    }

    /// Lo mismo para un computador conectado a la oficina: el negocio y su acceso son los del
    /// computador central (`central`: permitido, nivel y nombre del negocio); de aquí es solo la
    /// conexión con la app de Claude de este computador.
    pub(crate) fn office_view<R: tauri::Runtime>(
        &self,
        app: &AppHandle<R>,
        central: (bool, String, String),
    ) -> AgentView {
        let local = self.config().enabled;
        let (allowed, level, business) = central;
        AgentView {
            enabled: local && allowed,
            level,
            company: Some(business),
            central_enabled: Some(allowed),
            local_enabled: Some(local),
            ..self.view(app)
        }
    }

    /// Enciende o apaga la conexión de **este computador** con la app de Claude (el servidor local
    /// que escucha a Claude). No cambia el acceso de ningún negocio.
    pub(crate) fn set_bridge<R: tauri::Runtime>(self: &Arc<Self>, app: &AppHandle<R>, on: bool) {
        if let Ok(mut c) = self.config.lock() {
            c.enabled = on;
        }
        self.save();
        self.apply(app);
    }

    fn save(&self) {
        let c = self.config();
        let _ = std::fs::create_dir_all(&self.data_dir);
        if let Ok(b) = serde_json::to_vec_pretty(&c) {
            let _ = std::fs::write(self.data_dir.join(CONFIG_FILE), b);
        }
    }

    /// Enciende o apaga el servidor según la configuración.
    pub fn apply<R: tauri::Runtime>(self: &Arc<Self>, app: &AppHandle<R>) {
        let want = self.config().enabled;
        let mut guard = match self.server.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        match (want, guard.is_some()) {
            (true, false) => match start_server(self.clone(), app.clone()) {
                Ok(s) => {
                    let _ = std::fs::create_dir_all(&self.data_dir);
                    if let Ok(b) = serde_json::to_vec(&s.endpoint) {
                        let _ = std::fs::write(self.data_dir.join(ENDPOINT_FILE), b);
                    }
                    *guard = Some(s);
                }
                Err(e) => eprintln!("acceso para Claude: no se pudo abrir el servidor local: {e}"),
            },
            (false, true) => {
                if let Some(s) = guard.take() {
                    s.stop.store(true, Ordering::SeqCst);
                }
                let _ = std::fs::remove_file(self.data_dir.join(ENDPOINT_FILE));
                // Llamadas en espera: se responden como canceladas.
                if let Ok(mut p) = self.pending.lock() {
                    p.clear();
                }
            }
            _ => {}
        }
    }
}

impl AgentState {
    /// Al cerrar NÚCLEO: apaga el servidor y borra el archivo de conexión, para que Claude no intente
    /// un puerto que ya no existe.
    pub fn shutdown(&self) {
        // El archivo se borra solo si este proceso tenía el servidor abierto: al reiniciarse tras una
        // actualización, el NÚCLEO nuevo ya pudo dejar el suyo y no hay que llevárselo.
        if let Ok(mut g) = self.server.lock()
            && let Some(s) = g.take()
        {
            s.stop.store(true, Ordering::SeqCst);
            let _ = std::fs::remove_file(self.data_dir.join(ENDPOINT_FILE));
        }
    }
}

fn random_token() -> String {
    let mut b = [0u8; 24];
    if getrandom::fill(&mut b).is_err() {
        // Sin fuente de azar no se abre el acceso: la llave quedaría adivinable.
        return String::new();
    }
    hex::encode(b)
}

fn start_server<R: tauri::Runtime>(
    state: Arc<AgentState>,
    app: AppHandle<R>,
) -> std::io::Result<Server> {
    let token = random_token();
    if token.is_empty() {
        return Err(std::io::Error::other("sin fuente de azar"));
    }
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    listener.set_nonblocking(true)?;
    let port = listener.local_addr()?.port();
    let stop = Arc::new(AtomicBool::new(false));
    let endpoint = Endpoint { port, token };
    let (stop2, ep) = (stop.clone(), endpoint.clone());
    std::thread::Builder::new()
        .name("nucleo-agent".into())
        .spawn(move || {
            while !stop2.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        // De a una llamada a la vez: Claude trabaja paso a paso sobre la misma pantalla.
                        let _ = handle(stream, &state, &app, &ep, &stop2);
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(40));
                    }
                    Err(_) => std::thread::sleep(Duration::from_millis(200)),
                }
            }
        })?;
    Ok(Server { stop, endpoint })
}

struct Request {
    method: String,
    path: String,
    auth: Option<String>,
    body: Vec<u8>,
}

fn read_request(stream: &mut TcpStream) -> std::io::Result<Request> {
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_secs(15)))?;
    let mut buf = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let head_end = loop {
        let n = stream.read(&mut chunk)?;
        if n == 0 {
            return Err(std::io::Error::other("conexión cerrada"));
        }
        buf.extend_from_slice(&chunk[..n]);
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break i;
        }
        if buf.len() > 64 * 1024 {
            return Err(std::io::Error::other("encabezado demasiado grande"));
        }
    };
    let head = String::from_utf8_lossy(&buf[..head_end]).to_string();
    let mut lines = head.split("\r\n");
    let first = lines.next().unwrap_or_default();
    let mut parts = first.split(' ');
    let method = parts.next().unwrap_or_default().to_string();
    let path = parts.next().unwrap_or_default().to_string();
    let mut len = 0usize;
    let mut auth = None;
    for l in lines {
        if let Some((k, v)) = l.split_once(':') {
            match k.trim().to_ascii_lowercase().as_str() {
                "content-length" => len = v.trim().parse().unwrap_or(0),
                "authorization" => auth = Some(v.trim().to_string()),
                _ => {}
            }
        }
    }
    if len > 4 * 1024 * 1024 {
        return Err(std::io::Error::other("pedido demasiado grande"));
    }
    let mut body = buf[head_end + 4..].to_vec();
    while body.len() < len {
        let n = stream.read(&mut chunk)?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..n]);
    }
    body.truncate(len);
    Ok(Request {
        method,
        path,
        auth,
        body,
    })
}

fn respond(stream: &mut TcpStream, status: &str, body: &str) -> std::io::Result<()> {
    let msg = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(msg.as_bytes())?;
    stream.flush()
}

fn tool_error(text: &str) -> String {
    json!({ "content": [{ "type": "text", "text": text }], "isError": true }).to_string()
}

/// Compara la llave sin cortar en el primer carácter distinto.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0u8, |acc, (x, y)| acc | (x ^ y))
            == 0
}

fn handle<R: tauri::Runtime>(
    mut stream: TcpStream,
    state: &AgentState,
    app: &AppHandle<R>,
    ep: &Endpoint,
    stop: &AtomicBool,
) -> std::io::Result<()> {
    let req = read_request(&mut stream)?;
    let ok_auth = req
        .auth
        .as_deref()
        .and_then(|a| a.strip_prefix("Bearer "))
        .is_some_and(|t| same(t, &ep.token));
    if !ok_auth {
        return respond(
            &mut stream,
            "401 Unauthorized",
            r#"{"error":"llave inválida"}"#,
        );
    }
    match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/ping") => respond(&mut stream, "200 OK", &json!({ "ok": true }).to_string()),
        // El puente saluda cuando la app de Claude lo lanza: así NÚCLEO sabe que quedó conectado.
        ("POST", "/hello") => {
            state.seen.store(true, Ordering::Relaxed);
            respond(&mut stream, "200 OK", &json!({ "ok": true }).to_string())
        }
        ("POST", "/call") => {
            let call: Value = serde_json::from_slice(&req.body).unwrap_or(Value::Null);
            let name = call.get("name").and_then(Value::as_str).unwrap_or_default();
            let args = call.get("arguments").cloned().unwrap_or_else(|| json!({}));
            if name.is_empty() {
                return respond(&mut stream, "400 Bad Request", r#"{"error":"falta name"}"#);
            }
            let result = dispatch(state, app, name, args, stop);
            respond(&mut stream, "200 OK", &result)
        }
        _ => respond(&mut stream, "404 Not Found", r#"{"error":"no existe"}"#),
    }
}

/// El registro de herramientas del backend, leído de la misma lista que usa la interfaz.
pub fn registry() -> &'static ToolRegistry {
    static REG: OnceLock<ToolRegistry> = OnceLock::new();
    REG.get_or_init(|| {
        ToolRegistry::from_json(TOOLS_JSON)
            .expect("tools.json: cada herramienta con nivel y riesgo")
    })
}

fn capitalized(msg: &str) -> String {
    let mut c = msg.chars();
    match c.next() {
        Some(f) => f.to_uppercase().collect::<String>() + c.as_str() + ".",
        None => String::new(),
    }
}

/// Un negocio que ya existía cuando el acceso pasó a ser por negocio hereda, una sola vez, lo que
/// regía para toda la instalación. Los creados después parten sin acceso.
fn inherit(sess: &mut nucleo_app::CompanySession, legacy: &AgentConfig) {
    if let Some(since) = &legacy.per_company_since {
        let _ = sess.inherit_agent_access(legacy.enabled, &legacy.level, since);
    }
}

/// Pasa la llamada por la compuerta del backend y la deja anotada en el negocio abierto, con el
/// acceso y el nivel **de ese negocio**.
/// `Ok(Some(id))`: pasó y quedó anotada. `Ok(None)`: la herramienta existe, pero no hay un negocio
/// abierto donde decidir ni anotar (la interfaz responderá que falta abrir uno o iniciar sesión).
/// `Err`: no pasa.
pub fn begin_call<R: tauri::Runtime>(
    app: &AppHandle<R>,
    origin: &str,
    name: &str,
    args: &Value,
    legacy: &AgentConfig,
) -> Result<Option<i64>, String> {
    if let Some(s) = app.try_state::<AppState>()
        && let Ok(mut g) = s.session.lock()
        && let Some(sess) = g.as_mut()
        && !sess.login_required()
    {
        inherit(sess, legacy);
        return sess
            .agent_call(registry(), origin, name, args)
            .map(Some)
            .map_err(|e| capitalized(&e.to_string()));
    }
    // Sin negocio abierto nada se ejecuta; una herramienta que no existe no llega ni a la interfaz.
    match registry().get(name) {
        Some(_) => Ok(None),
        None => Err(capitalized(&format!("no existe la herramienta «{name}»"))),
    }
}

/// Cómo terminó una herramienta, leído de su respuesta: si falló y con qué mensaje.
fn outcome(result: &str) -> (bool, String) {
    let v: Value = serde_json::from_str(result).unwrap_or(Value::Null);
    let failed = v.get("isError").and_then(Value::as_bool).unwrap_or(false);
    let detail = if failed {
        v["content"][0]["text"]
            .as_str()
            .unwrap_or_default()
            .to_string()
    } else {
        String::new()
    };
    (failed, detail)
}

/// Cierra la llamada anotada: cómo terminó, y la sesión vuelve a la persona.
pub fn end_call<R: tauri::Runtime>(app: &AppHandle<R>, id: Option<i64>, result: &str) {
    let Some(id) = id else { return };
    let (failed, detail) = outcome(result);
    if let Some(s) = app.try_state::<AppState>()
        && let Ok(mut g) = s.session.lock()
        && let Some(sess) = g.as_mut()
    {
        let _ = sess.agent_call_end(id, !failed, &detail);
    }
}

fn dispatch<R: tauri::Runtime>(
    state: &AgentState,
    app: &AppHandle<R>,
    name: &str,
    args: Value,
    stop: &AtomicBool,
) -> String {
    if !state.config().enabled || stop.load(Ordering::SeqCst) {
        return tool_error(
            "El acceso de Claude a NÚCLEO está desactivado. Actívalo en Configuración → Claude.",
        );
    }
    // Conectado a la oficina, el negocio vive en el computador central: la compuerta es la de allá,
    // con el usuario que entró desde este computador (D-OFICINA-02).
    let office = crate::office::agent_begin(app, registry(), name, &args);
    let call = match &office {
        Some(Ok(_)) => None,
        Some(Err(reason)) => return tool_error(reason),
        None => match begin_call(app, "claude", name, &args, &state.config()) {
            Ok(Some(c)) => Some(c),
            // Sin un negocio abierto y con sesión iniciada no hay acceso que aplicar: nada llega a
            // la ventana (ni la lista de negocios ni la pantalla de inicio).
            Ok(None) => {
                return tool_error(
                    "NÚCLEO no tiene un negocio abierto con la sesión iniciada. La persona abre el negocio e inicia sesión; después Claude puede usarlo si ese negocio se lo permite.",
                );
            }
            Err(reason) => return tool_error(&reason),
        },
    };
    let id = state.next.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = mpsc::channel();
    if let Ok(mut p) = state.pending.lock() {
        p.insert(id, tx);
    }
    state.calls.fetch_add(1, Ordering::Relaxed);
    if let Ok(mut l) = state.last_call.lock() {
        *l = Some(format!("{} · {name}", now_local()));
    }
    let payload = json!({ "id": id, "name": name, "arguments": args });
    let target = if app.get_webview_window("main").is_some() {
        "main".to_string()
    } else {
        app.webview_windows()
            .keys()
            .next()
            .cloned()
            .unwrap_or_default()
    };
    let sent = app
        .emit_to(target.as_str(), "agent://call", payload)
        .is_ok();
    let out = if sent {
        match rx.recv_timeout(CALL_TIMEOUT) {
            Ok(r) => r,
            Err(mpsc::RecvTimeoutError::Timeout) => tool_error(
                "NÚCLEO no respondió a tiempo. Revisa que la ventana esté abierta y sin un diálogo del sistema encima.",
            ),
            Err(_) => {
                tool_error("La llamada se canceló (se desactivó el acceso o se cerró la ventana).")
            }
        }
    } else {
        tool_error("No hay una ventana de NÚCLEO abierta para atender la llamada.")
    };
    match office {
        Some(Ok(id)) => {
            let (failed, detail) = outcome(&out);
            crate::office::agent_end(app, id, !failed, &detail);
        }
        _ => end_call(app, call, &out),
    }
    if let Ok(mut p) = state.pending.lock() {
        p.remove(&id);
    }
    out
}

fn now_local() -> String {
    // Hora UTC en formato corto; la pantalla la muestra tal cual (basta para saber si hubo actividad).
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let (h, m, s) = ((secs / 3600) % 24, (secs / 60) % 60, secs % 60);
    format!("{h:02}:{m:02}:{s:02} UTC")
}

fn current_exe() -> String {
    std::env::current_exe()
        .map(|p| p.display().to_string())
        .unwrap_or_default()
}

/* ───────────── Configuración de la app de Claude ───────────── */

/// Archivos de configuración de la app de Claude, el que usa primero. En Windows, la versión de la
/// Microsoft Store guarda su configuración en una carpeta virtualizada del paquete
/// (`%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\Claude`) y no lee la de `%APPDATA%`.
pub fn claude_config_paths() -> Vec<PathBuf> {
    let mut out = store_config_paths();
    out.extend(claude_config_path());
    out
}

#[cfg(target_os = "windows")]
fn store_config_paths() -> Vec<PathBuf> {
    let Some(local) = std::env::var_os("LOCALAPPDATA") else {
        return Vec::new();
    };
    let Ok(entries) = std::fs::read_dir(PathBuf::from(local).join("Packages")) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            name.starts_with("Claude_") || name.starts_with("AnthropicClaude")
        })
        .map(|e| {
            e.path()
                .join("LocalCache")
                .join("Roaming")
                .join("Claude")
                .join("claude_desktop_config.json")
        })
        .collect()
}

#[cfg(not(target_os = "windows"))]
fn store_config_paths() -> Vec<PathBuf> {
    Vec::new()
}

/// Archivo de configuración de la app de Claude instalada de la forma habitual.
pub fn claude_config_path() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let base = std::env::var_os("APPDATA").map(PathBuf::from);
    #[cfg(target_os = "macos")]
    let base =
        std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Library/Application Support"));
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")));
    base.map(|b| b.join("Claude").join("claude_desktop_config.json"))
}

fn claude_has_entry(path: &Path, exe: &str) -> bool {
    std::fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| {
            v.get("mcpServers")?
                .get(SERVER_NAME)?
                .get("command")?
                .as_str()
                .map(|c| c == exe)
        })
        .unwrap_or(false)
}

/* ───────────── Comandos IPC ───────────── */

#[tauri::command]
pub fn agent_settings<R: tauri::Runtime>(
    app: AppHandle<R>,
    agent: State<'_, Arc<AgentState>>,
) -> AgentView {
    agent.view(&app)
}

#[tauri::command]
pub fn agent_update<R: tauri::Runtime>(
    app: AppHandle<R>,
    agent: State<'_, Arc<AgentState>>,
    enabled: bool,
    level: String,
) -> Result<AgentView, String> {
    if !LEVELS.contains(&level.as_str()) {
        return Err(format!("Nivel desconocido: {level}"));
    }
    // El acceso y el nivel son del negocio abierto. Con una llamada del agente en curso el núcleo
    // solo acepta apagarlo («Detener»): encenderlo y el nivel son decisiones de la persona.
    {
        let state = app
            .try_state::<AppState>()
            .ok_or("Abre un negocio para cambiar el acceso de Claude.")?;
        let mut g = state.session.lock().map_err(|_| "Sesión bloqueada.")?;
        let sess = g
            .as_mut()
            .filter(|s| !s.login_required())
            .ok_or("Abre un negocio e inicia sesión para cambiar el acceso de Claude.")?;
        inherit(sess, &agent.config());
        sess.set_agent_access(enabled, &level)
            .map_err(|e| capitalized(&e.to_string()))?;
    }
    // El puente de la instalación sigue al último cambio: encendido si este negocio lo permite.
    if let Ok(mut c) = agent.config.lock() {
        c.enabled = enabled;
    }
    agent.save();
    agent.inner().apply(&app);
    Ok(agent.view(&app))
}

#[tauri::command]
pub fn agent_reply(agent: State<'_, Arc<AgentState>>, id: u64, result: String) {
    if let Ok(p) = agent.pending.lock()
        && let Some(tx) = p.get(&id)
    {
        let _ = tx.send(result);
    }
}

#[tauri::command]
pub fn agent_connect_claude<R: tauri::Runtime>(
    app: AppHandle<R>,
    agent: State<'_, Arc<AgentState>>,
) -> Result<AgentView, String> {
    // La extensión queda lista por si Claude no toma la conexión directa (`agent_use_extension`).
    let file = agent.data_dir.join("NucleoERP.mcpb");
    std::fs::create_dir_all(&agent.data_dir).map_err(|e| e.to_string())?;
    std::fs::write(&file, EXTENSION)
        .map_err(|e| format!("No se pudo preparar la extensión: {e}"))?;
    let paths = claude_config_paths();
    agent.seen.store(false, Ordering::Relaxed);
    // NÚCLEO se anota solo en la configuración de Claude (D-AGENT-07): no depende de que Windows sepa
    // abrir el archivo ni de la ventana de instalación de Claude, no pide ningún clic allá y se
    // actualiza con el programa. Si además está la extensión, la pantalla pide quitarla
    // (`claude_twice`): NÚCLEO no puede desinstalarla.
    let opened = if register_in_claude(&paths, &current_exe()) > 0 {
        if claude_running() {
            "reiniciar"
        } else {
            start_claude();
            "conectado"
        }
    } else {
        open_extension(&file)?
    };
    let mut view = agent.view(&app);
    view.opened = Some(opened);
    Ok(view)
}

/// Plan B: Claude no tomó la conexión directa (no lanzó el puente). Se quita esa anotación y se abre
/// la extensión en Claude, como antes.
#[tauri::command]
pub fn agent_use_extension<R: tauri::Runtime>(
    app: AppHandle<R>,
    agent: State<'_, Arc<AgentState>>,
) -> Result<AgentView, String> {
    let file = agent.data_dir.join("NucleoERP.mcpb");
    std::fs::create_dir_all(&agent.data_dir).map_err(|e| e.to_string())?;
    std::fs::write(&file, EXTENSION)
        .map_err(|e| format!("No se pudo preparar la extensión: {e}"))?;
    unregister_from_claude(&claude_config_paths());
    let opened = open_extension(&file)?;
    let mut view = agent.view(&app);
    view.opened = Some(opened);
    Ok(view)
}

/// Cierra la app de Claude y la abre de nuevo, para que lea la conexión recién anotada. Lo pide la
/// persona con un botón: cerrar Claude a la fuerza puede perder lo que estuviera escribiendo ahí.
#[tauri::command]
pub fn agent_restart_claude(agent: State<'_, Arc<AgentState>>) -> Result<(), String> {
    agent.seen.store(false, Ordering::Relaxed);
    stop_claude();
    if cfg!(target_os = "windows") {
        std::thread::sleep(std::time::Duration::from_millis(1500));
    }
    if start_claude() {
        Ok(())
    } else {
        Err("No pude abrir Claude. Ábrelo desde el menú Inicio: NÚCLEO ya quedó conectado.".into())
    }
}

/// La configuración de Claude con NÚCLEO anotado como servidor (`mcpServers`), conservando todo lo
/// demás. `Err` si el archivo existe y no es una configuración válida: en ese caso no se toca.
fn with_nucleo_entry(current: Option<&str>, exe: &str) -> Result<String, String> {
    let mut root: Value = match current.map(str::trim).filter(|t| !t.is_empty()) {
        Some(t) => serde_json::from_str(t)
            .map_err(|e| format!("la configuración de Claude no se pudo leer ({e})"))?,
        None => json!({}),
    };
    let obj = root
        .as_object_mut()
        .ok_or("la configuración de Claude no tiene la forma esperada")?;
    let servers = obj.entry("mcpServers").or_insert_with(|| json!({}));
    let servers = servers
        .as_object_mut()
        .ok_or("la lista de servidores de Claude no tiene la forma esperada")?;
    servers.insert(
        SERVER_NAME.into(),
        json!({ "command": exe, "args": ["--mcp"] }),
    );
    serde_json::to_string_pretty(&root).map_err(|e| e.to_string())
}

/// Anota a NÚCLEO en cada configuración de Claude que exista en este computador (la habitual y la
/// de la versión de la Microsoft Store). Solo donde ya está la carpeta de Claude; la primera vez
/// deja una copia del archivo anterior. Devuelve en cuántas quedó anotado.
fn register_in_claude(paths: &[PathBuf], exe: &str) -> usize {
    let mut done = 0;
    for path in paths {
        let Some(dir) = path.parent().filter(|d| d.is_dir()) else {
            continue;
        };
        let current = std::fs::read_to_string(path).ok();
        let Ok(text) = with_nucleo_entry(current.as_deref(), exe) else {
            continue;
        };
        if current.is_some() {
            let backup = dir.join("claude_desktop_config.antes-de-nucleo.json");
            if !backup.exists() {
                let _ = std::fs::copy(path, &backup);
            }
        }
        if std::fs::write(path, text).is_ok() {
            done += 1;
        }
    }
    done
}

/// La configuración de Claude sin NÚCLEO (`None` si no estaba anotado o el archivo no se entiende).
fn without_nucleo_entry(current: &str) -> Option<String> {
    let mut root: Value = serde_json::from_str(current).ok()?;
    root.get_mut("mcpServers")?
        .as_object_mut()?
        .remove(SERVER_NAME)?;
    serde_json::to_string_pretty(&root).ok()
}

/// Quita a NÚCLEO de las configuraciones de Claude donde esté anotado. Lo demás no se toca.
fn unregister_from_claude(paths: &[PathBuf]) {
    for path in paths {
        if let Some(text) = std::fs::read_to_string(path)
            .ok()
            .and_then(|t| without_nucleo_entry(&t))
        {
            let _ = std::fs::write(path, text);
        }
    }
}

/// Los procesos de la app de escritorio de Claude, en PowerShell. `claude.exe` también es el nombre
/// de Claude Code (la herramienta de terminal, en `.local\bin`): esa no se toca. Un proceso cuya ruta
/// Windows no deja leer se cuenta como la app.
const CLAUDE_APP_PS: &str = r"Get-Process -Name claude -ErrorAction SilentlyContinue | Where-Object { -not $_.Path -or $_.Path -match 'WindowsApps|AnthropicClaude|\\Programs\\' }";

fn powershell(script: &str) -> Option<String> {
    quiet("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
}

/// ¿La app de Claude está abierta? (Lee la configuración solo al partir.)
fn claude_running() -> bool {
    cfg!(target_os = "windows")
        && powershell(&format!("if ({CLAUDE_APP_PS}) {{ 'abierto' }}"))
            .is_some_and(|out| out.contains("abierto"))
}

/// Cierra la app de Claude (solo la de escritorio).
fn stop_claude() {
    if cfg!(target_os = "windows") {
        let _ = powershell(&format!("{CLAUDE_APP_PS} | Stop-Process -Force"));
    }
}

/// Abre la app de Claude. En Windows la busca en el menú Inicio (sirve para la versión de la
/// Microsoft Store y para la del instalador) y, si no aparece, donde suele quedar el programa.
fn start_claude() -> bool {
    if cfg!(target_os = "windows") {
        let id = powershell(
            "(Get-StartApps | Where-Object { $_.Name -eq 'Claude' } | Select-Object -First 1).AppID",
        )
        .filter(|id| !id.is_empty() && !id.contains(char::is_whitespace));
        if let Some(id) = id
            && std::process::Command::new("explorer.exe")
                .arg(format!(r"shell:AppsFolder\{id}"))
                .spawn()
                .is_ok()
        {
            return true;
        }
        return std::env::var_os("LOCALAPPDATA")
            .map(|d| claude_exe_candidates(Path::new(&d)))
            .unwrap_or_default()
            .into_iter()
            .find(|p| p.is_file())
            .is_some_and(|exe| std::process::Command::new(exe).spawn().is_ok());
    }
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    let target = if cfg!(target_os = "macos") {
        "-a"
    } else {
        "claude://"
    };
    let mut cmd = std::process::Command::new(opener);
    cmd.arg(target);
    if cfg!(target_os = "macos") {
        cmd.arg("Claude");
    }
    cmd.spawn().is_ok()
}

/// Extensión para la app de Claude (`tools/build_claude_extension.py`).
const EXTENSION: &[u8] = include_bytes!("../resources/NucleoERP.mcpb");

/// Un programa del sistema sin ventana de consola (en Windows parpadearía una ventana negra).
fn quiet(program: &str) -> std::process::Command {
    #[allow(unused_mut)]
    let mut cmd = std::process::Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

/// El valor por omisión de una clave del registro de Windows, leído de la salida de `reg query … /ve`.
/// `None` si la clave no tiene valor («(valor no establecido)» en cualquier idioma).
fn reg_default(output: &str) -> Option<String> {
    output.lines().find_map(|l| {
        let (_, v) = l.split_once("REG_SZ")?;
        let v = v.trim();
        (!v.is_empty() && !v.starts_with('(')).then(|| v.to_string())
    })
}

/// ¿Windows sabe con qué programa abrir este tipo de archivo? Mira primero lo que eligió la persona
/// y después el programa registrado. Sin esto, abrir el archivo muestra «Seleccione una aplicación»,
/// que deja a la persona sin saber qué hacer.
fn windows_knows(ext: &str) -> bool {
    let query = |key: &str, value: &[&str]| {
        quiet("reg")
            .arg("query")
            .arg(key)
            .args(value)
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
    };
    let chosen = query(
        &format!(
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\{ext}\UserChoice"
        ),
        &["/v", "ProgId"],
    )
    .is_some_and(|o| reg_default(&o).is_some());
    chosen
        || query(&format!(r"HKCR\{ext}"), &["/ve"])
            .and_then(|o| reg_default(&o))
            .is_some_and(|prog| {
                query(&format!(r"HKCR\{prog}\shell\open\command"), &["/ve"]).is_some()
            })
}

/// Dónde suele quedar el programa de Claude en Windows, según cómo se instaló.
fn claude_exe_candidates(local_app_data: &Path) -> Vec<PathBuf> {
    vec![
        local_app_data.join("AnthropicClaude").join("claude.exe"),
        local_app_data
            .join("Programs")
            .join("Claude")
            .join("Claude.exe"),
        local_app_data
            .join("Programs")
            .join("claude-desktop")
            .join("Claude.exe"),
        local_app_data
            .join("Microsoft")
            .join("WindowsApps")
            .join("Claude.exe"),
    ]
}

/// Abre la extensión en la app de Claude. Devuelve "claude" si se le entregó a Claude y "carpeta"
/// si solo se pudo mostrar el archivo para arrastrarlo. En Windows: con el programa asociado si lo
/// hay; si no, se busca el programa de Claude y se le pasa el archivo; si tampoco está, se abre la
/// carpeta con el archivo marcado. Nunca se llega al cuadro «Seleccione una aplicación».
fn open_extension(path: &Path) -> Result<&'static str, String> {
    let fail = |e: std::io::Error| {
        format!(
            "No se pudo abrir la extensión ({e}). Arrástrala a Claude → Configuración → Extensiones: {}",
            path.display()
        )
    };
    if cfg!(target_os = "windows") {
        if windows_knows(".mcpb") {
            return std::process::Command::new("explorer.exe")
                .arg(path)
                .spawn()
                .map(|_| "claude")
                .map_err(fail);
        }
        let found = std::env::var_os("LOCALAPPDATA")
            .map(|d| claude_exe_candidates(Path::new(&d)))
            .unwrap_or_default()
            .into_iter()
            .find(|p| p.is_file());
        if let Some(exe) = found
            && std::process::Command::new(&exe).arg(path).spawn().is_ok()
        {
            return Ok("claude");
        }
        let mut select = std::ffi::OsString::from("/select,");
        select.push(path);
        return std::process::Command::new("explorer.exe")
            .arg(select)
            .spawn()
            .map(|_| "carpeta")
            .map_err(fail);
    }
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    std::process::Command::new(opener)
        .arg(path)
        .spawn()
        .map(|_| "claude")
        .map_err(fail)
}

/// ¿La extensión de NÚCLEO está instalada en la app de Claude?
fn extension_installed(config_paths: &[PathBuf]) -> bool {
    config_paths.iter().filter_map(|p| p.parent()).any(|dir| {
        std::fs::read_dir(dir.join("Claude Extensions"))
            .map(|it| {
                it.flatten()
                    .any(|e| e.file_name().to_string_lossy().contains(SERVER_NAME))
            })
            .unwrap_or(false)
    })
}

/* ───────────── Puente MCP (nucleo-erp.exe --mcp) ───────────── */

pub mod bridge {
    //! Proceso que lanza la app de Claude: habla MCP (JSON-RPC, un mensaje por línea) por la entrada y
    //! salida estándar. Responde la lista de herramientas por sí mismo, así Claude las conoce aunque
    //! NÚCLEO esté cerrado, y reenvía cada llamada al servidor local de la ventana abierta.
    use super::{ENDPOINT_FILE, Endpoint, SERVER_NAME, TOOLS_JSON, tool_error};
    use serde_json::{Value, json};
    use std::io::{BufRead, Read, Write};
    use std::net::TcpStream;
    use std::path::PathBuf;
    use std::time::Duration;

    const INSTRUCTIONS: &str = "NÚCLEO ERP es el sistema de gestión del negocio (ventas, clientes, productos, inventario, gastos, dinero e impuestos). \
Para trabajar en la pantalla: usa ver_pantalla, luego clic, escribir o elegir con los identificadores [eN] que entrega; cada acción devuelve la pantalla nueva. \
Para datos usa las herramientas directas (buscar_*, crear_*, registrar_gasto, crear_venta_borrador). Los montos están en pesos chilenos; los precios de productos son netos (sin IVA). \
Cómo trabaja este negocio está en la herramienta memoria: léela al empezar; es la que manda. memoria_negocio es la memoria ordenada de los agentes: si dice otra cosa, vale memoria. (Lo que una instrucción antigua llame notas_negocio es memoria.) \
No inventes RUT ni datos de clientes: si falta algo, pregúntalo. Nunca escribas contraseñas.";

    /// Carpeta de datos de NÚCLEO (la misma que usa la ventana: %LOCALAPPDATA%\NucleoERP en Windows).
    pub fn data_dir() -> Option<PathBuf> {
        #[cfg(target_os = "windows")]
        let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
        #[cfg(target_os = "macos")]
        let base =
            std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Library/Application Support"));
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        let base = std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")));
        base.map(|b| b.join("NucleoERP"))
    }

    pub fn tools_list() -> Value {
        let defs: Vec<Value> = serde_json::from_str(TOOLS_JSON).unwrap_or_default();
        let tools: Vec<Value> = defs
            .into_iter()
            .map(|d| {
                let nivel = d.get("nivel").and_then(Value::as_str).unwrap_or("ver").to_string();
                let need = match nivel.as_str() {
                    "completo" => " Requiere «Acceso completo».",
                    "borradores" => " Requiere «Crear borradores» o «Acceso completo».",
                    _ => "",
                };
                json!({
                    "name": d["name"],
                    "description": format!("{}{need}", d["description"].as_str().unwrap_or_default()),
                    "inputSchema": d["inputSchema"],
                    "annotations": { "readOnlyHint": nivel == "ver" },
                })
            })
            .collect();
        json!({ "tools": tools })
    }

    fn endpoint() -> Option<Endpoint> {
        let p = data_dir()?.join(ENDPOINT_FILE);
        serde_json::from_slice(&std::fs::read(p).ok()?).ok()
    }

    /// Reenvía la llamada a la ventana; devuelve el resultado MCP de la herramienta.
    pub fn forward(name: &str, args: &Value) -> Value {
        let closed = "NÚCLEO no está abierto o el acceso para Claude está desactivado. Abre NÚCLEO ERP y activa Configuración → Claude → «Permitir que Claude use NÚCLEO».";
        let Some(ep) = endpoint() else {
            return serde_json::from_str(&tool_error(closed)).unwrap_or(Value::Null);
        };
        match post(&ep, &json!({ "name": name, "arguments": args }).to_string()) {
            Ok((200, body)) => serde_json::from_str(&body).unwrap_or_else(|_| {
                serde_json::from_str(&tool_error("Respuesta inválida de NÚCLEO."))
                    .unwrap_or(Value::Null)
            }),
            Ok((401, _)) => {
                serde_json::from_str(&tool_error("NÚCLEO se reinició; vuelve a intentarlo."))
                    .unwrap_or(Value::Null)
            }
            Ok((code, body)) => {
                serde_json::from_str(&tool_error(&format!("NÚCLEO respondió {code}: {body}")))
                    .unwrap_or(Value::Null)
            }
            Err(_) => serde_json::from_str(&tool_error(closed)).unwrap_or(Value::Null),
        }
    }

    /// Avisa a la ventana de NÚCLEO que la app de Claude lanzó este puente. Sin esperar: si NÚCLEO
    /// está cerrado no pasa nada.
    fn hello() {
        std::thread::spawn(|| {
            if let Some(ep) = endpoint() {
                let _ = post_to(&ep, "/hello", "{}");
            }
        });
    }

    fn post(ep: &Endpoint, body: &str) -> std::io::Result<(u16, String)> {
        post_to(ep, "/call", body)
    }

    fn post_to(ep: &Endpoint, route: &str, body: &str) -> std::io::Result<(u16, String)> {
        let mut s =
            TcpStream::connect_timeout(&([127, 0, 0, 1], ep.port).into(), Duration::from_secs(3))?;
        s.set_read_timeout(Some(Duration::from_secs(150)))?;
        let req = format!(
            "POST {route} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            ep.token,
            body.len()
        );
        s.write_all(req.as_bytes())?;
        let mut raw = Vec::new();
        s.read_to_end(&mut raw)?;
        let text = String::from_utf8_lossy(&raw).to_string();
        let (head, body) = text.split_once("\r\n\r\n").unwrap_or((&text, ""));
        let code = head
            .split(' ')
            .nth(1)
            .and_then(|c| c.parse().ok())
            .unwrap_or(0);
        Ok((code, body.to_string()))
    }

    /// Respuesta a un mensaje JSON-RPC (None para notificaciones).
    pub fn answer(msg: &Value) -> Option<Value> {
        let id = msg.get("id").cloned()?;
        let method = msg
            .get("method")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let params = msg.get("params").cloned().unwrap_or(Value::Null);
        let result = match method {
            "initialize" => {
                hello();
                json!({
                    "protocolVersion": params.get("protocolVersion").and_then(Value::as_str).unwrap_or("2025-06-18"),
                    "capabilities": { "tools": { "listChanged": false } },
                    "serverInfo": { "name": SERVER_NAME, "title": "NÚCLEO ERP", "version": env!("CARGO_PKG_VERSION") },
                    "instructions": INSTRUCTIONS,
                })
            }
            "ping" => json!({}),
            "tools/list" => {
                hello();
                tools_list()
            }
            "tools/call" => {
                let name = params
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                let args = params
                    .get("arguments")
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                forward(name, &args)
            }
            "resources/list" => json!({ "resources": [] }),
            "prompts/list" => json!({ "prompts": [] }),
            _ => {
                return Some(
                    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": format!("Método no disponible: {method}") } }),
                );
            }
        };
        Some(json!({ "jsonrpc": "2.0", "id": id, "result": result }))
    }

    pub fn run() {
        let stdin = std::io::stdin();
        let mut out = std::io::stdout();
        for line in stdin.lock().lines() {
            let Ok(line) = line else { break };
            if line.trim().is_empty() {
                continue;
            }
            let reply = match serde_json::from_str::<Value>(&line) {
                Ok(msg) => answer(&msg),
                Err(_) => Some(
                    json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "JSON inválido" } }),
                ),
            };
            if let Some(r) = reply {
                if writeln!(out, "{r}").is_err() {
                    break;
                }
                let _ = out.flush();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn listening(port: u16) -> bool {
        TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(500))
            .is_ok()
    }

    fn endpoint_in(dir: &Path) -> Option<Endpoint> {
        serde_json::from_slice(&std::fs::read(dir.join(ENDPOINT_FILE)).ok()?).ok()
    }

    #[test]
    fn activar_desactivar_y_volver_a_activar() {
        let app = tauri::test::mock_app();
        let dir = tempfile::tempdir().unwrap();
        let st = Arc::new(AgentState::load(dir.path()));
        assert!(endpoint_in(dir.path()).is_none(), "apagado por defecto");

        st.config.lock().unwrap().enabled = true;
        st.apply(app.handle());
        let a = endpoint_in(dir.path()).expect("archivo de conexión");
        assert!(listening(a.port), "escucha al activar");

        st.config.lock().unwrap().enabled = false;
        st.apply(app.handle());
        assert!(endpoint_in(dir.path()).is_none(), "se borra al desactivar");
        std::thread::sleep(Duration::from_millis(200));
        assert!(!listening(a.port), "deja de escuchar al desactivar");

        st.config.lock().unwrap().enabled = true;
        st.apply(app.handle());
        let b = endpoint_in(dir.path()).expect("archivo nuevo");
        assert_ne!(a.token, b.token, "llave nueva");
        assert!(listening(b.port), "vuelve a escuchar");

        // Al cerrar NÚCLEO el archivo no queda apuntando a un puerto muerto.
        st.shutdown();
        assert!(endpoint_in(dir.path()).is_none());
    }

    #[test]
    fn tools_list_has_every_tool_with_schema() {
        let list = bridge::tools_list();
        let tools = list["tools"].as_array().unwrap();
        assert!(tools.len() >= 20);
        for t in tools {
            assert!(t["name"].is_string());
            assert_eq!(t["inputSchema"]["type"], "object");
        }
        assert!(tools.iter().any(|t| t["name"] == "ver_pantalla"));
    }

    #[test]
    fn anota_a_nucleo_en_la_configuracion_de_claude_sin_tocar_lo_demas() {
        let exe = r"C:\Users\ana\AppData\Local\NUCLEO ERP\nucleo-erp.exe";
        // Sin archivo o con el archivo vacío: una configuración nueva.
        for vacio in [None, Some(""), Some("  \n")] {
            let v: Value = serde_json::from_str(&with_nucleo_entry(vacio, exe).unwrap()).unwrap();
            assert_eq!(v["mcpServers"][SERVER_NAME]["command"], exe);
            assert_eq!(v["mcpServers"][SERVER_NAME]["args"], json!(["--mcp"]));
        }
        // Con otros servidores y otras preferencias: se conservan, y una ruta vieja de NÚCLEO se reemplaza.
        let antes = r#"{"globalShortcut":"Ctrl+Space","mcpServers":{"otro":{"command":"node","args":["x.js"]},"nucleo-erp":{"command":"C:\\viejo\\nucleo-erp.exe","args":["--mcp"]}}}"#;
        let v: Value = serde_json::from_str(&with_nucleo_entry(Some(antes), exe).unwrap()).unwrap();
        assert_eq!(v["globalShortcut"], "Ctrl+Space");
        assert_eq!(v["mcpServers"]["otro"]["command"], "node");
        assert_eq!(v["mcpServers"][SERVER_NAME]["command"], exe);
        // Un archivo que no es una configuración no se pisa.
        assert!(with_nucleo_entry(Some("{ roto"), exe).is_err());
        assert!(with_nucleo_entry(Some("[1,2]"), exe).is_err());
        assert!(with_nucleo_entry(Some(r#"{"mcpServers":[]}"#), exe).is_err());
    }

    #[test]
    fn solo_anota_donde_claude_ya_tiene_su_carpeta() {
        let dir = std::env::temp_dir().join(format!("nucleo-claude-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let con = dir.join("con").join("claude_desktop_config.json");
        let sin = dir.join("sin").join("claude_desktop_config.json");
        std::fs::create_dir_all(con.parent().unwrap()).unwrap();
        std::fs::write(&con, r#"{"tema":"oscuro"}"#).unwrap();
        assert_eq!(
            register_in_claude(&[con.clone(), sin.clone()], "nucleo-erp.exe"),
            1
        );
        assert!(
            !sin.exists(),
            "no crea la carpeta de un Claude que no está instalado"
        );
        assert!(claude_has_entry(&con, "nucleo-erp.exe"));
        // La primera vez queda una copia de lo que había; anotar de nuevo no la pisa.
        let copia = con.with_file_name("claude_desktop_config.antes-de-nucleo.json");
        assert_eq!(
            std::fs::read_to_string(&copia).unwrap(),
            r#"{"tema":"oscuro"}"#
        );
        assert_eq!(
            register_in_claude(std::slice::from_ref(&con), "nucleo-erp.exe"),
            1
        );
        assert_eq!(
            std::fs::read_to_string(&copia).unwrap(),
            r#"{"tema":"oscuro"}"#
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn lee_el_programa_asociado_del_registro_de_windows() {
        // Con programa asociado, en inglés y en español.
        let ok = "\r\nHKEY_CLASSES_ROOT\\.mcpb\r\n    (Default)    REG_SZ    Claude.mcpb\r\n\r\n";
        assert_eq!(reg_default(ok).as_deref(), Some("Claude.mcpb"));
        let chosen = "HKEY_CURRENT_USER\\...\\UserChoice\r\n    ProgId    REG_SZ    AppX4hxtad77fbk3jkkeerkrm0ze94wjf3s9\r\n";
        assert_eq!(
            reg_default(chosen).as_deref(),
            Some("AppX4hxtad77fbk3jkkeerkrm0ze94wjf3s9")
        );
        // Sin valor: Windows mostraría «Seleccione una aplicación».
        for vacio in [
            "    (Default)    REG_SZ    (value not set)\r\n",
            "    (Predeterminado)    REG_SZ    (valor no establecido)\r\n",
            "    (Default)    REG_SZ    \r\n",
            "ERROR: The system was unable to find the specified registry key or value.",
        ] {
            assert_eq!(reg_default(vacio), None, "{vacio}");
        }
    }

    #[test]
    fn busca_el_programa_de_claude_donde_suele_instalarse() {
        let c = claude_exe_candidates(Path::new("C:/Users/ana/AppData/Local"));
        assert!(c[0].ends_with("AnthropicClaude/claude.exe"));
        assert!(
            c.iter()
                .any(|p| p.ends_with("Microsoft/WindowsApps/Claude.exe"))
        );
        assert!(
            c.iter()
                .all(|p| p.starts_with("C:/Users/ana/AppData/Local"))
        );
    }

    #[test]
    fn bridge_answers_initialize_and_ignores_notifications() {
        let init = bridge::answer(&json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}})).unwrap();
        assert_eq!(init["result"]["protocolVersion"], "2025-03-26");
        assert_eq!(init["result"]["serverInfo"]["name"], SERVER_NAME);
        assert!(
            bridge::answer(&json!({"jsonrpc":"2.0","method":"notifications/initialized"}))
                .is_none()
        );
        let unknown = bridge::answer(&json!({"jsonrpc":"2.0","id":2,"method":"x/y"})).unwrap();
        assert_eq!(unknown["error"]["code"], -32601);
    }

    #[test]
    fn server_requires_token_and_relays_calls() {
        // Servidor sin ventana: con la llave correcta responde /ping; sin ella, 401.
        let (port, token) = {
            let l = TcpListener::bind(("127.0.0.1", 0)).unwrap();
            let port = l.local_addr().unwrap().port();
            let token = random_token();
            let t2 = token.clone();
            std::thread::spawn(move || {
                for _ in 0..2 {
                    let (mut s, _) = l.accept().unwrap();
                    let req = read_request(&mut s).unwrap();
                    let ok = req
                        .auth
                        .as_deref()
                        .and_then(|a| a.strip_prefix("Bearer "))
                        .is_some_and(|t| same(t, &t2));
                    if ok {
                        respond(&mut s, "200 OK", "{\"ok\":true}").unwrap()
                    } else {
                        respond(&mut s, "401 Unauthorized", "{}").unwrap()
                    }
                }
            });
            (port, token)
        };
        let good = Endpoint {
            port,
            token: token.clone(),
        };
        let bad = Endpoint {
            port,
            token: "0".repeat(token.len()),
        };
        let get = |ep: &Endpoint| {
            let mut s = TcpStream::connect(("127.0.0.1", ep.port)).unwrap();
            write!(
                s,
                "GET /ping HTTP/1.1\r\nAuthorization: Bearer {}\r\nContent-Length: 0\r\n\r\n",
                ep.token
            )
            .unwrap();
            let mut r = String::new();
            s.read_to_string(&mut r).unwrap();
            r
        };
        assert!(get(&bad).starts_with("HTTP/1.1 401"));
        assert!(get(&good).starts_with("HTTP/1.1 200"));
        assert_eq!(token.len(), 48);
    }
    #[test]
    fn el_saludo_del_puente_deja_constancia_y_la_anotacion_se_puede_quitar() {
        let app = tauri::test::mock_app();
        let dir = tempfile::tempdir().unwrap();
        let st = Arc::new(AgentState::load(dir.path()));
        st.config.lock().unwrap().enabled = true;
        st.apply(app.handle());
        let ep = endpoint_in(dir.path()).expect("archivo de conexión");
        assert!(!st.view(app.handle()).claude_seen);
        let hello = |token: &str| {
            let mut s = TcpStream::connect(("127.0.0.1", ep.port)).unwrap();
            write!(
                s,
                "POST /hello HTTP/1.1\r\nAuthorization: Bearer {token}\r\nContent-Length: 2\r\n\r\n{{}}"
            )
            .unwrap();
            let mut r = String::new();
            s.read_to_string(&mut r).unwrap();
            r
        };
        assert!(hello(&"0".repeat(ep.token.len())).starts_with("HTTP/1.1 401"));
        assert!(!st.view(app.handle()).claude_seen, "sin la llave no cuenta");
        assert!(hello(&ep.token).starts_with("HTTP/1.1 200"));
        assert!(st.view(app.handle()).claude_seen);
        st.config.lock().unwrap().enabled = false;
        st.apply(app.handle());

        // Quitar la anotación deja el resto de la configuración de Claude como estaba.
        let con = with_nucleo_entry(
            Some(r#"{"theme":"dark","mcpServers":{"otro":{"command":"x"}}}"#),
            "C:\\NUCLEO\\nucleo-erp.exe",
        )
        .unwrap();
        let v: Value = serde_json::from_str(&without_nucleo_entry(&con).unwrap()).unwrap();
        assert_eq!(v["theme"], "dark");
        assert_eq!(v["mcpServers"]["otro"]["command"], "x");
        assert!(v["mcpServers"].get(SERVER_NAME).is_none());
        assert!(without_nucleo_entry(r#"{"mcpServers":{"otro":{}}}"#).is_none());
        assert!(without_nucleo_entry("{ roto").is_none());
    }
    #[test]
    fn la_compuerta_rechaza_antes_de_llegar_a_la_ventana() {
        // La lista real: cada herramienta con nivel y riesgo, y las irreversibles en acceso completo.
        let reg = registry();
        assert!(reg.len() >= 92);
        assert_eq!(
            reg.get("enviar_documentos_sii")
                .map(|t| (t.level.as_str(), t.risk.as_str())),
            Some(("completo", "R5"))
        );
        let app = tauri::test::mock_app();
        let dir = tempfile::tempdir().unwrap();
        let st = AgentState::load(dir.path());
        st.config.lock().unwrap().enabled = true;
        let stop = AtomicBool::new(false);
        let text = |r: String| {
            let v: Value = serde_json::from_str(&r).unwrap();
            assert_eq!(v["isError"], true, "{r}");
            v["content"][0]["text"].as_str().unwrap().to_string()
        };
        // Sin un negocio abierto no hay acceso que aplicar: nada se reenvía a la ventana, ni
        // siquiera una consulta, aunque el puente esté encendido y el nivel antiguo fuera completo.
        st.config.lock().unwrap().level = "completo".into();
        for tool in ["ver_pantalla", "buscar", "confirmar_venta"] {
            let t = text(dispatch(&st, app.handle(), tool, json!({}), &stop));
            assert!(t.contains("no tiene un negocio abierto"), "{tool}: {t}");
        }
        // Una herramienta que no existe tampoco.
        let t = text(dispatch(&st, app.handle(), "borrar_base", json!({}), &stop));
        assert!(t.contains("No existe la herramienta"), "{t}");
        assert!(
            st.pending.lock().unwrap().is_empty(),
            "nada quedó esperando a la ventana"
        );
        let legacy = st.config();
        assert_eq!(
            begin_call(app.handle(), "claude", "buscar", &json!({}), &legacy),
            Ok(None)
        );
        assert!(begin_call(app.handle(), "claude", "borrar_base", &json!({}), &legacy).is_err());
        // Desde la primera vez que corre esta versión queda anotado desde cuándo el acceso es por
        // negocio: lo que se cree después no hereda el acceso de la instalación.
        assert!(legacy.per_company_since.is_some());
        let again = AgentState::load(dir.path());
        assert_eq!(again.config().per_company_since, legacy.per_company_since);
    }
}
