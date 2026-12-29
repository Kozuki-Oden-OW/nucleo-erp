//! Egresos que no son gasto y cuentas por rendir (D-BANCO-05): el pago del F29 y el capital de una
//! cuota bajan el dinero pero no la utilidad; lo que se le transfiere al dueño para pagar cosas de
//! la empresa queda «por rendir» (no es dinero disponible) hasta que se anota en qué se usó.

use nucleo_app::bank_ops::{ImportStatementInput, ReconcileAction, StatementLineInput};
use nucleo_app::core_ops::BusinessPatch;
use nucleo_app::f29_ops::TaxProfile;
use nucleo_app::finance_ops::{AccountInput, CategoryInput, ExpenseInput};
use nucleo_app::sales_ops::{EffectInput, ExternalRefInput, LineInput, SaleInput};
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

fn account(
    s: &mut CompanySession,
    kind: &str,
    name: &str,
    opening: i64,
    por_rendir: bool,
) -> String {
    s.create_money_account(&AccountInput {
        kind: kind.into(),
        name: name.into(),
        bank_name: None,
        account_label: None,
        opening_minor: opening,
        opening_date: Some(format!("{}-01", &today()[..7])),
        por_rendir: Some(por_rendir),
        channel: None,
    })
    .unwrap()
    .into_iter()
    .find(|a| a.name == name)
    .unwrap()
    .uid
}

fn category(s: &CompanySession, name: &str) -> i64 {
    s.expense_categories()
        .unwrap()
        .into_iter()
        .find(|c| c.name == name)
        .unwrap_or_else(|| panic!("falta la categoría {name}"))
        .id
}

fn expense(s: &mut CompanySession, cat: i64, total: i64, iva: bool, from: &str) {
    s.register_expense(&ExpenseInput {
        category_id: cat,
        supplier_uid: None,
        date: today(),
        description: "Pago".into(),
        total_minor: total,
        tax_included: iva,
        due_date: None,
        paid_method: Some("Transferencia".into()),
        paid_account_uid: Some(from.into()),
        notes: None,
        recurring_id: None,
        quantity_milli: None,
        unit_minor: None,
    })
    .unwrap();
}

/// Saldo deudor (+) o acreedor (−) de una cuenta contable en el mes.
fn balance(s: &CompanySession, code: &str) -> i64 {
    let (from, to) = (format!("{}-01", &today()[..7]), today());
    s.trial_balance(&from, &to)
        .unwrap()
        .into_iter()
        .find(|r| r.code == code)
        .map(|r| r.balance_minor)
        .unwrap_or(0)
}

