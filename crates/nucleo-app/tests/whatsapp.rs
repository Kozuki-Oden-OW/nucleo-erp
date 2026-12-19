//! WhatsApp por WhatsApp Web en el Navegador de NÚCLEO: aquí se prueba lo que queda en NÚCLEO —el
//! permiso para que Claude envíe, los números excluidos, la revisión de cada mensaje antes de
//! escribirlo en la página y su registro—. No hay puente ni llave.

use nucleo_app::quote_doc_ops::QuoteDocSettings;
use nucleo_app::sales_ops::{LineInput, QuoteInput};
use nucleo_app::wsp_ops::{WspDraft, WspSetup};
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore};

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Data Logger", BusinessProfile::Empresa)
        .unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
    (data, app, s)
}

/// El texto de un registro de la auditoría.
fn text(a: &nucleo_db::audit::AuditRow) -> &str {
    a.after_json.as_deref().unwrap_or("")
}

fn setup() -> WspSetup {
    WspSetup {
        agent_send: false,
        ignore: vec![
            "+56 9 7777 7777".into(),
            "56977777777".into(),
            " ".into(),
            "  Mamá ".into(),
        ],
    }
}

#[test]
fn de_fabrica_claude_no_envia_y_los_numeros_se_guardan_limpios() {
    let (_d, _a, mut s) = session();
    let st = s.wsp_status().unwrap();
    assert!(!st.agent_send);
    assert!(st.ignore.is_empty());

    let st = s.wsp_save(&setup()).unwrap();
    assert!(!st.agent_send);
    // Un teléfono queda en dígitos; un contacto guardado, por su nombre.
    assert_eq!(
        st.ignore,
        vec!["56977777777".to_string(), "Mamá".to_string()]
    );

    // Un número que no es un teléfono no se guarda.
    let e = s
        .wsp_save(&WspSetup {
            ignore: vec!["123".into()],
            ..setup()
        })
        .unwrap_err();
    assert!(e.to_string().contains("no parece un teléfono"), "{e}");
    assert!(
        s.audit_log("", None)
            .unwrap()
            .iter()
            .any(|a| a.entity == "integracion" && text(a).contains("WhatsApp"))
    );
}

