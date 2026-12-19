//! Correo de la empresa: configuración (la clave no vuelve a la interfaz), borradores de cobro y de
//! despacho con los datos reales, envío con un transporte simulado y registro de cada correo.

use nucleo_app::core_ops::BusinessPatch;
use nucleo_app::mail_ops::{MailDraft, MailSetup, MailTemplates, MailTransport, OutgoingMail};
use nucleo_app::quote_doc_ops::QuoteDocSettings;
use nucleo_app::sales_ops::{EffectInput, LineInput, QuoteInput, SaleInput};
use nucleo_app::ship_ops::ShipmentInput;
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore, NewCustomer};
use std::cell::RefCell;

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Data Logger", BusinessProfile::Empresa)
        .unwrap();
    let mut s = app.open_company(&c.company.uid).unwrap();
    s.update_business(&BusinessPatch {
        phone: Some("+56 9 1234 5678".into()),
        ..Default::default()
    })
    .unwrap();
    (data, app, s)
}

fn day(n: i64) -> String {
    rusqlite::Connection::open_in_memory()
        .unwrap()
        .query_row(
            "SELECT date('now', 'localtime', ?1)",
            [format!("{n:+} days")],
            |r| r.get(0),
        )
        .unwrap()
}

#[derive(Default)]
struct Fake {
    sent: RefCell<Vec<OutgoingMail>>,
    fail: bool,
}
impl MailTransport for Fake {
    fn send(&self, m: &OutgoingMail) -> Result<(), String> {
        if self.fail {
            return Err("el servidor rechazó el usuario o la clave".into());
        }
        self.sent.borrow_mut().push(m.clone());
        Ok(())
    }
}

fn setup() -> MailSetup {
    MailSetup {
        host: "smtp.titan.email".into(),
        port: None,
        security: "tls".into(),
        username: "ventas@datalogger.cl".into(),
        password: "clave-de-prueba".into(),
        from_name: "Data Logger".into(),
        from_email: "Ventas@DataLogger.cl".into(),
        reply_to: String::new(),
        bcc_self: true,
        agent_send: false,
        ..Default::default()
    }
}

fn credit_sale(s: &mut CompanySession, customer: &str, amount: i64, due: i64) {
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: Some(customer.into()),
                issue_date: day(-40),
                lines: vec![LineInput {
                    product_uid: None,
                    description: "Servicio de mapeo térmico".into(),
                    qty_milli: 1000,
                    unit_price_minor: amount,
                    discount_ppm: 0,
                    taxable: false,
                    detail: None,
                }],
                notes: None,
                terms: None,
            },
            None,
        )
        .unwrap();
    s.effect_sale(
        &v.summary.uid,
        &EffectInput {
            mode: "credito".into(),
            method: String::new(),
            due_date: Some(day(due)),
            account_uid: None,
        },
    )
    .unwrap();
}

#[test]
fn configuracion_sin_mostrar_la_clave() {
    let (_d, _a, mut s) = session();
    assert!(!s.mail_status().unwrap().configured);
    let mut bad = setup();
    bad.host = "https://smtp.titan.email".into();
    assert!(s.mail_save(&bad).is_err());
    let mut bad = setup();
    bad.password = String::new();
    assert!(s.mail_save(&bad).unwrap_err().to_string().contains("clave"));
    let st = s.mail_save(&setup()).unwrap();
    assert!(st.configured && st.has_password);
    assert_eq!(
        (st.port, st.from_email.as_str()),
        (465, "ventas@datalogger.cl")
    );
    assert!(
        !serde_json::to_string(&st)
            .unwrap()
            .contains("clave-de-prueba")
    );
    // Guardar otra vez sin clave conserva la anterior.
    let mut again = setup();
    again.password = String::new();
    again.security = "starttls".into();
    let st = s.mail_save(&again).unwrap();
    assert!(st.has_password);
    assert_eq!(st.port, 587);

    let fake = Fake::default();
    let m = s.mail_test_plan(None).unwrap();
    assert_eq!(m.draft.to, "ventas@datalogger.cl");
    assert_eq!(m.cfg.password, "clave-de-prueba");
    let r = fake.send(&m);
    s.mail_record(&m, &r).unwrap();
    assert!(s.mail_status().unwrap().last_test_at.is_some());

    // Una falla también queda registrada, sin marcar la prueba.
    let failing = Fake {
        fail: true,
        ..Default::default()
    };
    let r = failing.send(&m);
    let row = s.mail_record(&m, &r).unwrap();
    assert_eq!(row.status, "fallido");
    assert_eq!(s.mail_log(None, None).unwrap().len(), 2);
}

