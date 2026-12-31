//! Lo que el agente aprende una vez y NÚCLEO repite por programa (D-AHORRO-01), y la bandeja de
//! entrada de solo lectura (D-CORREO-ENTRADA-01): aquí se prueba lo que queda en NÚCLEO —quién
//! puede guardar, aprobar y borrar, y que el agente no lee correos sin el permiso de la persona—.

use nucleo_app::inbox_ops::{InboxAsk, RawFetch, RawMail};
use nucleo_app::library_ops::LibraryItem;
use nucleo_app::mail_ops::{ExtraInbox, MailDraft, MailSetup};
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore};
use serde_json::json;

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Data Logger", BusinessProfile::Empresa)
        .unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
    (data, app, s)
}

fn flow(name: &str, steps: serde_json::Value) -> LibraryItem {
    LibraryItem {
        kind: "flujo_web".into(),
        name: name.into(),
        about: "Envío hasta antes de pagar".into(),
        body: json!({ "site": "app.bluex.cl", "steps": steps, "aprobado": true }),
        ..Default::default()
    }
}

fn mail_setup() -> MailSetup {
    MailSetup {
        host: "smtp.titan.email".into(),
        security: "tls".into(),
        password: "secreta".into(),
        from_email: "ventas@empresa.cl".into(),
        ..Default::default()
    }
}

#[test]
fn el_agente_guarda_un_flujo_pero_solo_la_persona_lo_aprueba_y_lo_borra() {
    let (_d, _a, mut s) = session();
    let steps = json!([
        { "abrir": "https://app.bluex.cl/envio-unitario/destino" },
        { "escribir": "Nombre", "texto": "{nombre}" },
        { "clic": "Enviar a domicilio" },
        { "clic": "Siguiente" },
    ]);
    s.set_via_agent(true);
    let list = s
        .library_save(&flow("bluexpress-envio", steps.clone()))
        .unwrap();
    assert_eq!(list.len(), 1);
    // Aunque quien guarda diga «aprobado», la aprobación no se guarda: es de la persona.
    assert_eq!(list[0].body["aprobado"], json!(false));
    let e = s.library_approve("bluexpress-envio", true).unwrap_err();
    assert!(e.to_string().contains("lo hace la persona"), "{e}");
    let e = s
        .library_delete("flujo_web", "bluexpress-envio")
        .unwrap_err();
    assert!(e.to_string().contains("lo hace la persona"), "{e}");

    s.set_via_agent(false);
    let list = s.library_approve("bluexpress-envio", true).unwrap();
    assert_eq!(list[0].body["aprobado"], json!(true));

    // Guardar de nuevo los mismos pasos conserva la aprobación; cambiarlos la quita.
    s.set_via_agent(true);
    let list = s.library_save(&flow("bluexpress-envio", steps)).unwrap();
    assert_eq!(list[0].body["aprobado"], json!(true));
    let otros = json!([{ "abrir": "https://app.bluex.cl/x" }, { "clic": "Guardar dirección" }]);
    let list = s.library_save(&flow("bluexpress-envio", otros)).unwrap();
    assert_eq!(list[0].body["aprobado"], json!(false));

    // Un flujo que paga, acepta condiciones o escribe una clave no se guarda.
    for bad in [
        json!([{ "clic": "Pagar" }]),
        json!([{ "marcar": "Acepto términos y condiciones" }]),
        json!([{ "escribir": "Contraseña", "texto": "x" }]),
    ] {
        assert!(s.library_save(&flow("malo", bad)).is_err());
    }
    let e = s
        .library_save(&flow("Nombre Malo", json!([{ "clic": "Siguiente" }])))
        .unwrap_err();
    assert!(e.to_string().contains("minúsculas"), "{e}");

    s.set_via_agent(false);
    assert!(
        s.library_delete("flujo_web", "bluexpress-envio")
            .unwrap()
            .is_empty()
    );
    let audit = s.audit_log("", None).unwrap();
    let texts: Vec<&str> = audit
        .iter()
        .map(|a| a.after_json.as_deref().unwrap_or(""))
        .collect();
    assert!(
        texts
            .iter()
            .any(|t| t.contains("Guardó el flujo web «bluexpress-envio»")),
        "{texts:?}"
    );
    assert!(
        texts
            .iter()
            .any(|t| t.contains("Aprobó el flujo web «bluexpress-envio»")),
        "{texts:?}"
    );
    assert!(
        texts
            .iter()
            .any(|t| t.contains("Borró de la biblioteca «bluexpress-envio»")),
        "{texts:?}"
    );
}

