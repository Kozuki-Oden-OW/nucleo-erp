//! Modo oficina (docs/OFICINA.md, D-OFICINA-01): otro computador de la red se empareja con el
//! central con el código de un solo uso, entra con un usuario del negocio y cada operación la
//! atiende el central con ese usuario (sus permisos y su nombre en la auditoría), sin cambiar
//! quién opera en el central. Aquí «la red» es la propia máquina, con un servidor real.
//!
//! El despacho de los comandos de Tauri lo prueba la aplicación de escritorio; aquí el anfitrión de
//! prueba atiende dos operaciones con los mismos casos de uso.

use nucleo_app::auth::act_as;
use nucleo_app::core_ops::NewUser;
use nucleo_app::sync_net::{
    self, OfficeLink, OfficeLogin, OfficeReply, PairReply, PairRequest, SyncHost, SyncServer,
};
use nucleo_app::sync_ops::{SyncPackage, SyncReport};
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore, NewCustomer};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};

type Shared = Arc<Mutex<Option<CompanySession>>>;

/// Anfitrión de prueba: lo mismo que hace el de escritorio (office.rs), con dos operaciones.
struct Host {
    session: Shared,
    tickets: Mutex<HashMap<String, (String, String)>>,
}

impl SyncHost for Host {
    fn peer_key(&self, d: &str) -> Option<Vec<u8>> {
        self.session.peer_key(d)
    }
    fn pair(&self, r: &PairRequest, k: &[u8; 32]) -> Result<PairReply, String> {
        self.session.pair(r, k)
    }
    fn exchange(&self, p: &SyncPackage) -> Result<(SyncPackage, SyncReport), String> {
        self.session.exchange(p)
    }
    fn office_login(&self, device: &str, u: &str, p: &str) -> Result<OfficeLogin, String> {
        let mut g = self.session.lock().unwrap();
        let s = g.as_mut().unwrap();
        assert_eq!(
            s.sync_peer_role(device).unwrap().as_deref(),
            Some("computador")
        );
        let a = s
            .office_login(u, p, "Computador de ventas")
            .map_err(|e| e.to_string())?;
        let token = format!("t-{}", a.uid);
        self.tickets
            .lock()
            .unwrap()
            .insert(token.clone(), (device.into(), a.uid.clone()));
        let business = act_as(a.clone(), || s.business().unwrap().name);
        Ok(OfficeLogin {
            token,
            username: a.username,
            display_name: a.display_name,
            business,
        })
    }
    fn office_call(&self, device: &str, token: &str, cmd: &str, args: Value) -> OfficeReply {
        let Some((d, user)) = self.tickets.lock().unwrap().get(token).cloned() else {
            return OfficeReply::Failed {
                code: "inicio_sesion".into(),
                message: "entra de nuevo".into(),
            };
        };
        assert_eq!(d, device);
        let actor = {
            let g = self.session.lock().unwrap();
            let s = g.as_ref().unwrap();
            if s.sync_peer_role(device).unwrap().as_deref() != Some("computador") {
                return OfficeReply::Failed {
                    code: "inicio_sesion".into(),
                    message: "quitado".into(),
                };
            }
            s.office_actor(&user).unwrap()
        };
        let session = self.session.clone();
        let r = act_as(actor, || {
            let mut g = session.lock().unwrap();
            let s = g.as_mut().unwrap();
            match cmd {
                "add_customer" => s
                    .add_customer(&NewCustomer {
                        name: args["name"].as_str().unwrap().into(),
                        ..Default::default()
                    })
                    .map(|c| json!(c.name)),
                "list_users" => s.list_users().map(|u| json!(u.len())),
                "whoami" => Ok(json!(s.current_user().map(|u| u.username))),
                _ => unreachable!(),
            }
        });
        match r {
            Ok(v) => OfficeReply::Done(v),
            Err(e) => OfficeReply::Failed {
                code: e.code().into(),
                message: e.to_string(),
            },
        }
    }
}

struct Central {
    _dir: tempfile::TempDir,
    _app: AppService,
    session: Shared,
    server: SyncServer,
}

impl Central {
    fn with<T>(&self, f: impl FnOnce(&mut CompanySession) -> T) -> T {
        f(self.session.lock().unwrap().as_mut().unwrap())
    }
}

