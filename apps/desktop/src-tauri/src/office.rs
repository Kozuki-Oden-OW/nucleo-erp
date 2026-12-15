//! Modo oficina (docs/OFICINA.md, D-OFICINA-01): otros computadores de la red local trabajan
//! conectados al computador central, sin nube. La base, los folios y el certificado se quedan en
//! el central; el otro computador muestra la misma interfaz y cada operación viaja cifrada al
//! central, que la atiende con sus propios comandos y con el usuario que entró desde allá.
//!
//! * **En el central** ([`OfficeHost`]): el mismo servidor de la red local que atiende a los
//!   celulares (`sync_net::SyncServer`) recibe el inicio de sesión y las operaciones de los
//!   computadores emparejados. Cada operación se ejecuta con [`nucleo_app::auth::act_as`]: los
//!   permisos y la auditoría son los del usuario de ese computador, no los del central.
//! * **En el otro computador** ([`OfficeClient`]): guarda con qué central está emparejado (la
//!   llave, en el almacén seguro de Windows) y la sesión abierta; la interfaz le pasa cada
//!   operación con `office_call`.

use crate::commands::{AppState, CommandError};
use data_encoding::{BASE64, HEXLOWER};
use nucleo_app::sync_net::{
    self, OfficeLink, OfficeLogin, OfficeReply, PairReply, PairRequest, SyncHost,
};
use nucleo_app::sync_ops::{SyncPackage, SyncReport};
use nucleo_app::{AppError, CompanySession};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Runtime, State};

type CmdResult<T> = Result<T, CommandError>;

/// La aplicación, para que el servidor de la red local pueda ejecutar comandos. Se fija al abrir.
pub static APP: OnceLock<AppHandle> = OnceLock::new();

fn token() -> Result<String, String> {
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).map_err(|e| e.to_string())?;
    Ok(BASE64.encode(&b))
}

/* ───────────────────────────── En el computador central ───────────────────────────── */

struct Ticket {
    device: String,
    company: String,
    user_uid: String,
    /// El Claude de ese computador, si está trabajando (D-OFICINA-02).
    agent: AgentTrack,
}

/// Lo que el central recuerda del agente de **un** computador de la oficina. En el central esto
/// vive en la sesión del negocio; para los demás computadores se lleva aquí, por sesión, porque
/// cada uno tiene su propio Claude y sus pedidos llegan mezclados con los de las personas.
#[derive(Default)]
struct AgentTrack {
    /// Llamada abierta (su número en `agent_calls`) y cuándo partió.
    open: Option<(i64, Instant)>,
    /// Herramienta de la llamada abierta, si lee contenido de terceros.
    reading: Option<String>,
    /// Hasta cuándo lo que pida ese computador sigue contando como del agente.
    until: Option<Instant>,
    /// Última lectura de contenido de terceros.
    external: Option<(Instant, String)>,
}

/// Una llamada que quedó abierta porque el otro computador se apagó o perdió la red deja de contar.
const AGENT_STALE: Duration = Duration::from_secs(10 * 60);

impl AgentTrack {
    fn active(&self, now: Instant) -> bool {
        self.open
            .is_some_and(|(_, since)| now.duration_since(since) < AGENT_STALE)
            || self.until.is_some_and(|t| now < t)
    }

    fn external_recent(&self, now: Instant) -> Option<String> {
        self.external
            .as_ref()
            .filter(|(at, _)| now.duration_since(*at) < nucleo_app::agentic::EXTERNAL_WINDOW)
            .map(|(_, tool)| tool.clone())
    }
}

/// Lo que el servidor de la red local necesita del central: la sesión del negocio (para los
/// celulares y para comprobar usuarios) y la aplicación (para ejecutar los comandos).
pub struct OfficeHost<R: Runtime> {
    app: AppHandle<R>,
    session: Arc<Mutex<Option<CompanySession>>>,
    tickets: Mutex<HashMap<String, Ticket>>,
}

impl<R: Runtime> OfficeHost<R> {
    pub fn new(app: AppHandle<R>, session: Arc<Mutex<Option<CompanySession>>>) -> Self {
        Self {
            app,
            session,
            tickets: Mutex::new(HashMap::new()),
        }
    }

    fn failed(code: &str, message: impl Into<String>) -> OfficeReply {
        OfficeReply::Failed {
            code: code.into(),
            message: message.into(),
        }
    }
}

const NO_SESSION: &str =
    "NÚCLEO no tiene un negocio abierto en el computador central: ábrelo e inténtalo de nuevo";
const RELOGIN: &str = "la sesión con el computador central se cerró (NÚCLEO se reinició allá o te quitaron el acceso): vuelve a entrar con tu usuario";

impl<R: Runtime> SyncHost for OfficeHost<R> {
    fn peer_key(&self, device_uid: &str) -> Option<Vec<u8>> {
        self.session.peer_key(device_uid)
    }