#[test]
fn cobro_y_despacho() {
    let (_d, _a, mut s) = session();
    s.mail_save(&setup()).unwrap();
    let c = s
        .add_customer(&NewCustomer {
            name: "Clínica Sur".into(),
            email: Some("pagos@clinicasur.cl".into()),
            ..Default::default()
        })
        .unwrap();
    assert!(
        s.mail_draft_collection(&c.uid)
            .unwrap_err()
            .to_string()
            .contains("no tiene documentos pendientes")
    );
    credit_sale(&mut s, &c.uid, 100_000, -5);
    credit_sale(&mut s, &c.uid, 50_000, 20);

    let d = s.mail_draft_collection(&c.uid).unwrap();
    assert_eq!(d.to, "pagos@clinicasur.cl");
    assert!(d.body.contains("Hola Clínica Sur"));
    assert!(
        d.body.contains("$150.000") && d.body.contains("(vencido: $100.000)"),
        "{}",
        d.body
    );
    assert!(d.body.contains("venció el") && d.body.contains("vence el"));
    assert!(d.body.contains("+56 9 1234 5678"));

    let fake = Fake::default();
    let m = s.mail_plan(&d).unwrap();
    let r = fake.send(&m);
    let row = s.mail_record(&m, &r).unwrap();
    assert_eq!(
        (row.status.as_str(), row.customer_name.as_deref()),
        ("enviado", Some("Clínica Sur"))
    );
    assert_eq!(s.mail_log(Some(&c.uid), None).unwrap().len(), 1);

    // Plantilla propia.
    let mut t = MailTemplates::default();
    t.envio.subject = "Despachamos tu pedido {venta}".into();
    s.mail_save_templates(&t).unwrap();
    let e = s
        .save_shipment(
            None,
            &ShipmentInput {
                customer_uid: Some(c.uid.clone()),
                carrier: Some("Bluexpress".into()),
                tracking: Some("BX123".into()),
                commune: Some("Frutillar".into()),
                status: "en_camino".into(),
                ..Default::default()
            },
        )
        .unwrap();
    let d = s.mail_draft_shipment(&e.uid).unwrap();
    assert_eq!(d.subject, format!("Despachamos tu pedido {}", e.number));
    assert!(
        d.body.contains("Bluexpress") && d.body.contains("BX123") && d.body.contains("Frutillar")
    );

    // Validaciones del envío.
    assert!(
        s.mail_plan(&MailDraft {
            to: String::new(),
            ..d.clone()
        })
        .is_err()
    );
    assert!(
        s.mail_plan(&MailDraft {
            to: "no-es-correo".into(),
            ..d.clone()
        })
        .is_err()
    );
    assert!(
        s.mail_plan(&MailDraft {
            kind: "spam".into(),
            ..d.clone()
        })
        .is_err()
    );
    let p = s.mail_draft_promotion(&c.uid).unwrap();
    assert!(p.body.contains("BAJA"));
}

