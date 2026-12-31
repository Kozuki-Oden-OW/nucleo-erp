//! El equipo de NÚCLEO: cómo responde el negocio, oportunidades y posibles clientes, recados entre
//! personas y turnos de los especialistas.

use nucleo_app::agents::AgentProfileInput;
use nucleo_app::assistant_ops::AssistantSetup;
use nucleo_app::core_ops::NewUser;
use nucleo_app::growth_ops::{GrowthSettings, Prospect};
use nucleo_app::inbox_ops::{InboxFetch, InboxMail};
use nucleo_app::mail_ops::{MailDraft, MailSetup};
use nucleo_app::recall_ops::{PassProposal, PassSave, PassStep};
use nucleo_app::sales_ops::{EffectInput, LineInput, SaleInput};
use nucleo_app::shift_ops::ShiftSettings;
use nucleo_app::style_ops::ReplyExample;
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore, NewCustomer};

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Negocio de Prueba", BusinessProfile::Empresa)
        .unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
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

fn mail_setup() -> MailSetup {
    MailSetup {
        host: "smtp.ejemplo.cl".into(),
        security: "tls".into(),
        username: "ventas@negocio-ejemplo.cl".into(),
        password: "clave-de-prueba".into(),
        from_name: "Negocio".into(),
        from_email: "ventas@negocio-ejemplo.cl".into(),
        agent_send: true,
        ..Default::default()
    }
}

fn sale(s: &mut CompanySession, customer: &str, what: &str, amount: i64, days_ago: i64) {
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: Some(customer.into()),
                issue_date: day(-days_ago),
                lines: vec![LineInput {
                    product_uid: None,
                    description: what.into(),
                    qty_milli: 1_000,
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
            method: "Transferencia".into(),
            due_date: Some(day(30)),
            account_uid: None,
        },
    )
    .unwrap();
}

fn customer(s: &mut CompanySession, name: &str, email: &str) -> String {
    s.add_customer(&NewCustomer {
        name: name.into(),
        email: Some(email.into()),
        ..Default::default()
    })
    .unwrap()
    .uid
}

