//! Conciliación bancaria con cartola: importar sin duplicar, conciliar solo lo evidente, sugerir
//! cobros, pagos y gastos (con categoría según la descripción), traspasos, ignorar y deshacer.

use nucleo_app::bank_ops::{
    ImportStatementInput, ReconcileAction, ReconcilePart, StatementLineInput,
};
use nucleo_app::company::NewCustomer;
use nucleo_app::finance_ops::{AccountInput, ExpenseInput};
use nucleo_app::sales_ops::{EffectInput, LineInput, NewProduct, SaleInput};
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore};

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Ferretería Los Andes", BusinessProfile::Empresa)
        .unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
    (data, app, s)
}

fn day(n: i64) -> String {
    rusqlite::Connection::open_in_memory()
        .unwrap()
        .query_row(
            "SELECT date('now', 'localtime', ?1)",
            [format!("{n} days")],
            |r| r.get(0),
        )
        .unwrap()
}

fn sale(
    s: &mut CompanySession,
    customer: Option<&str>,
    product: &str,
    price: i64,
    date: &str,
    mode: &str,
    account: Option<&str>,
) -> (String, i64) {
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: customer.map(Into::into),
                issue_date: date.into(),
                lines: vec![LineInput {
                    product_uid: Some(product.into()),
                    description: "x".into(),
                    qty_milli: 1000,
                    unit_price_minor: price,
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
    let d = s
        .effect_sale(
            &v.summary.uid,
            &EffectInput {
                mode: mode.into(),
                method: "Transferencia".into(),
                due_date: (mode == "credito").then(|| date.to_string()),
                account_uid: account.map(Into::into),
            },
        )
        .unwrap();
    (v.summary.uid, d.totals.total_minor)
}

fn line(date: &str, desc: &str, amount: i64, balance: Option<i64>) -> StatementLineInput {
    StatementLineInput {
        date: date.into(),
        description: desc.into(),
        reference: None,
        amount_minor: amount,
        balance_minor: balance,
        ..Default::default()
    }
}

fn act(kind: &str) -> ReconcileAction {
    ReconcileAction {
        parts: Vec::new(),
        kind: kind.into(),
        target_uid: None,
        category_id: None,
        description: None,
        tax_included: None,
        supplier_uid: None,
        note: None,
        ..Default::default()
    }
}

#[test]
fn cartola_importa_sugiere_y_concilia() {
    let (_d, _app, mut s) = session();
    let accs = s
        .create_money_account(&AccountInput {
            kind: "banco".into(),
            name: "Cuenta corriente".into(),
            bank_name: Some("BancoEstado".into()),
            account_label: None,
            opening_minor: 1_000_000,
            opening_date: Some(day(-30)),
            por_rendir: None,
            channel: None,
        })
        .unwrap();
    let bank = accs
        .iter()
        .find(|a| a.name == "Cuenta corriente")
        .unwrap()
        .uid
        .clone();
    let accs = s
        .create_money_account(&AccountInput {
            kind: "caja".into(),
            name: "Caja del local".into(),
            bank_name: None,
            account_label: None,
            opening_minor: 800_000,
            opening_date: Some(day(-30)),
            por_rendir: None,
            channel: None,
        })
        .unwrap();
    let caja = accs
        .iter()
        .find(|a| a.name == "Caja del local")
        .unwrap()
        .uid
        .clone();
    let p = s
        .add_product(&NewProduct {
            sku: None,
            name: "Taladro".into(),
            unit: None,
            kind: "servicio".into(),
            price_minor: 1,
            cost_minor: None,
            taxable: Some(false),
            initial_stock_milli: None,
            category_uid: None,
            extra_category_uids: None,
            cost_sheet: None,
            stock_policy: None,
        })
        .unwrap()
        .uid;
    let clinica = s
        .add_customer(&NewCustomer {
            name: "Clínica Los Lagos SpA".into(),
            ..Default::default()
        })
        .unwrap()
        .uid;
    let (_, credito) = sale(
        &mut s,
        Some(&clinica),
        &p,
        119_000,
        &day(-10),
        "credito",
        None,
    );
    let (_, contado) = sale(&mut s, None, &p, 45_000, &day(-6), "contado", Some(&bank));
    let cats = s.expense_categories().unwrap();
    let arriendo = cats.iter().find(|c| c.name == "Arriendo").unwrap().id;
    let combustible = cats.iter().find(|c| c.name == "Combustible").unwrap().id;
    s.register_expense(&ExpenseInput {
        category_id: arriendo,
        supplier_uid: None,
        date: day(-5),
        description: "Arriendo octubre".into(),
        total_minor: 50_000,
        tax_included: false,
        due_date: Some(day(0)),
        paid_method: None,
        paid_account_uid: None,
        notes: None,
        recurring_id: None,
        quantity_milli: None,
        unit_minor: None,
    })
    .unwrap();

    let final_balance = 1_000_000 + credito + contado - 35_990 - 50_000 + 300_000 - 200_000;
    let lines = vec![
        line(&day(-4), "TRANSF DE CLINICA LOS LAGOS", credito, None),
        line(&day(-4), "TRANSFERENCIA RECIBIDA", contado, None),
        line(&day(-3), "COMPRA COPEC LOS LAGOS", -35_990, None),
        line(&day(-3), "PAGO ARRIENDO", -50_000, None),
        line(&day(-2), "DEPOSITO EFECTIVO", 300_000, None),
        line(&day(0), "GIRO DUEÑO", -200_000, Some(final_balance)),
    ];
    let input = ImportStatementInput {
        account_uid: bank.clone(),
        file_name: Some("cartola.csv".into()),
        lines: lines.clone(),
    };
    let r = s.import_bank_statement(&input).unwrap();
    assert_eq!(
        (r.added, r.duplicates, r.auto_matched),
        (6, 0, 1),
        "solo el cobro ya registrado se concilia solo"
    );
    // El cuadre explica la diferencia: lo que falta registrar suma exactamente lo que no calza.
    let q = s.bank_square(&bank).unwrap().unwrap();
    assert_eq!(
        (q.bank_minor, q.date.as_str()),
        (final_balance, day(0).as_str())
    );
    assert_eq!(q.diff_minor, q.bank_minor - q.books_minor);
    assert_eq!((q.opening_minor, q.crossed_minor), (0, 0));
    assert_eq!(
        (q.in_pending.count, q.in_pending.amount_minor),
        (2, credito + 300_000)
    );
    assert_eq!(
        (q.out_pending.count, q.out_pending.amount_minor),
        (3, -285_990)
    );
    assert_eq!(
        (q.in_missing.count, q.out_missing.count, q.ignored.count),
        (0, 0, 0)
    );
    assert_eq!(
        q.diff_minor,
        q.in_pending.amount_minor + q.out_pending.amount_minor
    );
    // Dice cuál fue, con qué y si venía en esta cartola.
    let m = &r.matches[0];
    assert_eq!(
        (
            m.description.as_str(),
            m.amount_minor,
            m.action.as_str(),
            m.new
        ),
        ("TRANSFERENCIA RECIBIDA", contado, "vincular", true)
    );
    assert!(
        m.label.starts_with("PAG-") && !m.target_uid.is_empty(),
        "{}",
        m.label
    );
    let again = s.import_bank_statement(&input).unwrap();
    assert_eq!(
        (again.added, again.duplicates),
        (0, 6),
        "la misma cartola no se duplica"
    );

    let v = s.bank_reconciliation(&bank).unwrap();
    let find = |v: &nucleo_app::bank_ops::ReconciliationView, d: &str| {
        v.lines.iter().find(|l| l.description == d).unwrap().clone()
    };
    assert_eq!(find(&v, "TRANSFERENCIA RECIBIDA").status, "conciliado");
    // Abono de un cliente con venta por cobrar: sugerencia de cobro, con su nombre.
    let l = find(&v, "TRANSF DE CLINICA LOS LAGOS");
    let sug = &l.suggestions[0];
    assert_eq!(sug.action, "cobrar");
    assert!(sug.score >= 85);
    let v = s
        .reconcile_bank_line(
            &l.uid,
            &ReconcileAction {
                target_uid: sug.target_uid.clone(),
                ..act("cobrar")
            },
        )
        .unwrap();
    // Cargo COPEC: gasto con categoría sugerida.
    let l = find(&v, "COMPRA COPEC LOS LAGOS");
    let g = l.suggestions.iter().find(|x| x.action == "gasto").unwrap();
    assert_eq!(g.category_id, Some(combustible));
    let v = s
        .reconcile_bank_line(
            &l.uid,
            &ReconcileAction {
                category_id: g.category_id,
                ..act("gasto")
            },
        )
        .unwrap();
    // Cargo que calza con un gasto por pagar.
    let l = find(&v, "PAGO ARRIENDO");
    let pg = l
        .suggestions
        .iter()
        .find(|x| x.action == "pagar_gasto")
        .unwrap();
    let v = s
        .reconcile_bank_line(
            &l.uid,
            &ReconcileAction {
                target_uid: pg.target_uid.clone(),
                ..act("pagar_gasto")
            },
        )
        .unwrap();
    // Depósito de efectivo: traspaso desde la caja (sugerido primero entre los traspasos).
    let l = find(&v, "DEPOSITO EFECTIVO");
    let t = l
        .suggestions
        .iter()
        .find(|x| x.action == "traspaso")
        .unwrap();
    assert_eq!(t.target_uid.as_deref(), Some(caja.as_str()));
    let v = s
        .reconcile_bank_line(
            &l.uid,
            &ReconcileAction {
                target_uid: t.target_uid.clone(),
                ..act("traspaso")
            },
        )
        .unwrap();
    // Giro del dueño: se ignora con nota (la nota es obligatoria).
    let l = find(&v, "GIRO DUEÑO");
    assert!(s.reconcile_bank_line(&l.uid, &act("ignorar")).is_err());
    let v = s
        .reconcile_bank_line(
            &l.uid,
            &ReconcileAction {
                note: Some("Retiro del dueño".into()),
                ..act("ignorar")
            },
        )
        .unwrap();

    assert_eq!((v.pending, v.reconciled, v.ignored), (0, 5, 1));
    assert_eq!(v.statement_balance_minor, Some(final_balance));
    assert_eq!(
        v.nucleo_balance_minor,
        Some(final_balance + 200_000),
        "el giro ignorado explica la diferencia"
    );
    assert!(v.unmatched.is_empty());
    let caja_row = s
        .money_accounts()
        .unwrap()
        .into_iter()
        .find(|a| a.uid == caja)
        .unwrap();
    assert_eq!(caja_row.balance_minor, 500_000);

    // Deshacer y volver a vincular el cobro que quedó registrado.
    let l = find(&v, "TRANSF DE CLINICA LOS LAGOS");
    let v = s.reconcile_bank_line(&l.uid, &act("deshacer")).unwrap();
    let l = find(&v, "TRANSF DE CLINICA LOS LAGOS");
    assert_eq!(l.status, "pendiente");
    assert_eq!(
        v.unmatched.len(),
        1,
        "el cobro registrado queda sin movimiento del banco"
    );
    assert_eq!(l.suggestions[0].action, "vincular");
    let v = s.auto_reconcile_bank(&bank).unwrap();
    assert_eq!(v.pending, 0);
    assert!(s.verify_audit().unwrap().ok);
}

#[test]
fn las_reglas_aprenden_de_lo_conciliado() {
    use nucleo_app::bank_rules::BankRuleInput;
    let (_d, _app, mut s) = session();
    let accs = s
        .create_money_account(&AccountInput {
            kind: "banco".into(),
            name: "Cuenta corriente".into(),
            bank_name: Some("BCI".into()),
            account_label: None,
            opening_minor: 1_000_000,
            opening_date: Some(day(-60)),
            por_rendir: None,
            channel: None,
        })
        .unwrap();
    let bank = accs
        .iter()
        .find(|a| a.name == "Cuenta corriente")
        .unwrap()
        .uid
        .clone();
    let p = s
        .add_product(&NewProduct {
            sku: None,
            name: "Monitoreo".into(),
            unit: None,
            kind: "servicio".into(),
            price_minor: 1,
            cost_minor: None,
            taxable: Some(false),
            initial_stock_milli: None,
            category_uid: None,
            extra_category_uids: None,
            cost_sheet: None,
            stock_policy: None,
        })
        .unwrap()
        .uid;
    // El cliente se llama distinto en NÚCLEO y en el banco: sin ayuda, el nombre no calza.
    let cliente = s
        .add_customer(&NewCustomer {
            name: "Frigorífico Austral".into(),
            ..Default::default()
        })
        .unwrap()
        .uid;
    let otro = s
        .add_customer(&NewCustomer {
            name: "Otro Cliente".into(),
            ..Default::default()
        })
        .unwrap()
        .uid;
    let (v1, _) = sale(
        &mut s,
        Some(&cliente),
        &p,
        80_000,
        &day(-30),
        "credito",
        None,
    );
    let (_, _) = sale(&mut s, Some(&otro), &p, 80_000, &day(-29), "credito", None);
    let (v3, _) = sale(
        &mut s,
        Some(&cliente),
        &p,
        200_000,
        &day(-20),
        "credito",
        None,
    );
    let (_, _) = sale(&mut s, Some(&otro), &p, 60_000, &day(-19), "credito", None);

    let import = |s: &mut CompanySession, lines: Vec<StatementLineInput>| {
        s.import_bank_statement(&ImportStatementInput {
            account_uid: bank.clone(),
            file_name: None,
            lines,
        })
        .unwrap()
    };
    let with = |mut l: StatementLineInput, rut: &str, name: &str, comment: &str| {
        l.counterparty_rut = Some(rut.into());
        l.counterparty_name = Some(name.into());
        l.comment = Some(comment.into());
        l
    };
    import(
        &mut s,
        vec![
            with(
                line(&day(-12), "TRANSFERENCIA DE TERCEROS 00123", 80_000, None),
                "76.123.456-7",
                "INVERSIONES DEL SUR LTDA",
                "pago factura",
            ),
            line(&day(-11), "COMPRA REDCOMPRA LIPIGAS 4455", -25_000, None),
        ],
    );
    let v = s.bank_reconciliation(&bank).unwrap();
    assert!(s.bank_rules().unwrap().is_empty());
    let abono = v.lines.iter().find(|l| l.amount_minor == 80_000).unwrap();
    assert_eq!(abono.counterparty_rut.as_deref(), Some("761234567"));
    assert_eq!(
        abono.counterparty_name.as_deref(),
        Some("INVERSIONES DEL SUR LTDA")
    );
    // Dos ventas por el mismo monto y ningún nombre que ayude: empate en 60.
    let cobros: Vec<_> = abono
        .suggestions
        .iter()
        .filter(|x| x.action == "cobrar")
        .collect();
    assert_eq!(cobros.len(), 2);
    assert!(cobros.iter().all(|x| x.score == 60 && x.rule.is_none()));

    // La persona lo cobra contra la venta de Frigorífico Austral: NÚCLEO aprende el RUT.
    let mut a = act("cobrar");
    a.target_uid = Some(v1.clone());
    let abono_uid = abono.uid.clone();
    s.reconcile_bank_line(&abono_uid, &a).unwrap();
    // …y el cargo como gasto de combustible sin IVA incluido: aprende la glosa.
    let cats = s.expense_categories().unwrap();
    let combustible = cats.iter().find(|c| c.name == "Combustible").unwrap().id;
    let servicios = cats.iter().find(|c| c.name != "Combustible").unwrap().id;
    let cargo_uid = v
        .lines
        .iter()
        .find(|l| l.amount_minor == -25_000)
        .unwrap()
        .uid
        .clone();
    let mut g = act("gasto");
    g.category_id = Some(combustible);
    g.tax_included = Some(true);
    s.reconcile_bank_line(&cargo_uid, &g).unwrap();

    let rules = s.bank_rules().unwrap();
    assert_eq!(rules.len(), 2);
    let r_cli = rules.iter().find(|r| r.action == "cliente").unwrap();
    assert_eq!(
        (
            r_cli.origin.as_str(),
            r_cli.rut.as_deref(),
            r_cli.hits,
            r_cli.direction.as_str()
        ),
        ("aprendida", Some("761234567"), 1, "abono")
    );
    assert_eq!(r_cli.name, "INVERSIONES DEL SUR LTDA → Frigorífico Austral");
    let r_gas = rules.iter().find(|r| r.action == "gasto").unwrap();
    assert_eq!(
        (
            r_gas.pattern.as_str(),
            r_gas.target.as_str(),
            r_gas.tax_included
        ),
        ("lipigas", "gasto de Combustible", Some(true))
    );

    // Mes siguiente: el mismo RUT paga $200.000 (monto único) y otra vez Lipigas.
    import(
        &mut s,
        vec![
            with(
                line(&day(-2), "TRANSFERENCIA DE TERCEROS 00987", 200_000, None),
                "76123456-7",
                "INVERSIONES DEL SUR LTDA",
                "",
            ),
            with(
                line(&day(-2), "TRANSFERENCIA DE TERCEROS 00988", 50_000, None),
                "76123456-7",
                "INVERSIONES DEL SUR LTDA",
                "abono",
            ),
            line(&day(-1), "COMPRA REDCOMPRA LIPIGAS 7788", -31_000, None),
        ],
    );
    let v = s.bank_reconciliation(&bank).unwrap();
    let l200 = v.lines.iter().find(|l| l.amount_minor == 200_000).unwrap();
    let top = &l200.suggestions[0];
    assert_eq!(
        (top.action.as_str(), top.target_uid.as_deref(), top.score),
        ("cobrar", Some(v3.as_str()), 96)
    );
    assert_eq!(top.rule.as_deref(), Some(r_cli.name.as_str()));
    // Un abono menor que la deuda: la regla propone la venta del cliente como abono parcial,
    // y no propone las ventas de otros clientes.
    let l50 = v.lines.iter().find(|l| l.amount_minor == 50_000).unwrap();
    let parciales: Vec<_> = l50
        .suggestions
        .iter()
        .filter(|x| x.action == "cobrar")
        .collect();
    assert_eq!(parciales.len(), 1);
    assert_eq!(
        (parciales[0].target_uid.as_deref(), parciales[0].score),
        (Some(v3.as_str()), 72)
    );
    assert!(parciales[0].detail.contains("abono parcial"));
    let lip = v.lines.iter().find(|l| l.amount_minor == -31_000).unwrap();
    let top = &lip.suggestions[0];
    assert_eq!(
        (
            top.action.as_str(),
            top.category_id,
            top.score,
            top.tax_included
        ),
        ("gasto", Some(combustible), 88, Some(true))
    );
    assert!(top.rule.is_some());

    // Aplicar la sugerencia suma un acierto a la misma regla (no crea otra).
    let mut g = act("gasto");
    g.category_id = top.category_id;
    g.tax_included = top.tax_included;
    let lip_uid = lip.uid.clone();
    s.reconcile_bank_line(&lip_uid, &g).unwrap();
    let rules = s.bank_rules().unwrap();
    assert_eq!(rules.len(), 2);
    assert_eq!(rules.iter().find(|r| r.action == "gasto").unwrap().hits, 2);

    // Regla manual: validaciones, prioridad sobre la aprendida e «ignorar» con su nota.
    for bad in [
        BankRuleInput {
            pattern: "ab".into(),
            direction: "cargo".into(),
            action: "gasto".into(),
            category_id: Some(servicios),
            ..Default::default()
        },
        BankRuleInput {
            pattern: "lipigas".into(),
            direction: "abono".into(),
            action: "gasto".into(),
            category_id: Some(servicios),
            ..Default::default()
        },
        BankRuleInput {
            pattern: "lipigas".into(),
            direction: "cargo".into(),
            action: "gasto".into(),
            ..Default::default()
        },
        BankRuleInput {
            pattern: "comision".into(),
            direction: "cargo".into(),
            action: "ignorar".into(),
            ..Default::default()
        },
        BankRuleInput {
            rut: Some("no-es-rut".into()),
            direction: "abono".into(),
            action: "cliente".into(),
            customer_uid: Some(cliente.clone()),
            ..Default::default()
        },
    ] {
        assert!(s.save_bank_rule(&bad, None).is_err(), "{bad:?}");
    }
    let rules = s
        .save_bank_rule(
            &BankRuleInput {
                pattern: "Redcompra LIPIGAS".into(),
                direction: "cargo".into(),
                action: "gasto".into(),
                category_id: Some(servicios),
                ..Default::default()
            },
            None,
        )
        .unwrap();
    assert_eq!(rules.len(), 3);
    s.save_bank_rule(
        &BankRuleInput {
            pattern: "comisión mantención".into(),
            direction: "cargo".into(),
            action: "ignorar".into(),
            note: Some("Comisión del banco, ya va en el gasto mensual".into()),
            ..Default::default()
        },
        None,
    )
    .unwrap();
    import(
        &mut s,
        vec![
            line(&day(0), "COMPRA REDCOMPRA LIPIGAS 9900", -18_000, None),
            line(&day(0), "COMISION MANTENCION CTA CTE", -3_500, None),
        ],
    );
    let v = s.bank_reconciliation(&bank).unwrap();
    let lip = v.lines.iter().find(|l| l.amount_minor == -18_000).unwrap();
    assert_eq!(
        (lip.suggestions[0].category_id, lip.suggestions[0].score),
        (Some(servicios), 92)
    );
    assert_eq!(
        lip.suggestions
            .iter()
            .filter(|x| x.action == "gasto")
            .count(),
        1
    );
    let com = v.lines.iter().find(|l| l.amount_minor == -3_500).unwrap();
    assert_eq!(
        (
            com.suggestions[0].action.as_str(),
            com.suggestions[0].note.as_deref()
        ),
        (
            "ignorar",
            Some("Comisión del banco, ya va en el gasto mensual")
        )
    );

    // Volver a leer el mismo movimiento con más datos lo completa sin duplicarlo.
    let r = import(
        &mut s,
        vec![with(
            line(&day(0), "COMISION MANTENCION CTA CTE", -3_500, None),
            "97.006.000-6",
            "BANCO BCI",
            "",
        )],
    );
    assert_eq!((r.added, r.duplicates), (0, 1));
    let v = s.bank_reconciliation(&bank).unwrap();
    let com = v.lines.iter().find(|l| l.amount_minor == -3_500).unwrap();
    assert_eq!(com.counterparty_name.as_deref(), Some("BANCO BCI"));

    // Eliminar una regla.
    let uid = s
        .bank_rules()
        .unwrap()
        .iter()
        .find(|r| r.action == "ignorar")
        .unwrap()
        .uid
        .clone();
    assert_eq!(s.delete_bank_rule(&uid).unwrap().len(), 3);
}

/// Un abono menor que lo adeudado (el banco limita la primera transferencia) se propone como abono
/// parcial a la venta del cliente cuyo nombre aparece en el banco; de otro cliente, no.
#[test]
fn abono_parcial_del_cliente_se_sugiere() {
    let (_d, _app, mut s) = session();
    let accs = s
        .create_money_account(&AccountInput {
            kind: "banco".into(),
            name: "Cuenta corriente".into(),
            bank_name: Some("BCI".into()),
            account_label: None,
            opening_minor: 0,
            opening_date: Some(day(-30)),
            por_rendir: None,
            channel: None,
        })
        .unwrap();
    let bank = accs[0].uid.clone();
    let p = s
        .add_product(&NewProduct {
            sku: None,
            name: "Data logger".into(),
            unit: None,
            kind: "servicio".into(),
            price_minor: 1,
            cost_minor: None,
            taxable: Some(false),
            initial_stock_milli: None,
            category_uid: None,
            extra_category_uids: None,
            cost_sheet: None,
            stock_policy: None,
        })
        .unwrap()
        .uid;
    let mavila = s
        .add_customer(&NewCustomer {
            name: "Comercializadora y Transporte Mauricio Ejemplo EIRL".into(),
            ..Default::default()
        })
        .unwrap()
        .uid;
    let otro = s
        .add_customer(&NewCustomer {
            name: "Clínica Los Lagos SpA".into(),
            ..Default::default()
        })
        .unwrap()
        .uid;
    let (venta, total) = sale(
        &mut s,
        Some(&mavila),
        &p,
        503_133,
        &day(-1),
        "credito",
        None,
    );
    sale(&mut s, Some(&otro), &p, 400_000, &day(-1), "credito", None);
    s.import_bank_statement(&ImportStatementInput {
        account_uid: bank.clone(),
        file_name: None,
        lines: vec![line(
            &day(0),
            "Transferencia recibida de Comercializadora Y Transporte",
            250_000,
            None,
        )],
    })
    .unwrap();
    let v = s.bank_reconciliation(&bank).unwrap();
    let l = &v.lines[0];
    let abonos: Vec<_> = l
        .suggestions
        .iter()
        .filter(|x| x.action == "cobrar")
        .collect();
    assert_eq!(abonos.len(), 1, "solo la venta del cliente que transfiere");
    assert_eq!(abonos[0].target_uid.as_deref(), Some(venta.as_str()));
    assert!(abonos[0].detail.contains("abono parcial"));
    s.reconcile_bank_line(
        &l.uid,
        &ReconcileAction {
            target_uid: Some(venta.clone()),
            ..act("cobrar")
        },
    )
    .unwrap();
    let r = s.bank_reconciliation(&bank).unwrap();
    assert_eq!(r.lines[0].status, "conciliado");
    assert_eq!(total - 250_000, 253_133);
}

/// El banco muestra lo más nuevo primero. Cargados en ese orden, el último movimiento del día no es
/// el último que se cargó: el saldo vigente lo decide la cadena de saldos, no el orden de carga.
#[test]
fn el_saldo_del_banco_es_el_del_ultimo_movimiento_del_dia() {
    let (_d, _app, mut s) = session();
    let accs = s
        .create_money_account(&AccountInput {
            kind: "banco".into(),
            name: "Cuenta corriente".into(),
            bank_name: Some("BCI".into()),
            account_label: None,
            opening_minor: 0,
            opening_date: Some(day(-30)),
            por_rendir: None,
            channel: None,
        })
        .unwrap();
    let bank = accs
        .iter()
        .find(|a| a.name == "Cuenta corriente")
        .unwrap()
        .uid
        .clone();
    // Día de hoy, en el orden en que lo muestra el banco (lo más nuevo arriba):
    //   saldo inicial 845.235 → -700.000 = 145.235 → -66.550 = 78.685 → +6.650 = 85.335
    let today = day(0);
    let newest_first = vec![
        line(&today, "ABONO DEVOLUCION", 6_650, Some(85_335)),
        line(&today, "COMPRA BLUEXPRESS", -66_550, Some(78_685)),
        line(&today, "TRANSFERENCIA A PROVEEDOR", -700_000, Some(145_235)),
        line(&day(-1), "TRANSFERENCIA RECIBIDA", 165_548, Some(845_235)),
    ];
    s.import_bank_statement(&ImportStatementInput {
        account_uid: bank.clone(),
        file_name: None,
        lines: newest_first.clone(),
    })
    .unwrap();
    let v = s.bank_reconciliation(&bank).unwrap();
    assert_eq!(v.statement_balance_minor, Some(85_335));

    // Lo mismo cargado del más antiguo al más nuevo, en otra cuenta.
    let accs = s
        .create_money_account(&AccountInput {
            kind: "banco".into(),
            name: "Cuenta vista".into(),
            bank_name: Some("BCI".into()),
            account_label: None,
            opening_minor: 0,
            opening_date: Some(day(-30)),
            por_rendir: None,
            channel: None,
        })
        .unwrap();
    let other = accs
        .iter()
        .find(|a| a.name == "Cuenta vista")
        .unwrap()
        .uid
        .clone();
    let mut oldest_first = newest_first;
    oldest_first.reverse();
    s.import_bank_statement(&ImportStatementInput {
        account_uid: other.clone(),
        file_name: None,
        lines: oldest_first,
    })
    .unwrap();
    assert_eq!(
        s.bank_reconciliation(&other)
            .unwrap()
            .statement_balance_minor,
        Some(85_335)
    );

    // Si la cadena no decide (un saldo que no encadena con los demás), vale el último cargado.
    s.import_bank_statement(&ImportStatementInput {
        account_uid: other.clone(),
        file_name: None,
        lines: vec![
            line(&today, "CARGO SUELTO A", -1_000, Some(500_000)),
            line(&today, "CARGO SUELTO B", -2_000, Some(300_000)),
        ],
    })
    .unwrap();
    assert_eq!(
        s.bank_reconciliation(&other)
            .unwrap()
            .statement_balance_minor,
        Some(300_000)
    );
}

/// Un cliente transfiere tres facturas juntas: el abono se divide en partes, una por venta, y cada
/// venta queda con su propio cobro. Si algo no calza, no se toca nada.
#[test]
fn un_abono_paga_varias_ventas() {
    let (_d, _app, mut s) = session();
    let accs = s
        .create_money_account(&AccountInput {
            kind: "banco".into(),
            name: "Cuenta corriente".into(),
            bank_name: Some("BCI".into()),
            account_label: None,
            opening_minor: 0,
            opening_date: Some(day(-30)),
            por_rendir: None,
            channel: None,
        })
        .unwrap();
    let bank = accs[0].uid.clone();
    let p = s
        .add_product(&NewProduct {
            sku: None,
            name: "Data logger".into(),
            unit: None,
            kind: "servicio".into(),
            price_minor: 1,
            cost_minor: None,
            taxable: Some(false),
            initial_stock_milli: None,
            category_uid: None,
            extra_category_uids: None,
            cost_sheet: None,
            stock_policy: None,
        })
        .unwrap()
        .uid;
    let cliente = s
        .add_customer(&NewCustomer {
            name: "Laboratorio Alfa SpA".into(),
            ..Default::default()
        })
        .unwrap()
        .uid;
    let (a, _) = sale(
        &mut s,
        Some(&cliente),
        &p,
        100_000,
        &day(-3),
        "credito",
        None,
    );
    let (b, _) = sale(
        &mut s,
        Some(&cliente),
        &p,
        250_000,
        &day(-2),
        "credito",
        None,
    );
    let (c, _) = sale(
        &mut s,
        Some(&cliente),
        &p,
        80_000,
        &day(-2),
        "credito",
        None,
    );
    let import = ImportStatementInput {
        account_uid: bank.clone(),
        file_name: Some("cartola.csv".into()),
        lines: vec![
            line(&day(-1), "TRANSFERENCIA DE TERCEROS", 50_000, Some(50_000)),
            line(
                &day(0),
                "TRANSFERENCIA LABORATORIO ALFA",
                400_000,
                Some(450_000),
            ),
        ],
    };
    s.import_bank_statement(&import).unwrap();
    let v = s.bank_reconciliation(&bank).unwrap();
    let dep = v
        .lines
        .iter()
        .find(|l| l.amount_minor == 400_000)
        .unwrap()
        .uid
        .clone();
    let split = |parts: Vec<(&str, i64)>| ReconcileAction {
        parts: parts
            .into_iter()
            .map(|(u, m)| ReconcilePart {
                sale_uid: u.to_string(),
                amount_minor: m,
            })
            .collect(),
        ..act("cobrar_varias")
    };

    // Nada se toca si los montos no suman, si una venta no alcanza, si se repite o si es una sola.
    for bad in [
        split(vec![(&a, 100_000), (&b, 250_000)]),
        split(vec![(&a, 150_000), (&b, 250_000)]),
        split(vec![(&a, 100_000), (&a, 300_000)]),
        split(vec![(&a, 400_000)]),
        split(vec![(&a, 100_000), (&b, 300_000), (&c, 0)]),
    ] {
        assert!(s.reconcile_bank_line(&dep, &bad).is_err());
    }
    let v = s.bank_reconciliation(&bank).unwrap();
    assert_eq!(v.lines.len(), 2);
    assert_eq!((v.pending, v.reconciled), (2, 0));

    // 400.000 = 100.000 (A, completa) + 250.000 (B, completa) + 50.000 (abono a C).
    let v = s
        .reconcile_bank_line(
            &dep,
            &split(vec![(&a, 100_000), (&b, 250_000), (&c, 50_000)]),
        )
        .unwrap();
    assert_eq!(v.lines.len(), 4);
    assert_eq!((v.pending, v.reconciled), (1, 3));
    let parts: Vec<_> = v
        .lines
        .iter()
        .filter(|l| l.description.contains("(parte "))
        .collect();
    assert_eq!(parts.len(), 3);
    assert_eq!(parts.iter().map(|l| l.amount_minor).sum::<i64>(), 400_000);
    assert!(parts.iter().all(|l| l.status == "conciliado"));
    assert!(
        parts
            .iter()
            .any(|l| l.description == "TRANSFERENCIA LABORATORIO ALFA (parte 1 de 3)")
    );
    // Cada venta quedó con su cobro; C sigue con saldo.
    assert_eq!(s.sale(&a).unwrap().summary.paid_minor, 100_000);
    assert_eq!(s.sale(&b).unwrap().summary.paid_minor, 250_000);
    assert_eq!(s.sale(&c).unwrap().summary.paid_minor, 50_000);
    // El saldo de la cartola sigue siendo el del abono completo, y cuadra con NÚCLEO.
    assert_eq!(v.statement_balance_minor, Some(450_000));
    assert_eq!(v.nucleo_balance_minor, Some(400_000));

    // Volver a importar la misma cartola no duplica el abono dividido.
    let r = s.import_bank_statement(&import).unwrap();
    assert_eq!((r.added, r.duplicates), (0, 2));
    // Una parte se puede deshacer por separado, como cualquier movimiento.
    let one = parts[1].uid.clone();
    let v = s.reconcile_bank_line(&one, &act("deshacer")).unwrap();
    assert_eq!((v.pending, v.reconciled), (2, 2));
    // Un movimiento ya dividido y conciliado no se divide de nuevo.
    assert!(
        s.reconcile_bank_line(&dep, &split(vec![(&a, 50_000), (&b, 50_000)]))
            .is_err()
    );
}

/// El mismo movimiento leído dos veces, con la glosa recortada (lista del banco) y completa
/// (detalle), no se guarda dos veces; y los que ya quedaron repetidos se dejan fuera al abrir,
/// conservando el de glosa completa. Dos movimientos de verdad iguales (misma glosa) siguen siendo dos.
#[test]
fn el_mismo_movimiento_con_la_glosa_recortada_no_queda_dos_veces() {
    let (_d, _app, mut s) = session();
    let bank = s
        .create_money_account(&AccountInput {
            kind: "banco".into(),
            name: "BCI cuenta corriente".into(),
            bank_name: Some("BCI".into()),
            account_label: None,
            opening_minor: 0,
            opening_date: Some(day(-30)),
            por_rendir: None,
            channel: None,
        })
        .unwrap()
        .into_iter()
        .find(|a| a.name == "BCI cuenta corriente")
        .unwrap()
        .uid;
    let import = |s: &mut CompanySession, lines: Vec<StatementLineInput>| {
        s.import_bank_statement(&ImportStatementInput {
            account_uid: bank.clone(),
            file_name: None,
            lines,
        })
        .unwrap()
    };
    let corta = "Transferencia recibida de Fumigaciones De Granos Y Molin";
    let completa = "Transferencia recibida de Fumigaciones De Granos Y Molinos De Chile Spa";
    let r = import(&mut s, vec![line(&day(-5), corta, 1_148_456, None)]);
    assert_eq!(r.added, 1);
    let r = import(&mut s, vec![line(&day(-5), completa, 1_148_456, None)]);
    assert_eq!(
        (r.added, r.duplicates),
        (0, 1),
        "la glosa completa es el mismo movimiento"
    );

    // Ya repetidos (aquí: llegaron juntos en una misma cartola) y dos giros de verdad iguales.
    let r = import(
        &mut s,
        vec![
            line(
                &day(-3),
                "Transferencia recibida de Vivero Y Jardin Ejem",
                159_598,
                None,
            ),
            line(
                &day(-3),
                "Transferencia recibida de Vivero Y Jardin Ejemplo Limitada",
                159_598,
                None,
            ),
            line(
                &day(-2),
                "Transferencia enviada a Nicolas Mariangel",
                -500_000,
                None,
            ),
            line(
                &day(-2),
                "Transferencia enviada a Nicolas Mariangel",
                -500_000,
                None,
            ),
        ],
    );
    assert_eq!(r.added, 4);
    assert_eq!(s.dedupe_bank_lines().unwrap(), 1);
    let v = s.bank_reconciliation(&bank).unwrap();
    let vivero: Vec<_> = v
        .lines
        .iter()
        .filter(|l| l.amount_minor == 159_598)
        .collect();
    let kept = vivero.iter().find(|l| l.status == "pendiente").unwrap();
    assert!(
        kept.description.ends_with("Limitada"),
        "se conserva la glosa completa"
    );
    assert_eq!(vivero.iter().filter(|l| l.status == "ignorado").count(), 1);
    assert_eq!(
        v.lines
            .iter()
            .filter(|l| l.amount_minor == -500_000 && l.status == "pendiente")
            .count(),
        2,
        "dos giros iguales siguen siendo dos"
    );
    assert_eq!(s.dedupe_bank_lines().unwrap(), 0);
}