fn central() -> Central {
    let dir = tempfile::tempdir().unwrap();
    let mut app = AppService::open(dir.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Data Logger Chile", BusinessProfile::Empresa)
        .unwrap();
    let mut s = app.open_company(&c.company.uid).unwrap();
    s.sync_set_role("escritorio").unwrap();
    s.sync_prepare_pairing().unwrap();
    let session: Shared = Arc::new(Mutex::new(Some(s)));
    let host = Arc::new(Host {
        session: session.clone(),
        tickets: Mutex::new(HashMap::new()),
    });
    let bind: SocketAddr = "127.0.0.1:0".parse().unwrap();
    let server = SyncServer::start(host, bind).unwrap();
    Central {
        _dir: dir,
        _app: app,
        session,
        server,
    }
}

fn join(c: &Central) -> OfficeLink {
    let code = c.server.begin_pairing().unwrap().code;
    sync_net::office_pair(&code, "pc-ventas", "Computador de ventas").unwrap()
}

/// Dueño con contraseña (activa el inicio de sesión) y una vendedora.
fn users(c: &Central) {
    c.with(|s| {
        let owner = s.list_users().unwrap()[0].uid.clone();
        s.set_password(&owner, Some("clave-del-dueno")).unwrap();
        s.create_user(&NewUser {
            username: "maria".into(),
            display_name: "María López".into(),
            roles: vec!["ventas".into()],
            password: Some("clave-de-maria".into()),
        })
        .unwrap();
        // En el central se cierra la sesión: queda pidiendo usuario.
        s.logout().unwrap();
    });
}

fn call(link: &OfficeLink, l: &OfficeLogin, cmd: &str, args: Value) -> OfficeReply {
    sync_net::office_call(link, &l.token, cmd, args).unwrap()
}

#[test]
fn otro_computador_entra_con_su_usuario_y_opera_con_sus_permisos() {
    let c = central();
    let link = join(&c);
    assert_eq!(link.business, "Data Logger Chile");
    let peers = c.with(|s| s.sync_peers().unwrap());
    assert!(
        peers
            .iter()
            .any(|p| p.device_uid == "pc-ventas" && p.role == "computador")
    );

    // Sin contraseñas no se puede entrar desde otro computador: se explica qué hacer.
    let e = sync_net::office_login(&link, "dueno", "x")
        .unwrap_err()
        .to_string();
    assert!(e.contains("Usuarios y roles"), "{e}");

    users(&c);
    assert!(sync_net::office_login(&link, "maria", "equivocada").is_err());
    let maria = sync_net::office_login(&link, "maria", "clave-de-maria").unwrap();
    assert_eq!(maria.display_name, "María López");

    // Opera como María: crea un cliente y no puede gestionar usuarios.
    assert_eq!(
        call(
            &link,
            &maria,
            "add_customer",
            json!({ "name": "Alphalab SpA" })
        ),
        OfficeReply::Done(json!("Alphalab SpA"))
    );
    assert_eq!(
        call(&link, &maria, "whoami", Value::Null),
        OfficeReply::Done(json!("maria"))
    );
    match call(&link, &maria, "list_users", Value::Null) {
        OfficeReply::Failed { code, .. } => assert_eq!(code, "sin_permiso"),
        other => panic!("{other:?}"),
    }

    // En el central sigue operando quien estaba (aquí nadie inició sesión: lo pide).
    c.with(|s| {
        assert!(s.login_required());
        s.login("dueno", "clave-del-dueno").unwrap();
        let log = s.audit_log("", None).unwrap();
        assert!(
            log.iter()
                .any(|a| a.user_name == "maria" && a.entity == "cliente"),
            "el cliente lo creó María: {log:?}"
        );
        assert!(
            log.iter().any(|a| a.action == "sesion.iniciar"
                && a.reason
                    .as_deref()
                    .is_some_and(|r| r.contains("Computador de ventas"))),
            "la auditoría anota desde qué computador entró"
        );
        assert_eq!(s.current_user().unwrap().username, "dueno");
    });
}

#[test]
fn un_computador_quitado_ya_no_opera() {
    let c = central();
    let link = join(&c);
    users(&c);
    let maria = sync_net::office_login(&link, "maria", "clave-de-maria").unwrap();
    c.with(|s| {
        s.login("dueno", "clave-del-dueno").unwrap();
        assert_eq!(
            s.sync_peer_role("pc-ventas").unwrap().as_deref(),
            Some("computador")
        );
        s.sync_revoke("pc-ventas").unwrap();
    });
    match sync_net::office_call(&link, &maria.token, "whoami", Value::Null) {
        Err(e) => assert!(e.to_string().contains("conéctalo de nuevo"), "{e}"),
        Ok(OfficeReply::Failed { code, .. }) => assert_eq!(code, "inicio_sesion"),
        Ok(other) => panic!("{other:?}"),
    }
}

#[test]
fn act_as_no_se_filtra_a_otros_hilos_ni_queda_puesto() {
    let c = central();
    users(&c);
    let maria = c.with(|s| {
        let u = s.list_users();
        assert!(u.is_err(), "sin sesión iniciada no se ve nada");
        s.office_login("maria", "clave-de-maria", "pc").unwrap()
    });
    let dentro = act_as(maria, || c.with(|s| s.current_user().map(|u| u.username)));
    assert_eq!(dentro.as_deref(), Some("maria"));
    let fuera = c.with(|s| s.current_user());
    assert!(
        fuera.is_none(),
        "al terminar vuelve quien operaba en el central"
    );
}