#[test]
fn el_pago_del_f29_y_el_capital_bajan_el_dinero_y_no_la_utilidad() {
    let (_d, _app, mut s) = session();
    // Tasa de EJEMPLO anotada por el usuario (no es un valor normativo).
    s.update_business(&BusinessPatch {
        tax_rate_user_ppm: Some(100_000),
        ..Default::default()
    })
    .unwrap();
    let bank = account(&mut s, "banco", "Cuenta corriente", 1_000_000, false);

    // Una venta de servicio facturada: 100.000 netos + 10.000 de IVA, cobrada al banco.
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
                    unit_price_minor: 100_000,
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
    s.effect_sale(
        &v.summary.uid,
        &EffectInput {
            mode: "contado".into(),
            method: "Transferencia".into(),
            due_date: None,
            account_uid: Some(bank.clone()),
        },
    )
    .unwrap();
    s.mark_documented(
        &v.summary.uid,
        &ExternalRefInput {
            doc_kind: Some("Factura".into()),
            external_number: Some("100".into()),
            issue_date: Some(today()),
            observation: None,
        },
    )
    .unwrap();
    let before = s.dashboard().unwrap();
    assert_eq!(before.month_profit_minor, 100_000);

    // Las dos categorías nuevas vienen creadas y dicen qué son.
    let cats = s.expense_categories().unwrap();
    let nature = |n: &str| cats.iter().find(|c| c.name == n).unwrap().nature.clone();
    assert_eq!(nature("Pago de impuestos (F29)"), "impuestos");
    assert_eq!(nature("Cuota de crédito: capital"), "deuda");
    assert_eq!(nature("Intereses de créditos"), "gasto");

    // Pago del F29 (aunque se marque «con IVA», no lleva IVA crédito), capital e intereses.
    let f29 = category(&s, "Pago de impuestos (F29)");
    let capital = category(&s, "Cuota de crédito: capital");
    let interest = category(&s, "Intereses de créditos");
    expense(&mut s, f29, 50_000, true, &bank);
    expense(&mut s, capital, 30_000, false, &bank);
    expense(&mut s, interest, 5_000, false, &bank);
    for g in s.list_expenses(&Default::default()).unwrap() {
        assert_eq!(
            s.expense(&g.uid).unwrap().tax_minor,
            0,
            "ni el F29 ni el capital ni los intereses llevan IVA crédito"
        );
    }
    let after = s.dashboard().unwrap();
    assert_eq!(
        after.month_expenses_minor, 5_000,
        "solo los intereses son gasto"
    );
    assert_eq!(after.month_profit_minor, 95_000);
    assert_eq!(after.cash_minor, before.cash_minor - 85_000);

    // Contabilidad: el F29 rebaja lo que se debe al SII y el capital, el crédito.
    assert_eq!(balance(&s, "2.1.07"), 50_000);
    assert_eq!(balance(&s, "2.1.06"), 30_000);
    assert_eq!(balance(&s, "5.2.09"), 5_000);

    // F22: el pago del F29 no es un gasto de la renta (el PPM se toma de los F29 declarados).
    let year: i32 = today()[..4].parse().unwrap();
    let f = s.f22(year).unwrap();
    let used = |c: u32| {
        f.derived
            .iter()
            .find(|l| l.code == c)
            .map(|l| l.used)
            .unwrap_or(0)
    };
    assert_eq!(used(1424), 0, "el F29 y el capital no son gasto");
    assert_eq!(used(1419), 5_000, "los intereses sí");

    // Al marcar el F29 declarado, el IVA del mes se cierra contra «Impuestos por pagar».
    s.save_tax_profile(&TaxProfile {
        regime: "14d3".into(),
        ppm_rate_ppm: Some(2_500),
        utm_decimals: None,
        due_day: Some(20),
        common_use_ppm: None,
    })
    .unwrap();
    let period = today()[..7].to_string();
    let view = s.f29(&period).unwrap();
    let total = view.result.codes[&91];
    assert_eq!(view.result.codes[&538], 10_000);
    s.mark_f29_declared(&period, 0, total, None).unwrap();
    let (from, to) = (format!("{period}-01"), today());
    let entry = s
        .journal(&from, &to)
        .unwrap()
        .into_iter()
        .find(|e| e.key.starts_with("auto:F29:"))
        .expect("asiento del F29 declarado");
    let line = |code: &str| {
        entry
            .lines
            .iter()
            .find(|l| l.account_code == code)
            .map(|l| l.debit_minor - l.credit_minor)
            .unwrap_or(0)
    };
    assert_eq!(line("2.1.03"), 10_000, "se cierra el IVA débito");
    assert_eq!(
        line("1.1.09"),
        view.result.codes[&62],
        "el PPM es un adelanto"
    );
    assert_eq!(line("2.1.07"), -total, "queda por pagar el total del F29");
    // Lo pagado (50.000) rebaja lo declarado.
    assert_eq!(balance(&s, "2.1.07"), 50_000 - total);

    // Cambiar qué es una categoría exige un valor conocido.
    let bad = s.save_expense_category(&CategoryInput {
        id: Some(interest),
        name: "Intereses de créditos".into(),
        fixed: true,
        group_name: Some("Impuestos y finanzas".into()),
        monthly_budget_minor: None,
        archived: false,
        nature: Some("retiro".into()),
    });
    assert!(bad.is_err());
}

