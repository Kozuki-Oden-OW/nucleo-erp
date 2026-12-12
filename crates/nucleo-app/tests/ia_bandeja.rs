//! Bandeja de propuestas de la IA (D-IA-05): todo lo que la IA devuelve espera a la persona, y lo
//! que ella aprueba, corrige o rechaza queda guardado junto a lo propuesto. Datos inventados.

use nucleo_app::ia_box::{IaDecision, IaOrigin, Proposal};
use nucleo_app::ia_ops::{
    self, Borrador, Clasificar, Extraer, FichaEmpresa, Fuente, IaAsk, IaCall, IaFail, IaFailKind,
    IaHttp, IaMode, IaSetup,
};
use nucleo_app::sales_ops::NewProduct;
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore};
use serde_json::{Value, json};

struct NoNetwork;
impl IaHttp for NoNetwork {
    fn send(&self, _: &IaCall) -> Result<(u16, Value), IaFail> {
        panic!("el modo simulado no usa la red");
    }
}

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Ferretería El Roble", BusinessProfile::Empresa)
        .unwrap();
    let mut s = app.open_company(&c.company.uid).unwrap();
    for (sku, name) in [
        ("TAL-13", "Taladro percutor 13 mm"),
        ("BRO-06", "Broca concreto 6 mm"),
    ] {
        s.add_product(&NewProduct {
            sku: Some(sku.into()),
            name: name.into(),
            unit: None,
            kind: "producto".into(),
            price_minor: 46_210,
            cost_minor: Some(30_000),
            taxable: Some(true),
            initial_stock_milli: Some(10_000),
            category_uid: None,
            extra_category_uids: None,
            cost_sheet: None,
            stock_policy: None,
        })
        .unwrap();
    }
    (data, app, s)
}

fn on(s: &mut CompanySession) {
    s.ia_save(&IaSetup {
        mode: IaMode::Simulado,
        ..Default::default()
    })
    .unwrap();
}

fn origin(source_ref: &str) -> IaOrigin {
    IaOrigin {
        source: "correo".into(),
        source_ref: source_ref.into(),
        ..Default::default()
    }
}

/// Pide, responde con la simulada y deja la propuesta en la bandeja.
fn submit(s: &mut CompanySession, ask: IaAsk, o: &IaOrigin) -> Proposal {
    let call = s.ia_prepare(&ask, true).unwrap().unwrap();
    let result = ia_ops::run(&NoNetwork, &call);
    s.ia_record(&call, &result, o).unwrap().proposal.unwrap()
}

fn classify(text: &str) -> IaAsk {
    IaAsk::Clasificar(Clasificar {
        canal: "correo".into(),
        texto: text.into(),
        ..Default::default()
    })
}

fn quote(text: &str) -> IaAsk {
    IaAsk::Extraer(Extraer {
        tipo: "cotizacion".into(),
        texto: text.into(),
        ..Default::default()
    })
}

fn approve() -> IaDecision {
    IaDecision {
        action: "aprobar".into(),
        ..Default::default()
    }
}

#[test]
fn con_la_ia_apagada_no_hay_pedido_ni_registro() {
    let (_d, _a, s) = session();
    assert!(
        s.ia_prepare(&classify("Necesito una cotización"), true)
            .unwrap()
            .is_none()
    );
    assert!(s.ia_proposals("pendiente", 50).unwrap().is_empty());
    assert_eq!(s.ia_summary(30).unwrap().total.calls, 0);
}

#[test]
fn una_propuesta_espera_a_la_persona_y_guarda_lo_que_decidio() {
    let (_d, _a, mut s) = session();
    on(&mut s);
    let p = submit(
        &mut s,
        classify("Hola, necesito el precio de 4 taladros"),
        &origin("ventas@elroble.cl#101"),
    );
    assert_eq!(
        (
            p.kind.as_str(),
            p.status.as_str(),
            p.origin.as_str(),
            p.mode.as_str()
        ),
        ("clasificar", "pendiente", "ia", "simulado")
    );
    assert_eq!(p.proposed["categoria"], json!("cotizacion"));
    assert_eq!(p.title, "Hola, necesito el precio de 4 taladros");
    assert!(p.final_value.is_none());
    let sum = s.ia_summary(30).unwrap();
    assert_eq!(
        (
            sum.total.calls,
            sum.total.no_model,
            sum.total.pending,
            sum.total.failed
        ),
        (1, 1, 1, 0)
    );

    // El agente puede pedir propuestas, pero no resolverlas.
    s.set_via_agent(true);
    let e = s.ia_resolve(&p.uid, &approve()).unwrap_err();
    assert!(e.to_string().contains("lo hace la persona"), "{e}");
    s.set_via_agent(false);

    let done = s.ia_resolve(&p.uid, &approve()).unwrap();
    assert_eq!(done.status, "aprobada");
    assert_eq!(done.final_value.as_ref(), Some(&done.proposed));
    assert!(done.resolved_at.is_some() && done.resolved_by.is_some());
    let e = s.ia_resolve(&p.uid, &approve()).unwrap_err();
    assert!(e.to_string().contains("ya fue resuelta"), "{e}");
    assert!(s.ia_proposals("pendiente", 50).unwrap().is_empty());
    assert_eq!(s.ia_proposals("resueltas", 50).unwrap().len(), 1);
    assert_eq!(s.ia_summary(30).unwrap().total.approved, 1);
}

