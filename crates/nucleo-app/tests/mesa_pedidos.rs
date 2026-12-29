//! Mesa de pedidos: cada venta avanza confirmada → pagada → enviada → series → facturada → avisada, y
//! el aviso al cliente lleva el N° de orden de transporte, el seguimiento y la factura.

use nucleo_app::sale_terms::{SaleReference, SaleTerms};
use nucleo_app::sales_ops::{EffectInput, ExternalRefInput, LineInput, NewProduct, SaleInput};
use nucleo_app::serial_ops::SerialFilter;
use nucleo_app::ship_ops::ShipmentInput;
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore, NewCustomer};

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Data Logger", BusinessProfile::Empresa)
        .unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
    (data, app, s)
}

fn today() -> String {
    rusqlite::Connection::open_in_memory()
        .unwrap()
        .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
        .unwrap()
}

fn product(s: &mut CompanySession, name: &str) -> String {
    s.add_product(&NewProduct {
        sku: None,
        name: name.into(),
        unit: None,
        kind: "producto".into(),
        price_minor: 25_000,
        cost_minor: Some(10_000),
        taxable: Some(true),
        initial_stock_milli: Some(20_000),
        category_uid: None,
        extra_category_uids: None,
        cost_sheet: None,
        stock_policy: None,
    })
    .unwrap()
    .uid
}

fn sale(s: &mut CompanySession, customer: &str, prod: &str, units: i64, web: &str) -> String {
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: Some(customer.into()),
                issue_date: today(),
                lines: vec![
                    LineInput {
                        product_uid: Some(prod.into()),
                        description: "RC-5+ Con sonda + Soporte - Sin verificación".into(),
                        qty_milli: units * 1000,
                        unit_price_minor: 25_000,
                        discount_ppm: 0,
                        taxable: true,
                        detail: None,
                    },
                    LineInput {
                        product_uid: None,
                        description: "Despacho a domicilio".into(),
                        qty_milli: 1000,
                        unit_price_minor: 4_202,
                        discount_ppm: 0,
                        taxable: true,
                        detail: None,
                    },
                ],
                notes: None,
                terms: Some(SaleTerms {
                    document: "factura".into(),
                    references: vec![SaleReference {
                        kind: "WEB".into(),
                        folio: web.into(),
                        date: None,
                        note: None,
                    }],
                    ..Default::default()
                }),
            },
            None,
        )
        .unwrap();
    v.summary.uid
}

