//! Lo que el asistente recuerda de un día para otro: conversaciones por persona, el resumen que
//! acompaña una conversación nueva, los procedimientos del negocio y las pasadas que se retoman.

use super::*;
use crate::core_ops::NewUser;
use crate::{AppService, BusinessProfile, MemoryKeyStore};
use serde_json::json;

fn world() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Laboratorio Uno", BusinessProfile::Empresa)
        .unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
    (data, app, s)
}

fn turn(chat: Option<&str>, ask: &str, answer: &str) -> TurnInput {
    TurnInput {
        chat_uid: chat.map(Into::into),
        ask: ask.into(),
        answer: answer.into(),
        actions: vec![TurnAction {
            name: "listar_ventas".into(),
            status: "ok".into(),
        }],
        cost_nano: 120_000,
        ended: "listo".into(),
        messages: json!([{ "role": "user", "content": ask }, { "role": "assistant", "content": answer }]),
    }
}

/// Mueve lo guardado hacia atrás, como si hubiera pasado otro día.
fn back(s: &CompanySession, uid: &str, days: i64) {
    let conn = s.db.conn();
    conn.execute(
        "UPDATE assistant_turns SET day = date(day, ?2), at = strftime('%Y-%m-%dT%H:%M:%SZ', at, ?2)
          WHERE chat_id = (SELECT id FROM assistant_chats WHERE uid = ?1)",
        (uid, format!("-{days} days")),
    )
    .unwrap();
    conn.execute(
        "UPDATE assistant_chats SET last_at = strftime('%Y-%m-%dT%H:%M:%SZ', last_at, ?2) WHERE uid = ?1",
        (uid, format!("-{days} days")),
    )
    .unwrap();
}