    fn pair(&self, req: &PairRequest, key: &[u8; 32]) -> Result<PairReply, String> {
        self.session.pair(req, key)
    }

    fn exchange(&self, pkg: &SyncPackage) -> Result<(SyncPackage, SyncReport), String> {
        self.session.exchange(pkg)
    }

    fn office_login(
        &self,
        device: &str,
        username: &str,
        password: &str,
    ) -> Result<OfficeLogin, String> {
        let (actor, company, business) = {
            let mut guard = self.session.lock().map_err(|_| NO_SESSION.to_string())?;
            let s = guard.as_mut().ok_or(NO_SESSION)?;
            if s.sync_peer_role(device)
                .map_err(|e| e.to_string())?
                .as_deref()
                != Some("computador")
            {
                return Err("este computador no está conectado al negocio abierto en el central: pide un código nuevo en Configuración → Celular y oficina".into());
            }
            let computer = s
                .sync_peer_name(device)
                .ok()
                .flatten()
                .unwrap_or_else(|| "otro computador".into());
            let actor = s
                .office_login(username, password, &computer)
                .map_err(|e| capitalize(&e.to_string()))?;
            // El nombre del negocio se lee como ese usuario: en el central puede no haber nadie
            // con la sesión iniciada.
            let business = nucleo_app::auth::act_as(actor.clone(), || s.business())
                .map(|b| b.name)
                .unwrap_or_default();
            (actor, s.uid().to_string(), business)
        };
        let t = token()?;
        if let Ok(mut tickets) = self.tickets.lock() {
            // Un computador, una sesión: entrar de nuevo cierra la anterior.
            tickets.retain(|_, v| v.device != device);
            tickets.insert(
                t.clone(),
                Ticket {
                    device: device.into(),
                    company: company.clone(),
                    user_uid: actor.uid.clone(),
                    agent: AgentTrack::default(),
                },
            );
        }
        Ok(OfficeLogin {
            token: t,
            username: actor.username,
            display_name: actor.display_name,
            business,
        })
    }

    fn office_call(&self, device: &str, token: &str, cmd: &str, args: Value) -> OfficeReply {
        if cmd == "office_logout" {
            if let Ok(mut t) = self.tickets.lock() {
                t.remove(token);
            }
            return OfficeReply::Done(Value::Null);
        }
        if let Some(reply) = self.program(device, cmd, &args) {
            return reply;
        }
        let now = Instant::now();
        let (company, user_uid, via_agent, external) = match self.tickets.lock() {
            Ok(t) => match t.get(token).filter(|t| t.device == device) {
                Some(t) => (
                    t.company.clone(),
                    t.user_uid.clone(),
                    t.agent.active(now),
                    t.agent.external_recent(now),
                ),
                None => return Self::failed("inicio_sesion", RELOGIN),
            },
            Err(_) => return Self::failed("interno", "sesiones bloqueadas"),
        };
        let actor = match self.actor(device, &company, &user_uid) {
            Ok(a) => a,
            Err(reply) => return reply,
        };
        match cmd {
            "office_agent_status" => return self.agent_status(actor),
            "office_agent_begin" => return self.agent_begin(token, actor, &args, external),
            "office_agent_end" => return self.agent_end(token, actor, &args),
            "sii_save_pdf" => return self.save_pdf(actor, via_agent, &args),
            _ => {}
        }
        if let Some(why) = crate::office_dispatch::not_served(cmd) {
            return Self::failed("central", not_served_message(why));
        }
        // Lo que pide el Claude de ese computador rige como del agente: delegación, topes, lo
        // reservado a la persona y la marca «(Claude)» en la auditoría.
        let run = || crate::office_dispatch::dispatch(&self.app, cmd, args);
        let r = if via_agent {
            nucleo_app::auth::act_as_agent(actor, run)
        } else {
            nucleo_app::auth::act_as(actor, run)
        };
        match r {
            Ok(v) => OfficeReply::Done(v),
            Err(e) => OfficeReply::Failed {
                code: e.code().into(),
                message: e.text().into(),
            },
        }
    }
}

impl<R: Runtime> OfficeHost<R> {
    /// El usuario de ese computador, releído en cada operación: si lo desactivan, le cambian los
    /// permisos o quitan el computador, rige de inmediato.
    fn actor(
        &self,
        device: &str,
        company: &str,
        user_uid: &str,
    ) -> Result<nucleo_app::auth::Actor, OfficeReply> {
        let Ok(guard) = self.session.lock() else {
            return Err(Self::failed("interno", "sesión bloqueada"));
        };
        let Some(s) = guard.as_ref() else {
            return Err(Self::failed("oficina", NO_SESSION));
        };
        if s.uid() != company
            || s.sync_peer_role(device).ok().flatten().as_deref() != Some("computador")
        {
            return Err(Self::failed("inicio_sesion", RELOGIN));
        }
        s.office_actor(user_uid)
            .map_err(|_| Self::failed("inicio_sesion", RELOGIN))
    }

