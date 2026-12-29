//! Notas de crédito (D-NC-01): la que anula deja la factura sin cobro y fuera de las ventas; la que
//! rebaja baja la deuda y la venta del mes de la nota; se encuentran en el Registro de Ventas del SII.

use nucleo_app::core_ops::BusinessPatch;
use nucleo_app::credit_note_ops::CreditNoteInput;
use nucleo_app::sales_ops::{
    EffectInput, ExternalRefInput, LineInput, NewProduct, SaleFilter, SaleInput,
};
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore, NewCustomer};

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Comercial Ejemplo", BusinessProfile::Empresa)
        .unwrap();
    let mut s = app.open_company(&c.company.uid).unwrap();
    // Tasa de EJEMPLO anotada por el usuario (no es un valor normativo).
    s.update_business(&BusinessPatch {
        tax_rate_user_ppm: Some(100_000),
        ..Default::default()
    })
    .unwrap();
    (data, app, s)
}

fn today() -> String {
    rusqlite::Connection::open_in_memory()
        .unwrap()
        .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
        .unwrap()
}

/// Factura a crédito de 10 unidades por $100.000 netos ($110.000 con el impuesto de ejemplo).
fn invoice(s: &mut CompanySession, folio: i64) -> String {
    let customer = s
        .search_customers("Hospital", 5)
        .unwrap()
        .into_iter()
        .next()
        .map(|c| c.uid)
        .unwrap_or_else(|| {
            s.add_customer(&NewCustomer {
                name: "Hospital Ejemplo".into(),
                ..Default::default()
            })
            .unwrap()
            .uid
        });
    let product = s
        .search_products("RC-5", 5)
        .unwrap()
        .into_iter()
        .next()
        .map(|p| p.uid)
        .unwrap_or_else(|| {
            s.add_product(&NewProduct {
                sku: Some("RC-5".into()),
                name: "Registrador".into(),
                unit: None,
                kind: "producto".into(),
                price_minor: 10_000,
                cost_minor: Some(4_000),
                taxable: Some(true),
                initial_stock_milli: Some(100_000),
                category_uid: None,
                extra_category_uids: None,
                cost_sheet: None,
                stock_policy: None,
            })
            .unwrap()
            .uid
        });
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "FV".into(),
                customer_uid: Some(customer),
                issue_date: today(),
                lines: vec![LineInput {
                    product_uid: Some(product),
                    description: "Registrador".into(),
                    qty_milli: 10_000,
                    unit_price_minor: 10_000,
                    discount_ppm: 0,
                    taxable: true,
                    detail: None,
                }],
                notes: None,
                terms: None,
            },
            None,
        )
        .unwrap();
    let uid = v.summary.uid;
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
    s.mark_documented(
        &uid,
        &ExternalRefInput {
            doc_kind: Some("Factura electrónica".into()),
            external_number: Some(folio.to_string()),
            issue_date: Some(today()),
            observation: None,
        },
    )
    .unwrap();
    uid
}

fn stock(s: &CompanySession) -> i64 {
    s.search_products("RC-5", 5).unwrap()[0].on_hand_milli / 1000
}

fn note(folio: i64, invoice: i64, total: Option<i64>) -> CreditNoteInput {
    CreditNoteInput {
        invoice_folio: Some(invoice),
        folio,
        issue_date: today(),
        total_minor: total,
        ..Default::default()
    }
}

/// Registro de Ventas con las facturas 106, 110 y 111 y dos notas: la 28 anula la 106 y la 30
/// rebaja $11.000 de la 111. La 31 corrige una factura que no está en NÚCLEO.
fn registro() -> String {
    let d = today();
    let dmy = format!("{}/{}/{}", &d[8..10], &d[5..7], &d[..4]);
    format!(
        "Nro;Tipo Doc;Tipo Venta;Rut cliente;Razon Social;Folio;Fecha Docto;Monto Exento;Monto Neto;Monto IVA;Monto total;Tipo Docto. Referencia;Folio Docto. Referencia\n\
1;33;Del Giro;76123456-0;Hospital Ejemplo;106;{dmy};0;100000;10000;110000;0;\n\
2;33;Del Giro;76123456-0;Hospital Ejemplo;110;{dmy};0;100000;10000;110000;0;\n\
3;33;Del Giro;76123456-0;Hospital Ejemplo;111;{dmy};0;100000;10000;110000;0;\n\
4;61;Del Giro;76123456-0;Hospital Ejemplo;28;{dmy};0;100000;10000;110000;33;106\n\
5;61;Del Giro;76123456-0;Hospital Ejemplo;30;{dmy};0;10000;1000;11000;33;111\n\
6;61;Del Giro;76123456-0;Hospital Ejemplo;31;{dmy};0;10000;1000;11000;33;999\n"
    )
}

