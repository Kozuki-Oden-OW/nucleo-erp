//! Canales de cobro (D-BANCO-06): lo cobrado por Mercado Libre, Mercado Pago o Webpay queda en la
//! cuenta de ese canal (no en el banco), la comisión de Mercado Libre es gasto, un cobro se puede
//! mover de cuenta o anular sin anular la venta, y el saldo de una cuenta se ajusta al real.

use nucleo_app::bank_ops::{ImportStatementInput, StatementLineInput};
use nucleo_app::channel_ops::BalanceAdjustInput;
use nucleo_app::core_ops::BusinessPatch;
use nucleo_app::finance_ops::AccountInput;
use nucleo_app::ml_ops::{MlManualLine, MlManualOrder};
use nucleo_app::sales_ops::{EffectInput, LineInput, NewProduct, SaleFilter, SaleInput};
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore};

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Comercial Ejemplo", BusinessProfile::Empresa)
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

fn month_start() -> String {
    format!("{}-01", &today()[..7])
}

fn bank(s: &mut CompanySession, opening: i64) -> String {
    s.create_money_account(&AccountInput {
        kind: "banco".into(),
        name: "BCI".into(),
        bank_name: Some("BCI".into()),
        account_label: None,
        opening_minor: opening,
        opening_date: Some(month_start()),
        por_rendir: Some(false),
        channel: None,
    })
    .unwrap()
    .into_iter()
    .find(|a| a.name == "BCI")
    .unwrap()
    .uid
}

fn balance(s: &CompanySession, name: &str) -> i64 {
    s.money_accounts()
        .unwrap()
        .into_iter()
        .find(|a| a.name == name)
        .map(|a| a.balance_minor)
        .unwrap_or_else(|| panic!("falta la cuenta {name}"))
}

fn product(s: &mut CompanySession, sku: &str, stock: i64) {
    s.add_product(&NewProduct {
        sku: Some(sku.into()),
        name: format!("Producto {sku}"),
        unit: None,
        kind: "producto".into(),
        price_minor: 25_126,
        cost_minor: Some(17_100),
        taxable: Some(true),
        initial_stock_milli: Some(stock * 1000),
        category_uid: None,
        extra_category_uids: None,
        cost_sheet: None,
        stock_policy: None,
    })
    .unwrap();
}

fn stock(s: &CompanySession, sku: &str) -> i64 {
    s.search_products(sku, 5)
        .unwrap()
        .into_iter()
        .find(|p| p.sku == sku)
        .unwrap()
        .on_hand_milli
        / 1000
}

/// Venta al contado cobrada en una cuenta.
fn cash_sale(s: &mut CompanySession, total: i64, account: &str) -> String {
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: None,
                issue_date: today(),
                lines: vec![LineInput {
                    product_uid: None,
                    description: "Servicio".into(),
                    qty_milli: 1000,
                    unit_price_minor: total,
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
            mode: "contado".into(),
            method: "Transferencia".into(),
            due_date: None,
            account_uid: Some(account.into()),
        },
    )
    .unwrap();
    v.summary.uid
}

fn ml_sale(id: &str, qty: i64) -> MlManualOrder {
    MlManualOrder {
        order_id: id.into(),
        date: today(),
        buyer: Some("Compradora Uno".into()),
        lines: vec![MlManualLine {
            sku: "RC-5".into(),
            title: "Rc-5 + Con Sonda".into(),
            qty,
            unit_price_minor: 29_900,
        }],
        sale_fee_minor: 3_588 * qty,
        shipping_cost_minor: 3_660 * qty,
        payment_id: Some("196106348552".into()),
        move_stock: true,
        ..Default::default()
    }
}

