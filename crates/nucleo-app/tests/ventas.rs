//! Fase 5 · Ventas: cotización → venta → efectuada → pagos → documentada, factura interna,
//! stock y costo, cuentas por cobrar, anulación y permisos.

use nucleo_app::core_ops::{BusinessPatch, NewUser};
use nucleo_app::sales_ops::{
    EffectInput, ExternalRefInput, LineInput, NewProduct, QuoteInput, SaleFilter, SaleInput,
};
use nucleo_app::{
    AppError, AppService, BusinessProfile, CompanySession, MemoryKeyStore, NewCustomer,
};

fn session(profile: BusinessProfile) -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app.create_company("Ferretería Los Andes", profile).unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
    (data, app, s)
}

fn product(s: &mut CompanySession, name: &str, price: i64, cost: i64, stock_units: i64) -> String {
    s.add_product(&NewProduct {
        sku: None,
        name: name.into(),
        unit: None,
        kind: "producto".into(),
        price_minor: price,
        cost_minor: Some(cost),
        taxable: Some(true),
        initial_stock_milli: Some(stock_units * 1000),
        category_uid: None,
        extra_category_uids: None,
        cost_sheet: None,
        stock_policy: None,
    })
    .unwrap()
    .uid
}

fn line(
    product_uid: Option<&str>,
    desc: &str,
    units: i64,
    price: i64,
    discount_pct: i64,
) -> LineInput {
    LineInput {
        product_uid: product_uid.map(String::from),
        description: desc.into(),
        qty_milli: units * 1000,
        unit_price_minor: price,
        discount_ppm: discount_pct * 10_000,
        taxable: true,
        detail: None,
    }
}

const HOY: &str = "2026-10-06";

fn in_30_days() -> String {
    rusqlite::Connection::open_in_memory()
        .unwrap()
        .query_row("SELECT date('now', 'localtime', '+30 day')", [], |r| {
            r.get(0)
        })
        .unwrap()
}