fn act(kind: &str, target: Option<&str>, category: Option<i64>) -> ReconcileAction {
    ReconcileAction {
        parts: Vec::new(),
        kind: kind.into(),
        target_uid: target.map(Into::into),
        category_id: category,
        description: None,
        tax_included: None,
        supplier_uid: None,
        note: None,
        ..Default::default()
    }
}

#[test]
fn lo_transferido_al_dueno_queda_por_rendir_hasta_anotar_en_que_se_uso() {
    let (_d, _app, mut s) = session();
    let bank = account(&mut s, "banco", "BCI", 2_000_000, false);
    let owner = account(&mut s, "caja", "Pagos de Nicolás por la empresa", 0, true);
    let before = s.dashboard().unwrap();
    assert_eq!(before.cash_minor, 2_000_000);

    // La cartola trae la transferencia al dueño y un pago a la Tesorería.
    let d = today();
    s.import_bank_statement(&ImportStatementInput {
        account_uid: bank.clone(),
        file_name: None,
        lines: vec![
            StatementLineInput {
                date: d.clone(),
                description: "TRANSF A NICOLAS MARIANGEL".into(),
                amount_minor: -500_000,
                ..Default::default()
            },
            StatementLineInput {
                date: d.clone(),
                description: "PAGO TESORERIA GENERAL".into(),
                amount_minor: -40_000,
                ..Default::default()
            },
        ],
    })
    .unwrap();
    let view = s.bank_reconciliation(&bank).unwrap();
    let transfer = view
        .lines
        .iter()
        .find(|l| l.description.contains("NICOLAS"))
        .unwrap()
        .uid
        .clone();
    let tgr = view
        .lines
        .iter()
        .find(|l| l.description.contains("TESORERIA"))
        .unwrap();
    let f29 = category(&s, "Pago de impuestos (F29)");
    assert!(
        tgr.suggestions
            .iter()
            .any(|x| x.action == "gasto" && x.category_id == Some(f29)),
        "la Tesorería se propone como pago del F29"
    );
    let tgr = tgr.uid.clone();

    // La transferencia al dueño va a su cuenta por rendir: sale del banco, no es gasto ni dinero
    // disponible.
    s.reconcile_bank_line(&transfer, &act("traspaso", Some(&owner), None))
        .unwrap();
    s.reconcile_bank_line(&tgr, &act("gasto", None, Some(f29)))
        .unwrap();
    let after = s.dashboard().unwrap();
    assert_eq!(after.cash_minor, 2_000_000 - 540_000);
    assert_eq!(after.month_expenses_minor, 0);
    assert_eq!(after.month_profit_minor, 0);
    assert_eq!(after.por_rendir.len(), 1);
    assert_eq!(after.por_rendir[0].balance_minor, 500_000);
    assert_eq!(s.money_overview().unwrap().por_rendir_minor, 500_000);

    // Se rinde: el dueño pagó la cuota (capital), sus intereses y un insumo desde su cuenta.
    let capital = category(&s, "Cuota de crédito: capital");
    let interest = category(&s, "Intereses de créditos");
    let materials = category(&s, "Materiales");
    expense(&mut s, capital, 300_000, false, &owner);
    expense(&mut s, interest, 20_000, false, &owner);
    expense(&mut s, materials, 80_000, false, &owner);
    let after = s.dashboard().unwrap();
    assert_eq!(
        after.por_rendir[0].balance_minor, 100_000,
        "faltan 100.000 por rendir"
    );
    assert_eq!(after.month_expenses_minor, 100_000, "intereses e insumo");
    assert_eq!(after.cash_minor, 2_000_000 - 540_000, "el banco no cambia");

    // Contabilidad: la cuenta por rendir es un activo aparte de Caja y Bancos.
    assert_eq!(balance(&s, "1.1.08"), 100_000);
    assert_eq!(balance(&s, "1.1.01"), 0);
    assert_eq!(balance(&s, "2.1.06"), 300_000);
    assert_eq!(balance(&s, "2.1.07"), 40_000);
}
