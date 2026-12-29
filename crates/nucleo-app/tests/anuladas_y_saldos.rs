//! Ventas anuladas (se encuentran y dicen que lo están), el dinero que tenían (D-SALDO-01), un solo
//! envío vigente por venta (D-ENVIO-04) y las reglas del banco que no confunden a un cliente con un
//! traspaso (D-BANCO-08).

use nucleo_app::bank_ops::{ImportStatementInput, ReconcileAction, StatementLineInput};
use nucleo_app::bank_rules::BankRuleInput;
use nucleo_app::credit_note_ops::CreditNoteInput;
use nucleo_app::customer_balance::{RefundInput, VoidMoney};
use nucleo_app::finance_ops::AccountInput;
use nucleo_app::sales_ops::{
    EffectInput, ExternalRefInput, LineInput, NewProduct, SaleFilter, SaleInput,
};
use nucleo_app::ship_ops::{ShipRules, ShipmentInput, SizeRule};
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore, NewCustomer};

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Comercial Ejemplo", BusinessProfile::Empresa)
        .unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
    (data, app, s)
}

fn day(offset: i64) -> String {
    rusqlite::Connection::open_in_memory()
        .unwrap()
        .query_row(
            "SELECT date('now', 'localtime', ?1)",
            [format!("{offset} day")],
            |r| r.get(0),
        )
        .unwrap()
}

fn account(s: &mut CompanySession, name: &str, kind: &str, channel: Option<&str>) -> String {
    s.create_money_account(&AccountInput {
        kind: kind.into(),
        name: name.into(),
        bank_name: None,
        account_label: None,
        opening_minor: 0,
        opening_date: Some(day(-60)),
        por_rendir: None,
        channel: channel.map(String::from),
    })
    .unwrap()
    .into_iter()
    .find(|a| a.name == name)
    .unwrap()
    .uid
}

fn balance(s: &CompanySession, name: &str) -> i64 {
    s.money_accounts()
        .unwrap()
        .into_iter()
        .find(|a| a.name == name)
        .unwrap()
        .balance_minor
}

fn customer(s: &mut CompanySession, name: &str, rut: Option<&str>) -> String {
    s.add_customer(&NewCustomer {
        name: name.into(),
        rut: rut.map(String::from),
        ..Default::default()
    })
    .unwrap()
    .uid
}

/// Producto de $10.000 con 1.000 unidades (una sola vez por empresa).
fn product(s: &mut CompanySession) -> String {
    if let Some(p) = s.search_products("RC-51H", 5).unwrap().first() {
        return p.uid.clone();
    }
    s.add_product(&NewProduct {
        sku: Some("RC-51H".into()),
        name: "RC-51H".into(),
        unit: None,
        kind: "producto".into(),
        price_minor: 10_000,
        cost_minor: Some(4_000),
        taxable: Some(false),
        initial_stock_milli: Some(1_000_000),
        category_uid: None,
        extra_category_uids: None,
        cost_sheet: None,
        stock_policy: None,
    })
    .unwrap()
    .uid
}

fn stock(s: &CompanySession) -> i64 {
    s.search_products("RC-51H", 5).unwrap()[0].on_hand_milli / 1000
}

fn draft(s: &mut CompanySession, who: &str, units: i64) -> String {
    let p = product(s);
    s.save_sale(
        &SaleInput {
            doc_type: "FV".into(),
            customer_uid: Some(who.into()),
            issue_date: day(-3),
            lines: vec![LineInput {
                product_uid: Some(p),
                description: "RC-51H".into(),
                qty_milli: units * 1000,
                unit_price_minor: 10_000,
                discount_ppm: 0,
                taxable: false,
                detail: None,
            }],
            notes: None,
            terms: None,
        },
        None,
    )
    .unwrap()
    .summary
    .uid
}

/// Venta confirmada: a crédito, o al contado en la cuenta indicada.
fn sale(s: &mut CompanySession, who: &str, units: i64, paid_in: Option<&str>) -> String {
    let uid = draft(s, who, units);
    s.effect_sale(
        &uid,
        &EffectInput {
            mode: if paid_in.is_some() {
                "contado"
            } else {
                "credito"
            }
            .into(),
            method: "Transferencia".into(),
            due_date: Some(day(20)),
            account_uid: paid_in.map(String::from),
        },
    )
    .unwrap();
    uid
}

fn money(fate: &str, to: Option<&str>) -> VoidMoney {
    VoidMoney {
        fate: fate.into(),
        to_sale_uid: to.map(String::from),
    }
}

fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[test]
fn una_venta_anulada_se_encuentra_y_dice_que_lo_esta() {
    let (_d, _app, mut s) = session();
    let c = customer(&mut s, "Importadora Ejemplo Ltda.", None);
    let a = sale(&mut s, &c, 2, None);
    s.mark_documented(
        &a,
        &ExternalRefInput {
            doc_kind: Some("Factura electrónica".into()),
            external_number: Some("603".into()),
            issue_date: Some(day(-3)),
            observation: None,
        },
    )
    .unwrap();
    let number = s.sale(&a).unwrap().summary.number;
    s.void_sale(&a, "duplicada").unwrap();
    // Por su número (en minúsculas también), por su identificador o por el folio de su factura.
    for q in [
        number.as_str(),
        &number.to_lowercase(),
        &a,
        "603",
        "Factura 603",
        "factura N° 603",
    ] {
        let v = s
            .find_sale(q)
            .unwrap()
            .unwrap_or_else(|| panic!("no encontró {q}"));
        assert_eq!(v.summary.uid, a, "{q}");
        assert_eq!(v.summary.commercial_state, "anulada");
        assert_eq!(v.void_reason.as_deref(), Some("duplicada"));
    }
    assert!(s.find_sale("FV-999999").unwrap().is_none());
    assert!(s.find_sale("boleta 603").unwrap().is_none());
    assert!(s.find_sale("importadora").unwrap().is_none());
    // En la lista general no aparece, salvo que se pida por su número exacto.
    let list = |s: &CompanySession, q: Option<&str>| {
        s.list_sales(&SaleFilter {
            query: q.map(String::from),
            view: Some("todas".into()),
        })
        .unwrap()
        .len()
    };
    assert_eq!(list(&s, None), 0);
    assert_eq!(list(&s, Some("Importadora")), 0);
    assert_eq!(list(&s, Some(&number)), 1);
    // Anulada: ni pagada ni por pagar.
    let v = s.sale(&a).unwrap();
    assert_eq!(
        (v.summary.paid_minor, v.summary.payment_state.as_str()),
        (0, "sin_pago")
    );
}

#[test]
fn anular_una_venta_cobrada_exige_decir_que_pasa_con_el_dinero() {
    let (_d, _app, mut s) = session();
    let bank = account(&mut s, "BCI", "banco", None);
    let c = customer(&mut s, "Hospital Ejemplo", None);
    let a = sale(&mut s, &c, 10, Some(&bank));
    assert_eq!(balance(&s, "BCI"), 100_000);
    assert_eq!(stock(&s), 990);

    // Sin decirlo, no se anula y nada cambia.
    let e = text(s.void_sale_with(&a, "se hizo de nuevo", None).unwrap_err());
    assert!(e.contains("$100.000") && e.contains("PAG-"), "{e}");
    assert_eq!(s.sale(&a).unwrap().summary.payment_state, "pagada");
    assert_eq!(stock(&s), 990);

    // Pasa a otra venta: la paga y lo que sobra queda a favor. El dinero no se mueve del banco.
    let b = sale(&mut s, &c, 7, None);
    let v = s
        .void_sale_with(&a, "se hizo de nuevo", Some(&money("otra_venta", Some(&b))))
        .unwrap();
    assert_eq!(v.summary.commercial_state, "anulada");
    assert_eq!(
        (v.summary.paid_minor, v.summary.payment_state.as_str()),
        (0, "sin_pago")
    );
    assert!(v.payments.is_empty());
    assert_eq!(v.former_payments.len(), 1);
    let f = &v.former_payments[0];
    let nb = s.sale(&b).unwrap().summary.number;
    assert_eq!(f.state, "a_favor");
    assert!(
        f.text.contains("quedan $30.000 a favor")
            && f.text.contains(&format!("$70.000 pagaron {nb}")),
        "{}",
        f.text
    );
    assert_eq!(balance(&s, "BCI"), 100_000);
    let vb = s.sale(&b).unwrap();
    assert_eq!(vb.summary.payment_state, "pagada");
    assert_eq!(vb.payments[0].amount_minor, 70_000);
    assert_eq!(
        vb.payments[0].from_sale.as_deref(),
        Some(v.summary.number.as_str())
    );
    assert_eq!(stock(&s), 993, "vuelven las 10 de la anulada");

    // El saldo paga otra venta, hasta donde alcanza.
    let list = s.customer_balances(None, false).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(
        (list[0].left_minor, list[0].intent.as_str()),
        (30_000, "a_favor")
    );
    let d = sale(&mut s, &c, 5, None);
    assert!(
        s.apply_customer_balance(&list[0].uid, &d, Some(40_000))
            .is_err()
    );
    let vd = s.apply_customer_balance(&list[0].uid, &d, None).unwrap();
    assert_eq!(
        (vd.summary.paid_minor, vd.summary.payment_state.as_str()),
        (30_000, "abonada")
    );
    assert!(s.customer_balances(None, false).unwrap().is_empty());
    assert_eq!(s.customer_balances(Some(&c), true).unwrap().len(), 1);

    // Quitar ese cobro de la venta no lo anula: vuelve al saldo del cliente.
    let pag = vd.payments[0].number.clone();
    let e = text(s.void_sale_payment(&pag, "era de otra venta").unwrap_err());
    assert!(e.contains("paga varias ventas"), "{e}");
    let vd = s
        .void_payment_of_sale(&pag, "era de otra venta", Some(&d))
        .unwrap();
    assert_eq!(vd.summary.paid_minor, 0);
    assert_eq!(
        s.customer_balances(None, false).unwrap()[0].left_minor,
        30_000
    );
    assert_eq!(balance(&s, "BCI"), 100_000);
    // Y una venta pagada con un saldo no se vuelve a borrador llevándose el dinero.
    assert!(text(s.reopen_sale(&b, "cambiar algo").unwrap_err()).contains("saldo de otra venta"));

    // Anular la venta que el saldo pagó: el dinero vuelve completo, en un solo saldo.
    s.void_sale_with(&b, "tampoco iba", Some(&money("devolver", None)))
        .unwrap();
    let list = s.customer_balances(None, false).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(
        (list[0].left_minor, list[0].intent.as_str()),
        (100_000, "devolver")
    );
    assert!(
        s.dashboard()
            .unwrap()
            .alerts
            .iter()
            .any(|x| x.kind == "saldos_clientes" && x.amount_minor == Some(100_000))
    );

    // Se devuelve en dos partes: sale de la cuenta con un egreso y baja el saldo.
    let refund = |amount: Option<i64>| RefundInput {
        amount_minor: amount,
        date: day(0),
        method: "Transferencia".into(),
        account_uid: Some(bank.clone()),
        reference: None,
    };
    let uid = list[0].uid.clone();
    s.refund_customer_balance(&uid, &refund(Some(40_000)))
        .unwrap();
    assert_eq!(balance(&s, "BCI"), 60_000);
    s.refund_customer_balance(&uid, &refund(None)).unwrap();
    assert_eq!(balance(&s, "BCI"), 0);
    assert!(s.customer_balances(None, false).unwrap().is_empty());
    let va = s.sale(&a).unwrap();
    assert_eq!(va.former_payments[0].state, "usado");
    // Una devolución mal anotada se deshace y el dinero vuelve al saldo.
    let egr = s.customer_balances(None, true).unwrap()[0]
        .moves
        .iter()
        .rev()
        .find_map(|m| m.refund_number.clone())
        .unwrap();
    s.void_sale_payment(&egr, "no se transfirió").unwrap();
    assert_eq!(balance(&s, "BCI"), 60_000);
    assert_eq!(
        s.customer_balances(None, false).unwrap()[0].left_minor,
        60_000
    );
}