#[test]
fn mercado_libre_cobra_en_mercado_pago_y_su_comision_es_gasto() {
    let (_d, _app, mut s) = session();
    s.update_business(&BusinessPatch {
        tax_rate_user_ppm: Some(190_000),
        ..Default::default()
    })
    .unwrap();
    let bci = bank(&mut s, 1_000_000);
    product(&mut s, "RC-5", 30);

    let r = s
        .ml_register_manual(&[ml_sale("2000999047192157", 8)])
        .unwrap();
    assert_eq!(r.imported, 1, "{:?}", r.messages);
    assert_eq!(stock(&s, "RC-5"), 22);
    // El cobro está en Mercado Pago, con la comisión y el envío ya descontados como gasto.
    let mp = s
        .money_accounts()
        .unwrap()
        .into_iter()
        .find(|a| a.channel.as_deref() == Some("mercadopago"))
        .expect("cuenta de Mercado Pago creada sola");
    assert_eq!(mp.kind, "billetera");
    assert_eq!(mp.balance_minor, 239_200 - 28_704 - 29_280);
    assert_eq!(balance(&s, "BCI"), 1_000_000, "el banco no cambia");
    let fees: Vec<_> = s
        .list_expenses(&Default::default())
        .unwrap()
        .into_iter()
        .filter(|g| g.category == "Comisiones de venta y plataformas")
        .collect();
    assert_eq!(fees.len(), 1);
    assert_eq!(fees[0].total_minor, 28_704 + 29_280);

    // Otra vez: no se duplica ni la venta ni la comisión.
    let r = s
        .ml_register_manual(&[ml_sale("2000999047192157", 8)])
        .unwrap();
    assert_eq!(r.unchanged, 1);
    assert_eq!(s.list_expenses(&Default::default()).unwrap().len(), 1);

    // El retiro de Mercado Pago llega al banco como transferencia «de» la propia empresa: se
    // propone como traspaso desde Mercado Pago.
    s.update_business(&BusinessPatch {
        legal_name: Some("Comercial Ejemplo SpA".into()),
        ..Default::default()
    })
    .unwrap();
    s.import_bank_statement(&ImportStatementInput {
        account_uid: bci.clone(),
        file_name: None,
        lines: vec![
            StatementLineInput {
                date: today(),
                description: "Transferencia recibida de Comercial Ejemplo Spa".into(),
                amount_minor: 150_000,
                counterparty_name: Some("Comercial Ejemplo Spa".into()),
                ..Default::default()
            },
            StatementLineInput {
                date: today(),
                description: "TRANSFER DE COMERCIAL EJEMP".into(),
                amount_minor: 20_000,
                ..Default::default()
            },
            StatementLineInput {
                date: today(),
                description: "Pago recibido de transbank s.a.".into(),
                amount_minor: 49_000,
                ..Default::default()
            },
        ],
    })
    .unwrap();
    // La cuenta de Transbank existe para que el abono tenga a dónde ir.
    s.create_money_account(&AccountInput {
        kind: "billetera".into(),
        name: "Webpay".into(),
        bank_name: None,
        account_label: None,
        opening_minor: 0,
        opening_date: Some(month_start()),
        por_rendir: None,
        channel: Some("transbank".into()),
    })
    .unwrap();
    let view = s.bank_reconciliation(&bci).unwrap();
    let best = |text: &str| {
        let l = view
            .lines
            .iter()
            .find(|l| l.description.contains(text))
            .unwrap();
        let top = l.suggestions.iter().max_by_key(|x| x.score).unwrap();
        (top.action.clone(), top.label.clone(), top.score)
    };
    let (action, label, score) = best("Comercial Ejemplo Spa");
    assert_eq!((action.as_str(), score), ("traspaso", 92), "{label}");
    assert!(label.contains("Mercado Pago"), "{label}");
    let (_, label, score) = best("COMERCIAL EJEMP");
    assert!(score == 92 && label.contains("Mercado Pago"), "{label}");
    let (_, label, score) = best("transbank");
    assert!(score == 92 && label.contains("Webpay"), "{label}");

    // Una caja o una cuenta por rendir no recibe cobros de un canal, y un canal tiene una cuenta.
    let dup = s.create_money_account(&AccountInput {
        kind: "billetera".into(),
        name: "Otra".into(),
        bank_name: None,
        account_label: None,
        opening_minor: 0,
        opening_date: None,
        por_rendir: None,
        channel: Some("Mercado Pago".into()),
    });
    assert!(dup.is_err());
}