#[test]
fn el_pedido_avanza_paso_a_paso_hasta_avisar_al_cliente() {
    let (_d, _a, mut s) = session();
    let rc5 = product(&mut s, "RC-5+ Con sonda + Soporte, rango de -40C° a 85C°");
    // Un equipo que se vende con serie (ya se registraron series de este producto).
    s.add_serials(&rc5, &["EFI-1".into(), "EFI-2".into(), "EFI-3".into()])
        .unwrap();
    let c = s
        .add_customer(&NewCustomer {
            name: "Ruta Ejemplo Logistica SpA".into(),
            email: Some("compras@rutaejemplo.cl".into()),
            phone: Some("+56 9 1111 2222".into()),
            ..Default::default()
        })
        .unwrap();
    let uid = sale(&mut s, &c.uid, &rc5, 2, "1270");
    let o = |s: &CompanySession| {
        s.order_desk(None)
            .unwrap()
            .into_iter()
            .find(|o| o.sale.uid == uid)
            .unwrap()
    };

    let p = o(&s);
    assert_eq!(p.next, "confirmar");
    assert_eq!(p.reference.as_deref(), Some("pedido web N° 1270"));
    assert_eq!(p.products.as_deref(), Some("2 x RC-5+ Con sonda + Soporte"));
    assert_eq!(p.email.as_deref(), Some("compras@rutaejemplo.cl"));

    s.effect_sale(
        &uid,
        &EffectInput {
            mode: "contado".into(),
            method: "Transferencia".into(),
            due_date: None,
            account_uid: None,
        },
    )
    .unwrap();
    let p = o(&s);
    assert_eq!(
        (p.payment.state.as_str(), p.next.as_str()),
        ("hecho", "enviar")
    );
    assert_eq!(p.serials.label, "0/2");

    s.save_shipment(
        None,
        &ShipmentInput {
            sale_uid: Some(uid.clone()),
            carrier: Some("Bluexpress".into()),
            tracking: Some("2506401726".into()),
            first_name: Some("Juan Luis".into()),
            last_name: Some("Díaz".into()),
            address: Some("Cerro Tronador 4903".into()),
            commune: Some("Puerto Montt".into()),
            delivery_mode: Some("domicilio".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let p = o(&s);
    assert_eq!(p.next, "series");
    assert_eq!(
        p.tracking_url.as_deref(),
        Some("https://www.blue.cl/seguimiento/?n_seguimiento=2506401726")
    );

    let series: Vec<String> = s
        .serials(&SerialFilter::default())
        .unwrap()
        .into_iter()
        .take(2)
        .map(|x| x.uid)
        .collect();
    s.assign_serials(&uid, &series).unwrap();
    let p = o(&s);
    assert_eq!(
        (p.serials.label.as_str(), p.next.as_str()),
        ("2/2", "emitir")
    );

    s.mark_documented(
        &uid,
        &ExternalRefInput {
            doc_kind: Some("Factura electrónica".into()),
            external_number: Some("565".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let p = o(&s);
    assert_eq!(p.next, "avisar");

    let n = s.desk_notice(&uid).unwrap();
    assert_eq!(n.mail.kind, "envio");
    assert_eq!(n.mail.to, "compras@rutaejemplo.cl");
    assert!(
        n.mail.body.contains("Hola Ruta Ejemplo Logistica SpA"),
        "{}",
        n.mail.body
    );
    assert!(n.mail.body.contains("pedido web N° 1270"));
    assert!(
        n.mail
            .body
            .contains("N° de orden de transporte: 2506401726")
    );
    assert!(n.mail.body.contains("n_seguimiento=2506401726"));
    assert!(n.mail.body.contains("2 x RC-5+ Con sonda + Soporte"));
    assert!(n.whatsapp.contains("2506401726"), "{}", n.whatsapp);
    assert_eq!(n.phone.as_deref(), Some("+56 9 1111 2222"));

    // Avisado por WhatsApp (fuera de NÚCLEO): el pedido queda listo.
    let p = s.desk_mark_notified(&uid, "whatsapp").unwrap();
    assert_eq!(
        (p.notice.state.as_str(), p.next.as_str()),
        ("hecho", "listo")
    );
    assert!(p.notice.label.starts_with("WhatsApp"));
    assert!(s.desk_mark_notified(&uid, "paloma").is_err());
}

#[test]
fn retira_en_bodega_y_a_credito() {
    let (_d, _a, mut s) = session();
    let tlog = product(&mut s, "Tlog 10E, rango de -40C° a 85C°");
    let c = s
        .add_customer(&NewCustomer {
            name: "Hermanos Ejemplo SpA".into(),
            email: Some("vicente@example.cl".into()),
            ..Default::default()
        })
        .unwrap();
    let uid = sale(&mut s, &c.uid, &tlog, 33, "1300");
    s.effect_sale(
        &uid,
        &EffectInput {
            mode: "credito".into(),
            method: String::new(),
            due_date: Some(today()),
            account_uid: None,
        },
    )
    .unwrap();
    let p = s.desk_pickup(&uid).unwrap();
    assert_eq!(p.payment.state, "no_aplica", "a crédito no frena el pedido");
    assert!(p.payment.label.starts_with("A crédito"));
    assert_eq!(
        (p.shipping.label.as_str(), p.next.as_str()),
        ("Listo para retiro", "emitir")
    );
    // Retirar dos veces no crea otro envío.
    s.desk_pickup(&uid).unwrap();
    assert_eq!(s.shipments(Some(&uid)).unwrap().len(), 1);
    let n = s.desk_notice(&uid).unwrap();
    assert!(
        n.mail.subject.contains("listo para retirar"),
        "{}",
        n.mail.subject
    );
    assert!(n.whatsapp.contains("listo para retirar"));

    // Cuando ya pasó a buscarlo, el retiro se muestra como «Retirado bodega»: el estado guardado es "entregado".
    let env = s.shipments(Some(&uid)).unwrap().remove(0);
    let done = s
        .save_shipment(
            Some(&env.uid),
            &ShipmentInput {
                sale_uid: Some(uid.clone()),
                carrier: env.carrier.clone(),
                status: "entregado".into(),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(done.status, "entregado");
    assert_eq!(
        s.desk_order_by_uid(&uid).unwrap().shipping.label,
        "Retirado bodega"
    );
    let log = s.audit_log("envio.guardar", None).unwrap();
    assert!(
        log.iter()
            .any(|r| format!("{:?} {:?}", r.reason, r.after_json).contains("→ Retirado bodega")),
        "la auditoría dice «Retirado bodega»: {log:?}"
    );
}

#[test]
fn aviso_con_oc_y_programado_cuenta_como_avisado() {
    let (_d, _a, mut s) = session();
    s.mail_save(&nucleo_app::mail_ops::MailSetup {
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
    let gsp = product(&mut s, "GSP-6 PRO, rango de -40C° a 85C°");
    let c = s
        .add_customer(&NewCustomer {
            name: "LACTEOS EJEMPLO S.A.".into(),
            email: Some("compras@lacteos.cl".into()),
            ..Default::default()
        })
        .unwrap();
    let uid = sale(&mut s, &c.uid, &gsp, 7, "x");
    // La venta viene de una orden de compra (no de la tienda).
    let mut v = s.sale(&uid).unwrap();
    let mut t = v.terms.take().unwrap();
    t.references = vec![SaleReference {
        kind: "801".into(),
        folio: "22.014".into(),
        date: None,
        note: None,
    }];
    s.save_sale(
        &SaleInput {
            doc_type: "VEN".into(),
            customer_uid: Some(c.uid.clone()),
            issue_date: today(),
            lines: vec![LineInput {
                product_uid: Some(gsp.clone()),
                description: "GSP-6 PRO".into(),
                qty_milli: 7000,
                unit_price_minor: 25_000,
                discount_ppm: 0,
                taxable: true,
                detail: None,
            }],
            notes: None,
            terms: Some(t),
        },
        Some(&uid),
    )
    .unwrap();
    let n = s.desk_notice(&uid).unwrap();
    assert!(
        n.mail
            .body
            .contains("Tu pedido de la OC 22.014 fue despachado"),
        "{}",
        n.mail.body
    );
    let manana = (time::OffsetDateTime::now_utc() + time::Duration::days(1))
        .format(&time::format_description::well_known::Rfc3339)
        .unwrap();
    s.mail_schedule(&n.mail, &manana).unwrap();
    let o = s.desk_order_by_uid(&uid).unwrap();
    assert_eq!(o.notice.state, "hecho");
    assert!(
        o.notice.label.starts_with("Programado"),
        "{}",
        o.notice.label
    );
}

#[test]
fn el_correo_del_propio_negocio_no_es_el_contacto_del_cliente() {
    let (_d, _a, mut s) = session();
    s.mail_save(&nucleo_app::mail_ops::MailSetup {
        host: "smtp.titan.email".into(),
        security: "tls".into(),
        password: "clave-de-prueba".into(),
        from_email: "ventas@datalogger.cl".into(),
        ..Default::default()
    })
    .unwrap();
    s.update_business(&nucleo_app::core_ops::BusinessPatch {
        phone: Some("+56 9 8187 5679".into()),
        email: Some("contacto@datalogger.cl".into()),
        ..Default::default()
    })
    .unwrap();
    let rc5 = product(&mut s, "RC-5+ Con sonda + Soporte, rango de -40C° a 85C°");
    // Un organismo público cuya ficha no tiene correo: el del envío es el del propio negocio,
    // puesto para recibir los avisos del courier.
    let c = s
        .add_customer(&NewCustomer {
            name: "I MUNICIPALIDAD DE VALLE VERDE".into(),
            ..Default::default()
        })
        .unwrap();
    let uid = sale(&mut s, &c.uid, &rc5, 2, "1300");
    let ship = |s: &mut CompanySession, email: &str, phone: &str| {
        s.save_shipment(
            None,
            &ShipmentInput {
                sale_uid: Some(uid.clone()),
                carrier: Some("Bluexpress".into()),
                tracking: Some("2507377390".into()),
                first_name: Some("Bodega".into()),
                address: Some("Av. Central 100".into()),
                commune: Some("Valle Verde".into()),
                email: Some(email.into()),
                phone: Some(phone.into()),
                ..Default::default()
            },
        )
        .unwrap()
    };
    let o = |s: &CompanySession| {
        s.order_desk(None)
            .unwrap()
            .into_iter()
            .find(|o| o.sale.uid == uid)
            .unwrap()
    };
    let env = ship(&mut s, "Ventas@DataLogger.cl", "981875679");
    let p = o(&s);
    assert_eq!(
        (p.email, p.phone),
        (None, None),
        "ni el correo ni el teléfono propios"
    );
    // El aviso no sale con el correo propio como destinatario.
    assert_eq!(s.desk_notice(&uid).unwrap().mail.to, "");

    // Con el contacto real en el envío o en la ficha, ese es el que vale.
    s.save_shipment(
        Some(&env.uid),
        &ShipmentInput {
            sale_uid: Some(uid.clone()),
            carrier: Some("Bluexpress".into()),
            tracking: Some("2507377390".into()),
            first_name: Some("Bodega".into()),
            address: Some("Av. Central 100".into()),
            commune: Some("Valle Verde".into()),
            email: Some("adquisiciones@valleverde.cl".into()),
            phone: Some("+56 9 5555 0103".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let p = o(&s);
    assert_eq!(p.email.as_deref(), Some("adquisiciones@valleverde.cl"));
    assert_eq!(p.phone.as_deref(), Some("+56 9 5555 0103"));

    // Y en la ficha de un cliente no se puede anotar un correo del propio negocio.
    for own in ["ventas@datalogger.cl", "CONTACTO@datalogger.cl"] {
        let e = s
            .add_customer(&NewCustomer {
                name: "Cliente nuevo".into(),
                email: Some(own.into()),
                ..Default::default()
            })
            .unwrap_err();
        assert!(
            e.to_string().contains("es un correo de tu propio negocio"),
            "{e}"
        );
    }
    let e = s
        .update_customer(
            &c.uid,
            &NewCustomer {
                name: c.name.clone(),
                email: Some("ventas@datalogger.cl".into()),
                ..Default::default()
            },
        )
        .unwrap_err();
    assert!(
        e.to_string().contains("es un correo de tu propio negocio"),
        "{e}"
    );
    let ok = s
        .update_customer(
            &c.uid,
            &NewCustomer {
                name: c.name.clone(),
                email: Some("compras@valleverde.cl".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(ok.email.as_deref(), Some("compras@valleverde.cl"));
    assert_eq!(o(&s).email.as_deref(), Some("compras@valleverde.cl"));
}

/// Lo que el courier exige se revisa antes de despachar: la Mesa dice qué falta, la talla sale de la
/// regla de unidades del negocio y el contenido, de sus reglas de despacho.
#[test]
fn los_datos_del_courier_se_revisan_antes_de_despachar() {
    use nucleo_app::ship_ops::{ShipRules, SizeRule};
    let (_d, _app, mut s) = session();
    let rc5 = product(&mut s, "RC-5+ Con sonda");
    // Cliente sin dirección ni contacto: no se puede despachar.
    let c = s
        .add_customer(&NewCustomer {
            name: "Comercializadora Cumbre Limitada".into(),
            email: Some("compras@cumbre.cl".into()),
            ..Default::default()
        })
        .unwrap();
    let uid = sale(&mut s, &c.uid, &rc5, 17, "1280");
    let desk = |s: &CompanySession| {
        s.order_desk(None)
            .unwrap()
            .into_iter()
            .find(|o| o.sale.uid == uid)
            .unwrap()
    };
    let chk = s.ship_check(&uid).unwrap();
    let fields: Vec<&str> = chk.missing.iter().map(|g| g.field.as_str()).collect();
    assert_eq!(
        fields,
        [
            "nombre", "apellido", "telefono", "comuna", "calle", "numero"
        ]
    );
    let o = desk(&s);
    assert_eq!(o.shipping.state, "pendiente");
    assert!(
        o.shipping.label.starts_with("Falta nombre de quien recibe"),
        "{}",
        o.shipping.label
    );
    assert_eq!(o.ship_missing.len(), 6);
    assert_eq!(chk.values["unidades"], "17");
    assert_eq!(chk.values["talla"], "");

    // Las reglas las define la persona; el agente no.
    let rules = ShipRules {
        content: "Datalogger".into(),
        sizes: vec![
            SizeRule {
                up_to_units: 16,
                size: "s".into(),
            },
            SizeRule {
                up_to_units: 60,
                size: "M".into(),
            },
        ],
        required: vec![
            "nombre".into(),
            "apellido".into(),
            "telefono".into(),
            "comuna".into(),
            "calle".into(),
            "numero".into(),
            "talla".into(),
        ],
        flow: "bluexpress-envio".into(),
        carrier: "Bluexpress".into(),
        ml_serials: false,
    };
    s.set_via_agent(true);
    assert!(s.save_ship_rules(&rules).is_err());
    s.set_via_agent(false);
    assert!(
        s.save_ship_rules(&ShipRules {
            sizes: vec![SizeRule {
                up_to_units: 16,
                size: "XL".into()
            }],
            ..rules.clone()
        })
        .is_err()
    );
    assert!(
        s.save_ship_rules(&ShipRules {
            sizes: vec![
                SizeRule {
                    up_to_units: 20,
                    size: "S".into()
                },
                SizeRule {
                    up_to_units: 10,
                    size: "M".into()
                }
            ],
            ..rules.clone()
        })
        .is_err()
    );
    assert!(
        s.save_ship_rules(&ShipRules {
            required: vec!["color".into()],
            ..rules.clone()
        })
        .is_err()
    );
    let saved = s.save_ship_rules(&rules).unwrap();
    assert_eq!(saved.sizes[0].size, "S");

    // Con la ficha completa ya no falta nada: 17 unidades → talla M por la regla, contenido de las reglas.
    s.update_customer(
        &c.uid,
        &NewCustomer {
            name: "Comercializadora Cumbre Limitada".into(),
            email: Some("compras@cumbre.cl".into()),
            phone: Some("+56 9 8765 4321".into()),
            profile: nucleo_db::customers::CustomerProfile {
                address: Some("Av. Los Carrera 1234, bodega 2".into()),
                commune: Some("Quilpué".into()),
                region: Some("Valparaíso".into()),
                contact_name: Some("Elena Prueba Soto".into()),
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .unwrap();
    let chk = s.ship_check(&uid).unwrap();
    assert!(chk.missing.is_empty(), "{:?}", chk.missing);
    let v = &chk.values;
    assert_eq!(
        (
            v["nombre"].as_str(),
            v["apellido"].as_str(),
            v["telefono"].as_str()
        ),
        ("Elena", "Prueba Soto", "987654321")
    );
    assert_eq!(
        (
            v["calle"].as_str(),
            v["numero"].as_str(),
            v["referencia"].as_str(),
            v["comuna"].as_str()
        ),
        ("Av. Los Carrera", "1234", "bodega 2", "Quilpué")
    );
    assert_eq!(
        (v["talla"].as_str(), chk.size_source.as_str()),
        ("M", "regla")
    );
    assert_eq!(v["contenido"], "Datalogger");
    assert_eq!(desk(&s).shipping.label, "Sin envío");
    assert!(desk(&s).ship_missing.is_empty());

    // Lo anotado en el envío manda sobre la ficha y sobre la regla.
    s.save_shipment(
        None,
        &ShipmentInput {
            sale_uid: Some(uid.clone()),
            commune: Some("Villa Alemana".into()),
            size: Some("L".into()),
            status: "no_despachado".into(),
            ..Default::default()
        },
    )
    .unwrap();
    let chk = s.ship_check(&uid).unwrap();
    assert_eq!(chk.values["comuna"], "Villa Alemana");
    assert_eq!(
        (chk.values["talla"].as_str(), chk.size_source.as_str()),
        ("L", "envio")
    );
    assert!(chk.shipment_uid.is_some());
}