#[test]
fn las_respuestas_guardadas_se_validan() {
    let (_d, _a, mut s) = session();
    let item = |texto: &str, canal: &str| LibraryItem {
        kind: "respuesta".into(),
        name: "horario-retiro".into(),
        about: "Cuando retiran en bodega".into(),
        body: json!({ "texto": texto, "canal": canal }),
        ..Default::default()
    };
    assert!(s.library_save(&item("", "ambos")).is_err());
    assert!(s.library_save(&item("Hola {cliente}", "sms")).is_err());
    let list = s.library_save(&item("Hola {cliente}", "whatsapp")).unwrap();
    assert_eq!(list[0].name, "horario-retiro");
    assert_eq!(s.library_list("respuesta").unwrap().len(), 1);
    assert!(s.library_list("flujo_web").unwrap().is_empty());
    assert!(s.library_list("otra_cosa").is_err());
}

#[test]
fn el_agente_no_lee_la_bandeja_sin_el_permiso_de_la_persona() {
    let (_d, _a, mut s) = session();
    // Sin casilla configurada no hay qué leer.
    assert!(s.inbox_plan(&InboxAsk::default()).is_err());

    let st = s.mail_save(&mail_setup()).unwrap();
    assert!(!st.inbox_read);
    assert_eq!(st.imap_host, "imap.titan.email");
    assert_eq!(st.imap_port, 993);

    // La persona puede leer; el agente, no, hasta que ella lo permita. Y no puede darse el permiso.
    assert!(s.inbox_plan(&InboxAsk::default()).is_ok());
    s.set_via_agent(true);
    let e = s.inbox_plan(&InboxAsk::default()).unwrap_err();
    assert!(
        e.to_string()
            .contains("no tiene permiso para leer la bandeja"),
        "{e}"
    );
    let e = s
        .mail_save(&MailSetup {
            inbox_read: true,
            password: String::new(),
            ..mail_setup()
        })
        .unwrap_err();
    assert!(e.to_string().contains("lo cambia la persona"), "{e}");
    s.set_via_agent(false);
    let st = s
        .mail_save(&MailSetup {
            inbox_read: true,
            password: String::new(),
            imap_host: "mail.empresa.cl".into(),
            imap_port: Some(1993),
            ..mail_setup()
        })
        .unwrap();
    assert!(st.inbox_read);
    assert_eq!(
        (st.imap_host.as_str(), st.imap_port),
        ("mail.empresa.cl", 1993)
    );

    s.set_via_agent(true);
    let plan = s
        .inbox_plan(&InboxAsk {
            fresh: true,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(
        (plan.host.as_str(), plan.port, plan.tls),
        ("mail.empresa.cl", 1993, true)
    );
    assert_eq!(plan.username, "ventas@empresa.cl");
    assert!(plan.fresh && plan.after_uid.is_none() && plan.since.is_some());

    // Al terminar la revisión de lo nuevo queda anotado hasta dónde se llegó; la clave no sale.
    let raw = RawFetch {
        validity: 7,
        exists: 2,
        mails: vec![RawMail {
            uid: 41,
            raw: b"From: a@b.cl\r\nSubject: Hola\r\n\r\nTexto".to_vec(),
            validity: 7,
            ..Default::default()
        }],
        kept: Vec::new(),
    };
    let got = s.inbox_done(&plan, &raw).unwrap();
    assert_eq!(got.account, "ventas@empresa.cl");
    assert_eq!(got.mails[0].subject, "Hola");
    // La vuelta siguiente lo recuerda: el servidor no lo manda otra vez y se entrega igual.
    let again = s.inbox_plan(&InboxAsk::default()).unwrap();
    let kept = RawFetch {
        validity: 7,
        exists: 2,
        mails: Vec::new(),
        kept: again.have.keys().cloned().collect(),
    };
    assert_eq!(kept.kept.len(), 1);
    assert_eq!(
        s.inbox_done(&again, &kept).unwrap().mails[0].subject,
        "Hola"
    );
    assert!(!serde_json::to_string(&got).unwrap().contains("secreta"));
    let next = s
        .inbox_plan(&InboxAsk {
            fresh: true,
            ..Default::default()
        })
        .unwrap();
    assert_eq!((next.after_uid, next.validity), (Some(41), Some(7)));
    // Pedir días o un correo no mueve la marca.
    let by_days = s
        .inbox_plan(&InboxAsk {
            days: Some(7),
            fresh: true,
            ..Default::default()
        })
        .unwrap();
    assert!(!by_days.fresh && by_days.after_uid.is_none());
}

#[test]
fn otras_casillas_de_lectura_las_agrega_la_persona_y_cada_una_lleva_su_marca() {
    let (_d, _a, mut s) = session();
    let extra = || ExtraInbox {
        email: "Ventas@Elitech.cl".into(),
        password: "otra-clave".into(),
        ..Default::default()
    };
    // Sin casilla principal no hay adicionales.
    assert!(s.mail_inbox_account_save(&extra()).is_err());
    s.mail_save(&MailSetup {
        inbox_read: true,
        ..mail_setup()
    })
    .unwrap();

    s.set_via_agent(true);
    let e = s.mail_inbox_account_save(&extra()).unwrap_err();
    assert!(e.to_string().contains("las agrega la persona"), "{e}");
    s.set_via_agent(false);
    let st = s.mail_inbox_account_save(&extra()).unwrap();
    assert_eq!(st.extra_inboxes.len(), 1);
    assert_eq!(st.extra_inboxes[0].email, "ventas@elitech.cl");
    assert!(st.extra_inboxes[0].has_password);
    // La clave no vuelve a la interfaz.
    assert!(!serde_json::to_string(&st).unwrap().contains("otra-clave"));
    // La principal no se repite; sin clave no se agrega.
    assert!(
        s.mail_inbox_account_save(&ExtraInbox {
            email: "ventas@empresa.cl".into(),
            password: "x".into(),
            ..Default::default()
        })
        .is_err()
    );
    assert!(
        s.mail_inbox_account_save(&ExtraInbox {
            email: "otra@empresa.cl".into(),
            ..Default::default()
        })
        .is_err()
    );

    // Lo que salió desde NÚCLEO por esa casilla cuenta como enviado aunque no haya quedado copia.
    let out = s
        .mail_plan(&nucleo_app::mail_ops::MailDraft {
            kind: "otro".into(),
            to: "Ana@cliente.cl".into(),
            subject: "RE: Precio".into(),
            body: "Va el precio".into(),
            from: Some("ventas@elitech.cl".into()),
            ..Default::default()
        })
        .unwrap();
    s.mail_record(&out, &Ok(())).unwrap();
    let logged = |s: &nucleo_app::CompanySession, account: Option<&str>, to: Option<&str>| {
        s.inbox_plan(&InboxAsk {
            sent: true,
            account: account.map(str::to_string),
            to: to.map(str::to_string),
            ..Default::default()
        })
        .unwrap()
        .logged
    };
    let l = logged(&s, Some("ventas@elitech.cl"), None);
    assert_eq!(l.len(), 1);
    assert_eq!(
        (l[0].to[0].as_str(), l[0].subject.as_str()),
        ("ana@cliente.cl", "RE: Precio")
    );
    assert!(logged(&s, None, None).is_empty());
    assert_eq!(
        logged(&s, Some("ventas@elitech.cl"), Some("ana@cliente.cl")).len(),
        1
    );

    s.set_via_agent(true);
    let plan = s
        .inbox_plan(&InboxAsk {
            fresh: true,
            account: Some("ventas@elitech.cl".into()),
            ..Default::default()
        })
        .unwrap();
    // Usa el servidor de la principal, con el usuario y la clave de esa casilla.
    assert_eq!(
        (
            plan.account.as_str(),
            plan.host.as_str(),
            plan.username.as_str(),
            plan.password.as_str()
        ),
        (
            "ventas@elitech.cl",
            "imap.titan.email",
            "ventas@elitech.cl",
            "otra-clave"
        )
    );
    let e = s
        .inbox_plan(&InboxAsk {
            account: Some("nadie@otra.cl".into()),
            ..Default::default()
        })
        .unwrap_err();
    assert!(
        e.to_string().contains("no está entre las que NÚCLEO lee"),
        "{e}"
    );

    // Cada casilla recuerda por separado hasta dónde se revisó.
    let raw = RawFetch {
        validity: 3,
        exists: 1,
        mails: vec![RawMail {
            uid: 9,
            raw: b"Subject: x\r\n\r\ny".to_vec(),
            ..Default::default()
        }],
        kept: Vec::new(),
    };
    assert_eq!(
        s.inbox_done(&plan, &raw).unwrap().account,
        "ventas@elitech.cl"
    );
    let again = s
        .inbox_plan(&InboxAsk {
            fresh: true,
            account: Some("ventas@elitech.cl".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(again.after_uid, Some(9));
    let main = s
        .inbox_plan(&InboxAsk {
            fresh: true,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(
        (main.account.as_str(), main.after_uid),
        ("ventas@empresa.cl", None)
    );

    // Responder desde esa casilla: sale con su usuario y su clave, y queda anotado desde dónde salió.
    s.set_via_agent(false);
    s.mail_inbox_account_save(&ExtraInbox {
        from_name: "Elitech Chile".into(),
        ..extra()
    })
    .unwrap();
    // Programada, sale igual desde esa casilla y dentro de la misma conversación.
    let when = (time::OffsetDateTime::now_utc() + time::Duration::seconds(1))
        .format(&time::format_description::well_known::Rfc3339)
        .unwrap();
    s.mail_schedule(
        &MailDraft {
            kind: "otro".into(),
            to: "compras@cliente.cl".into(),
            subject: "RE: Cotización".into(),
            body: "Va adjunta.".into(),
            from: Some("ventas@elitech.cl".into()),
            in_reply_to: Some("abc@cliente.cl".into()),
            ..Default::default()
        },
        &when,
    )
    .unwrap();
    std::thread::sleep(std::time::Duration::from_millis(1_200));
    let due = s.mail_due().unwrap();
    assert_eq!(due.len(), 1);
    assert_eq!(due[0].mail.cfg.from_email, "ventas@elitech.cl");
    assert_eq!(due[0].mail.cfg.username, "ventas@elitech.cl");
    assert_eq!(
        due[0].mail.draft.in_reply_to.as_deref(),
        Some("abc@cliente.cl")
    );
    s.mail_due_done(&due[0], &Err("sin red".into())).unwrap();
    // Buscar un correo no cuenta como revisar lo nuevo, y sus fechas y palabras van al servidor.
    let find = s
        .inbox_plan(&InboxAsk {
            fresh: true,
            from: Some("cliente.cl".into()),
            subject: Some("Cotización".into()),
            since: Some("2026-12-01".into()),
            until: Some("2026-12-10".into()),
            ..Default::default()
        })
        .unwrap();
    assert!(!find.fresh && find.after_uid.is_none());
    assert_eq!(
        find.criteria,
        [
            "SINCE 1-Dec-2026",
            "BEFORE 11-Dec-2026",
            "FROM \"cliente.cl\"",
            "SUBJECT \"Cotizaci\""
        ]
    );
    assert!(
        s.inbox_plan(&InboxAsk {
            message_id: Some("a b".into()),
            ..Default::default()
        })
        .is_err()
    );
    let draft = |from: &str| MailDraft {
        kind: "otro".into(),
        to: "cliente@otra.cl".into(),
        subject: "RE: Cotización".into(),
        body: "Hola, va la respuesta.".into(),
        from: Some(from.into()),
        in_reply_to: Some("<abc123@otra.cl>".into()),
        ..Default::default()
    };
    let out = s.mail_plan(&draft("Ventas@Elitech.cl")).unwrap();
    assert_eq!(
        (
            out.cfg.from_email.as_str(),
            out.cfg.username.as_str(),
            out.cfg.password.as_str(),
            out.cfg.from_name.as_str()
        ),
        (
            "ventas@elitech.cl",
            "ventas@elitech.cl",
            "otra-clave",
            "Elitech Chile"
        )
    );
    assert_eq!(out.cfg.host, "smtp.titan.email");
    let row = s.mail_record(&out, &Ok(())).unwrap();
    assert_eq!(row.from_addr.as_deref(), Some("ventas@elitech.cl"));
    // Sin «from» sale de la principal; una dirección ajena se rechaza.
    let main = s
        .mail_plan(&MailDraft {
            from: None,
            ..draft("")
        })
        .unwrap();
    assert_eq!(
        (main.cfg.from_email.as_str(), main.cfg.password.as_str()),
        ("ventas@empresa.cl", "secreta")
    );
    let e = s.mail_plan(&draft("otro@ajeno.cl")).unwrap_err();
    assert!(
        e.to_string().contains("no es una casilla de este negocio"),
        "{e}"
    );
    // El agente envía desde cualquiera de las casillas solo con el permiso de correo.
    s.set_via_agent(true);
    let e = s.mail_plan(&draft("ventas@elitech.cl")).unwrap_err();
    assert!(
        e.to_string()
            .contains("no tiene permiso para enviar correos"),
        "{e}"
    );

    s.set_via_agent(false);
    assert!(
        s.mail_inbox_account_delete("ventas@elitech.cl")
            .unwrap()
            .extra_inboxes
            .is_empty()
    );
    assert!(s.mail_inbox_account_delete("ventas@elitech.cl").is_err());
}