    /// Con la sesión del negocio y el usuario de ese computador.
    fn with_session<T>(
        &self,
        actor: nucleo_app::auth::Actor,
        f: impl FnOnce(&mut CompanySession) -> Result<T, AppError>,
    ) -> Result<T, OfficeReply> {
        let mut guard = self
            .session
            .lock()
            .map_err(|_| Self::failed("interno", "sesión bloqueada"))?;
        let s = guard
            .as_mut()
            .ok_or_else(|| Self::failed("oficina", NO_SESSION))?;
        nucleo_app::auth::act_as(actor, || f(s))
            .map_err(|e| Self::failed("validacion", capitalize(&e.to_string())))
    }

    /// El acceso de Claude a este negocio (lo decide una persona en el central).
    fn agent_status(&self, actor: nucleo_app::auth::Actor) -> OfficeReply {
        match self.with_session(actor, |s| Ok((s.agent_access()?, s.name().to_string()))) {
            Ok((access, business)) => OfficeReply::Done(serde_json::json!({
                "enabled": access.enabled, "level": access.level, "business": business,
            })),
            Err(reply) => reply,
        }
    }

    /// El Claude de ese computador pide ejecutar una herramienta: pasa por la compuerta de este
    /// negocio con el usuario que entró desde allá, y queda anotada aquí.
    fn agent_begin(
        &self,
        token: &str,
        actor: nucleo_app::auth::Actor,
        args: &Value,
        external: Option<String>,
    ) -> OfficeReply {
        let tool = args.get("tool").and_then(Value::as_str).unwrap_or_default();
        let tool_args = args.get("args").cloned().unwrap_or(Value::Null);
        let gate = self.with_session(actor, |s| {
            s.agent_call_remote(crate::agent::registry(), tool, &tool_args, external)
        });
        match gate {
            Ok(g) => {
                if let Ok(mut t) = self.tickets.lock()
                    && let Some(t) = t.get_mut(token)
                {
                    t.agent.open = Some((g.id, Instant::now()));
                    t.agent.reading = g.reads_external;
                }
                OfficeReply::Done(serde_json::json!({ "id": g.id }))
            }
            Err(reply) => reply,
        }
    }

    /// Cierra la llamada: lo que pida ese computador vuelve a ser de la persona (tras unos segundos).
    fn agent_end(&self, token: &str, actor: nucleo_app::auth::Actor, args: &Value) -> OfficeReply {
        let id = args.get("id").and_then(Value::as_i64);
        let ok = args.get("ok").and_then(Value::as_bool).unwrap_or(false);
        let detail = args.get("detail").and_then(Value::as_str).unwrap_or("");
        let open = match self.tickets.lock() {
            Ok(mut t) => t.get_mut(token).and_then(|t| {
                let now = Instant::now();
                let open = t.agent.open.take().map(|(id, _)| id);
                // Una lectura externa que falló también pudo mostrarle texto de terceros.
                if let Some(tool) = t.agent.reading.take() {
                    t.agent.external = Some((now, tool));
                }
                t.agent.until = Some(now + nucleo_app::agentic::AGENT_GRACE);
                open
            }),
            Err(_) => None,
        };
        // Solo se cierra la llamada que este computador abrió.
        if let Some(id) = id.filter(|id| open == Some(*id))
            && let Err(reply) =
                self.with_session(actor, |s| s.agent_call_end_remote(id, ok, detail))
        {
            return reply;
        }
        OfficeReply::Done(Value::Null)
    }

    /// Guarda en la carpeta de facturas **de este computador** (el central) el PDF de un documento
    /// del SII que armó otro computador de la oficina. Así una guía o una factura emitida desde
    /// allá queda archivada donde están todas, y su asistente o su Claude pueden guardarla. La
    /// carpeta no se elige desde afuera: siempre es la de facturas del negocio.
    fn save_pdf(
        &self,
        actor: nucleo_app::auth::Actor,
        via_agent: bool,
        args: &Value,
    ) -> OfficeReply {
        use tauri::Manager;
        let folder = args.get("folder").and_then(Value::as_str).unwrap_or("");
        if !folder.trim().is_empty() {
            return Self::failed(
                "central",
                "Desde otro computador los PDF quedan en la carpeta de facturas del computador central: no se puede elegir otra carpeta.",
            );
        }
        let (Some(id), Some(data)) = (
            args.get("id").and_then(Value::as_i64),
            args.get("data").and_then(Value::as_str),
        ) else {
            return Self::failed("validacion", "Falta el documento o su PDF.");
        };
        let cedible = args.get("cedible").and_then(Value::as_bool);
        let run = || {
            crate::sii::sii_save_pdf(
                self.app.clone(),
                self.app.state::<AppState>(),
                id,
                None,
                data.to_string(),
                cedible,
            )
        };
        let saved = if via_agent {
            nucleo_app::auth::act_as_agent(actor, run)
        } else {
            nucleo_app::auth::act_as(actor, run)
        };
        match saved {
            Ok(f) => OfficeReply::Done(serde_json::to_value(f).unwrap_or(Value::Null)),
            Err(e) => OfficeReply::Failed {
                code: e.code().into(),
                message: e.text().into(),
            },
        }
    }