#[test]
fn la_nota_que_anula_deja_la_factura_sin_cobro_y_la_que_rebaja_baja_la_deuda() {
    let (_d, _app, mut s) = session();
    let a = invoice(&mut s, 106);
    invoice(&mut s, 110);
    let c = invoice(&mut s, 111);
    assert_eq!(stock(&s), 70);
    assert_eq!(s.dashboard().unwrap().receivable_minor, 330_000);
    assert!(s.credit_notes_pending().unwrap().is_empty());

    // El Registro de Ventas del SII trae las notas con la factura que corrigen. Nada se aplica solo.
    let period = today()[..7].to_string();
    s.import_rcv(&period, "venta", Some("RCV_VENTA.csv"), &registro())
        .unwrap();
    let p = s.credit_notes_pending().unwrap();
    assert_eq!(p.len(), 3);
    assert_eq!((p[0].folio, p[0].kind.as_deref()), (28, Some("anula")));
    assert!(
        p[0].effect.contains("deja de deberse $110.000"),
        "{}",
        p[0].effect
    );
    assert_eq!((p[1].folio, p[1].kind.as_deref()), (30, Some("descuenta")));
    assert!(
        p[1].effect.contains("quedaría debiendo $99.000"),
        "{}",
        p[1].effect
    );
    assert!(p[2].kind.is_none() && p[2].effect.contains("no está en NÚCLEO"));
    assert_eq!(s.dashboard().unwrap().receivable_minor, 330_000);
    let d = s.dashboard().unwrap();
    assert!(
        d.alerts
            .iter()
            .any(|x| x.kind == "notas_credito" && x.count == 3)
    );

    // La 28 anula la 106: sin deuda, fuera de las ventas y con su stock de vuelta. No se borra.
    let done = s.register_credit_note(&note(28, 106, None)).unwrap();
    assert_eq!(done.note.kind, "anula");
    assert_eq!(done.note.source, "registro_sii");
    assert_eq!(done.sale.summary.uid, a);
    assert_eq!(done.sale.summary.commercial_state, "anulada");
    assert!(
        done.sale
            .void_reason
            .unwrap()
            .starts_with("Nota de crédito N° 28 del ")
    );
    assert!(done.sale.external_ref.is_some(), "su factura sigue anotada");
    assert_eq!(stock(&s), 80);
    let d = s.dashboard().unwrap();
    assert_eq!(d.receivable_minor, 220_000);
    assert_eq!(d.month_sales_minor, 220_000);

    // La 30 rebaja la 111: se debe menos y se vendió menos, con su IVA en proporción.
    let done = s
        .register_credit_note(&note(30, 111, Some(11_000)))
        .unwrap();
    assert_eq!(done.note.kind, "descuenta");
    assert_eq!(done.sale.summary.uid, c);
    assert_eq!(done.sale.summary.commercial_state, "efectuada");
    assert_eq!(done.sale.summary.payment_state, "abonada");
    let d = s.dashboard().unwrap();
    assert_eq!(d.receivable_minor, 209_000);
    assert_eq!(d.month_sales_minor, 209_000);
    assert_eq!(d.month_profit_minor, 190_000 - 80_000);
    // El reporte por cliente y el del mes dicen lo mismo, y la nota no cuenta como otra venta.
    let list = s
        .list_sales(&SaleFilter {
            view: Some("por_cobrar".into()),
            query: None,
        })
        .unwrap();
    assert_eq!(list.len(), 2);

    // Pagado el resto, la venta queda cerrada: la nota cubrió su parte.
    s.register_payment(&c, 99_000, "Transferencia", &today(), None)
        .unwrap();
    assert_eq!(s.sale(&c).unwrap().summary.payment_state, "pagada");
    assert_eq!(s.dashboard().unwrap().receivable_minor, 110_000);

    // Una sola vez por folio, y sin rebajar más de lo que queda.
    assert!(
        s.register_credit_note(&note(30, 111, Some(11_000)))
            .unwrap_err()
            .to_string()
            .contains("ya está registrada")
    );
    assert!(
        s.register_credit_note(&note(32, 111, Some(100_000)))
            .is_err()
    );
    // Sobre lo ya pagado: queda a favor del cliente, no una deuda negativa.
    let done = s.register_credit_note(&note(33, 111, Some(5_500))).unwrap();
    // Los $5.500 salen de su cobro y quedan como saldo del cliente (D-SALDO-01).
    assert_eq!(done.note.applied_minor, 5_500);
    assert_eq!(
        s.customer_balances(None, false).unwrap()[0].left_minor,
        5_500
    );
    assert!(
        done.changes
            .iter()
            .any(|t| t.contains("a favor del cliente")),
        "{:?}",
        done.changes
    );
    assert_eq!(s.dashboard().unwrap().receivable_minor, 110_000);
    assert_eq!(s.credit_notes(Some(&c)).unwrap().len(), 2);
    assert_eq!(s.credit_notes_pending().unwrap().len(), 1);
    // Con una nota encima ya no se corrige volviéndola a borrador.
    assert!(s.reopen_sale(&c, "cambiar algo").is_err());

    // Sin el registro del SII, el borrador del F29 con datos de NÚCLEO llega al mismo débito:
    // tres facturas menos sus notas.
    s.clear_rcv(&period, "venta").unwrap();
    let v = s.f29(&period).unwrap();
    assert_eq!(v.result.codes[&503], 3);
    assert_eq!(v.result.codes[&502], 30_000);
    assert_eq!(v.result.codes[&509], 3, "tres notas de crédito");
    assert_eq!(v.result.codes[&510], 10_000 + 1_000 + 500);
}