#[test]
fn venta_de_mercado_libre_cancelada_por_error_se_registra_sin_volver_a_descontar_stock() {
    let (_d, _app, mut s) = session();
    bank(&mut s, 0);
    product(&mut s, "RC-5", 5);
    // Quedó anotada por revisar y después cancelada…
    let mut seen = ml_sale("2000999046749007", 10);
    seen.move_stock = false;
    s.ml_register_manual(&[seen.clone()]).unwrap();
    let mut cancelled = seen;
    cancelled.cancelled = true;
    s.ml_register_manual(&[cancelled]).unwrap();
    assert_eq!(s.ml_orders(None).unwrap()[0].status, "cancelada");
    // …(o el registro previo quedó así) y después se contó el inventario: stock 5.
    let mut again = ml_sale("2000999046749007", 10);
    again.move_stock = false;
    again.stock_already_out = true;
    let r = s.ml_register_manual(&[again]).unwrap();
    assert_eq!(r.imported, 1, "{:?}", r.messages);
    assert!(
        r.messages.iter().any(|m| m.contains("cancelada")),
        "{:?}",
        r.messages
    );
    assert_eq!(stock(&s, "RC-5"), 5, "el stock ya no tenía esas unidades");
    let o = &s.ml_orders(None).unwrap()[0];
    assert_eq!(o.status, "importada");
    let sale = s.sale(o.sale_uid.as_deref().unwrap()).unwrap();
    assert_eq!(sale.summary.total_minor, 299_000);
    assert_eq!(sale.payments[0].account.as_deref(), Some("Mercado Pago"));
}

#[test]
fn cobros_de_la_tienda_y_de_mercado_libre_pasan_a_su_cuenta_y_el_saldo_se_ajusta() {
    let (_d, _app, mut s) = session();
    let bci = bank(&mut s, 500_000);
    // Antes de D-BANCO-06, un cobro de Mercado Libre quedaba en el banco.
    product(&mut s, "RC-5", 10);
    s.ml_register_manual(&[ml_sale("2000999098931675", 1)])
        .unwrap();
    let sale_uid = s.ml_orders(None).unwrap()[0].sale_uid.clone().unwrap();
    let pag = s.sale(&sale_uid).unwrap().payments[0].number.clone();
    s.move_payment(&pag, &bci, "como quedaba antes").unwrap();
    assert_eq!(balance(&s, "BCI"), 500_000 + 29_900);

    // La lista muestra lo que haría; aplicar lo mueve. Las ventas que no son de un canal quedan.
    let other = cash_sale(&mut s, 100_000, &bci);
    let preview = s.channel_reclass(false).unwrap();
    assert!(!preview.applied);
    assert_eq!(preview.moves.len(), 1, "{:?}", preview.moves);
    assert_eq!(preview.moves[0].channel, "mercadopago");
    assert_eq!(balance(&s, "BCI"), 500_000 + 29_900 + 100_000);
    let done = s.channel_reclass(true).unwrap();
    assert!(done.applied && done.moves.len() == 1);
    assert_eq!(balance(&s, "BCI"), 500_000 + 100_000);
    assert_eq!(balance(&s, "Mercado Pago"), 29_900 - 3_588 - 3_660);
    assert!(
        s.channel_reclass(false).unwrap().moves.is_empty(),
        "una sola vez"
    );

    // Mercado Pago muestra $20.000: la diferencia es comisión (gasto pagado desde Mercado Pago).
    let mp = s
        .money_accounts()
        .unwrap()
        .into_iter()
        .find(|a| a.name == "Mercado Pago")
        .unwrap()
        .uid;
    let adj = s
        .adjust_account_balance(&BalanceAdjustInput {
            account_uid: mp.clone(),
            real_balance_minor: 20_000,
            date: None,
            kind: "comision".into(),
            reason: None,
        })
        .unwrap();
    assert_eq!(adj.difference_minor, 20_000 - (29_900 - 3_588 - 3_660));
    assert!(adj.expense.is_some());
    assert_eq!(balance(&s, "Mercado Pago"), 20_000);
    // Si NÚCLEO tiene menos que lo real, no es comisión.
    let more = s.adjust_account_balance(&BalanceAdjustInput {
        account_uid: mp,
        real_balance_minor: 30_000,
        date: None,
        kind: "comision".into(),
        reason: None,
    });
    assert!(more.is_err());

    // La caja con cobros que ya estaban en el saldo inicial del banco: corrección, no gasto.
    let caja = s
        .create_money_account(&AccountInput {
            kind: "caja".into(),
            name: "Caja".into(),
            bank_name: None,
            account_label: None,
            opening_minor: 80_000,
            opening_date: Some(month_start()),
            por_rendir: None,
            channel: None,
        })
        .unwrap()
        .into_iter()
        .find(|a| a.name == "Caja")
        .unwrap()
        .uid;
    let profit = s.dashboard().unwrap().month_profit_minor;
    let no_reason = s.adjust_account_balance(&BalanceAdjustInput {
        account_uid: caja.clone(),
        real_balance_minor: 0,
        date: None,
        kind: "correccion".into(),
        reason: None,
    });
    assert!(no_reason.is_err(), "la corrección pide el motivo");
    s.adjust_account_balance(&BalanceAdjustInput {
        account_uid: caja.clone(),
        real_balance_minor: 0,
        date: None,
        kind: "correccion".into(),
        reason: Some("cobros depositados en el banco antes de su saldo inicial".into()),
    })
    .unwrap();
    assert_eq!(balance(&s, "Caja"), 0);
    assert_eq!(
        s.dashboard().unwrap().month_profit_minor,
        profit,
        "no es gasto"
    );
    let ledger = s.account_ledger(&caja).unwrap();
    assert!(
        ledger
            .iter()
            .any(|l| l.kind == "ajuste" && l.amount_minor == -80_000)
    );
    let entry = s
        .journal(&month_start(), &today())
        .unwrap()
        .into_iter()
        .find(|e| e.key.starts_with("auto:AJS:"))
        .expect("asiento de la corrección");
    let debit: i64 = entry.lines.iter().map(|l| l.debit_minor).sum();
    let credit: i64 = entry.lines.iter().map(|l| l.credit_minor).sum();
    assert_eq!((debit, credit), (80_000, 80_000));

    // La otra venta sigue en el banco.
    assert_eq!(
        s.sale(&other).unwrap().payments[0].account.as_deref(),
        Some("BCI")
    );
}