#[test]
fn el_dinero_de_una_venta_anulada_antes_se_decide_despues() {
    let (_d, _app, mut s) = session();
    let bank = account(&mut s, "BCI", "banco", None);
    let c = customer(&mut s, "Importadora Ejemplo", None);
    let a = sale(&mut s, &c, 25, Some(&bank));
    // Así anulaban las versiones anteriores: con sus cobros.
    let v = s.void_sale(&a, "duplicada").unwrap();
    assert_eq!(balance(&s, "BCI"), 0);
    assert_eq!(v.former_payments[0].state, "anulado");
    assert!(v.former_payments[0].text.contains("duplicada"));
    // El dinero sí había llegado: vuelve a estar en la cuenta, como saldo del cliente.
    let v = s.settle_void_money(&a, &money("a_favor", None)).unwrap();
    assert_eq!(balance(&s, "BCI"), 250_000);
    assert_eq!(v.summary.paid_minor, 0);
    assert_eq!(v.former_payments.len(), 1);
    assert_eq!(v.former_payments[0].state, "a_favor");
    // Cambia de idea: se devuelve; o nunca llegó, y se anula.
    s.settle_void_money(&a, &money("devolver", None)).unwrap();
    assert_eq!(
        s.customer_balances(None, false).unwrap()[0].intent,
        "devolver"
    );
    s.settle_void_money(&a, &money("anular", None)).unwrap();
    assert_eq!(balance(&s, "BCI"), 0);
    assert!(s.customer_balances(None, true).unwrap().is_empty());
    assert_eq!(s.sale(&a).unwrap().former_payments[0].state, "anulado");
    assert!(s.settle_void_money(&a, &money("anular", None)).is_err());
    // Y otra vez a favor, sin duplicar el saldo.
    s.settle_void_money(&a, &money("a_favor", None)).unwrap();
    let l = s.customer_balances(None, true).unwrap();
    assert_eq!((l.len(), l[0].left_minor), (1, 250_000));
    // Una venta vigente no tiene dinero por decidir.
    let b = sale(&mut s, &c, 1, Some(&bank));
    assert!(s.settle_void_money(&b, &money("a_favor", None)).is_err());
}

#[test]
fn el_pago_de_un_pedido_que_se_registro_de_nuevo_no_se_cuenta_dos_veces() {
    use nucleo_app::sale_terms::{SaleReference, SaleTerms};
    let (_d, _app, mut s) = session();
    let bank = account(&mut s, "BCI", "banco", None);
    let c = customer(&mut s, "Importadora Ejemplo", None);
    let p = product(&mut s);
    let web = |s: &mut CompanySession| {
        let uid = s
            .save_sale(
                &SaleInput {
                    doc_type: "FV".into(),
                    customer_uid: Some(c.clone()),
                    issue_date: day(-3),
                    lines: vec![LineInput {
                        product_uid: Some(p.clone()),
                        description: "RC-51H".into(),
                        qty_milli: 6_000,
                        unit_price_minor: 10_000,
                        discount_ppm: 0,
                        taxable: false,
                        detail: None,
                    }],
                    notes: None,
                    terms: Some(SaleTerms {
                        references: vec![SaleReference {
                            kind: "WEB".into(),
                            folio: "1290".into(),
                            ..Default::default()
                        }],
                        ..Default::default()
                    }),
                },
                None,
            )
            .unwrap()
            .summary
            .uid;
        s.effect_sale(
            &uid,
            &EffectInput {
                mode: "contado".into(),
                method: "Transferencia".into(),
                due_date: None,
                account_uid: Some(bank.clone()),
            },
        )
        .unwrap();
        uid
    };
    let first = web(&mut s);
    s.void_sale(&first, "sin stock").unwrap();
    let again = web(&mut s);
    let number = s.sale(&again).unwrap().summary.number;
    let e = text(
        s.settle_void_money(&first, &money("a_favor", None))
            .unwrap_err(),
    );
    assert!(e.contains(&number) && e.contains("duplicaría"), "{e}");
    assert_eq!(balance(&s, "BCI"), 60_000);
    assert_eq!(s.sale(&first).unwrap().former_payments[0].state, "anulado");
    // Si la nueva también se anula, ese dinero vuelve a poder decidirse.
    s.void_sale(&again, "desistió").unwrap();
    s.settle_void_money(&again, &money("devolver", None))
        .unwrap();
    assert_eq!(balance(&s, "BCI"), 60_000);
}

