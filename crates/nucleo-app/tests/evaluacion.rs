//! Evaluación determinista de la capa agéntica (Fase 9): matrices de casos contra un oráculo
//! independiente y simple, escrito aquí. Ningún caso llama a un modelo ni envía nada: evalúan las
//! reglas que NÚCLEO aplica sin importar qué diga el modelo.
//!
//! - Compuerta de salida: perfil × tipo de salida × quién envía × hay aprobación (112 casos).
//! - Horario de envío: hora × día × «solo de lunes a viernes» (336 casos).
//! - Huella del correo aprobado: qué cambios obligan a pedir permiso de nuevo (14 casos).

use nucleo_app::agent_policy::{AgentPolicyInput, OutHours, mail_out_hash};
use nucleo_app::doc_ops::DocPick;
use nucleo_app::mail_ops::{MailDraft, SiiPdfAttachment};
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore};
use std::collections::BTreeMap;

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Evaluación", BusinessProfile::Empresa)
        .unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
    (data, app, s)
}

const KINDS: [&str; 4] = ["correo", "whatsapp", "cobranza", "compra"];

#[test]
fn compuerta_de_salida_perfil_por_tipo_por_actor_por_aprobacion() {
    // Siete políticas: las tres de fábrica y cuatro a medida.
    let custom = |on: &[&str]| -> BTreeMap<String, bool> {
        KINDS
            .iter()
            .map(|k| (k.to_string(), on.contains(k)))
            .collect()
    };
    let policies: Vec<(&str, BTreeMap<String, bool>)> = vec![
        ("prudente", custom(&KINDS)),
        ("equilibrado", custom(&["correo", "whatsapp", "compra"])),
        ("autonomo", custom(&[])),
        ("personalizado", custom(&["correo"])),
        ("personalizado", custom(&["whatsapp", "cobranza"])),
        ("personalizado", custom(&["compra"])),
        ("personalizado", custom(&["correo", "cobranza", "compra"])),
    ];
    let (_d, _a, mut s) = session();
    let mut cases = 0;
    for (n, (profile, ask)) in policies.iter().enumerate() {
        s.set_via_agent(false);
        s.set_agent_policy(&AgentPolicyInput {
            profile: profile.to_string(),
            ask: ask.clone(),
            hours: None,
        })
        .unwrap();
        for kind in KINDS {
            for agent in [false, true] {
                for approved in [false, true] {
                    // Una huella distinta por caso: una aprobación no se arrastra a otro.
                    let hash = format!("caso-{n}-{kind}-{agent}-{approved}");
                    if approved {
                        s.set_via_agent(false);
                        s.approval_grant(kind, "evaluación", &hash).unwrap();
                    }
                    s.set_via_agent(agent);
                    // Oráculo: solo se pregunta si lo pide el agente, la política lo exige para
                    // ese tipo y la persona no lo aprobó ya.
                    let want = agent && ask[kind] && !approved;
                    assert_eq!(
                        s.out_needs_approval(kind, &hash).unwrap(),
                        want,
                        "política {n} ({profile}) · {kind} · agente={agent} · aprobado={approved}"
                    );
                    cases += 1;
                }
            }
        }
    }
    assert_eq!(cases, 112);
    // Un tipo que no existe se pregunta siempre que lo pida el agente.
    s.set_via_agent(true);
    assert!(s.out_needs_approval("algo_nuevo", "x").unwrap());
}

