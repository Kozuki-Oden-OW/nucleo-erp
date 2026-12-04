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
        let (company, user_uid) = match self.tickets.lock() {
            Ok(t) => match t.get(token).filter(|t| t.device == device) {
                Some(t) => (t.company.clone(), t.user_uid.clone()),
                None => return Self::failed("inicio_sesion", RELOGIN),
            },
            Err(_) => return Self::failed("interno", "sesiones bloqueadas"),
        };
        if let Some(why) = crate::office_dispatch::not_served(cmd) {
            return Self::failed("central", not_served_message(why));
        }
        // El usuario se vuelve a leer en cada operación: si lo desactivan, le cambian los permisos
        // o quitan el computador, rige de inmediato.
        let actor = {
            let Ok(guard) = self.session.lock() else {
                return Self::failed("interno", "sesión bloqueada");
            };
            let Some(s) = guard.as_ref() else {
                return Self::failed("oficina", NO_SESSION);
            };
            if s.uid() != company
                || s.sync_peer_role(device).ok().flatten().as_deref() != Some("computador")
            {
                return Self::failed("inicio_sesion", RELOGIN);
            }
            match s.office_actor(&user_uid) {
                Ok(a) => a,
                Err(_) => return Self::failed("inicio_sesion", RELOGIN),
            }
        };
        let r = nucleo_app::auth::act_as(actor, || {
            crate::office_dispatch::dispatch(&self.app, cmd, args)
        });
        match r {
            Ok(v) => OfficeReply::Done(v),
            Err(e) => OfficeReply::Failed {
                code: e.code().into(),
                message: e.text().into(),
            },
        }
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