#[test]
fn una_nota_de_credito_sobre_algo_pagado_deja_el_saldo_del_cliente() {
    let (_d, _app, mut s) = session();
    let bank = account(&mut s, "BCI", "banco", None);
    let c = customer(&mut s, "Hospital Ejemplo", None);
    let a = sale(&mut s, &c, 10, Some(&bank));
    s.mark_documented(
        &a,
        &ExternalRefInput {
            doc_kind: Some("Factura electrónica".into()),
            external_number: Some("700".into()),
            issue_date: Some(day(-3)),
            observation: None,
        },
    )
    .unwrap();
    // Rebaja $20.000 de lo pagado: queda pagada y con saldo a favor que se puede usar.
    let r = s
        .register_credit_note(&CreditNoteInput {
            invoice_folio: Some(700),
            folio: 30,
            issue_date: day(-1),
            total_minor: Some(20_000),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(r.note.ref_folio, Some(700));
    assert_eq!(r.note.ref_type, Some(33));
    assert_eq!(r.sale.summary.payment_state, "pagada");
    assert_eq!(r.sale.summary.credit_notes.as_deref(), Some("30"));
    assert_eq!(r.sale.payments[0].amount_minor, 80_000);
    assert_eq!(
        s.customer_balances(None, false).unwrap()[0].left_minor,
        20_000
    );
    // Anulada del todo por otra nota: hay que decir qué pasa con los $80.000 que quedan.
    let full = CreditNoteInput {
        invoice_folio: Some(700),
        folio: 31,
        issue_date: day(0),
        ..Default::default()
    };
    let e = text(s.register_credit_note(&full).unwrap_err());
    assert!(e.contains("qué pasa con ese dinero"), "{e}");
    s.register_credit_note(&CreditNoteInput {
        money: Some(money("devolver", None)),
        ..full
    })
    .unwrap();
    let l = s.customer_balances(None, false).unwrap();
    assert_eq!(
        (l.len(), l[0].left_minor, l[0].intent.as_str()),
        (1, 100_000, "devolver")
    );
    assert_eq!(balance(&s, "BCI"), 100_000);
    // Se encuentra por el folio de su nota, y dice cuáles la tocaron.
    let v = s.find_sale("NC 31").unwrap().unwrap();
    assert_eq!(v.summary.uid, a);
    assert_eq!(v.summary.credit_notes.as_deref(), Some("30, 31"));
}

#[test]
fn retirar_en_bodega_usa_el_envio_que_ya_tenia_y_anula_los_que_sobran() {
    let (_d, _app, mut s) = session();
    let c = customer(&mut s, "Clínica Ejemplo", None);
    let a = sale(&mut s, &c, 2, None);
    let ship = |s: &mut CompanySession, tracking: Option<&str>| {
        s.save_shipment(
            None,
            &ShipmentInput {
                sale_uid: Some(a.clone()),
                carrier: Some("Bluexpress".into()),
                first_name: Some("Ana".into()),
                street: Some("Los Aromos".into()),
                street_number: Some("120".into()),
                commune: Some("Curicó".into()),
                tracking: tracking.map(String::from),
                ..Default::default()
            },
        )
        .unwrap()
    };
    let e1 = ship(&mut s, None);
    let e2 = ship(&mut s, None);
    // Con dos abiertos, la lista dice cuál cuenta y cuál sobra; la Mesa también.
    let l = s.shipments(Some(&a)).unwrap();
    let spare: Vec<_> = l
        .iter()
        .filter_map(|e| e.spare_of.clone().map(|x| (e.number.clone(), x)))
        .collect();
    assert_eq!(spare, vec![(e1.number.clone(), e2.number.clone())]);
    let o = s.desk_order_by_uid(&a).unwrap();
    assert_eq!(o.shipment_number.as_deref(), Some(e2.number.as_str()));
    assert_eq!(o.spare_shipments, vec![e1.number.clone()]);

    let o = s.desk_pickup(&a).unwrap();
    assert!(o.pickup);
    assert_eq!(o.shipping.label, "Listo para retiro");
    assert!(o.spare_shipments.is_empty());
    let l = s.shipments(Some(&a)).unwrap();
    assert_eq!(l.len(), 2, "no se creó un tercero");
    let live: Vec<_> = l.iter().filter(|e| e.voided_at.is_none()).collect();
    assert_eq!(live.len(), 1);
    assert_eq!(live[0].number, e2.number);
    assert_eq!(live[0].carrier.as_deref(), Some("Retiro en bodega"));
    assert_eq!(live[0].first_name.as_deref(), Some("Ana"), "quién retira");
    assert!(live[0].address.is_none() && live[0].commune.is_none() && live[0].street.is_none());
    let gone = l.iter().find(|e| e.voided_at.is_some()).unwrap();
    assert_eq!(gone.status, "anulado");
    assert!(
        gone.void_reason
            .as_deref()
            .unwrap()
            .contains("retira en bodega")
    );
    // Repetirlo no crea nada.
    s.desk_pickup(&a).unwrap();
    assert_eq!(s.shipments(Some(&a)).unwrap().len(), 2);
    // Retirado: el mismo nombre en la lista y en la Mesa.
    let mut input = ShipmentInput::from(live[0]);
    input.status = "entregado".into();
    let done = s.save_shipment(Some(&live[0].uid), &input).unwrap();
    assert_eq!(
        nucleo_app::ship_ops::view_label(&done.status, done.carrier.as_deref(), None, None),
        "Retirado bodega"
    );
    assert_eq!(
        s.desk_order_by_uid(&a).unwrap().shipping.label,
        "Retirado bodega"
    );

    // Con un despacho ya hecho por courier no se cambia a retiro por encima: primero se anula.
    let b = sale(&mut s, &c, 2, None);
    let e = s
        .save_shipment(
            None,
            &ShipmentInput {
                sale_uid: Some(b.clone()),
                carrier: Some("Bluexpress".into()),
                tracking: Some("998877".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert!(text(s.desk_pickup(&b).unwrap_err()).contains(&e.number));
    assert!(s.void_shipment(&e.uid, "").is_err(), "con su motivo");
    let before = stock(&s);
    let v = s
        .void_shipment(&e.uid, "el cliente pasa a buscarlo")
        .unwrap();
    assert_eq!(v.status, "anulado");
    assert_eq!(stock(&s), before);
    assert_eq!(s.sale(&b).unwrap().summary.commercial_state, "efectuada");
    assert!(
        s.void_shipment(&e.uid, "otra vez").is_err(),
        "ya estaba anulado"
    );
    assert!(
        s.save_shipment(Some(&e.uid), &ShipmentInput::from(&v))
            .is_err(),
        "un anulado no se edita"
    );
    let o = s.desk_order_by_uid(&b).unwrap();
    assert!(o.tracking.is_none() && o.shipping.state == "pendiente");
    s.desk_pickup(&b).unwrap();
    assert_eq!(
        s.shipments(Some(&b))
            .unwrap()
            .iter()
            .filter(|e| e.voided_at.is_none())
            .count(),
        1
    );
    // Anular la venta anula también sus envíos sin despachar.
    s.void_sale(&b, "desistió").unwrap();
    assert!(
        s.shipments(Some(&b))
            .unwrap()
            .iter()
            .all(|e| e.status == "anulado")
    );
}

#[test]
fn los_retiros_que_quedaron_con_dos_envios_se_reparan_al_abrir() {
    let (_d, app, mut s) = session();
    let c = customer(&mut s, "Clínica Ejemplo", None);
    let a = sale(&mut s, &c, 2, None);
    // Lo que dejaban las versiones anteriores: el retiro más un envío sin despachar.
    for carrier in ["Bluexpress", "Retiro en bodega"] {
        s.save_shipment(
            None,
            &ShipmentInput {
                sale_uid: Some(a.clone()),
                carrier: Some(carrier.into()),
                commune: Some("Curicó".into()),
                ..Default::default()
            },
        )
        .unwrap();
    }
    let uid = s.uid().to_string();
    drop(s);
    let s = app.open_company(&uid).unwrap();
    let l = s.shipments(Some(&a)).unwrap();
    assert_eq!(l.len(), 2);
    let live: Vec<_> = l.iter().filter(|e| e.voided_at.is_none()).collect();
    assert_eq!(live.len(), 1);
    assert_eq!(live[0].carrier.as_deref(), Some("Retiro en bodega"));
}

#[test]
fn la_regla_de_talla_se_aplica_sola_y_avisa_si_la_contradicen() {
    let (_d, _app, mut s) = session();
    s.save_ship_rules(&ShipRules {
        sizes: vec![
            SizeRule {
                up_to_units: 16,
                size: "S".into(),
            },
            SizeRule {
                up_to_units: 60,
                size: "M".into(),
            },
        ],
        ..s.ship_rules().unwrap()
    })
    .unwrap();
    let c = customer(&mut s, "Clínica Ejemplo", None);
    let a = sale(&mut s, &c, 20, None);
    let input = |size: Option<&str>| ShipmentInput {
        sale_uid: Some(a.clone()),
        carrier: Some("Bluexpress".into()),
        size: size.map(String::from),
        ..Default::default()
    };
    let e = s.save_shipment(None, &input(None)).unwrap();
    assert_eq!(e.size.as_deref(), Some("M"));
    assert!(s.ship_check(&a).unwrap().size_warning.is_none());
    s.save_shipment(Some(&e.uid), &input(Some("S"))).unwrap();
    let w = s.ship_check(&a).unwrap().size_warning.unwrap();
    assert!(w.contains("dice M para 20 unidades"), "{w}");
    assert_eq!(s.desk_order_by_uid(&a).unwrap().size_warning, Some(w));
    // Con medidas anotadas mandan las medidas: no se pone la de la regla.
    let b = sale(&mut s, &c, 20, None);
    let e = s
        .save_shipment(
            None,
            &ShipmentInput {
                sale_uid: Some(b),
                weight_g: Some(12_000),
                ..Default::default()
            },
        )
        .unwrap();
    assert!(e.size.is_none());
}

fn line(
    date: &str,
    description: &str,
    amount: i64,
    rut: Option<&str>,
    name: Option<&str>,
) -> StatementLineInput {
    StatementLineInput {
        date: date.into(),
        description: description.into(),
        reference: None,
        amount_minor: amount,
        balance_minor: None,
        counterparty_rut: rut.map(String::from),
        counterparty_name: name.map(String::from),
        comment: None,
    }
}

fn import(s: &mut CompanySession, account: &str, lines: Vec<StatementLineInput>) {
    s.import_bank_statement(&ImportStatementInput {
        account_uid: account.into(),
        file_name: None,
        lines,
    })
    .unwrap();
}

fn pending(
    s: &CompanySession,
    account: &str,
    description: &str,
) -> nucleo_app::bank_ops::StatementLineView {
    s.bank_reconciliation(account)
        .unwrap()
        .lines
        .into_iter()
        .find(|l| l.description == description && l.status == "pendiente")
        .unwrap()
}

#[test]
fn un_cliente_no_es_un_traspaso() {
    let (_d, _app, mut s) = session();
    let bank = account(&mut s, "BCI", "banco", None);
    let caja = account(&mut s, "Caja chica", "caja", None);
    let c = customer(&mut s, "Inversiones Ejemplo Limitada", Some("76.123.456-0"));
    import(
        &mut s,
        &bank,
        vec![line(
            &day(-2),
            "TRANSFERENCIA DE INVERSIONES EJEMPLO",
            50_000,
            Some("76123456-0"),
            Some("INVERSIONES EJEMPLO LIMITADA"),
        )],
    );
    let l = pending(&s, &bank, "TRANSFERENCIA DE INVERSIONES EJEMPLO");
    let p = l.party.clone().unwrap();
    assert_eq!((p.kind.as_str(), p.by_rut), ("cliente", true));
    assert!(
        l.hints[0].contains("no tiene ventas por cobrar"),
        "{:?}",
        l.hints
    );
    // Conciliarlo como traspaso se rechaza, salvo que se diga expresamente. Y no se aprende.
    let mut act = ReconcileAction {
        kind: "traspaso".into(),
        target_uid: Some(caja.clone()),
        ..Default::default()
    };
    let e = text(s.reconcile_bank_line(&l.uid, &act).unwrap_err());
    assert!(e.contains("es tu cliente"), "{e}");
    act.explicit = true;
    s.reconcile_bank_line(&l.uid, &act).unwrap();
    assert!(s.bank_rules().unwrap().is_empty());
    // Una regla escrita para ese RUT o ese nombre también exige decirlo.
    let rule = |rut: Option<&str>, pattern: &str, explicit: bool| BankRuleInput {
        pattern: pattern.into(),
        rut: rut.map(String::from),
        direction: "abono".into(),
        action: "traspaso".into(),
        account_uid: Some(caja.clone()),
        explicit,
        ..Default::default()
    };
    assert!(
        s.save_bank_rule(&rule(Some("76.123.456-0"), "", false), None)
            .is_err()
    );
    assert!(
        s.save_bank_rule(&rule(None, "inversiones ejemplo limitada", false), None)
            .is_err()
    );
    s.save_bank_rule(&rule(None, "deposito en efectivo", false), None)
        .unwrap();
    s.save_bank_rule(&rule(Some("76.123.456-0"), "", true), None)
        .unwrap();

    // El monto exacto y el RUT del cliente: se propone su venta arriba de todo.
    let a = sale(&mut s, &c, 8, None);
    let b = draft(&mut s, &c, 3);
    import(
        &mut s,
        &bank,
        vec![
            line(&day(-1), "TRANSF 001", 80_000, Some("76123456-0"), None),
            line(&day(-1), "TRANSF 002", 30_001, Some("76123456-0"), None),
        ],
    );
    let l = pending(&s, &bank, "TRANSF 001");
    assert_eq!(l.suggestions[0].action, "cobrar");
    assert_eq!(l.suggestions[0].target_uid.as_deref(), Some(a.as_str()));
    assert!(
        l.suggestions[0]
            .detail
            .contains("quien transfiere es el cliente")
    );
    assert!(l.hints.is_empty());
    // Un monto que difiere en $1 del borrador del cliente: se dice, no se inventa un cobro.
    let l = pending(&s, &bank, "TRANSF 002");
    let nb = s.sale(&b).unwrap().summary.number;
    assert!(
        l.hints[0].contains(&format!("{nb} (borrador) por $30.000"))
            && l.hints[0].contains("$1 más"),
        "{:?}",
        l.hints
    );
}

#[test]
fn una_regla_aprendida_de_traspaso_deja_de_usarse_si_es_un_cliente() {
    let (_d, _app, mut s) = session();
    let bank = account(&mut s, "BCI", "banco", None);
    let caja = account(&mut s, "Caja chica", "caja", None);
    import(
        &mut s,
        &bank,
        vec![line(
            &day(-5),
            "TRANSF A",
            10_000,
            Some("76123456-0"),
            Some("INVERSIONES EJEMPLO LIMITADA"),
        )],
    );
    // Todavía no era cliente: se anotó como traspaso y NÚCLEO lo aprendió.
    let l = pending(&s, &bank, "TRANSF A");
    s.reconcile_bank_line(
        &l.uid,
        &ReconcileAction {
            kind: "traspaso".into(),
            target_uid: Some(caja.clone()),
            ..Default::default()
        },
    )
    .unwrap();
    let r = s.bank_rules().unwrap();
    assert_eq!((r.len(), r[0].action.as_str()), (1, "traspaso"));
    assert!(r[0].conflict.is_none());
    // Al existir como cliente, esa regla ya no manda y se explica por qué.
    customer(&mut s, "Inversiones Ejemplo Limitada", Some("76.123.456-0"));
    let r = s.bank_rules().unwrap();
    assert!(r[0].conflict.as_deref().unwrap().contains("es tu cliente"));
    import(
        &mut s,
        &bank,
        vec![line(
            &day(-1),
            "TRANSF B",
            20_000,
            Some("76123456-0"),
            Some("INVERSIONES EJEMPLO LIMITADA"),
        )],
    );
    let l = pending(&s, &bank, "TRANSF B");
    assert!(
        l.suggestions
            .iter()
            .all(|x| x.action != "traspaso" || (x.score < 25 && x.rule.is_none())),
        "{:?}",
        l.suggestions
    );
}

#[test]
fn el_abono_de_transbank_cuadra_con_su_comision() {
    let (_d, _app, mut s) = session();
    let bank = account(&mut s, "BCI", "banco", None);
    let caja = account(&mut s, "Caja chica", "caja", None);
    let c = customer(&mut s, "Cliente Web", None);
    // La regla antigua: Transbank como traspaso con la caja.
    s.save_bank_rule(
        &BankRuleInput {
            pattern: "transbank".into(),
            direction: "abono".into(),
            action: "traspaso".into(),
            account_uid: Some(caja),
            ..Default::default()
        },
        None,
    )
    .unwrap();
    import(
        &mut s,
        &bank,
        vec![line(&day(0), "ABONO TRANSBANK", 97_050, None, None)],
    );
    let l = pending(&s, &bank, "ABONO TRANSBANK");
    assert!(
        l.hints[0].contains("Falta la cuenta «Transbank»"),
        "{:?}",
        l.hints
    );
    // Con la cuenta del canal, manda ella: el abono cubre dos ventas menos la comisión.
    let tbk = account(&mut s, "Transbank (Webpay)", "billetera", Some("transbank"));
    sale(&mut s, &c, 4, Some(&tbk));
    sale(&mut s, &c, 6, Some(&tbk));
    sale(&mut s, &c, 9, Some(&tbk));
    let l = pending(&s, &bank, "ABONO TRANSBANK");
    let x = &l.suggestions[0];
    assert_eq!(
        (x.action.as_str(), x.target_uid.as_deref(), x.fee_minor),
        ("traspaso", Some(tbk.as_str()), Some(2_950))
    );
    assert!(x.detail.contains("$100.000") && x.rule.is_none(), "{x:?}");
    s.reconcile_bank_line(
        &l.uid,
        &ReconcileAction {
            kind: "traspaso".into(),
            target_uid: Some(tbk.clone()),
            fee_minor: x.fee_minor,
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(balance(&s, "BCI"), 97_050);
    assert_eq!(
        balance(&s, "Transbank (Webpay)"),
        90_000,
        "queda la tercera"
    );
    let g = s
        .list_expenses(&Default::default())
        .unwrap()
        .into_iter()
        .find(|g| g.description.starts_with("Comisión de Transbank"))
        .unwrap();
    assert_eq!(g.total_minor, 2_950);
    // El siguiente abono parte de la venta que falta.
    import(
        &mut s,
        &bank,
        vec![line(&day(0), "ABONO TRANSBANK 2", 88_000, None, None)],
    );
    let l = pending(&s, &bank, "ABONO TRANSBANK 2");
    assert_eq!(l.suggestions[0].fee_minor, Some(2_000));
}

#[test]
fn lo_que_sobra_y_no_lleva_nada_se_anula_solo_y_otro_paquete_no_sobra() {
    let (_d, app, mut s) = session();
    let c = customer(&mut s, "Clínica Ejemplo", None);
    let ship = |s: &mut CompanySession, sale: &str, carrier: &str, ot: Option<&str>, extra| {
        s.save_shipment(
            None,
            &ShipmentInput {
                sale_uid: Some(sale.into()),
                carrier: Some(carrier.into()),
                tracking: ot.map(String::from),
                extra,
                ..Default::default()
            },
        )
        .unwrap()
    };
    // Iba a retirar y al final salió por courier: cuenta el que tiene N° de OT.
    let a = sale(&mut s, &c, 1, None);
    let blue = ship(&mut s, &a, "Bluexpress", Some("2530000001"), None);
    let retiro = ship(&mut s, &a, "Retiro en bodega", None, None);
    let o = s.desk_order_by_uid(&a).unwrap();
    assert_eq!(o.shipment_number.as_deref(), Some(blue.number.as_str()));
    assert_eq!(o.spare_shipments, vec![retiro.number.clone()]);
    // Dos paquetes de verdad: el segundo, sin OT todavía, no sobra.
    let b = sale(&mut s, &c, 40, None);
    ship(&mut s, &b, "Bluexpress", Some("2530000002"), None);
    let segundo = ship(&mut s, &b, "Bluexpress", None, Some(true));
    assert!(segundo.extra);
    assert!(s.desk_order_by_uid(&b).unwrap().spare_shipments.is_empty());
    // Al guardarlo sin decirlo, sigue siendo otro paquete.
    let mut input = ShipmentInput::from(&segundo);
    input.extra = None;
    assert!(s.save_shipment(Some(&segundo.uid), &input).unwrap().extra);
    // Un envío abierto de una venta anulada (lo dejaban las versiones anteriores).
    let v = sale(&mut s, &c, 1, None);
    s.void_sale(&v, "duplicada").unwrap();
    let suelto = ship(&mut s, &v, "Bluexpress", None, None);

    let uid = s.uid().to_string();
    drop(s);
    let s = app.open_company(&uid).unwrap();
    let get = |sale: &str, uid: &str| {
        s.shipments(Some(sale))
            .unwrap()
            .into_iter()
            .find(|e| e.uid == uid)
            .unwrap()
    };
    let r = get(&a, &retiro.uid);
    assert!(
        r.void_reason.as_deref().unwrap().contains("Bluexpress"),
        "{r:?}"
    );
    assert!(get(&a, &blue.uid).voided_at.is_none());
    assert!(get(&b, &segundo.uid).voided_at.is_none());
    assert!(get(&v, &suelto.uid).voided_at.is_some());
}

#[test]
fn unos_pesos_de_diferencia_se_vinculan_como_redondeo_y_se_deshacen() {
    let (_d, _app, mut s) = session();
    let bank = account(&mut s, "BCI", "banco", None);
    let c = customer(
        &mut s,
        "Sociedad de Emprendimiento y Soluciones Ejemplo SpA",
        Some("76.123.456-0"),
    );
    sale(&mut s, &c, 4, Some(&bank));
    import(
        &mut s,
        &bank,
        vec![
            // El banco corta el nombre y no da el RUT.
            line(
                &day(-3),
                "TRANSF 1",
                40_001,
                None,
                Some("Sociedad De Emprendimiento Y S"),
            ),
            line(&day(-3), "TRANSF 2", 40_002, None, Some("Otra Persona")),
        ],
    );
    let l = pending(&s, &bank, "TRANSF 1");
    assert_eq!(l.party.as_ref().unwrap().kind, "cliente");
    let x = l.suggestions[0].clone();
    assert_eq!(x.action, "vincular", "{x:?}");
    assert!(x.detail.contains("redondeo"), "{}", x.detail);
    // De otra persona no se supone que es el mismo pago.
    assert!(
        pending(&s, &bank, "TRANSF 2")
            .suggestions
            .iter()
            .all(|x| x.action != "vincular")
    );
    let act = ReconcileAction {
        kind: "vincular".into(),
        target_uid: x.target_uid.clone(),
        ..Default::default()
    };
    s.reconcile_bank_line(&l.uid, &act).unwrap();
    assert_eq!(balance(&s, "BCI"), 40_001, "la cuenta cuadra con el banco");
    s.reconcile_bank_line(
        &l.uid,
        &ReconcileAction {
            kind: "deshacer".into(),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(balance(&s, "BCI"), 40_000);
    // Más que un redondeo no se vincula.
    import(
        &mut s,
        &bank,
        vec![line(&day(-3), "TRANSF 3", 40_100, None, None)],
    );
    let far = pending(&s, &bank, "TRANSF 3");
    assert!(s.reconcile_bank_line(&far.uid, &act).is_err());
}

#[test]
fn transbank_con_ficha_de_proveedor_sigue_siendo_tu_canal_de_cobro() {
    let (_d, _app, mut s) = session();
    let bank = account(&mut s, "BCI", "banco", None);
    let caja = account(&mut s, "Caja chica", "caja", None);
    s.add_supplier(&nucleo_app::purchase_ops::NewSupplier {
        name: "Transbank S.A.".into(),
        rut: Some("96.689.310-9".into()),
        ..Default::default()
    })
    .unwrap();
    let abono = |d: &str, n: i64| line(&day(0), d, n, Some("96689310-9"), Some("Transbank S.A."));
    import(
        &mut s,
        &bank,
        vec![abono("PAGO RECIBIDO DE TRANSBANK", 50_000)],
    );
    // Lo que se aprendía antes de tener la cuenta del canal.
    let l = pending(&s, &bank, "PAGO RECIBIDO DE TRANSBANK");
    assert!(l.party.is_none(), "{:?}", l.party);
    let to = |uid: &str| ReconcileAction {
        kind: "traspaso".into(),
        target_uid: Some(uid.into()),
        ..Default::default()
    };
    s.reconcile_bank_line(&l.uid, &to(&caja)).unwrap();
    let tbk = account(&mut s, "Transbank (Webpay)", "billetera", Some("transbank"));
    if let Some(r) = s.bank_rules().unwrap().first() {
        assert!(
            r.conflict.as_deref().unwrap().contains("Transbank"),
            "{r:?}"
        );
    }
    import(
        &mut s,
        &bank,
        vec![abono("PAGO RECIBIDO DE TRANSBANK 2", 60_000)],
    );
    let l = pending(&s, &bank, "PAGO RECIBIDO DE TRANSBANK 2");
    assert_eq!(l.suggestions[0].target_uid.as_deref(), Some(tbk.as_str()));
    s.reconcile_bank_line(&l.uid, &to(&tbk)).unwrap();
}