/// Envío SMTP real contra un servidor local (solo si NUCLEO_SMTP_TEST=1 y hay un servidor en 2525).
#[test]
fn smtp_local() {
    if std::env::var("NUCLEO_SMTP_TEST").is_err() {
        return;
    }
    use nucleo_app::mail_ops::{MailConfig, SmtpMail};
    let m = OutgoingMail {
        cfg: MailConfig {
            host: "127.0.0.1".into(),
            port: 2525,
            security: "ninguna".into(),
            username: "ventas@datalogger.cl".into(),
            password: "clave".into(),
            from_name: "Data Logger".into(),
            from_email: "ventas@datalogger.cl".into(),
            reply_to: String::new(),
            bcc_self: false,
            agent_send: false,
            ..Default::default()
        },
        draft: MailDraft {
            kind: "prueba".into(),
            to: "cliente@ejemplo.cl".into(),
            subject: "Prueba ñandú".into(),
            body: "Hola, línea con tildes: Frutillar.".into(),
            ..Default::default()
        },
        customer_id: None,
        attachments: Vec::new(),
        signature: None,
    };
    SmtpMail.send(&m).unwrap();
    // Con una cotización adjunta: sale como correo de varias partes con el PDF.
    let mut with_pdf = m.clone();
    with_pdf.draft.subject = "Cotización COT-1524".into();
    with_pdf.attachments = vec![nucleo_app::mail_ops::MailAttachment {
        name: "COT-1524.pdf".into(),
        data: b"%PDF-1.3\n% cotizacion de prueba\n%%EOF\n".to_vec(),
    }];
    SmtpMail.send(&with_pdf).unwrap();
    // Con firma HTML: versión HTML + texto, también con el PDF adjunto.
    let mut signed = with_pdf.clone();
    signed.signature = Some(nucleo_app::mail_signature::Signature {
        text: "Nicolás".into(),
        html: "<table><tr><td><b>Nicolás</b></td></tr></table>".into(),
    });
    SmtpMail.send(&signed).unwrap();
    signed.attachments.clear();
    SmtpMail.send(&signed).unwrap();
    let mut bad = m.clone();
    bad.cfg.password = "otra".into();
    // Clave equivocada: falla (el texto depende de cómo responda el servidor).
    assert!(SmtpMail.send(&bad).is_err());
}