    /// El programa de este computador, para que otro de la oficina se actualice con él
    /// (D-OFICINA-03). Basta con ser un computador conectado al negocio abierto, sin entrar con
    /// usuario: el programa no es un dato del negocio y así se puede actualizar antes de iniciar
    /// sesión.
    fn program(&self, device: &str, cmd: &str, args: &Value) -> Option<OfficeReply> {
        if !matches!(cmd, "office_program_info" | "office_program_chunk") {
            return None;
        }
        let paired = self.session.lock().ok().and_then(|g| {
            g.as_ref()
                .map(|s| s.sync_peer_role(device).ok().flatten().as_deref() == Some("computador"))
        });
        match paired {
            None => return Some(Self::failed("oficina", NO_SESSION)),
            Some(false) => return Some(Self::failed("inicio_sesion", RELOGIN)),
            Some(true) => {}
        }
        let (path, info) = match crate::update::own() {
            Ok(x) => x,
            Err(e) => {
                return Some(Self::failed(
                    "archivo",
                    format!("El computador central no pudo leer su programa: {e}"),
                ));
            }
        };
        Some(if cmd == "office_program_info" {
            OfficeReply::Done(serde_json::to_value(info).unwrap_or(Value::Null))
        } else {
            let offset = args.get("offset").and_then(Value::as_u64).unwrap_or(0);
            match crate::update::chunk_of(&path, offset) {
                Ok(bytes) => {
                    OfficeReply::Done(serde_json::json!({ "data": BASE64.encode(&bytes) }))
                }
                Err(e) => Self::failed(
                    "archivo",
                    format!("El computador central no pudo leer su programa: {e}"),
                ),
            }
        })
    }
}

fn capitalize(s: &str) -> String {
    let mut c = s.chars();
    match c.next() {
        Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
        None => String::new(),
    }
}

fn not_served_message(why: &str) -> String {
    match why {
        "archivo" => "Esto usa archivos del computador y se hace en el computador central (los archivos de este computador no viajan a la oficina).",
        "negocio" | "sesion" | "ventana" | "conexion" => "Esto se hace en el computador central.",
        _ => "Esto se hace en el computador central: el navegador de NÚCLEO, el asistente, los respaldos y las claves de los sitios se quedan allá.",
    }
    .into()
}

/// Servidor de la red local del central: atiende celulares y, si la aplicación está disponible,
/// también a los computadores de la oficina.
pub fn host(state: &AppState) -> Arc<dyn SyncHost> {
    match APP.get() {
        Some(app) => Arc::new(OfficeHost::new(app.clone(), state.session.clone())),
        None => state.session.clone(),
    }
}

/* ───────────────────────────── En el otro computador ───────────────────────────── */

/// Lo que recuerda el otro computador: el central con que está emparejado y la sesión abierta.
pub struct OfficeClient {
    file: PathBuf,
    link: Mutex<Option<OfficeLink>>,
    login: Mutex<Option<OfficeLogin>>,
    /// Tras actualizarse con el programa del central: el ejecutable con que hay que reabrir.
    restart_to: Mutex<Option<PathBuf>>,
}

const KEY_ENTRY: &str = "oficina";

impl OfficeClient {
    /// Lee el emparejamiento guardado (la llave está en el almacén seguro del sistema).
    pub fn load(data_dir: &std::path::Path) -> Self {
        let file = data_dir.join("oficina.json");
        let link = std::fs::read(&file)
            .ok()
            .and_then(|b| serde_json::from_slice::<OfficeLink>(&b).ok())
            .and_then(|mut l| {
                let key = crate::key_store().get(KEY_ENTRY).ok()?;
                l.key = BASE64.encode(key.expose_bytes());
                Some(l)
            });
        Self {
            file,
            link: Mutex::new(link),
            login: Mutex::new(None),
            restart_to: Mutex::new(None),
        }
    }

    /// Para las pruebas: ya emparejado con un central, sin tocar el almacén de claves del sistema.
    #[cfg(test)]
    pub(crate) fn for_test(dir: &std::path::Path, link: OfficeLink) -> Self {
        Self {
            file: dir.join("oficina.json"),
            link: Mutex::new(Some(link)),
            login: Mutex::new(None),
            restart_to: Mutex::new(None),
        }
    }

    /// La sesión abierta con el computador central (enlace y credencial), si la hay.
    fn session(&self) -> Option<(OfficeLink, String)> {
        let link = self.link.lock().ok()?.clone()?;
        let token = self.login.lock().ok()?.as_ref()?.token.clone();
        Some((link, token))
    }