#[test]
fn revisa_el_mensaje_antes_de_escribirlo_y_lo_registra() {
    let (data, _a, mut s) = session();
    s.wsp_save(&setup()).unwrap();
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
                issue_date: "2026-11-25".into(),
                valid_until: None,
                lines: vec![LineInput {
                    product_uid: None,
                    description: "RC-5+ con sonda".into(),
                    qty_milli: 1000,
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
    let draft = WspDraft {
        chat: "  Laboratorio   Alfa ".into(),
        texto: " Sí, tenemos stock. Le adjunto la cotización. ".into(),
        quote_uids: vec![uid.clone()],
        ..Default::default()
    };
    // Sin el PDF emitido no hay qué adjuntar.
    assert!(
        s.wsp_plan(&draft)
            .unwrap_err()
            .to_string()
            .contains("emítela primero")
    );
    s.save_quote_pdf(
        &uid,
        &data_encoding::BASE64.encode(b"%PDF-1.3\n% cotizacion\n%%EOF\n"),
    )
    .unwrap();

    // Lo que no se puede: sin destino, números excluidos (por teléfono o escritos como chat, con o
    // sin código de país), teléfono incompleto, texto vacío.
    for bad in [
        WspDraft {
            texto: "hola".into(),
            ..Default::default()
        },
        WspDraft {
            telefono: "+56 9 7777 7777".into(),
            texto: "hola".into(),
            ..Default::default()
        },
        WspDraft {
            chat: "+56 9 7777 7777".into(),
            texto: "hola".into(),
            ..Default::default()
        },
        WspDraft {
            chat: "9 7777 7777".into(),
            texto: "hola".into(),
            ..Default::default()
        },
        WspDraft {
            chat: "mamá".into(),
            texto: "hola".into(),
            ..Default::default()
        },
        WspDraft {
            telefono: "12".into(),
            texto: "hola".into(),
            ..Default::default()
        },
        WspDraft {
            chat: "Laboratorio Alfa".into(),
            texto: "  ".into(),
            ..Default::default()
        },
        WspDraft {
            chat: "Laboratorio Alfa".into(),
            texto: "x".repeat(4001),
            ..Default::default()
        },
    ] {
        assert!(s.wsp_plan(&bad).is_err(), "{bad:?}");
    }

    // El mensaje revisado: destino como se busca en WhatsApp Web, texto limpio y el PDF por nombre.
    let m = s.wsp_plan(&draft).unwrap();
    assert_eq!(m.destino, "Laboratorio Alfa");
    assert_eq!(m.telefono, "");
    assert_eq!(m.texto, "Sí, tenemos stock. Le adjunto la cotización.");
    assert_eq!(m.archivos, vec![format!("{number} Laboratorio Alfa.pdf")]);
    assert_eq!(m.referencia, number);
    assert!(folder.join(&m.archivos[0]).is_file());

    // Queda en la auditoría lo enviado y también lo que no se pudo enviar.
    s.wsp_record(&m, true, "").unwrap();
    s.wsp_record(&m, false, "no se abrió el chat").unwrap();
    let log = s.audit_log("", None).unwrap();
    let wsp: Vec<_> = log.iter().filter(|a| a.entity == "whatsapp").collect();
    assert_eq!(wsp.len(), 2);
    assert!(wsp.iter().any(|a| {
        text(a).contains("Envió por WhatsApp a Laboratorio Alfa") && text(a).contains(&number)
    }));
    assert!(
        wsp.iter()
            .any(|a| text(a).contains("No se pudo enviar") && text(a).contains("no se abrió"))
    );

    // Claude: sin el permiso no envía, y no puede dárselo ni tocar los números excluidos.
    s.set_via_agent(true);
    assert!(
        s.wsp_plan(&draft)
            .unwrap_err()
            .to_string()
            .contains("no tiene permiso")
    );
    assert!(
        s.wsp_save(&WspSetup {
            agent_send: true,
            ..setup()
        })
        .is_err()
    );
    assert!(
        s.wsp_save(&WspSetup {
            ignore: vec![],
            ..setup()
        })
        .is_err()
    );
    s.set_via_agent(false);
    let st = s
        .wsp_save(&WspSetup {
            agent_send: true,
            ..setup()
        })
        .unwrap();
    assert!(st.agent_send);
    s.set_via_agent(true);
    // En un negocio nuevo la política pide el «sí» de la persona por cada mensaje del agente.
    let hola = WspDraft {
        telefono: "+56 9 2222 2222".into(),
        texto: "Hola".into(),
        ..Default::default()
    };
    let e = s.wsp_plan(&hola).unwrap_err().to_string();
    assert!(e.contains("aprobación de la persona"), "{e}");
    s.set_via_agent(false);
    s.approval_grant(
        "whatsapp",
        "prueba",
        &nucleo_app::agent_policy::wsp_out_hash(&hola),
    )
    .unwrap();
    s.set_via_agent(true);
    let m = s.wsp_plan(&hola).unwrap();
    assert_eq!(
        (m.destino.as_str(), m.telefono.as_str()),
        ("+56922222222", "56922222222")
    );
    // Con la política «autónomo» (la elige la persona) el agente ya no pregunta por cada mensaje.
    s.set_via_agent(false);
    s.set_agent_policy(&nucleo_app::agent_policy::AgentPolicyInput {
        profile: "autonomo".into(),
        ask: Default::default(),
        hours: None,
    })
    .unwrap();
    s.set_via_agent(true);
    // Un teléfono escrito como chat también se reconoce como teléfono.
    let m = s
        .wsp_plan(&WspDraft {
            chat: "+56 9 7149 5789".into(),
            texto: "Hola".into(),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(
        (m.destino.as_str(), m.telefono.as_str()),
        ("+56 9 7149 5789", "56971495789")
    );
    s.wsp_record(&m, true, "").unwrap();
    s.set_via_agent(false);
    assert!(
        s.audit_log("", None)
            .unwrap()
            .iter()
            .any(|a| a.entity == "whatsapp" && a.user_name.contains("Claude"))
    );
}