#[test]
fn cotizacion_adjunta_y_permiso_de_claude() {
    let (data, _app, mut s) = session();
    s.mail_save(&setup()).unwrap();
    let folder = data.path().join("Cotizaciones");
    s.save_quote_doc_settings(&QuoteDocSettings {
        folder: Some(folder.to_string_lossy().to_string()),
        ..Default::default()
    })
    .unwrap();
    let q = s
        .save_quote(
            &QuoteInput {
                customer_uid: None,
                prospect_name: Some("Laboratorio Alfa".into()),
                issue_date: day(0),
                valid_until: None,
                lines: vec![LineInput {
                    product_uid: None,
                    description: "RC-5+ con sonda".into(),
                    qty_milli: 2000,
                    unit_price_minor: 23_445,
                    discount_ppm: 0,
                    taxable: true,
                    detail: None,
                }],
                notes: None,
            },
            None,
        )
        .unwrap();
    let uid = q.summary.uid.clone();
    let number = q.summary.number.clone();
    let draft = MailDraft {
        kind: "otro".into(),
        to: "compras@alfa.cl".into(),
        subject: format!("Cotización {number}"),
        body: "Estimados, adjunto la cotización solicitada.".into(),
        quote_uids: vec![uid.clone()],
        ..Default::default()
    };

    // Sin emitir, no hay nada que adjuntar.
    let e = s.mail_plan(&draft).unwrap_err().to_string();
    assert!(e.contains("emítela primero"), "{e}");

    let pdf = data_encoding::BASE64.encode(b"%PDF-1.3\n% cotizacion\n%%EOF\n");
    s.save_quote_pdf(&uid, &pdf).unwrap();
    let m = s.mail_plan(&draft).unwrap();
    assert_eq!(m.attachments.len(), 1);
    assert_eq!(m.attachments[0].name, format!("{number}.pdf"));
    assert!(m.attachments[0].data.starts_with(b"%PDF-"));
    // El registro queda con el número de la cotización.
    assert_eq!(m.draft.reference.as_deref(), Some(number.as_str()));
    let fake = Fake::default();
    let r = fake.send(&m);
    let row = s.mail_record(&m, &r).unwrap();
    assert_eq!(
        (row.status.as_str(), row.reference.as_deref()),
        ("enviado", Some(number.as_str()))
    );

    // Una cotización que no existe, o demasiadas, se rechazan.
    assert!(
        s.mail_plan(&MailDraft {
            quote_uids: vec!["no-existe".into()],
            ..draft.clone()
        })
        .is_err()
    );
    let e = s
        .mail_plan(&MailDraft {
            quote_uids: vec![uid.clone(); 6],
            ..draft.clone()
        })
        .unwrap_err()
        .to_string();
    assert!(e.contains("hasta 5"), "{e}");

    // Claude: sin el permiso del dueño no envía, y no puede dárselo a sí mismo.
    s.set_via_agent(true);
    let e = s.mail_plan(&draft).unwrap_err().to_string();
    assert!(e.contains("no tiene permiso"), "{e}");
    let e = s
        .mail_save(&MailSetup {
            agent_send: true,
            password: String::new(),
            ..setup()
        })
        .unwrap_err()
        .to_string();
    assert!(e.contains("lo cambia la persona"), "{e}");
    assert!(!s.mail_status().unwrap().agent_send);
    s.set_via_agent(false);

    // El dueño lo activa: ahora Claude puede enviar, y queda anotado quién lo hizo.
    let st = s
        .mail_save(&MailSetup {
            agent_send: true,
            password: String::new(),
            ..setup()
        })
        .unwrap();
    assert!(st.agent_send);
    s.set_via_agent(true);
    // En un negocio nuevo la política pide el «sí» de la persona por cada correo del agente: sin
    // él no sale; con él sale ese mismo correo, una vez.
    let e = s.mail_plan(&draft).unwrap_err().to_string();
    assert!(e.contains("aprobación de la persona"), "{e}");
    s.set_via_agent(false);
    s.approval_grant(
        "correo",
        "prueba",
        &nucleo_app::agent_policy::mail_out_hash(&draft),
    )
    .unwrap();
    s.set_via_agent(true);
    let m = s.mail_plan(&draft).unwrap();
    let row = s.mail_record(&m, &Ok(())).unwrap();
    assert!(row.user_name.contains("Claude"), "{}", row.user_name);
    // Claude tampoco puede quitarse el permiso ni tocarlo al guardar otra cosa.
    assert!(
        s.mail_save(&MailSetup {
            agent_send: false,
            password: String::new(),
            ..setup()
        })
        .is_err()
    );
    s.set_via_agent(false);
}

fn setup_mail(s: &mut CompanySession) {
    s.mail_save(&MailSetup {
        host: "smtp.titan.email".into(),
        port: None,
        security: "tls".into(),
        username: "ventas@datalogger.cl".into(),
        password: "clave-de-prueba".into(),
        from_name: "Data Logger".into(),
        from_email: "ventas@datalogger.cl".into(),
        reply_to: String::new(),
        bcc_self: false,
        agent_send: false,
        ..Default::default()
    })
    .unwrap();
}

fn at(minutes: i64) -> String {
    (time::OffsetDateTime::now_utc() + time::Duration::minutes(minutes))
        .format(&time::format_description::well_known::Rfc3339)
        .unwrap()
}