#[test]
fn ciclo_completo_cotizacion_a_venta_cerrada() {
    let (_d, _app, mut s) = session(BusinessProfile::Negocio);
    // Tasa de EJEMPLO anotada por el usuario (no es un valor normativo del código).
    let b = s
        .update_business(&BusinessPatch {
            tax_rate_user_ppm: Some(100_000),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(b.tax_rate_ppm, Some(100_000));
    assert!(b.tax_rule_source.unwrap().contains("anotada"));
    assert!(b.documentation_reminder, "negocio: recordatorio activo");

    let martillo = product(&mut s, "Martillo carpintero", 10_000, 6_000, 10);
    let found = s.search_products("martil", 10).unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].on_hand_milli, 10_000);
    assert_eq!(found[0].cost_e4, 60_000_000);

    let cliente = s
        .add_customer(&NewCustomer {
            name: "Constructora Sur".into(),
            rut: Some("76.543.210-3".into()),
            ..Default::default()
        })
        .unwrap();

    // Cotización con descuento: 3 × 10.000 − 10 % = 27.000 neto + 10 % = 29.700.
    let q = s
        .save_quote(
            &QuoteInput {
                customer_uid: Some(cliente.uid.clone()),
                prospect_name: None,
                issue_date: HOY.into(),
                valid_until: Some("2026-10-21".into()),
                lines: vec![line(Some(&martillo), "Martillo carpintero", 3, 10_000, 10)],
                notes: None,
            },
            None,
        )
        .unwrap();
    assert_eq!(q.summary.number, "COT-000001");
    assert_eq!(q.totals.net_minor, 27_000);
    assert_eq!(q.totals.tax_minor, 2_700);
    assert_eq!(q.totals.total_minor, 29_700);
    let q = s.set_quote_status(&q.summary.uid, "aceptada").unwrap();
    assert_eq!(q.summary.status, "aceptada");

    // Convertir sin volver a digitar.
    let v = s.convert_quote(&q.summary.uid).unwrap();
    assert_eq!(v.summary.number, "VEN-000001");
    assert_eq!(v.summary.commercial_state, "aceptada");
    assert_eq!(v.quote_number.as_deref(), Some("COT-000001"));
    assert_eq!(v.lines.len(), 1);
    assert!(
        s.convert_quote(&q.summary.uid).is_err(),
        "no se convierte dos veces"
    );
    assert_eq!(
        s.quote(&q.summary.uid).unwrap().sale_number.as_deref(),
        Some("VEN-000001")
    );

    // Completar el documento y la forma de pago de la venta recién convertida (lo que hace el
    // agente en un solo paso) no la separa de su cotización ni cambia sus líneas.
    let edited = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: Some(cliente.uid.clone()),
                issue_date: HOY.into(),
                lines: vec![line(Some(&martillo), "Martillo carpintero", 3, 10_000, 10)],
                notes: None,
                terms: Some(nucleo_app::sale_terms::SaleTerms {
                    document: "boleta".into(),
                    ..Default::default()
                }),
            },
            Some(&v.summary.uid),
        )
        .unwrap();
    assert_eq!(edited.summary.number, "VEN-000001");
    assert_eq!(edited.quote_number.as_deref(), Some("COT-000001"));
    assert_eq!(edited.totals.total_minor, 29_700);
    assert_eq!(
        s.quote(&q.summary.uid).unwrap().summary.status,
        "convertida"
    );

    // Efectuar a crédito: exige cliente y fecha; descuenta stock y fija costo.
    assert!(
        s.effect_sale(
            &v.summary.uid,
            &EffectInput {
                mode: "credito".into(),
                method: "".into(),
                due_date: None,
                account_uid: None,
            }
        )
        .is_err()
    );
    let v = s
        .effect_sale(
            &v.summary.uid,
            &EffectInput {
                mode: "credito".into(),
                method: "".into(),
                // Relativa a hoy: efectuar fija la fecha de la venta en el día actual.
                due_date: Some(in_30_days()),
                account_uid: None,
            },
        )
        .unwrap();
    assert_eq!(v.summary.commercial_state, "efectuada");
    assert_eq!(v.summary.payment_state, "sin_pago");
    assert_eq!(v.summary.documentation_state, "pendiente");
    assert_eq!(v.cost_minor, 18_000);
    assert_eq!(v.lines[0].unit_cost_e4, Some(60_000_000));
    assert_eq!(
        s.search_products("martillo", 10).unwrap()[0].on_hand_milli,
        7_000
    );
    assert_eq!(
        s.list_sales(&SaleFilter {
            view: Some("por_cobrar".into()),
            ..Default::default()
        })
        .unwrap()
        .len(),
        1
    );
    assert_eq!(
        s.list_sales(&SaleFilter {
            view: Some("pendientes_doc".into()),
            ..Default::default()
        })
        .unwrap()
        .len(),
        1
    );

    // La venta efectuada no se edita.
    assert!(
        s.save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: None,
                issue_date: HOY.into(),
                lines: vec![line(None, "x", 1, 1, 0)],
                notes: None,
                terms: None,
            },
            Some(&v.summary.uid),
        )
        .is_err()
    );

    // Abono y pago final.
    assert!(
        s.register_payment(&v.summary.uid, 40_000, "Efectivo", HOY, None)
            .is_err(),
        "no supera el saldo"
    );
    let v = s
        .register_payment(&v.summary.uid, 10_000, "Transferencia", HOY, None)
        .unwrap();
    assert_eq!(v.summary.payment_state, "abonada");
    let v = s
        .register_payment(&v.summary.uid, 19_700, "Efectivo", "2026-10-10", None)
        .unwrap();
    assert_eq!(v.summary.payment_state, "pagada");
    assert_eq!(
        v.summary.commercial_state, "efectuada",
        "falta documentar: no se cierra"
    );
    assert_eq!(v.payments.len(), 2);
    assert_eq!(v.payments[0].method, "Transferencia");

    // Documentar (fuera de NÚCLEO) → se cierra sola.
    let v = s
        .mark_documented(
            &v.summary.uid,
            &ExternalRefInput {
                doc_kind: Some("Factura".into()),
                external_number: Some("563".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(v.summary.documentation_state, "documentada");
    assert_eq!(v.summary.commercial_state, "cerrada");
    let kinds: Vec<_> = v.chain.iter().map(|c| c.kind.as_str()).collect();
    assert_eq!(kinds, ["COT", "VEN", "PAG", "PAG", "REF"]);
    assert!(
        v.timeline
            .iter()
            .any(|t| t.text.contains("Cerrada automáticamente"))
    );

    // Ficha del cliente.
    let c = s.customer_detail(&cliente.uid).unwrap();
    assert_eq!(c.sales_count, 1);
    assert_eq!(c.revenue_minor, 29_700);
    assert_eq!(c.receivable_minor, 0);

    // Anular una venta cerrada (con motivo) devuelve el stock y anula sus cobros.
    assert!(s.void_sale(&v.summary.uid, "  ").is_err());
    let v = s
        .void_sale(&v.summary.uid, "Cliente devolvió todo")
        .unwrap();
    assert_eq!(v.summary.commercial_state, "anulada");
    assert!(v.payments.is_empty());
    assert_eq!(
        s.search_products("martillo", 10).unwrap()[0].on_hand_milli,
        10_000
    );
    assert!(s.verify_audit().unwrap().ok);
}

#[test]
fn factura_interna_al_contado_y_emprendedor_sin_impuesto() {
    let (_d, _app, mut s) = session(BusinessProfile::Emprendedor);
    let b = s.business().unwrap();
    assert!(!b.tax_enabled && !b.documentation_reminder);
    let servicio = s
        .add_product(&NewProduct {
            sku: Some("SRV-1".into()),
            name: "Instalación".into(),
            unit: None,
            kind: "servicio".into(),
            price_minor: 25_000,
            cost_minor: None,
            taxable: Some(true),
            initial_stock_milli: None,
            category_uid: None,
            extra_category_uids: None,
            cost_sheet: None,
            stock_policy: None,
        })
        .unwrap();
    assert_eq!(servicio.unit, "sv");
    let fv = s
        .save_sale(
            &SaleInput {
                doc_type: "FV".into(),
                customer_uid: None,
                issue_date: HOY.into(),
                lines: vec![line(Some(&servicio.uid), "Instalación", 2, 25_000, 0)],
                notes: Some("Domicilio".into()),
                terms: None,
            },
            None,
        )
        .unwrap();
    assert_eq!(fv.summary.number, "FV-000001");
    assert_eq!(fv.totals.tax_minor, 0, "sin impuesto: todo exento");
    assert_eq!(fv.totals.exempt_minor, 50_000);
    // Borrador editable.
    let fv = s
        .save_sale(
            &SaleInput {
                doc_type: "FV".into(),
                customer_uid: None,
                issue_date: HOY.into(),
                lines: vec![line(Some(&servicio.uid), "Instalación", 3, 25_000, 0)],
                notes: None,
                terms: None,
            },
            Some(&fv.summary.uid),
        )
        .unwrap();
    assert_eq!(fv.totals.total_minor, 75_000);
    assert!(
        s.effect_sale(
            &fv.summary.uid,
            &EffectInput {
                mode: "credito".into(),
                method: "".into(),
                due_date: Some(HOY.into()),
                account_uid: None,
            }
        )
        .is_err(),
        "crédito exige cliente"
    );
    let fv = s
        .effect_sale(
            &fv.summary.uid,
            &EffectInput {
                mode: "contado".into(),
                method: "Tarjeta de débito".into(),
                due_date: None,
                account_uid: None,
            },
        )
        .unwrap();
    assert_eq!(fv.summary.payment_state, "pagada");
    assert_eq!(fv.summary.documentation_state, "no_aplica");
    assert_eq!(fv.summary.commercial_state, "cerrada");
    assert_eq!(fv.payment_method.as_deref(), Some("Tarjeta de débito"));
    assert_eq!(fv.cost_minor, 0, "servicio sin stock ni costo");
    assert_eq!(fv.payments[0].number, "PAG-000001");
}

#[test]
fn permisos_de_venta() {
    let (_d, _app, mut s) = session(BusinessProfile::Empresa);
    s.set_password(&s.current_user().unwrap().uid, Some("clave-dueno-1"))
        .unwrap();
    s.create_user(&NewUser {
        username: "bodega".into(),
        display_name: "Bodeguero".into(),
        roles: vec!["bodega".into()],
        password: Some("clave-bodega-1".into()),
    })
    .unwrap();
    s.logout().unwrap();
    s.login("bodega", "clave-bodega-1").unwrap();
    let r = s.save_sale(
        &SaleInput {
            doc_type: "VEN".into(),
            customer_uid: None,
            issue_date: HOY.into(),
            lines: vec![line(None, "Saco", 1, 100, 0)],
            notes: None,
            terms: None,
        },
        None,
    );
    assert!(matches!(r, Err(AppError::Forbidden(_))));
    assert!(
        s.list_sales(&SaleFilter::default()).is_ok(),
        "bodega ve las ventas"
    );
    assert!(matches!(
        s.register_payment("x", 1, "Efectivo", HOY, None),
        Err(AppError::Forbidden(_))
    ));
    assert!(matches!(
        s.void_sale("x", "motivo"),
        Err(AppError::Forbidden(_))
    ));
}

#[test]
fn editar_producto_y_cliente() {
    use nucleo_app::sales_ops::ProductPatch;
    let (_d, _app, mut s) = session(BusinessProfile::Negocio);
    let p = product(&mut s, "Cinta aisladora", 1_200, 600, 5);
    let sku = s.search_products("cinta", 5).unwrap()[0].sku.clone();
    let e = s
        .update_product(
            &p,
            &ProductPatch {
                name: "Cinta aisladora 3M".into(),
                sku: sku.clone(),
                unit: "un".into(),
                price_minor: 1_490,
                taxable: true,
                min_milli: 3_000,
                category_uid: None,
                extra_category_uids: None,
                cost_minor: None,
                cost_sheet: None,
                stock_policy: None,
            },
        )
        .unwrap();
    assert_eq!(e.price_minor, 1_490);
    assert_eq!(e.min_milli, 3_000);
    assert_eq!(e.on_hand_milli, 5_000, "el stock no cambia al editar");
    assert!(
        s.update_product(
            &p,
            &ProductPatch {
                name: "x".into(),
                sku,
                unit: "zz".into(),
                price_minor: 1,
                taxable: true,
                min_milli: 0,
                category_uid: None,
                extra_category_uids: None,
                cost_minor: None,
                cost_sheet: None,
                stock_policy: None,
            }
        )
        .is_err()
    );
    let c = s
        .add_customer(&NewCustomer {
            name: "Juan".into(),
            ..Default::default()
        })
        .unwrap();
    let c = s
        .update_customer(
            &c.uid,
            &NewCustomer {
                name: "Juan Pérez".into(),
                rut: Some("12.345.678-5".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(c.name, "Juan Pérez");
    assert_eq!(c.rut.as_deref(), Some("12345678-5"));
    assert!(s.verify_audit().unwrap().ok);
}

#[test]
fn ficha_completa_del_cliente_y_condiciones_de_la_factura_interna() {
    use nucleo_app::nucleo_db::customers::CustomerProfile;
    use nucleo_app::sale_terms::{Receiver, SaleReference, SaleTerms};
    let (_d, _app, mut s) = session(BusinessProfile::Empresa);
    let c = s
        .add_customer(&NewCustomer {
            name: "Clínica Los Lagos SpA".into(),
            rut: Some("76.086.428-5".into()),
            profile: CustomerProfile {
                kind: "empresa".into(),
                business_activity: Some(" Servicios de salud ".into()),
                address: Some("Av. Philippi 1020".into()),
                commune: Some("Frutillar".into()),
                region: Some("Los Lagos".into()),
                invoice_email: Some("dte@clinica.cl".into()),
                payment_terms_days: 30,
                ..Default::default()
            },
            ..Default::default()
        })
        .unwrap();
    assert_eq!(
        c.profile.business_activity.as_deref(),
        Some("Servicios de salud")
    );
    assert_eq!(c.profile.payment_terms_days, 30);
    assert!(
        s.add_customer(&NewCustomer {
            name: "X".into(),
            profile: CustomerProfile {
                invoice_email: Some("sin-arroba".into()),
                ..Default::default()
            },
            ..Default::default()
        })
        .is_err()
    );

    // Factura interna a crédito 30 días con OC y HES; el receptor queda copiado en el documento.
    let p = product(&mut s, "Datalogger", 10_000, 6_000, 5);
    let today: String = rusqlite::Connection::open_in_memory()
        .unwrap()
        .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
        .unwrap();
    let fv = s
        .save_sale(
            &SaleInput {
                doc_type: "FV".into(),
                customer_uid: Some(c.uid.clone()),
                issue_date: today.clone(),
                lines: vec![line(Some(&p), "Datalogger", 2, 10_000, 0)],
                notes: None,
                terms: Some(SaleTerms {
                    payment: "credito".into(),
                    credit_days: Some(30),
                    references: vec![
                        SaleReference {
                            kind: "801".into(),
                            folio: "4500012345".into(),
                            date: Some(today.clone()),
                            note: None,
                        },
                        SaleReference {
                            kind: "HES".into(),
                            folio: "1000456".into(),
                            date: None,
                            note: None,
                        },
                    ],
                    receiver: Some(Receiver {
                        rut: c.rut.clone(),
                        name: Some(c.name.clone()),
                        activity: c.profile.business_activity.clone(),
                        address: c.profile.address.clone(),
                        commune: c.profile.commune.clone(),
                        ..Default::default()
                    }),
                    ..Default::default()
                }),
            },
            None,
        )
        .unwrap();
    let t = fv.terms.clone().unwrap();
    assert_eq!(t.references.len(), 2);
    assert!(t.due_date.is_some());
    assert_eq!(t.receiver.unwrap().commune.as_deref(), Some("Frutillar"));

    // Venta pagada por transferencia: el cobro toma la fecha de la transferencia.
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: Some(c.uid.clone()),
                issue_date: today.clone(),
                lines: vec![line(Some(&p), "Datalogger", 1, 10_000, 0)],
                notes: None,
                terms: Some(SaleTerms {
                    payment: "transferencia".into(),
                    bank: Some("Banco Estado".into()),
                    transfer_date: Some(today.clone()),
                    operation: Some("998877".into()),
                    ..Default::default()
                }),
            },
            None,
        )
        .unwrap();
    let v = s
        .effect_sale(
            &v.summary.uid,
            &EffectInput {
                mode: "contado".into(),
                method: "Transferencia".into(),
                due_date: None,
                account_uid: None,
            },
        )
        .unwrap();
    assert_eq!(v.payments.len(), 1);
    assert_eq!(v.payments[0].date, today);
    assert_eq!(
        v.terms.unwrap().payment_reference().as_deref(),
        Some("Banco Estado · 998877")
    );
}

#[test]
fn venta_con_los_datos_del_sii_documento_receptor_descripcion_y_orden_de_compra() {
    use nucleo_app::nucleo_db::customers::CustomerProfile;
    use nucleo_app::sale_terms::{Receiver, SaleReference, SaleTerms, Transport};
    let (_d, _app, mut s) = session(BusinessProfile::Empresa);
    let c = s
        .add_customer(&NewCustomer {
            name: "Segurmax SpA".into(),
            rut: Some("76.086.428-5".into()),
            profile: CustomerProfile {
                kind: "empresa".into(),
                commune: Some("Providencia".into()),
                city: Some("Santiago".into()),
                ..Default::default()
            },
            ..Default::default()
        })
        .unwrap();
    assert!(!c.profile.requires_po);
    let terms = |document: &str| SaleTerms {
        document: document.into(),
        payment: "transferencia".into(),
        references: vec![SaleReference {
            kind: "801".into(),
            folio: "4500012345".into(),
            ..Default::default()
        }],
        receiver: Some(Receiver {
            rut: Some("76.086.428-5".into()),
            name: Some("Segurmax SpA".into()),
            city: Some("Santiago".into()),
            purchase_kind: Some(4),
            requester_rut: Some("11.111.111-1".into()),
            ..Default::default()
        }),
        transport: Some(Transport {
            plate: Some("abcd12".into()),
            driver_name: Some("Juan Pérez".into()),
            ..Default::default()
        }),
        ..Default::default()
    };
    let mut l = line(None, "Verificación de puntos", 2, 15_000, 0);
    l.detail = Some("  Puntos 2 °C y 8 °C · serie EF123  ".into());
    let input = |t: SaleTerms, lines: Vec<LineInput>| SaleInput {
        doc_type: "VEN".into(),
        customer_uid: Some(c.uid.clone()),
        issue_date: HOY.into(),
        lines,
        notes: None,
        terms: Some(t),
    };
    let v = s
        .save_sale(&input(terms("Factura"), vec![l.clone()]), None)
        .unwrap();
    // La descripción extendida queda en la línea; el documento y el receptor, en las condiciones.
    assert_eq!(
        v.lines[0].detail.as_deref(),
        Some("Puntos 2 °C y 8 °C · serie EF123")
    );
    let t = v.terms.unwrap();
    assert_eq!(t.document, "factura");
    assert_eq!(t.transfer_kind, None);
    let r = t.receiver.unwrap();
    assert_eq!(r.purchase_kind, Some(4));
    assert_eq!(r.requester_rut.as_deref(), Some("11111111-1"));
    assert_eq!(t.transport.unwrap().plate.as_deref(), Some("ABCD12"));
    // La orden de compra deja recordado al cliente: la próxima venta la pide.
    assert!(
        s.customer_detail(&c.uid)
            .unwrap()
            .customer
            .profile
            .requires_po
    );

    // Guía: el tipo de traslado por omisión es «operación constituye venta».
    let g = s
        .save_sale(&input(terms("guia"), vec![l.clone()]), None)
        .unwrap();
    assert_eq!(g.terms.unwrap().transfer_kind, Some(1));

    // Lo que no existe en el SII se rechaza.
    assert!(matches!(
        s.save_sale(&input(terms("recibo"), vec![l.clone()]), None),
        Err(AppError::Validation(_))
    ));
    let mut malo = terms("factura");
    malo.receiver.as_mut().unwrap().purchase_kind = Some(9);
    assert!(s.save_sale(&input(malo, vec![l.clone()]), None).is_err());
    let mut largo = l.clone();
    largo.detail = Some("x".repeat(1001));
    assert!(
        s.save_sale(&input(terms("factura"), vec![largo]), None)
            .is_err()
    );

    // La descripción extendida sigue en la venta que nace de una cotización.
    let q = s
        .save_quote(
            &QuoteInput {
                customer_uid: Some(c.uid.clone()),
                prospect_name: None,
                issue_date: HOY.into(),
                valid_until: Some(in_30_days()),
                lines: vec![l],
                notes: None,
            },
            None,
        )
        .unwrap();
    assert!(q.lines[0].detail.is_some());
    let conv = s.convert_quote(&q.summary.uid).unwrap();
    assert_eq!(
        conv.lines[0].detail.as_deref(),
        Some("Puntos 2 °C y 8 °C · serie EF123")
    );
}

#[test]
fn cada_venta_muestra_quien_la_hizo() {
    let (_d, _app, mut s) = session(BusinessProfile::Empresa);
    s.set_password(&s.current_user().unwrap().uid, Some("clave-dueno-1"))
        .unwrap();
    s.create_user(&NewUser {
        username: "sofia".into(),
        display_name: "Sofía".into(),
        roles: vec!["ventas".into()],
        password: Some("clave-sofia-1".into()),
    })
    .unwrap();
    let venta = |s: &mut CompanySession| {
        s.save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: None,
                issue_date: HOY.into(),
                lines: vec![line(None, "Data logger", 1, 1000, 0)],
                notes: None,
                terms: None,
            },
            None,
        )
        .unwrap()
    };
    s.logout().unwrap();
    s.login("sofia", "clave-sofia-1").unwrap();
    let de_sofia = venta(&mut s);
    assert_eq!(de_sofia.summary.created_by.as_deref(), Some("Sofía"));
    assert_eq!(de_sofia.timeline[0].by.as_deref(), Some("Sofía"));
    assert_eq!(de_sofia.summary.issued_by, None, "sin documento del SII");

    // Lo que Claude hace con la sesión de alguien queda a nombre de esa persona, marcado «(Claude)».
    s.set_via_agent(true);
    let de_claude = venta(&mut s);
    s.set_via_agent(false);
    assert_eq!(
        de_claude.summary.created_by.as_deref(),
        Some("Sofía (Claude)")
    );

    let lista = s.list_sales(&SaleFilter::default()).unwrap();
    let quien = |uid: &str| {
        lista
            .iter()
            .find(|v| v.uid == uid)
            .and_then(|v| v.created_by.clone())
    };
    assert_eq!(quien(&de_sofia.summary.uid).as_deref(), Some("Sofía"));
    assert_eq!(
        quien(&de_claude.summary.uid).as_deref(),
        Some("Sofía (Claude)")
    );
}

/// Corregir una venta a crédito: vuelve a borrador y se confirma otra vez con un vencimiento nuevo.
/// No se corrige si ya tiene abonos o si se documentó con un documento emitido fuera de NÚCLEO.
#[test]
fn corregir_una_venta_confirmada() {
    let (_d, _app, mut s) = session(BusinessProfile::Empresa);
    let p = product(&mut s, "Data logger", 10_000, 6_000, 5);
    let c = s
        .add_customer(&NewCustomer {
            name: "Clínica Sur".into(),
            ..Default::default()
        })
        .unwrap()
        .uid;
    let nueva = |s: &mut CompanySession, qty: i64| {
        s.save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: Some(c.clone()),
                issue_date: HOY.into(),
                lines: vec![line(Some(&p), "Data logger", qty, 10_000, 0)],
                notes: None,
                terms: None,
            },
            None,
        )
        .unwrap()
        .summary
        .uid
    };
    let credito = EffectInput {
        mode: "credito".into(),
        method: String::new(),
        due_date: Some("2027-01-10".into()),
        account_uid: None,
    };
    let v = nueva(&mut s, 2);
    // Un borrador se edita directamente.
    assert!(
        s.reopen_sale(&v, "x")
            .unwrap_err()
            .to_string()
            .contains("borrador")
    );
    s.effect_sale(&v, &credito).unwrap();
    let r = s.reopen_sale(&v, "eran 3 unidades").unwrap();
    assert_eq!(r.summary.commercial_state, "borrador");
    assert!(
        r.timeline
            .iter()
            .any(|t| t.text.contains("eran 3 unidades"))
    );
    s.save_sale(
        &SaleInput {
            doc_type: "VEN".into(),
            customer_uid: Some(c.clone()),
            issue_date: HOY.into(),
            lines: vec![line(Some(&p), "Data logger", 3, 10_000, 0)],
            notes: None,
            terms: None,
        },
        Some(&v),
    )
    .unwrap();
    // Se confirma otra vez: el vencimiento anterior quedó anulado y el nuevo toma su lugar.
    let e = s.effect_sale(&v, &credito).unwrap();
    assert_eq!(e.summary.commercial_state, "efectuada");
    assert_eq!(e.lines[0].qty_milli, 3000);
    let total = e.summary.total_minor;
    assert_eq!(
        s.search_products("Data logger", 5).unwrap()[0].on_hand_milli,
        2000
    );
    let pagada = s
        .register_payment(&v, total, "Transferencia", HOY, None)
        .unwrap();
    assert_eq!(pagada.summary.paid_minor, total);

    // Con abonos registrados no se corrige.
    let v2 = nueva(&mut s, 1);
    s.effect_sale(&v2, &credito).unwrap();
    s.register_payment(&v2, 5_000, "Transferencia", HOY, None)
        .unwrap();
    assert!(
        s.reopen_sale(&v2, "x")
            .unwrap_err()
            .to_string()
            .contains("abonos")
    );

    // Documentada con una factura emitida fuera de NÚCLEO: esa factura existe.
    let v3 = nueva(&mut s, 1);
    s.effect_sale(&v3, &credito).unwrap();
    s.mark_documented(
        &v3,
        &ExternalRefInput {
            doc_kind: Some("Factura electrónica".into()),
            external_number: Some("555".into()),
            issue_date: Some(HOY.into()),
            observation: None,
        },
    )
    .unwrap();
    let e = s.reopen_sale(&v3, "x").unwrap_err().to_string();
    assert!(e.contains("555") && e.contains("nota de crédito"), "{e}");
}