#[test]
fn aprende_de_lo_que_ya_respondio_y_se_puede_borrar() {
    let (_d, _a, mut s) = session();
    let e = |r: &str, contact: &str, q: &str, a: &str, at: &str| ReplyExample {
        channel: "correo".into(),
        reference: r.into(),
        contact: contact.into(),
        subject: "Consulta".into(),
        question: q.into(),
        answer: a.into(),
        at: at.into(),
    };
    let list = [
        e(
            "m1",
            "Ana@Clinica-Ejemplo.cl",
            "Hola, ¿tienen certificado de calibración para el registrador?",
            "Hola Ana, sí: cada equipo va con su certificado de calibración de fábrica. ¿Te lo envío?",
            "2026-11-02",
        ),
        e(
            "m2",
            "luis@otra.cl",
            "¿Cuánto demora el envío a Temuco?",
            "Hola Luis, a Temuco demora dos días hábiles por el courier desde que sale.",
            "2026-11-05",
        ),
        e("m3", "x@y.cl", "¿Llegó?", "Sí, gracias", "2026-11-06"),
    ];
    assert_eq!(
        s.reply_examples_add(&list).unwrap(),
        2,
        "«Sí, gracias» no enseña nada"
    );
    assert_eq!(s.reply_examples_add(&list).unwrap(), 0, "no se repiten");
    let hit = s
        .reply_examples_find(
            "Buenas, necesito saber si los equipos traen certificado de calibracion",
            "",
            "correo",
            3,
        )
        .unwrap();
    assert_eq!(hit.len(), 1);
    assert_eq!(hit[0].reference, "m1");
    // Sin parecido, sirve lo último que se le respondió a esa persona.
    let hit = s
        .reply_examples_find("¿Atienden el sábado?", "LUIS@otra.cl", "correo", 3)
        .unwrap();
    assert_eq!(hit[0].reference, "m2");
    assert_eq!(s.reply_examples_count().unwrap(), (2, 0));
    s.set_via_agent(true);
    assert!(s.reply_examples_clear().is_err());
    s.set_via_agent(false);
    assert_eq!(s.reply_examples_clear().unwrap(), 2);
    assert!(
        s.reply_examples_find("certificado", "", "correo", 3)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn las_oportunidades_salen_de_las_ventas_y_no_insisten() {
    let (_d, _a, mut s) = session();
    let regular = customer(&mut s, "Laboratorio Regular", "compras@regular-ejemplo.cl");
    for d in [200, 170, 140, 110] {
        sale(&mut s, &regular, "Sensor de temperatura", 50_000, d);
    }
    let year = customer(
        &mut s,
        "Clínica Aniversario",
        "bodega@aniversario-ejemplo.cl",
    );
    sale(&mut s, &year, "Registrador con pantalla", 90_000, 360);
    let active = customer(&mut s, "Farmacia Activa", "a@activa-ejemplo.cl");
    sale(&mut s, &active, "Sensor", 40_000, 40);
    sale(&mut s, &active, "Sensor", 40_000, 10);
    let public = customer(&mut s, "Municipalidad de Ejemplo", "oc@muni-ejemplo.cl");
    sale(&mut s, &public, "Sensor", 70_000, 350);

    let o = s.opportunities(false).unwrap();
    let kinds: Vec<(&str, &str)> = o
        .iter()
        .map(|x| (x.kind.as_str(), x.customer.as_str()))
        .collect();
    assert_eq!(
        kinds,
        [
            ("dejo_de_comprar", "Laboratorio Regular"),
            ("aniversario", "Clínica Aniversario")
        ]
    );
    assert!(
        o[0].why.contains("cada 30 días") && o[0].why.contains("110"),
        "{}",
        o[0].why
    );
    assert_eq!(o[1].products, ["Registrador con pantalla"]);
    // Lo público se ve si se pide todo, marcado.
    let all = s.opportunities(true).unwrap();
    assert!(
        all.iter()
            .any(|x| x.public_buying && x.customer.contains("Municipalidad"))
    );
}

#[test]
fn a_un_posible_cliente_se_le_escribe_con_tope_y_nunca_a_quien_dijo_que_no() {
    let (_d, _a, mut s) = session();
    s.mail_save(&mail_setup()).unwrap();
    s.growth_settings_save(&GrowthSettings {
        daily_max: 1,
        ..Default::default()
    })
    .unwrap();
    let existing = customer(&mut s, "Clínica Conocida", "compras@conocida-ejemplo.cl");
    assert!(!existing.is_empty());
    let p = |name: &str, email: &str| Prospect {
        name: name.into(),
        email: email.into(),
        source: "https://directorio-ejemplo.cl/farmacias".into(),
        why: "Guarda vacunas y necesita registrar la temperatura".into(),
        ..Default::default()
    };
    // Sin fuente no se anota, y quien ya es cliente (por su dominio) tampoco.
    assert!(
        s.prospect_save(&Prospect {
            source: String::new(),
            ..p("Farmacia Uno", "hola@uno-ejemplo.cl")
        })
        .is_err()
    );
    let r = s
        .prospect_save(&p("Clínica Conocida Sur", "sur@conocida-ejemplo.cl"))
        .unwrap();
    assert_eq!(r.customer.as_deref(), Some("Clínica Conocida"));
    let one = s
        .prospect_save(&p("Farmacia Uno", "hola@uno-ejemplo.cl"))
        .unwrap()
        .prospect
        .unwrap();
    assert_eq!(one.status, "nuevo");
    let again = s
        .prospect_save(&Prospect {
            phone: "+56 9 1111 2222".into(),
            ..p("Farmacia Uno Ltda", "hola@uno-ejemplo.cl")
        })
        .unwrap();
    assert!(again.existed);
    assert_eq!(again.prospect.unwrap().phone, "+56 9 1111 2222");
    let two = s
        .prospect_save(&p("Farmacia Dos", "hola@dos-ejemplo.cl"))
        .unwrap()
        .prospect
        .unwrap();

    s.set_via_agent(true);
    let draft = |to: &str, body: &str| MailDraft {
        kind: "otro".into(),
        to: to.into(),
        subject: "Control de temperatura".into(),
        body: body.into(),
        ..Default::default()
    };
    let good = "Hola: vendemos registradores de temperatura. Si prefieres que no te escribamos, responde «no» y no te volveremos a contactar.";
    let e = s
        .mail_check(&draft("hola@uno-ejemplo.cl", "Hola, ¿conversamos?"))
        .unwrap_err()
        .to_string();
    assert!(e.contains("cómo pedir que no le escriban"), "{e}");
    s.mail_check(&draft("hola@uno-ejemplo.cl", good)).unwrap();
    s.set_via_agent(false);
    let out = s.mail_plan(&draft("hola@uno-ejemplo.cl", good)).unwrap();
    s.mail_record(&out, &Ok(())).unwrap();
    let b = s.prospects("contactado", "", 10).unwrap();
    assert_eq!((b.rows.len(), b.left_today, b.rows[0].contacts), (1, 0, 1));
    // El tope del día ya se usó.
    s.set_via_agent(true);
    let e = s
        .mail_check(&draft("hola@dos-ejemplo.cl", good))
        .unwrap_err()
        .to_string();
    assert!(e.contains("queda para mañana"), "{e}");
    // Contestó: pasa a «respondió» al leer la bandeja, y ahí la conversación ya no tiene tope.
    let got = s
        .prospects_from_inbox(&InboxFetch {
            mails: vec![InboxMail {
                from_email: "hola@uno-ejemplo.cl".into(),
                ..Default::default()
            }],
            ..Default::default()
        })
        .unwrap();
    assert_eq!(got, ["hola@uno-ejemplo.cl"]);
    s.mail_check(&draft("hola@uno-ejemplo.cl", "Claro, te cuento."))
        .unwrap();
    // Pidió que no: no sale nunca, ni a mano, y el agente no lo puede revertir.
    s.prospect_move(&two.uid, "no_contactar", "respondió que no", None)
        .unwrap();
    assert!(s.prospect_move(&two.uid, "nuevo", "", None).is_err());
    s.set_via_agent(false);
    let e = s
        .mail_check(&draft("hola@dos-ejemplo.cl", good))
        .unwrap_err()
        .to_string();
    assert!(e.contains("pidió que no"), "{e}");
    // La lista normal deja fuera a los cerrados.
    assert_eq!(s.prospects("", "", 50).unwrap().rows.len(), 1);
    assert!(s.prospects("inventado", "", 50).is_err());
}

#[test]
fn los_recados_llegan_a_quien_corresponde() {
    let (_d, _a, mut s) = session();
    s.create_user(&NewUser {
        username: "sofia".into(),
        display_name: "Sofía Ejemplo".into(),
        password: Some("Clave-de-prueba-1".into()),
        roles: vec!["admin".into()],
    })
    .unwrap();
    assert!(s.team_note_send("Pedro", "hola a todos", "").is_err());
    let n = s
        .team_note_send("Sofía", "La OC 555 no trae casilla para el XML", "OC 555")
        .unwrap();
    assert_eq!(
        (n.to.as_str(), n.mine, n.read),
        ("Sofía Ejemplo", true, true)
    );
    s.team_note_send("", "Mañana cerramos a las 14:00", "")
        .unwrap();
    let b = s.team_board(true, 50).unwrap();
    assert_eq!((b.notes.len(), b.unread, b.people.len()), (2, 0, 2));
    s.team_note_done(&n.uid, true).unwrap();
    assert_eq!(s.team_board(true, 50).unwrap().notes.len(), 1);
    assert_eq!(s.team_board(false, 50).unwrap().notes.len(), 2);
}

fn profile(agent: &str, autonomy: &str, hours: &str) -> AgentProfileInput {
    AgentProfileInput {
        agent: agent.into(),
        enabled: true,
        autonomy: autonomy.into(),
        budget_cents: 0,
        hours: Some(hours.into()),
    }
}
fn steps(ids: &[&str]) -> Vec<PassStep> {
    ids.iter()
        .map(|i| PassStep {
            id: (*i).into(),
            label: (*i).into(),
            state: "pendiente".into(),
            ..Default::default()
        })
        .collect()
}

#[test]
fn trabajar_solo_se_gana_con_propuestas_aprobadas_sin_corregir() {
    let (_d, _a, mut s) = session();
    s.set_agent_profile(&profile("correo", "aprobacion", "8:45, 14:00"))
        .unwrap();
    assert_eq!(s.agent_profile("correo").unwrap().hours, "08:45,14:00");
    let e = s
        .set_agent_profile(&profile("correo", "solo", "08:45"))
        .unwrap_err()
        .to_string();
    assert!(e.contains("propuestas seguidas"), "{e}");
    assert!(
        s.set_agent_profile(&profile("cobranza", "aprobacion", "09:00"))
            .is_err(),
        "cobranza no tiene turnos"
    );
    assert!(
        s.set_agent_profile(&profile("correo", "aprobacion", "25:00"))
            .is_err()
    );

    assert!(
        s.assistant_pass_start("", &steps(&["correos"]), "cobranza")
            .is_err()
    );
    let p = s
        .assistant_pass_start("", &steps(&["correos"]), "correo")
        .unwrap();
    assert_eq!(p.agent, "correo");
    let prop = |id: u32, part: &str, state: &str, edited: bool| PassProposal {
        id,
        kind: "respuesta".into(),
        tool: Some("correo_responder".into()),
        part: part.into(),
        state: state.into(),
        edited,
        ..Default::default()
    };
    let mut save = PassSave {
        status: "lista".into(),
        steps: steps(&["correos"]),
        proposals: (1..=9)
            .map(|i| prop(i, "correos", "hecha", false))
            .collect(),
        ..Default::default()
    };
    save.proposals.push(prop(10, "banco", "hecha", false));
    s.assistant_pass_save(&p.uid, &save).unwrap();
    let a = s.agent_profile("correo").unwrap();
    assert_eq!(
        (a.streak, a.can_go_alone),
        (9, false),
        "lo del banco es de otro especialista"
    );
    save.proposals.push(prop(11, "correos", "hecha", false));
    s.assistant_pass_save(&p.uid, &save).unwrap();
    let a = s.agent_profile("correo").unwrap();
    assert!(a.can_go_alone && a.suggestion.unwrap().contains("10 aprobaciones seguidas"));
    s.set_agent_profile(&profile("correo", "solo", "08:45"))
        .unwrap();
    // Una corrección rompe la racha: la autonomía guardada ya no alcanza.
    save.proposals.push(prop(12, "correos", "hecha", true));
    s.assistant_pass_save(&p.uid, &save).unwrap();
    assert!(!s.agent_profile("correo").unwrap().can_go_alone);
}

#[test]
fn la_pasada_a_su_hora_la_fija_la_persona() {
    let (_d, _a, mut s) = session();
    assert!(
        s.shift_due().unwrap().is_none(),
        "sin el asistente conectado no hay turnos"
    );
    s.assistant_save(&AssistantSetup {
        key: format!("sk-ant-{}", "x".repeat(60)),
        model_fast: "claude-haiku-5-5".into(),
        model_smart: "claude-opus-5-6".into(),
        api_version: "2023-06-01".into(),
        usd_clp: 950,
        ..Default::default()
    })
    .unwrap();
    assert!(
        s.shift_settings_save(&ShiftSettings {
            full_hours: "8.35".into()
        })
        .is_err()
    );
    assert_eq!(
        s.shift_settings_save(&ShiftSettings {
            full_hours: "8:35".into()
        })
        .unwrap()
        .full_hours,
        "08:35"
    );
    s.set_via_agent(true);
    assert!(s.shift_settings_save(&ShiftSettings::default()).is_err());
}