#[test]
fn correo_programado_sale_solo_a_su_hora_aunque_la_pantalla_este_bloqueada() {
    let (_d, _app, mut s) = session();
    setup_mail(&mut s);
    let draft = |subject: &str| MailDraft {
        kind: "envio".into(),
        to: "compras@cliente.cl".into(),
        subject: subject.into(),
        body: "Tu pedido va en camino.".into(),
        reference: Some("VEN-000001".into()),
        ..Default::default()
    };
    // Mañana: queda programado y no sale todavía.
    let manana = s.mail_schedule(&draft("Mañana"), &at(24 * 60)).unwrap();
    assert_eq!(manana.status, "programado");
    // Una hora que ya pasó no se acepta; tampoco más allá del plazo.
    assert!(s.mail_schedule(&draft("Ayer"), &at(-120)).is_err());
    assert!(s.mail_schedule(&draft("Lejos"), &at(90 * 24 * 60)).is_err());
    assert!(
        s.mail_schedule(&draft("Sin zona"), "2026-12-09 08:37")
            .is_err()
    );
    // Ahora mismo: toca en la próxima vuelta.
    let ya = s.mail_schedule(&draft("Ya"), &at(0)).unwrap();
    assert_eq!(s.mail_scheduled(false).unwrap().len(), 2);

    // La pantalla se bloquea (nadie con la sesión iniciada): igual sale.
    let yo = s.current_user().unwrap();
    s.set_password(&yo.uid, Some("clave-dueno-1")).unwrap();
    s.logout().unwrap();
    let due = s.mail_due().unwrap();
    assert_eq!(due.len(), 1, "solo el de ahora");
    assert_eq!(due[0].mail.draft.subject, "Ya");
    s.mail_due_done(&due[0], &Ok(())).unwrap();
    assert!(s.mail_due().unwrap().is_empty(), "no sale dos veces");

    s.login(&yo.username, "clave-dueno-1").unwrap();
    let all = s.mail_scheduled(true).unwrap();
    let enviado = all.iter().find(|m| m.uid == ya.uid).unwrap();
    assert_eq!(enviado.status, "enviado");
    let log = s.mail_log(None, None).unwrap();
    assert_eq!(log[0].subject, "Ya");
    assert!(
        log[0].user_name.ends_with("(programado)"),
        "{}",
        log[0].user_name
    );
    assert_eq!(log[0].reference.as_deref(), Some("VEN-000001"));

    // Cancelar el de mañana: ya no sale.
    assert_eq!(
        s.mail_cancel_scheduled(&manana.uid).unwrap().status,
        "cancelado"
    );
    assert!(s.mail_cancel_scheduled(&manana.uid).is_err());
    assert!(s.mail_scheduled(false).unwrap().is_empty());
}

#[test]
fn cada_persona_firma_sus_correos() {
    let (_d, _app, mut s) = session();
    setup_mail(&mut s);
    let yo = s.current_user().unwrap();
    // Sin firma propia: la del negocio.
    let t = s.mail_test_plan(None).unwrap();
    assert!(t.draft.body.contains("+56 9 1234 5678"));
    assert!(t.signature.is_none());
    // Con firma propia (texto y HTML con logo).
    assert!(
        s.mail_save_signature(
            &yo.username,
            "Nicolás",
            "<img src=\"data:image/png;base64,AAA\">"
        )
        .is_err(),
        "imagen incrustada"
    );
    assert!(
        s.mail_save_signature(&yo.username, "Nicolás", "<script>alert(1)</script>")
            .is_err()
    );
    let firmas = s
        .mail_save_signature(
            &yo.username,
            "Nicolás Mariangel Landero\nData Logger Chile SpA",
            "<table><tr><td><img src=\"https://datalogger.cl/logo.png\"> Nicolás</td></tr></table>",
        )
        .unwrap();
    assert_eq!(firmas.iter().filter(|f| !f.html.is_empty()).count(), 1);
    let t = s.mail_test_plan(None).unwrap();
    assert!(
        t.draft
            .body
            .ends_with("Nicolás Mariangel Landero\nData Logger Chile SpA"),
        "{}",
        t.draft.body
    );
    let sig = t.signature.clone().unwrap();
    let html = nucleo_app::mail_signature::body_html(&t.draft.body, &sig);
    assert!(html.contains("datalogger.cl/logo.png"));
    // Un correo programado sale con la firma de quien lo programó, aunque la pantalla esté bloqueada.
    let draft = MailDraft {
        kind: "envio".into(),
        to: "compras@cliente.cl".into(),
        subject: "Ya".into(),
        body: format!("Hola\n\n{}", sig.text),
        ..Default::default()
    };
    s.mail_schedule(&draft, &at(0)).unwrap();
    s.set_password(&yo.uid, Some("clave-dueno-1")).unwrap();
    s.logout().unwrap();
    let due = s.mail_due().unwrap();
    assert_eq!(
        due[0]
            .mail
            .signature
            .as_ref()
            .map(|x| x.html.contains("logo.png")),
        Some(true)
    );
}