fn hoy_local() -> String {
    rusqlite::Connection::open_in_memory()
        .unwrap()
        .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
        .unwrap()
}

/// D-COSTO-01: una línea escrita a mano que nombra un producto del catálogo queda unida a él (stock
/// y costo como cualquier otra); lo vendido sin costo se avisa en el Inicio y se completa cuando el
/// costo se conoce, sin tocar el stock ni los costos que ya estaban.
#[test]
fn lo_vendido_sin_costo_se_avisa_y_se_completa_sin_tocar_el_stock() {
    let (_d, _app, mut s) = session(BusinessProfile::Empresa);
    let today = hoy_local();
    let p = product(
        &mut s,
        "RC-5+ con sonda, rango de -40C° a 85C°",
        22_000,
        17_100,
        10,
    );
    let stock = |s: &CompanySession, p: &str| {
        s.product_inventory(p, None).unwrap().by_warehouse[0].on_hand_milli
    };
    let contado = EffectInput {
        mode: "contado".into(),
        method: "Efectivo".into(),
        due_date: None,
        account_uid: None,
    };
    let vender = |s: &mut CompanySession, l: LineInput| {
        let uid = s
            .save_sale(
                &SaleInput {
                    doc_type: "VEN".into(),
                    customer_uid: None,
                    issue_date: today.clone(),
                    lines: vec![l],
                    notes: None,
                    terms: None,
                },
                None,
            )
            .unwrap()
            .summary
            .uid;
        s.effect_sale(&uid, &contado).unwrap();
        uid
    };

    // 1. El nombre del producto escrito a mano (otras mayúsculas y signos) es el producto.
    let v1 = vender(
        &mut s,
        line(None, "rc-5+ con sonda rango de -40c a 85c", 2, 22_000, 0),
    );
    let d1 = s.sale(&v1).unwrap();
    assert_eq!(d1.lines[0].product_uid.as_deref(), Some(p.as_str()));
    assert_eq!(stock(&s, &p), 8_000, "descontó stock como cualquier venta");
    assert_eq!(d1.cost_minor, 34_200);

    // 2. Una línea de un producto que todavía no está en el catálogo: queda sin costo y se avisa.
    let v2 = vender(
        &mut s,
        line(None, "Termohigrómetro digital HTC-2", 5, 5_200, 0),
    );
    let _envio = vender(&mut s, line(None, "Despacho a Valdivia", 1, 5_000, 0));
    let d = s.dashboard().unwrap();
    assert_eq!(
        d.month_uncosted_net_minor, 26_000,
        "el despacho no es mercadería"
    );
    assert_eq!(
        d.month_uncosted,
        vec!["Termohigrómetro digital HTC-2".to_string()]
    );

    // 3. Al crear el producto con su costo, la venta anterior lo toma (sin mover stock).
    let h = product(&mut s, "Termohigrómetro digital HTC-2", 5_200, 3_000, 0);
    let d2 = s.sale(&v2).unwrap();
    assert_eq!(d2.lines[0].product_uid.as_deref(), Some(h.as_str()));
    assert_eq!(d2.cost_minor, 15_000);
    assert_eq!(
        stock(&s, &h),
        0,
        "lo que no salió de bodega lo cuadra el inventario"
    );
    assert_eq!(s.dashboard().unwrap().month_uncosted_net_minor, 0);
    assert!(
        s.complete_sale_costs().unwrap().is_empty(),
        "lo ya completado no se vuelve a tocar"
    );
    assert_eq!(
        s.sale(&v1).unwrap().cost_minor,
        34_200,
        "un costo puesto no cambia"
    );

    // 4. Un producto que se vendió sin haber tenido nunca costo (ya tiene movimientos): al anotar
    //    su costo en la ficha se completa, también en lo vendido.
    let r = product(&mut s, "RCW-360 PLUS | 4G + Sonda", 194_580, 0, 3);
    let v4 = vender(
        &mut s,
        line(Some(&r), "RCW-360 PLUS | 4G + Sonda", 1, 194_580, 0),
    );
    assert_eq!(s.sale(&v4).unwrap().cost_minor, 0);
    assert_eq!(s.dashboard().unwrap().month_uncosted_net_minor, 194_580);
    let prod = s
        .search_products("", 200)
        .unwrap()
        .into_iter()
        .find(|x| x.uid == r)
        .unwrap();
    s.update_product(
        &r,
        &nucleo_app::sales_ops::ProductPatch {
            name: prod.name.clone(),
            sku: prod.sku.clone(),
            unit: "un".into(),
            price_minor: prod.price_minor,
            taxable: true,
            min_milli: 0,
            category_uid: None,
            extra_category_uids: None,
            cost_minor: Some(98_000),
            cost_sheet: None,
            stock_policy: None,
        },
    )
    .unwrap();
    assert_eq!(s.sale(&v4).unwrap().cost_minor, 98_000);
    assert_eq!(s.dashboard().unwrap().month_uncosted_net_minor, 0);
    assert_eq!(
        stock(&s, &r),
        2_000,
        "el stock no cambia al completar el costo"
    );
}
