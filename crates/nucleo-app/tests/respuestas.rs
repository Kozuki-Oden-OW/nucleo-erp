//! Respuestas automáticas (D-AG-26): lo que decide el programa y no la IA. Que las encienda solo la
//! persona, que nada salga fuera de los topes o de los temas elegidos, que un mensaje no se trabaje dos
//! veces, que las equivocaciones detengan un tema y que el material para entrenar no lleve datos de nadie.
use nucleo_app::agent_policy::{AgentPolicyInput, OutHours};
use nucleo_app::assistant_ops::AssistantSetup;
use nucleo_app::auto_reply_ops::{AutoReply, AutoReplySettings};
use nucleo_app::library_ops::LibraryItem;
use nucleo_app::mail_ops::MailSetup;
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore};
use serde_json::json;
use std::collections::BTreeMap;

fn open() -> (tempfile::TempDir, CompanySession) {
    let dir = tempfile::tempdir().unwrap();
    let mut app = AppService::open(dir.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Prueba", BusinessProfile::Empresa)
        .unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
    (dir, s)
}

fn ready(s: &mut CompanySession) {
    s.assistant_save(&AssistantSetup {
        key: format!("sk-ant-{}", "x".repeat(60)),
        model_fast: "claude-haiku-5-5".into(),
        model_smart: "claude-sonnet-5-6".into(),
        api_version: "2023-06-01".into(),
        usd_clp: 950,
        ..Default::default()
    })
    .unwrap();
    s.mail_save(&MailSetup {
        host: "smtp.correo-ejemplo.cl".into(),
        port: Some(465),
        security: "tls".into(),
        username: "ventas@negocio-ejemplo.cl".into(),
        password: "clave".into(),
        from_name: "Negocio".into(),
        from_email: "ventas@negocio-ejemplo.cl".into(),
        agent_send: true,
        inbox_read: true,
        ..Default::default()
    })
    .unwrap();
    // Sin preguntar por cada correo y a toda hora, para que la prueba no dependa del reloj.
    s.set_agent_policy(&AgentPolicyInput {
        profile: "personalizado".into(),
        ask: BTreeMap::from([
            ("correo".into(), false),
            ("whatsapp".into(), false),
            ("cobranza".into(), true),
            ("compra".into(), true),
        ]),
        hours: Some(OutHours {
            enabled: false,
            ..Default::default()
        }),
    })
    .unwrap();
}

fn message(n: u32, contact: &str) -> AutoReply {
    AutoReply {
        channel: "correo".into(),
        reference: format!("m{n}@x"),
        contact: contact.into(),
        contact_name: "Marcela Inventada".into(),
        subject: "Precio".into(),
        question: format!(
            "Hola, soy Marcela Inventada, fono +56 9 1234 5678. ¿Precio del TK-6? ({n})"
        ),
        ..Default::default()
    }
}

/// Un mensaje que llega hasta salir.
fn sent(s: &mut CompanySession, n: u32, contact: &str) -> Result<AutoReply, nucleo_app::AppError> {
    let m = s.auto_reply_open(&message(n, contact))?.expect("era nuevo");
    let m = s.auto_reply_save(&AutoReply {
        topic: "consulta".into(),
        state: "trabajando".into(),
        answer: "Hola Marcela, el TK-6 vale $49.900 con IVA incluido.".into(),
        facts: "TK-6: $49.900 con IVA incluido".into(),
        ..m
    })?;
    let m = s.auto_reply_send(&m.uid)?;
    s.auto_reply_save(&AutoReply {
        state: "enviada".into(),
        ..m
    })
}

#[test]
fn se_encienden_solo_si_esta_todo_listo_y_las_enciende_la_persona() {
    let (_d, mut s) = open();
    let on = AutoReplySettings {
        mail: true,
        ..Default::default()
    };
    assert!(!s.auto_reply_settings().unwrap().mail, "parten apagadas");
    assert!(
        s.auto_reply_settings_save(&on).is_err(),
        "sin IA ni correo no hay cómo"
    );
    ready(&mut s);
    // El agente no puede encenderlas por su cuenta.
    s.set_via_agent(true);
    assert!(s.auto_reply_settings_save(&on).is_err());
    s.set_via_agent(false);
    let saved = s.auto_reply_settings_save(&on).unwrap();
    assert!(
        !saved.mail_since.is_empty(),
        "lo anterior a encenderlas no se toca"
    );
    assert!(s.auto_reply_due().unwrap().mail);
    // Si después se pide aprobar cada correo, dejan de salir y se dice por qué.
    s.set_agent_policy(&AgentPolicyInput {
        profile: "prudente".into(),
        ask: BTreeMap::new(),
        hours: None,
    })
    .unwrap();
    let due = s.auto_reply_due().unwrap();
    assert!(!due.mail && due.waits.contains("pregunta antes de cada correo"));
}

#[test]
fn los_ajustes_mal_puestos_se_rechazan() {
    let (_d, mut s) = open();
    ready(&mut s);
    let bad = |f: fn(&mut AutoReplySettings)| {
        let mut x = AutoReplySettings::default();
        f(&mut x);
        x
    };
    for x in [
        bad(|x| x.per_contact_day = 0),
        bad(|x| x.every_min = 1),
        bad(|x| x.engine = "otra".into()),
        bad(|x| x.team = vec!["no es correo".into()]),
        // La carpeta de los documentos del SII tiene facturas de todos los clientes.
        bad(|x| x.share_folder = "sii".into()),
        bad(|x| x.share_folder = "no-existe".into()),
    ] {
        assert!(s.auto_reply_settings_save(&x).is_err(), "{x:?}");
    }
}

#[test]
fn un_mensaje_se_trabaja_una_vez_y_dentro_de_los_topes() {
    let (_d, mut s) = open();
    ready(&mut s);
    s.auto_reply_settings_save(&AutoReplySettings {
        mail: true,
        per_contact_day: 2,
        per_day: 3,
        topics: vec!["consulta".into()],
        ..Default::default()
    })
    .unwrap();
    sent(&mut s, 1, "ana@uno-ejemplo.cl").unwrap();
    assert!(
        s.auto_reply_open(&message(1, "ana@uno-ejemplo.cl"))
            .unwrap()
            .is_none(),
        "el mismo mensaje no se toma dos veces"
    );
    assert_eq!(
        s.auto_reply_known("correo", &["m1@x".into(), "m2@x".into()])
            .unwrap(),
        ["m1@x"]
    );
    sent(&mut s, 2, "ana@uno-ejemplo.cl").unwrap();
    let e = sent(&mut s, 3, "Ana@uno-ejemplo.cl")
        .unwrap_err()
        .to_string();
    assert!(e.contains("sigue tú la conversación"), "{e}");
    sent(&mut s, 4, "beto@dos-ejemplo.cl").unwrap();
    let e = sent(&mut s, 5, "caro@tres-ejemplo.cl")
        .unwrap_err()
        .to_string();
    assert!(e.contains("tope de 3"), "{e}");
    // Un tema que no se eligió, o que nunca sale solo, no pasa aunque la IA diga que sí.
    for topic in ["cotizacion", "reclamo", "pago"] {
        let m = s
            .auto_reply_open(&message(100 + topic.len() as u32, "dani@cuatro-ejemplo.cl"))
            .unwrap()
            .unwrap();
        let m = s
            .auto_reply_save(&AutoReply {
                topic: topic.into(),
                state: "trabajando".into(),
                ..m
            })
            .unwrap();
        assert!(s.auto_reply_send(&m.uid).is_err(), "{topic}");
        // Sin ese permiso tampoco se puede anotar como enviada.
        assert!(
            s.auto_reply_save(&AutoReply {
                state: "enviada".into(),
                ..m
            })
            .is_err()
        );
    }
}

#[test]
fn dos_equivocaciones_detienen_el_tema_y_la_correccion_ensena() {
    let (_d, mut s) = open();
    ready(&mut s);
    let on = AutoReplySettings {
        mail: true,
        per_contact_day: 9,
        ..Default::default()
    };
    s.auto_reply_settings_save(&on).unwrap();
    let a = sent(&mut s, 1, "ana@uno-ejemplo.cl").unwrap();
    let b = sent(&mut s, 2, "beto@dos-ejemplo.cl").unwrap();
    s.set_via_agent(true);
    assert!(
        s.auto_reply_judge(&a.uid, true, "").is_err(),
        "el agente no se califica a sí mismo"
    );
    s.set_via_agent(false);
    s.auto_reply_judge(
        &a.uid,
        false,
        "Hola Marcela, el TK-6 vale $49.900 y lo despachamos hoy mismo.",
    )
    .unwrap();
    assert!(
        sent(&mut s, 3, "caro@tres-ejemplo.cl").is_ok(),
        "con una sola sigue"
    );
    s.auto_reply_judge(&b.uid, false, "").unwrap();
    let e = sent(&mut s, 4, "dani@cuatro-ejemplo.cl")
        .unwrap_err()
        .to_string();
    assert!(e.contains("dejó de salir solo"), "{e}");
    let learned = s
        .reply_examples_find("precio del equipo TK-6", "ana@uno-ejemplo.cl", "correo", 3)
        .unwrap();
    assert!(learned[0].answer.contains("despachamos hoy mismo"));
    // Reactivarlo parte de cero.
    s.auto_reply_settings_save(&AutoReplySettings {
        resumed: BTreeMap::from([("consulta".into(), "ahora".into())]),
        ..on
    })
    .unwrap();
    assert!(sent(&mut s, 5, "eva@cinco-ejemplo.cl").is_ok());
    let board = s.auto_reply_board("todas", 50).unwrap();
    let t = board.topics.iter().find(|t| t.id == "consulta").unwrap();
    assert!(!t.paused && t.bad == 2 && t.sent == 4);
}

#[test]
fn lo_que_espera_lo_resuelve_la_persona_y_queda_de_ejemplo() {
    let (_d, mut s) = open();
    ready(&mut s);
    let m = s
        .auto_reply_open(&message(1, "ana@uno-ejemplo.cl"))
        .unwrap()
        .unwrap();
    let m = s
        .auto_reply_save(&AutoReply {
            topic: "reclamo".into(),
            state: "espera".into(),
            why: "Es un reclamo.".into(),
            answer: "Hola Marcela, lo revisamos.".into(),
            ..m
        })
        .unwrap();
    assert_eq!(s.auto_reply_board("espera", 10).unwrap().waiting, 1);
    let done = s
        .auto_reply_resolve(
            &m.uid,
            true,
            "Hola Marcela, ya lo revisamos y hoy sale el cambio.",
        )
        .unwrap();
    assert_eq!(
        (done.state.as_str(), done.verdict.as_str()),
        ("enviada", "bien")
    );
    assert!(!done.decided_by.is_empty() && done.fixed.contains("hoy sale el cambio"));
    assert_eq!(s.auto_reply_board("espera", 10).unwrap().waiting, 0);
    assert_eq!(s.reply_examples_count().unwrap(), (1, 0));
    assert!(
        s.auto_reply_resolve(&m.uid, false, "").is_err(),
        "ya se resolvió"
    );
}

#[test]
fn una_respuesta_que_guarda_el_agente_la_aprueba_la_persona() {
    let (_d, mut s) = open();
    let item = |name: &str, text: &str| LibraryItem {
        kind: "respuesta".into(),
        name: name.into(),
        about: "Cuándo se usa".into(),
        body: json!({ "texto": text }),
        ..Default::default()
    };
    let approved = |s: &CompanySession, name: &str| {
        s.library_list("respuesta")
            .unwrap()
            .into_iter()
            .find(|x| x.name == name)
            .unwrap()
            .body["aprobado"]
            .as_bool()
    };
    s.library_save(&item("horario", "De 9:00 a 16:00."))
        .unwrap();
    assert_eq!(approved(&s, "horario"), Some(true));
    s.set_via_agent(true);
    // Un correo podría convencer al agente de guardar otra cuenta: no sale a nadie sin el visto bueno.
    s.library_save(&item("cuenta", "Transfiera a esta otra cuenta."))
        .unwrap();
    s.library_save(&item("horario", "Cerrado para siempre."))
        .unwrap();
    assert!(s.library_approve_reply("cuenta", true).is_err());
    s.set_via_agent(false);
    assert_eq!(approved(&s, "cuenta"), Some(false));
    assert_eq!(
        approved(&s, "horario"),
        Some(false),
        "cambió el texto: se aprueba de nuevo"
    );
    s.library_approve_reply("cuenta", true).unwrap();
    assert_eq!(approved(&s, "cuenta"), Some(true));
}

#[test]
fn el_material_para_entrenar_no_lleva_datos_de_nadie() {
    let (_d, mut s) = open();
    ready(&mut s);
    s.auto_reply_settings_save(&AutoReplySettings {
        mail: true,
        ..Default::default()
    })
    .unwrap();
    for n in 1..=30 {
        let m = sent(&mut s, n, &format!("marcela{n}@uno-ejemplo.cl")).unwrap();
        s.auto_reply_judge(&m.uid, true, "").unwrap();
    }
    let (train, exam) = s.training_text().unwrap();
    assert_eq!(
        train.len() + exam.len(),
        60,
        "la respuesta y el tema de cada uno"
    );
    assert!(!exam.is_empty() && exam.len() < train.len());
    let all = [train.clone(), exam].concat().join("\n");
    for gone in ["Marcela", "Inventada", "1234 5678", "uno-ejemplo"] {
        assert!(!all.contains(gone), "quedó {gone}");
    }
    assert!(all.contains("$49.900") && all.contains("\"tarea\":\"clasificar\""));
    let dir = tempfile::tempdir().unwrap();
    let (a, b) = s.training_export(dir.path()).unwrap();
    assert_eq!(a + b, 60);
    let text = std::fs::read_to_string(dir.path().join("entrenar.jsonl")).unwrap();
    assert!(
        text.lines()
            .all(|l| serde_json::from_str::<serde_json::Value>(l).is_ok())
    );
    s.set_via_agent(true);
    assert!(s.training_export(dir.path()).is_err());
}