    /// Una operación propia de la oficina (no un comando del programa) con la sesión abierta.
    fn ask(&self, cmd: &str, args: Value) -> CmdResult<Value> {
        let (link, token) = self.session().ok_or_else(|| {
            CommandError::remote(
                "inicio_sesion".into(),
                "Entra con tu usuario al NÚCLEO de la oficina.".into(),
            )
        })?;
        match sync_net::office_call(&link, &token, cmd, args)? {
            OfficeReply::Done(v) => Ok(v),
            OfficeReply::Failed { code, message } => {
                if code == "inicio_sesion"
                    && let Ok(mut l) = self.login.lock()
                {
                    *l = None;
                }
                Err(CommandError::remote(code, message))
            }
        }
    }

    fn save(&self, link: &OfficeLink) -> Result<(), AppError> {
        let raw = BASE64
            .decode(link.key.as_bytes())
            .ok()
            .and_then(|k| <[u8; 32]>::try_from(k).ok())
            .ok_or_else(|| AppError::Validation("llave inválida".into()))?;
        crate::key_store().put(KEY_ENTRY, &nucleo_app::nucleo_db::DataKey::from_bytes(raw))?;
        let public = OfficeLink {
            key: String::new(),
            ..link.clone()
        };
        let json =
            serde_json::to_vec_pretty(&public).map_err(|e| AppError::Validation(e.to_string()))?;
        std::fs::write(&self.file, json)?;
        Ok(())
    }

    fn forget(&self) {
        let _ = std::fs::remove_file(&self.file);
        let _ = crate::key_store().delete(KEY_ENTRY);
    }

    fn link(&self) -> CmdResult<OfficeLink> {
        self.link
            .lock()
            .map_err(|_| CommandError::validation("conexión bloqueada"))?
            .clone()
            .ok_or_else(|| {
                CommandError::validation("este computador no está conectado a NÚCLEO de la oficina")
            })
    }
}

#[derive(Debug, Serialize)]
pub struct OfficeView {
    /// Está emparejado con un computador central.
    pub linked: bool,
    pub business: Option<String>,
    /// Nombre del computador central y su dirección en la red.
    pub central: Option<String>,
    pub address: Option<String>,
    /// Usuario con que se entró, si hay una sesión abierta.
    pub username: Option<String>,
    pub display_name: Option<String>,
    /// Nombre de este computador (para proponerlo al conectarse).
    pub computer: String,
}

fn view(c: &OfficeClient) -> OfficeView {
    let link = c.link.lock().ok().and_then(|l| l.clone());
    let login = c.login.lock().ok().and_then(|l| l.clone());
    OfficeView {
        linked: link.is_some(),
        business: link.as_ref().map(|l| l.business.clone()),
        central: link.as_ref().map(|l| l.central.clone()),
        address: link.as_ref().map(|l| l.address.clone()),
        username: login.as_ref().map(|l| l.username.clone()),
        display_name: login.as_ref().map(|l| l.display_name.clone()),
        computer: computer_name(),
    }
}

fn computer_name() -> String {
    ["COMPUTERNAME", "HOSTNAME"]
        .iter()
        .find_map(|k| std::env::var(k).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Computador".into())
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> CmdResult<T> + Send + 'static,
) -> CmdResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| CommandError::validation(e.to_string()))?
}

#[tauri::command]
pub fn office_status(client: State<'_, Arc<OfficeClient>>) -> OfficeView {
    view(&client)
}

/// Se conecta al computador central con el código de un solo uso que muestra el central.
#[tauri::command]
pub async fn office_join(
    client: State<'_, Arc<OfficeClient>>,
    code: String,
    name: String,
) -> CmdResult<OfficeView> {
    let c = client.inner().clone();
    blocking(move || {
        let mut b = [0u8; 16];
        getrandom::fill(&mut b).map_err(|e| CommandError::validation(e.to_string()))?;
        let link = sync_net::office_pair(&code, &HEXLOWER.encode(&b), &name)?;
        c.save(&link)?;
        *c.link
            .lock()
            .map_err(|_| CommandError::validation("conexión bloqueada"))? = Some(link);
        *c.login
            .lock()
            .map_err(|_| CommandError::validation("conexión bloqueada"))? = None;
        Ok(view(&c))
    })
    .await
}

#[tauri::command]
pub async fn office_login(
    client: State<'_, Arc<OfficeClient>>,
    username: String,
    password: String,
) -> CmdResult<OfficeView> {
    let c = client.inner().clone();
    blocking(move || {
        let link = c.link()?;
        let login = sync_net::office_login(&link, &username, &password)?;
        *c.login
            .lock()
            .map_err(|_| CommandError::validation("conexión bloqueada"))? = Some(login);
        Ok(view(&c))
    })
    .await
}