#[test]
fn la_correccion_queda_junto_a_lo_propuesto_y_pasa_la_misma_revision() {
    let (_d, _a, mut s) = session();
    on(&mut s);
    let p = submit(
        &mut s,
        quote("Necesito cotizar 4 taladros percutor 13 mm y 20 brocas de concreto 6 mm"),
        &origin("c#1"),
    );
    // La ficha la puso NÚCLEO: productos con código y sin precios.
    let ctx = p.request["contexto"].to_string();
    assert!(
        ctx.contains("TAL-13") && ctx.contains("Ferretería El Roble"),
        "{ctx}"
    );
    assert!(!ctx.contains("46210") && !ctx.contains("precio"), "{ctx}");
    assert_eq!(p.proposed["lineas"][0]["sku"], json!("TAL-13"));

    let mut fixed = p.proposed.clone();
    fixed["lineas"][0]["cantidad"] = json!(6);
    fixed["lineas"][1]["sku"] = json!("XXX-99");
    let done = s
        .ia_resolve(
            &p.uid,
            &IaDecision {
                action: "editar".into(),
                value: Some(fixed),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(done.status, "editada");
    let last = done.final_value.unwrap();
    assert_eq!(last["lineas"][0]["cantidad"], json!(6.0));
    // Un código que no está entre los productos del negocio tampoco pasa si lo escribe la persona.
    assert_eq!(last["lineas"][1]["sku"], Value::Null);
    assert_eq!(
        done.proposed["lineas"][0]["cantidad"],
        json!(4.0),
        "lo propuesto no se pisa"
    );

    // Una corrección fuera del contrato se rechaza y la propuesta sigue pendiente.
    let p = submit(&mut s, classify("¿Tienen stock de cascos?"), &origin("c#2"));
    let mut wrong = p.proposed.clone();
    wrong["categoria"] = json!("venta_segura");
    let e = s
        .ia_resolve(
            &p.uid,
            &IaDecision {
                action: "editar".into(),
                value: Some(wrong),
                ..Default::default()
            },
        )
        .unwrap_err();
    assert!(
        e.to_string()
            .contains("la corrección tiene algo fuera del contrato"),
        "{e}"
    );
    // Editar sin cambiar nada es aprobar.
    let same = s
        .ia_resolve(
            &p.uid,
            &IaDecision {
                action: "editar".into(),
                value: Some(p.proposed.clone()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(same.status, "aprobada");
}

#[test]
fn el_rechazo_lleva_motivo() {
    let (_d, _a, mut s) = session();
    on(&mut s);
    let p = submit(
        &mut s,
        classify("Hola, necesito el precio de 4 taladros"),
        &origin("c#1"),
    );
    let reject = |reason: &str, note: &str| IaDecision {
        action: "rechazar".into(),
        reason: reason.into(),
        note: note.into(),
        ..Default::default()
    };
    assert!(
        s.ia_resolve(&p.uid, &reject("", ""))
            .unwrap_err()
            .to_string()
            .contains("por qué la rechazas")
    );
    assert!(
        s.ia_resolve(&p.uid, &reject("otro", ""))
            .unwrap_err()
            .to_string()
            .contains("escribe en una línea")
    );
    let done = s
        .ia_resolve(
            &p.uid,
            &reject("equivocada", "Era un proveedor ofreciendo taladros"),
        )
        .unwrap();
    assert_eq!(
        (done.status.as_str(), done.reason.as_deref()),
        ("rechazada", Some("equivocada"))
    );
    assert_eq!(
        done.reason_note.as_deref(),
        Some("Era un proveedor ofreciendo taladros")
    );
    assert!(done.final_value.is_none());
    assert_eq!(s.ia_summary(30).unwrap().total.rejected, 1);
}

#[test]
fn un_borrador_bloqueado_no_se_aprueba_tal_cual() {
    let (_d, _a, mut s) = session();
    on(&mut s);
    let ask = IaAsk::Borrador(Borrador {
        canal: "whatsapp".into(),
        mensaje: "¿Cuánto sale el taladro?".into(),
        hechos: vec!["Taladro percutor 13 mm: $ 54.990 con IVA".into()],
        ..Default::default()
    });
    // La respuesta de un servidor que inventa un precio.
    let draft = |s: &mut CompanySession, r: &str| {
        let call = s.ia_prepare(&ask, true).unwrap().unwrap();
        let v = json!({
            "contrato": 1, "pedido": call.pedido, "nivel": 5,
            "tokens": { "entrada": 300, "salida": 40 }, "latencia_ms": 900,
            "resultado": { "texto": "Hola, te lo dejo en $49.990.", "confianza": 0.8 },
        });
        let result = ia_ops::check(&call, &v);
        s.ia_record(&call, &result, &origin(r))
            .unwrap()
            .proposal
            .unwrap()
    };
    let p = draft(&mut s, "w#1");
    assert!(p.blocked);
    assert_eq!(p.proposed["cifras_sin_respaldo"], json!(["49.990"]));
    assert_eq!(p.level, 5);
    let e = s.ia_resolve(&p.uid, &approve()).unwrap_err();
    assert!(e.to_string().contains("cifras o enlaces"), "{e}");
    // Corregido por la persona: queda como edición y sin bloqueo.
    let mut fixed = p.proposed.clone();
    fixed["texto"] = json!("Hola, el taladro vale $ 54.990 con IVA.");
    let done = s
        .ia_resolve(
            &p.uid,
            &IaDecision {
                action: "editar".into(),
                value: Some(fixed),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(done.status, "editada");
    let last = done.final_value.unwrap();
    assert_eq!(
        (
            last["bloqueado"].clone(),
            last["cifras_sin_respaldo"].clone()
        ),
        (json!(false), json!([]))
    );

    // Si la persona revisó la cifra y la confirma, pasa, pero cuenta como corrección.
    let p = draft(&mut s, "w#2");
    let done = s
        .ia_resolve(
            &p.uid,
            &IaDecision {
                action: "aprobar".into(),
                confirm_flagged: true,
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(done.status, "editada");
    let sum = s.ia_summary(30).unwrap();
    assert_eq!(
        (sum.total.edited, sum.total.approved, sum.total.no_model),
        (2, 0, 0)
    );
    assert_eq!(sum.total.tokens_in, 600);
}

#[test]
fn una_propuesta_nueva_sobre_lo_mismo_reemplaza_a_la_pendiente() {
    let (_d, _a, mut s) = session();
    on(&mut s);
    let first = submit(
        &mut s,
        classify("Necesito una cotización"),
        &origin("ventas@elroble.cl#7"),
    );
    let second = submit(
        &mut s,
        classify("Necesito una cotización"),
        &origin("ventas@elroble.cl#7"),
    );
    let other = submit(
        &mut s,
        classify("Ya hice la transferencia"),
        &origin("ventas@elroble.cl#8"),
    );
    let pending: Vec<String> = s
        .ia_proposals("pendiente", 50)
        .unwrap()
        .into_iter()
        .map(|p| p.uid)
        .collect();
    assert_eq!(pending, vec![second.uid, other.uid]);
    assert_eq!(s.ia_proposal(&first.uid).unwrap().status, "descartada");
    assert_eq!(s.ia_proposals("todas", 50).unwrap().len(), 3);
}

#[test]
fn una_falla_queda_registrada_sin_propuesta() {
    let (_d, _a, mut s) = session();
    on(&mut s);
    let call = s
        .ia_prepare(&classify("Necesito una cotización"), true)
        .unwrap()
        .unwrap();
    let fail = IaFail {
        kind: IaFailKind::Ocupado,
        message: "el servidor de IA está ocupado".into(),
    };
    let out = s.ia_record(&call, &Err(fail), &origin("c#1")).unwrap();
    assert!(out.proposal.is_none() && !out.off);
    assert_eq!(out.fail.unwrap().kind, IaFailKind::Ocupado);
    assert!(s.ia_proposals("todas", 50).unwrap().is_empty());
    let sum = s.ia_summary(30).unwrap();
    assert_eq!((sum.total.calls, sum.total.failed), (1, 1));
    // Un origen desconocido es un error de quien llama.
    let e = s
        .ia_record(
            &call,
            &Err(IaFail {
                kind: IaFailKind::Red,
                message: "x".into(),
            }),
            &IaOrigin {
                source: "telegram".into(),
                ..Default::default()
            },
        )
        .unwrap_err();
    assert!(e.to_string().contains("el origen"), "{e}");
}

#[test]
fn la_ficha_aprobada_pasa_a_ser_la_del_negocio() {
    let (_d, _a, mut s) = session();
    on(&mut s);
    assert_eq!(s.ia_ficha().unwrap(), Value::Null);
    let ask = IaAsk::FichaEmpresa(FichaEmpresa {
        fuentes: vec![Fuente {
            tipo: "web".into(),
            titulo: "Inicio".into(),
            texto: "Ferretería El Roble vende herramientas en Ñuñoa. Atendemos de lunes a viernes de 9 a 18 horas. Despacho a todo Chile. Pago con transferencia o Webpay.".into(),
        }],
        ficha_actual: Value::Null,
    });
    let p = submit(
        &mut s,
        ask,
        &IaOrigin {
            source: "sistema".into(),
            ..Default::default()
        },
    );
    assert_eq!(p.title, "Ficha del negocio");
    let mut fixed = p.proposed.clone();
    fixed["ficha"]["rubro"] = json!("Ferretería");
    fixed["ficha"]["tono"] = json!("Cercano, de tú");
    s.ia_resolve(
        &p.uid,
        &IaDecision {
            action: "editar".into(),
            value: Some(fixed),
            ..Default::default()
        },
    )
    .unwrap();
    let ficha = s.ia_ficha().unwrap();
    assert_eq!(ficha["rubro"], json!("Ferretería"));
    assert!(ficha["horario"].as_str().unwrap().contains("lunes"));
    // Desde ahora acompaña a cada pedido.
    let ctx = s.ia_context().unwrap();
    assert_eq!(ctx["empresa"]["tono"], json!("Cercano, de tú"));
    assert_eq!(ctx["productos"].as_array().unwrap().len(), 2);
}

#[test]
fn exportar_es_de_la_persona_y_lleva_lo_propuesto_y_lo_decidido() {
    let (d, _a, mut s) = session();
    on(&mut s);
    let dest = d.path().join("propuestas.jsonl");
    assert!(
        s.ia_export_file(&dest)
            .unwrap_err()
            .to_string()
            .contains("todavía no hay")
    );
    let a = submit(
        &mut s,
        classify("Hola, necesito el precio de 4 taladros"),
        &origin("c#1"),
    );
    let b = submit(
        &mut s,
        classify("somos fabricantes y ofrecemos nuestros servicios"),
        &origin("c#2"),
    );
    submit(&mut s, classify("Sigue pendiente"), &origin("c#3"));
    s.ia_resolve(&a.uid, &approve()).unwrap();
    s.ia_resolve(
        &b.uid,
        &IaDecision {
            action: "rechazar".into(),
            reason: "no_corresponde".into(),
            ..Default::default()
        },
    )
    .unwrap();

    s.set_via_agent(true);
    assert!(
        s.ia_export_file(&dest)
            .unwrap_err()
            .to_string()
            .contains("lo hace la persona")
    );
    s.set_via_agent(false);
    assert!(
        s.ia_export_file(&d.path().join("propuestas.txt"))
            .unwrap_err()
            .to_string()
            .contains(".jsonl")
    );
    assert_eq!(s.ia_export_file(&dest).unwrap(), 2);
    let text = std::fs::read_to_string(&dest).unwrap();
    let lines: Vec<Value> = text
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert_eq!(lines.len(), 2);
    assert_eq!(
        (lines[0]["tipo"].clone(), lines[0]["resultado"].clone()),
        (json!("clasificar"), json!("aprobada"))
    );
    assert_eq!(lines[0]["final"]["categoria"], json!("cotizacion"));
    assert_eq!(
        (
            lines[1]["resultado"].clone(),
            lines[1]["motivo"].clone(),
            lines[1]["final"].clone()
        ),
        (json!("rechazada"), json!("no_corresponde"), Value::Null)
    );
    // El identificador del pedido no viaja en la exportación.
    assert!(lines[0]["pedido"].get("pedido").is_none());
}