#[test]
fn una_venta_ya_anulada_solo_se_enlaza_y_una_guia_no_lleva_nota() {
    let (_d, _app, mut s) = session();
    let a = invoice(&mut s, 200);
    s.void_sale(&a, "el cliente desistió").unwrap();
    let before = stock(&s);
    let done = s
        .register_credit_note(&CreditNoteInput {
            sale_uid: Some(a.clone()),
            folio: 40,
            issue_date: today(),
            reason: Some("desistió".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(done.note.kind, "anula");
    assert_eq!(stock(&s), before, "no devuelve el stock dos veces");
    assert!(
        s.register_credit_note(&note(41, 555, None)).is_err(),
        "factura que no está"
    );
    assert!(
        s.register_credit_note(&CreditNoteInput {
            folio: 42,
            issue_date: today(),
            ..Default::default()
        })
        .is_err(),
        "sin factura"
    );
}

/// La nota que difiere en un peso de la factura (redondeo del IVA) la anula igual; una menor de
/// verdad, no.
#[test]
fn unos_pesos_de_redondeo_no_dejan_la_factura_a_medio_anular() {
    let (_d, _a, mut s) = session();
    let uid = invoice(&mut s, 120);
    let total = s.sale(&uid).unwrap().summary.total_minor;
    s.register_credit_note(&note(41, 120, Some(total - 1)))
        .unwrap();
    assert_eq!(s.sale(&uid).unwrap().summary.commercial_state, "anulada");

    let other = invoice(&mut s, 121);
    s.register_credit_note(&note(42, 121, Some(total - 500)))
        .unwrap();
    let v = s.sale(&other).unwrap().summary;
    assert_ne!(v.commercial_state, "anulada");
    assert_eq!(
        v.total_minor - v.paid_minor,
        500,
        "sigue debiendo lo que la nota no cubre"
    );
}