#[tauri::command]
pub async fn office_logout(client: State<'_, Arc<OfficeClient>>) -> CmdResult<OfficeView> {
    let c = client.inner().clone();
    blocking(move || {
        let login = c.login.lock().ok().and_then(|mut l| l.take());
        if let (Some(l), Ok(link)) = (login, c.link()) {
            let _ = sync_net::office_call(&link, &l.token, "office_logout", Value::Null);
        }
        Ok(view(&c))
    })
    .await
}

/// Deja de usar el computador central desde este computador (borra la llave guardada).
#[tauri::command]
pub fn office_forget(client: State<'_, Arc<OfficeClient>>) -> OfficeView {
    client.forget();
    if let Ok(mut l) = client.link.lock() {
        *l = None;
    }
    if let Ok(mut l) = client.login.lock() {
        *l = None;
    }
    view(&client)
}

/// Pide al computador central una operación del programa (la interfaz pasa así todas las suyas
/// mientras trabaja conectada a la oficina).
#[tauri::command]
pub async fn office_call(
    client: State<'_, Arc<OfficeClient>>,
    cmd: String,
    args: Value,
) -> CmdResult<Value> {
    let c = client.inner().clone();
    blocking(move || {
        let link = c.link()?;
        let token = c
            .login
            .lock()
            .ok()
            .and_then(|l| l.as_ref().map(|l| l.token.clone()))
            .ok_or_else(|| {
                CommandError::remote(
                    "inicio_sesion".into(),
                    "Entra con tu usuario al NÚCLEO de la oficina.".into(),
                )
            })?;
        match sync_net::office_call(&link, &token, &cmd, args)? {
            OfficeReply::Done(v) => Ok(v),
            OfficeReply::Failed { code, message } => {
                if code == "inicio_sesion"
                    && let Ok(mut l) = c.login.lock()
                {
                    *l = None;
                }
                Err(CommandError::remote(code, message))
            }
        }
    })
    .await
}

/* ───────────── Claude en un computador conectado a la oficina (D-OFICINA-02) ───────────── */

/// Mensaje cuando el computador central es de una versión que todavía no sabe atender esto.
fn central_too_old(e: &CommandError, what: &str) -> Option<String> {
    // Un central anterior no conoce el pedido: lo rechaza como «operación desconocida» o como algo
    // que «se hace en el computador central».
    (e.code() == "central" || e.text().contains("operación desconocida")).then(|| {
        format!(
            "El computador central tiene una versión de NÚCLEO que todavía no permite {what}. Actualiza primero NÚCLEO en el computador central."
        )
    })
}

/// El Claude de este computador pide una herramienta mientras se trabaja conectado a la oficina:
/// la compuerta es la del computador central. `None`: este computador no está en una sesión con la
/// oficina (rige el negocio de aquí). `Some(Ok(id))`: pasó y quedó anotada en el central.
pub fn agent_begin<R: Runtime>(
    app: &AppHandle<R>,
    registry: &nucleo_app::agentic::ToolRegistry,
    tool: &str,
    args: &Value,
) -> Option<Result<i64, String>> {
    use tauri::Manager;
    let client = app.try_state::<Arc<OfficeClient>>()?;
    client.session()?;
    // Una herramienta que no existe no viaja.
    if registry.get(tool).is_none() {
        return Some(Err(format!("No existe la herramienta «{tool}».")));
    }
    let asked = client.ask(
        "office_agent_begin",
        serde_json::json!({ "tool": tool, "args": args }),
    );
    Some(match asked {
        Ok(v) => v
            .get("id")
            .and_then(Value::as_i64)
            .ok_or_else(|| "El computador central respondió algo inesperado.".to_string()),
        Err(e) => Err(central_too_old(&e, "usar Claude desde otro computador")
            .unwrap_or_else(|| e.text().to_string())),
    })
}

/// Cierra en el central la llamada abierta con [`agent_begin`].
pub fn agent_end<R: Runtime>(app: &AppHandle<R>, id: i64, ok: bool, detail: &str) {
    use tauri::Manager;
    if let Some(client) = app.try_state::<Arc<OfficeClient>>() {
        let _ = client.ask(
            "office_agent_end",
            serde_json::json!({ "id": id, "ok": ok, "detail": detail }),
        );
    }
}

fn central_access(c: &OfficeClient) -> CmdResult<(bool, String, String)> {
    let v = c.ask("office_agent_status", Value::Null).map_err(|e| {
        match central_too_old(&e, "usar Claude desde otro computador") {
            Some(m) => CommandError::validation(m),
            None => e,
        }
    })?;
    Ok((
        v.get("enabled").and_then(Value::as_bool).unwrap_or(false),
        v.get("level")
            .and_then(Value::as_str)
            .unwrap_or("ver")
            .to_string(),
        v.get("business")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
    ))
}