#[test]
fn un_cobro_que_no_llego_se_anula_sin_anular_la_venta() {
    let (_d, _app, mut s) = session();
    let bci = bank(&mut s, 0);
    let uid = cash_sale(&mut s, 159_598, &bci);
    let sale = s.sale(&uid).unwrap();
    assert_eq!(sale.summary.payment_state, "pagada");
    let pag = sale.payments[0].number.clone();

    assert!(s.void_sale_payment(&pag, "").is_err(), "pide el motivo");
    let after = s.void_sale_payment(&pag, "No llegó al banco").unwrap();
    assert_eq!(after.summary.payment_state, "sin_pago");
    assert_eq!(after.summary.commercial_state, "efectuada");
    assert!(after.payments.is_empty());
    assert_eq!(balance(&s, "BCI"), 0);
    let owed = s
        .list_sales(&SaleFilter {
            query: None,
            view: Some("por_cobrar".into()),
        })
        .unwrap();
    assert_eq!(owed.len(), 1, "vuelve a «Te deben»");
    assert!(s.void_sale_payment(&pag, "otra vez").is_err());

    // Cuando llega el pago, se cobra como siempre.
    s.register_payment(&uid, 159_598, "Transferencia", &today(), Some(&bci))
        .unwrap();
    let paid = s.sale(&uid).unwrap();
    assert_eq!(paid.summary.payment_state, "pagada");
    let pag2 = paid.payments[0].number.clone();

    // Conciliado con el banco: no se mueve ni se anula sin deshacer la conciliación.
    s.import_bank_statement(&ImportStatementInput {
        account_uid: bci.clone(),
        file_name: None,
        lines: vec![StatementLineInput {
            date: today(),
            description: "Transferencia recibida de Aguasur".into(),
            amount_minor: 159_598,
            ..Default::default()
        }],
    })
    .unwrap();
    s.auto_reconcile_bank(&bci).unwrap();
    let paid = s.sale(&uid).unwrap();
    assert!(paid.payments[0].reconciled);
    assert!(s.void_sale_payment(&pag2, "prueba").is_err());
    let caja = s
        .create_money_account(&AccountInput {
            kind: "caja".into(),
            name: "Caja".into(),
            bank_name: None,
            account_label: None,
            opening_minor: 0,
            opening_date: None,
            por_rendir: None,
            channel: None,
        })
        .unwrap()
        .into_iter()
        .find(|a| a.name == "Caja")
        .unwrap()
        .uid;
    assert!(s.move_payment(&pag2, &caja, "prueba").is_err());
}