#[test]
fn recuerda_lo_conversado_en_dias_anteriores() {
    let (_d, _a, mut s) = world();
    assert_eq!(s.assistant_recall("").unwrap(), "");
    let ayer = s
        .assistant_chat_save(&turn(
            None,
            "Revisa el pedido de Clínica Andes",
            "Quedó listo VEN-000012: falta la factura.",
        ))
        .unwrap();
    assert_eq!(
        s.assistant_chat_save(&turn(
            Some(&ayer),
            "¿Y el despacho?",
            "Sale mañana por Bluexpress."
        ))
        .unwrap(),
        ayer
    );
    back(&s, &ayer, 1);
    let hoy = s
        .assistant_chat_save(&turn(None, "Hola", "¿En qué te ayudo?"))
        .unwrap();
    assert_ne!(hoy, ayer);

    // Una conversación nueva parte sabiendo lo de ayer; la que está en curso no se repite.
    let r = s.assistant_recall(&hoy).unwrap();
    assert!(r.contains("ayer"), "{r}");
    assert!(r.contains("Clínica Andes") && r.contains("Sale mañana por Bluexpress"));
    assert!(!r.contains("¿En qué te ayudo?"));
    // Lo más reciente va primero.
    assert!(r.find("¿Y el despacho?").unwrap() < r.find("Clínica Andes").unwrap());

    // Se busca por palabras (todas), por día y por número, y se retoma con su contenido.
    let h = s.assistant_history("factura andes", "", 0).unwrap();
    assert!(h.contains("VEN-000012"), "{h}");
    assert!(
        s.assistant_history("factura marte", "", 0)
            .unwrap()
            .contains("No hay conversaciones")
    );
    assert!(s.assistant_history("", "29-12-2026", 0).is_err());
    let chat = s.assistant_chat(&ayer).unwrap();
    assert_eq!(chat.list.len(), 2);
    assert_eq!(chat.head.title, "Revisa el pedido de Clínica Andes");
    assert_eq!(chat.messages[0]["content"], "¿Y el despacho?");
    let one = s.assistant_history("", "", chat.list[0].id).unwrap();
    assert!(one.contains("PIDIERON: Revisa el pedido"));
    assert_eq!(s.assistant_chats("bluexpress", 10).unwrap().len(), 1);
    assert_eq!(s.assistant_chats("", 10).unwrap().len(), 2);

    // El agente no borra lo que se le pidió; la persona sí.
    s.set_via_agent(true);
    assert!(s.assistant_chat_delete(&ayer).is_err());
    s.set_via_agent(false);
    s.assistant_chat_delete(&ayer).unwrap();
    assert!(!s.assistant_recall(&hoy).unwrap().contains("Andes"));
    assert_eq!(
        s.db.conn()
            .query_row("SELECT count(*) FROM assistant_turns", [], |r| r
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
}

#[test]
fn tapa_claves_y_no_mezcla_personas() {
    let (_d, _a, mut s) = world();
    let me = s.current_user().unwrap();
    s.set_password(&me.uid, Some("dueno-seguro-1")).unwrap();
    s.create_user(&NewUser {
        username: "vendedora".into(),
        display_name: "Vendedora".into(),
        roles: vec!["ventas".into()],
        password: Some("ventas-2026".into()),
    })
    .unwrap();
    let mia = s
        .assistant_chat_save(&turn(
            None,
            "Entra al portal, la clave: Secreta123 y dime el saldo",
            "Eso no lo escribo yo.",
        ))
        .unwrap();
    let saved = s.assistant_chat(&mia).unwrap();
    assert!(
        !saved.list[0].ask.contains("Secreta123"),
        "{:?}",
        saved.list
    );
    assert!(!saved.messages.to_string().contains("Secreta123"));

    s.login("vendedora", "ventas-2026").unwrap();
    assert!(s.assistant_chats("", 50).unwrap().is_empty());
    assert!(s.assistant_chat(&mia).is_err());
    assert_eq!(s.assistant_recall("").unwrap(), "");
    assert!(s.assistant_history("", "", saved.list[0].id).is_err());
    assert!(s.assistant_chat_delete(&mia).is_err());
    // Con la conversación de otra persona empieza una propia: no escribe en la ajena.
    let suya = s
        .assistant_chat_save(&turn(Some(&mia), "Hola", "Hola"))
        .unwrap();
    assert_ne!(suya, mia);
}

#[test]
fn guarda_los_procedimientos_que_se_le_explican() {
    let (_d, _a, mut s) = world();
    let text = "1. Lee las cuatro casillas.\n2. Revisa WhatsApp.\n3. Entrega los pedidos en una tabla aparte.";
    s.set_via_agent(true);
    let p = s
        .assistant_procedure_save("Pasada Diaria", "Pasada completa del negocio", text)
        .unwrap();
    assert_eq!(p.name, "pasada-diaria");
    assert!(p.updated_by.contains("(Claude)"), "{}", p.updated_by);
    // El mismo nombre se reemplaza, no se duplica.
    s.assistant_procedure_save(
        "pasada-diaria",
        "Pasada completa",
        &format!("{text}\n4. Revisa el banco."),
    )
    .unwrap();
    let all = s.assistant_procedures().unwrap();
    assert_eq!(all.len(), 1);
    assert!(all[0].text.ends_with("4. Revisa el banco."));
    // Ni claves ni cuentas, ni vacíos.
    assert!(
        s.assistant_procedure_save(
            "pago",
            "Pagar al proveedor",
            "Transfiere siempre a la cuenta 1234 5678 9012 3456 del banco"
        )
        .is_err()
    );
    assert!(s.assistant_procedure_save("x", "Algo", "corto").is_err());
    // Los borra la persona.
    assert!(s.assistant_procedure_delete("pasada-diaria").is_err());
    s.set_via_agent(false);
    s.assistant_procedure_delete("pasada-diaria").unwrap();
    assert!(s.assistant_procedures().unwrap().is_empty());
}

fn step(id: &str, state: &str, result: &str) -> PassStep {
    PassStep {
        id: id.into(),
        label: id.into(),
        state: state.into(),
        result: result.into(),
    }
}

#[test]
fn la_pasada_se_guarda_paso_a_paso_y_se_recuerda() {
    let (_d, _a, mut s) = world();
    assert!(s.assistant_pass_start("", &[], "").is_err());
    let p = s
        .assistant_pass_start(
            "pasada completa",
            &[
                step("correos", "pendiente", ""),
                step("banco", "pendiente", ""),
            ],
            "",
        )
        .unwrap();
    assert_eq!(p.status, "en_curso");
    let mut save = PassSave {
        status: "en_curso".into(),
        extra: p.extra.clone(),
        steps: vec![
            step("correos", "listo", "Dos correos de clientes."),
            step("banco", "pendiente", ""),
        ],
        proposals: vec![PassProposal {
            id: 1,
            kind: "respuesta".into(),
            title: "Responder a Clínica Andes".into(),
            tool: Some("correo_responder".into()),
            args: json!({ "correo": 12, "texto": "Hola" }),
            state: "propuesta".into(),
            ..Default::default()
        }],
        report: String::new(),
        cost_nano: 5,
    };
    s.assistant_pass_save(&p.uid, &save).unwrap();
    // Al volver a abrir, sigue donde quedó, con sus propuestas.
    let again = &s.assistant_passes(5).unwrap()[0];
    assert_eq!(again.steps[0].state, "listo");
    assert_eq!(again.proposals[0].args["correo"], 12);
    let r = s.assistant_recall("").unwrap();
    assert!(
        r.contains("sin terminar") && r.contains("No se revisó: banco"),
        "{r}"
    );
    assert!(r.contains("Responder a Clínica Andes"), "{r}");

    save.status = "lista".into();
    save.steps[1] = step("banco", "listo", "Sin novedades.");
    save.proposals[0].state = "hecha".into();
    s.assistant_pass_save(&p.uid, &save).unwrap();
    let r = s.assistant_recall("").unwrap();
    assert!(r.contains("terminada") && !r.contains("esperando"), "{r}");
    save.status = "otra".into();
    assert!(s.assistant_pass_save(&p.uid, &save).is_err());

    // Empezar otra deja detenida la que estaba a medias.
    let a = s
        .assistant_pass_start("", &[step("correos", "pendiente", "")], "")
        .unwrap();
    s.assistant_pass_start("", &[step("correos", "pendiente", "")], "")
        .unwrap();
    assert_eq!(s.assistant_pass(&a.uid).unwrap().status, "detenida");
}

#[test]
fn lo_viejo_se_borra_solo_al_abrir() {
    let (_d, app, mut s) = world();
    let uid = s
        .assistant_chat_save(&turn(None, "Algo de hace meses", "Listo"))
        .unwrap();
    back(&s, &uid, 200);
    let nueva = s
        .assistant_chat_save(&turn(None, "Algo de hoy", "Listo"))
        .unwrap();
    let company = s.uid().to_string();
    drop(s);
    let s = app.open_company(&company).unwrap();
    let left = s.assistant_chats("", 10).unwrap();
    assert_eq!(left.len(), 1);
    assert_eq!(left[0].uid, nueva);
}

#[test]
fn nombres_fechas_y_recortes() {
    assert_eq!(
        slug("Pasada completa — Señal N° 1"),
        "pasada-completa-senal-n-1"
    );
    assert_eq!(when("2026-12-28", "2026-12-29"), "ayer 28-12-2026");
    assert_eq!(when("2026-12-29", "2026-12-29"), "hoy");
    assert_eq!(when("2026-12-20", "2026-12-29"), "20-12-2026");
    assert_eq!(cut("uno  dos\ntres", 50), "uno dos tres");
    assert_eq!(cut("uno dos tres", 6), "uno d…");
    assert_eq!(like("50%_x"), "%50\\%\\_x%");
}