/// Configuración → Claude en un computador conectado a la oficina: el acceso del negocio (lo decide
/// el central) y la conexión de este computador con su app de Claude.
#[tauri::command]
pub async fn office_agent_view<R: Runtime>(
    app: AppHandle<R>,
    client: State<'_, Arc<OfficeClient>>,
    agent: State<'_, Arc<crate::agent::AgentState>>,
) -> CmdResult<crate::agent::AgentView> {
    let (c, a) = (client.inner().clone(), agent.inner().clone());
    blocking(move || Ok(a.office_view(&app, central_access(&c)?))).await
}

/// Enciende o apaga la conexión de este computador con la app de Claude. Lo que Claude puede hacer
/// en el negocio se sigue decidiendo en el computador central.
#[tauri::command]
pub async fn office_agent_set<R: Runtime>(
    app: AppHandle<R>,
    client: State<'_, Arc<OfficeClient>>,
    agent: State<'_, Arc<crate::agent::AgentState>>,
    enabled: bool,
) -> CmdResult<crate::agent::AgentView> {
    let (c, a) = (client.inner().clone(), agent.inner().clone());
    blocking(move || {
        let central = central_access(&c)?;
        a.set_bridge(&app, enabled);
        Ok(a.office_view(&app, central))
    })
    .await
}

/* ───────────── Actualizar con el programa del central (D-OFICINA-03) ───────────── */

/// Lo que ve la persona: si el central tiene otro programa y cuál.
#[derive(Debug, Serialize)]
pub struct UpdateView {
    /// El programa del central es distinto del de este computador y se puede copiar.
    pub available: bool,
    pub central_version: String,
    pub my_version: String,
    /// Por qué no se puede, cuando no se puede (por ejemplo, otro sistema operativo).
    pub note: Option<String>,
}

/// Pide algo del programa al central. Sirve antes de entrar con usuario: basta estar conectado.
fn ask_program(c: &OfficeClient, cmd: &str, args: Value) -> CmdResult<Value> {
    let link = c.link()?;
    let token = c
        .login
        .lock()
        .ok()
        .and_then(|l| l.as_ref().map(|l| l.token.clone()))
        .unwrap_or_default();
    match sync_net::office_call(&link, &token, cmd, args)? {
        OfficeReply::Done(v) => Ok(v),
        OfficeReply::Failed { code, message } => {
            let e = CommandError::remote(code, message);
            // Un central anterior no conoce este pedido: responde «se hace en el central» o pide
            // iniciar sesión, según por dónde lo rechace.
            Err(
                match central_too_old(&e, "enviar su programa a otro computador") {
                    Some(m) => CommandError::validation(m),
                    None => e,
                },
            )
        }
    }
}

fn central_program(c: &OfficeClient) -> CmdResult<crate::update::ProgramInfo> {
    serde_json::from_value(ask_program(c, "office_program_info", Value::Null)?).map_err(|_| {
        CommandError::validation(
            "El computador central respondió algo inesperado sobre su programa.",
        )
    })
}

fn update_view(
    mine: &crate::update::ProgramInfo,
    central: &crate::update::ProgramInfo,
) -> UpdateView {
    let same = mine.sha256 == central.sha256;
    let platform = mine.same_platform(central);
    UpdateView {
        available: !same && platform,
        central_version: central.version.clone(),
        my_version: mine.version.clone(),
        note: (!same && !platform).then(|| {
            "El computador central usa otro sistema operativo: su programa no sirve en este computador. Instala aquí la versión nueva con el instalador.".into()
        }),
    }
}

/// ¿El computador central tiene otra versión de NÚCLEO?
#[tauri::command]
pub async fn office_update_check(client: State<'_, Arc<OfficeClient>>) -> CmdResult<UpdateView> {
    let c = client.inner().clone();
    blocking(move || {
        let central = central_program(&c)?;
        let (_, mine) = crate::update::own().map_err(CommandError::validation)?;
        Ok(update_view(&mine, &central))
    })
    .await
}