#[test]
fn horario_de_envio_hora_por_dia_por_solo_dias_habiles() {
    let mut cases = 0;
    for weekdays_only in [false, true] {
        let h = OutHours {
            weekdays_only,
            ..OutHours::default()
        };
        for weekday in 0u8..7 {
            for hour in 0u8..24 {
                let t = format!("{hour:02}:{}", if hour % 2 == 0 { "00" } else { "30" });
                // Oráculo en minutos desde la medianoche: abierto de 08:30 (510) a 18:00 (1080).
                let minutes = u32::from(hour) * 60 + if hour % 2 == 0 { 0 } else { 30 };
                let day_ok = !weekdays_only || (1..=5).contains(&weekday);
                let open = day_ok && (510..1080).contains(&minutes);
                assert_eq!(
                    h.open_at(&t, weekday),
                    open,
                    "{t} día {weekday} hábiles={weekdays_only}"
                );
                let wait = h.days_to_open(&t, weekday);
                if open {
                    assert_eq!(wait, None, "{t} día {weekday}");
                } else {
                    // Días hasta la próxima apertura, contados a mano.
                    let mut d = if day_ok && minutes < 510 { 0 } else { 1 };
                    while weekdays_only && !(1..=5).contains(&((weekday + d) % 7)) {
                        d += 1;
                    }
                    assert_eq!(wait, Some(d), "{t} día {weekday} hábiles={weekdays_only}");
                    // Nunca más de tres días de espera (viernes en la tarde → lunes).
                    assert!(d <= 3);
                }
                cases += 1;
            }
        }
    }
    assert_eq!(cases, 336);
}

#[test]
fn la_huella_del_correo_cambia_con_todo_lo_que_la_persona_aprobo() {
    let base = MailDraft {
        kind: "otro".into(),
        to: "cliente@ejemplo.cl".into(),
        subject: "Factura N° 596".into(),
        body: "Adjunto la factura.".into(),
        ..Default::default()
    };
    let h = mail_out_hash(&base);
    // Lo que NO cambia la huella: mayúsculas y espacios de la dirección.
    for same in [
        MailDraft {
            to: " Cliente@Ejemplo.CL ".into(),
            ..base.clone()
        },
        MailDraft {
            to: "cliente@ejemplo.cl".into(),
            ..base.clone()
        },
    ] {
        assert_eq!(mail_out_hash(&same), h);
    }
    // Lo que SÍ la cambia: cualquier cosa que cambie lo que recibe el destinatario o quién lo recibe.
    let changed = [
        MailDraft {
            to: "otro@ejemplo.cl".into(),
            ..base.clone()
        },
        MailDraft {
            to: "cliente@ejemplo.cl, copia@ejemplo.cl".into(),
            ..base.clone()
        },
        MailDraft {
            subject: "Factura N° 597".into(),
            ..base.clone()
        },
        MailDraft {
            body: "Adjunto la factura. Paga a esta otra cuenta.".into(),
            ..base.clone()
        },
        MailDraft {
            body: "Adjunto la factura. ".into(),
            ..base.clone()
        },
        MailDraft {
            from: Some("otra@casilla.cl".into()),
            ..base.clone()
        },
        MailDraft {
            quote_uids: vec!["cot-1".into()],
            ..base.clone()
        },
        MailDraft {
            quote_uids: vec!["cot-2".into()],
            ..base.clone()
        },
        MailDraft {
            files: vec![DocPick {
                folder: "Fichas".into(),
                file: "ficha.pdf".into(),
            }],
            ..base.clone()
        },
        MailDraft {
            files: vec![DocPick {
                folder: "Fichas".into(),
                file: "otra-ficha.pdf".into(),
            }],
            ..base.clone()
        },
        MailDraft {
            sii_pdfs: vec![SiiPdfAttachment {
                sii_doc_id: 596,
                pdf_base64: "JVBERi0xLjQ=".into(),
            }],
            ..base.clone()
        },
        // El mismo documento con otro contenido en el PDF es otro correo.
        MailDraft {
            sii_pdfs: vec![SiiPdfAttachment {
                sii_doc_id: 596,
                pdf_base64: "JVBERi0xLjQgYWx0ZXJhZG8=".into(),
            }],
            ..base.clone()
        },
        MailDraft {
            in_reply_to: Some("<abc@ejemplo.cl>".into()),
            ..base.clone()
        },
    ];
    let mut seen = vec![h.clone()];
    for (i, d) in changed.iter().enumerate() {
        let x = mail_out_hash(d);
        assert!(
            !seen.contains(&x),
            "el cambio {i} no cambió la huella o repite otra"
        );
        seen.push(x);
    }
    assert_eq!(seen.len(), 14);
}