/// Trae el programa del computador central, lo comprueba y lo deja en lugar del que está en
/// `path` (el de este computador). `progress(traído, total)` avisa el avance.
pub(crate) fn bring_program(
    c: &OfficeClient,
    path: &std::path::Path,
    progress: impl Fn(u64, u64),
) -> CmdResult<UpdateView> {
    use std::io::Write;
    let central = central_program(c)?;
    let mine = crate::update::info_of(path).map_err(|e| CommandError::validation(e.to_string()))?;
    let view = update_view(&mine, &central);
    if !view.available {
        return Err(CommandError::validation(view.note.unwrap_or_else(|| {
            "Este computador ya tiene la misma versión que el computador central.".into()
        })));
    }
    let (fresh, _) = crate::update::staging(path);
    let fetch = || -> CmdResult<()> {
        let mut out = std::fs::File::create(&fresh).map_err(|e| {
            CommandError::validation(format!(
                "No se pudo escribir en la carpeta de NÚCLEO ({e}). Instala la versión nueva con el instalador."
            ))
        })?;
        let mut done = 0u64;
        while done < central.size {
            let part = ask_program(
                c,
                "office_program_chunk",
                serde_json::json!({ "offset": done }),
            )?;
            let bytes = part
                .get("data")
                .and_then(Value::as_str)
                .and_then(|d| BASE64.decode(d.as_bytes()).ok())
                .filter(|b| !b.is_empty())
                .ok_or_else(|| {
                    CommandError::validation(
                        "El programa llegó incompleto desde el computador central. Inténtalo de nuevo.",
                    )
                })?;
            out.write_all(&bytes)
                .map_err(|e| CommandError::validation(e.to_string()))?;
            done += bytes.len() as u64;
            progress(done, central.size);
        }
        out.flush()
            .map_err(|e| CommandError::validation(e.to_string()))?;
        Ok(())
    };
    let ready = fetch().and_then(|()| {
        crate::update::verify(&fresh, &central)
            .map_err(|e| CommandError::validation(capitalize(&e)))
    });
    if let Err(e) = ready {
        let _ = std::fs::remove_file(&fresh);
        return Err(e);
    }
    crate::update::swap(path, &fresh).map_err(|e| CommandError::validation(capitalize(&e)))?;
    Ok(view)
}

/// Actualiza este computador con el programa del computador central. Falta reabrir NÚCLEO
/// (`office_update_restart`).
#[tauri::command]
pub async fn office_update_apply<R: Runtime>(
    app: AppHandle<R>,
    client: State<'_, Arc<OfficeClient>>,
) -> CmdResult<UpdateView> {
    use tauri::Emitter;
    let c = client.inner().clone();
    blocking(move || {
        let (path, _) = crate::update::own().map_err(CommandError::validation)?;
        let view = bring_program(&c, &path, |done, total| {
            let _ = app.emit(
                "office://actualizacion",
                serde_json::json!({ "done": done, "total": total }),
            );
        })?;
        if let Ok(mut r) = c.restart_to.lock() {
            *r = Some(path);
        }
        Ok(view)
    })
    .await
}

/// Reabre NÚCLEO con el programa recién traído y cierra este.
#[tauri::command]
pub fn office_update_restart<R: Runtime>(
    app: AppHandle<R>,
    client: State<'_, Arc<OfficeClient>>,
    agent: State<'_, Arc<crate::agent::AgentState>>,
) -> CmdResult<()> {
    let path = client
        .restart_to
        .lock()
        .ok()
        .and_then(|r| r.clone())
        .ok_or_else(|| CommandError::validation("No hay una actualización lista para reabrir."))?;
    // El servidor local de Claude se cierra antes: el NÚCLEO nuevo abre el suyo.
    agent.shutdown();
    std::process::Command::new(&path).spawn().map_err(|e| {
        CommandError::validation(format!(
            "NÚCLEO ya quedó actualizado, pero no se pudo reabrir solo ({e}). Ciérralo y ábrelo de nuevo."
        ))
    })?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_agente_de_otro_computador_cuenta_mientras_trabaja_y_unos_segundos_mas() {
        let now = Instant::now();
        let later = |s: u64| now + Duration::from_secs(s);
        let mut t = AgentTrack::default();
        assert!(!t.active(now), "sin llamadas, es la persona");
        // Llamada abierta: del agente, salvo que haya quedado colgada.
        t.open = Some((7, now));
        assert!(t.active(later(60)));
        assert!(
            !t.active(later(AGENT_STALE.as_secs() + 1)),
            "una llamada colgada deja de contar"
        );
        // Cerrada: sigue unos segundos y después vuelve a ser la persona.
        t.open = None;
        t.until = Some(now + nucleo_app::agentic::AGENT_GRACE);
        assert!(t.active(now));
        assert!(!t.active(now + nucleo_app::agentic::AGENT_GRACE + Duration::from_millis(1)));
        // La lectura de contenido de terceros se recuerda un rato.
        assert_eq!(t.external_recent(now), None);
        t.external = Some((now, "correo_leer".into()));
        assert_eq!(t.external_recent(later(60)).as_deref(), Some("correo_leer"));
        assert_eq!(
            t.external_recent(now + nucleo_app::agentic::EXTERNAL_WINDOW + Duration::from_secs(1)),
            None
        );
    }

    #[test]
    fn un_central_anterior_se_explica() {
        let old = CommandError::remote(
            "validacion".into(),
            "operación desconocida: office_agent_status".into(),
        );
        let m = central_too_old(&old, "usar Claude desde otro computador").unwrap();
        assert!(m.contains("Actualiza primero NÚCLEO en el computador central"));
        let other = CommandError::remote("sin_permiso".into(), "No tienes permiso".into());
        assert!(central_too_old(&other, "x").is_none());
    }
}
