//! Capa agéntica, Fase 1 (tarea 1.2): identidad del agente y delegación.
//!
//! El agente actúa en nombre de la persona de la sesión, y solo dentro de lo que el negocio le
//! delegó: permiso efectivo = usuario ∩ delegación ∩ nivel ∩ herramienta, con topes por operación
//! y vencimiento. Nada de esto cambia lo que puede hacer la persona.

use nucleo_app::agentic::ToolRegistry;
use nucleo_app::auth::{Actor, act_as};
use nucleo_app::core_ops::NewUser;
use nucleo_app::delegation::Delegation;
use nucleo_app::finance_ops::ExpenseInput;
use nucleo_app::sales_ops::{EffectInput, LineInput, SaleInput};
use nucleo_app::{
    AppError, AppService, BusinessProfile, CompanySession, MemoryKeyStore, NewCustomer,
};
use serde_json::json;

const TOOLS: &str = include_str!("../../../apps/desktop/src/agent/tools.json");

fn session() -> (tempfile::TempDir, AppService, CompanySession, String) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Data Logger de Prueba", BusinessProfile::Empresa)
        .unwrap();
    let uid = c.company.uid.clone();
    let s = app.open_company(&uid).unwrap();
    (data, app, s, uid)
}

fn registry() -> ToolRegistry {
    ToolRegistry::from_json(TOOLS).unwrap()
}

fn day(offset: i64) -> String {
    rusqlite::Connection::open_in_memory()
        .unwrap()
        .query_row(
            "SELECT date('now', 'localtime', ?1)",
            [format!("{offset} days")],
            |r| r.get(0),
        )
        .unwrap()
}

/// Abre una llamada del agente con acceso completo (la herramienta da lo mismo para estas pruebas).
fn begin(s: &mut CompanySession) -> i64 {
    s.agent_call_begin(
        &registry(),
        "claude",
        "clic",
        &json!({ "elemento": "e1" }),
        "completo",
    )
    .unwrap()
}

fn customer(name: &str) -> NewCustomer {
    NewCustomer {
        name: name.into(),
        ..Default::default()
    }
}

/// Venta en borrador por `total` pesos (una línea exenta de IVA, para que el total sea exacto).
fn draft(s: &mut CompanySession, total: i64) -> String {
    s.save_sale(
        &SaleInput {
            doc_type: "VEN".into(),
            customer_uid: None,
            issue_date: day(0),
            lines: vec![LineInput {
                product_uid: None,
                description: "Servicio de prueba".into(),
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
    .unwrap()
    .summary
    .uid
}

fn contado() -> EffectInput {
    EffectInput {
        mode: "contado".into(),
        method: "Efectivo".into(),
        due_date: None,
        account_uid: None,
    }
}

fn expense(s: &CompanySession, total: i64) -> ExpenseInput {
    ExpenseInput {
        category_id: s.expense_categories().unwrap()[0].id,
        supplier_uid: None,
        date: day(0),
        description: "Gasto de prueba".into(),
        total_minor: total,
        tax_included: false,
        due_date: None,
        paid_method: None,
        paid_account_uid: None,
        notes: None,
        recurring_id: None,
        quantity_milli: None,
        unit_minor: None,
    }
}

fn msg<T: std::fmt::Debug>(r: Result<T, AppError>) -> String {
    r.unwrap_err().to_string()
}

#[test]
fn por_defecto_el_agente_puede_lo_del_usuario_menos_lo_que_nunca_se_delega() {
    let (_d, _app, mut s, _) = session();
    let v = s.agent_delegation().unwrap();
    assert!(v.all_permissions && !v.expired);
    assert_eq!(
        (v.max_sale_minor, v.max_collect_minor, v.max_spend_minor),
        (None, None, None)
    );
    assert!(v.updated_by.is_none(), "nadie la ha cambiado todavía");
    let never: Vec<&str> = v
        .permissions
        .iter()
        .filter(|p| !p.delegable)
        .map(|p| p.code.as_str())
        .collect();
    assert_eq!(never, ["respaldos.restaurar", "usuarios.gestionar"]);
    assert!(v.permissions.iter().all(|p| p.delegated == p.delegable));

    // La persona ve los usuarios; el agente, con su sesión, no.
    assert_eq!(s.list_users().unwrap().len(), 1);
    let id = begin(&mut s);
    let m = msg(s.list_users());
    assert!(m.contains("no se delega al agente"), "{m}");
    // Lo demás sigue igual que antes de existir la delegación.
    s.add_customer(&customer("Clínica Los Lagos")).unwrap();
    s.agent_call_end(id, true, "").unwrap();
    assert_eq!(s.list_users().unwrap().len(), 1);
}

#[test]
fn el_agente_solo_puede_lo_que_esta_delegado() {
    let (_d, _app, mut s, _) = session();
    let v = s
        .set_agent_delegation(&Delegation {
            permissions: Some(vec!["clientes.ver".into(), "ventas.ver".into()]),
            ..Default::default()
        })
        .unwrap();
    assert!(!v.all_permissions);
    let delegated: Vec<&str> = v
        .permissions
        .iter()
        .filter(|p| p.delegated)
        .map(|p| p.code.as_str())
        .collect();
    assert_eq!(delegated, ["clientes.ver", "ventas.ver"]);
    assert_eq!(v.updated_by.as_deref(), Some("dueno"));

    // La persona no pierde nada.
    s.add_customer(&customer("Farmasur")).unwrap();

    let id = begin(&mut s);
    assert_eq!(s.search_customers("Farma", 10).unwrap().len(), 1);
    let m = msg(s.add_customer(&customer("Intruso SpA")));
    assert!(
        m.contains("el agente no tiene delegado crear o editar clientes"),
        "{m}"
    );
    assert!(m.contains("Configuración → Claude"), "{m}");
    assert!(!s.can("costos.ver"), "lo no delegado tampoco se le muestra");
    assert!(s.can("ventas.ver"));
    s.agent_call_end(id, false, &m).unwrap();

    assert!(s.can("costos.ver"), "cerrada la llamada, vuelve la persona");
    assert_eq!(s.search_customers("Intruso", 10).unwrap().len(), 0);
    // El cambio de la delegación quedó en la auditoría, con el antes y el después.
    let log = s.audit_log("agente.delegacion", None).unwrap();
    assert_eq!(log.len(), 1);
    assert_eq!(log[0].user_name, "dueno");
    assert!(s.verify_audit().unwrap().ok);
}

#[test]
fn la_delegacion_no_le_da_al_agente_mas_que_al_usuario() {
    let (_d, app, mut s, uid) = session();
    let me = s.current_user().unwrap();
    s.set_password(&me.uid, Some("dueno-seguro-1")).unwrap();
    s.create_user(&NewUser {
        username: "vendedora".into(),
        display_name: "Vendedora".into(),
        roles: vec!["ventas".into()],
        password: Some("ventas-2026".into()),
    })
    .unwrap();
    // Se delega todo, pero quien tiene la sesión es una vendedora sin permiso de remuneraciones.
    let mut s = app.open_company(&uid).unwrap();
    s.login("vendedora", "ventas-2026").unwrap();
    assert!(!s.can("remuneraciones.ver"));
    let id = begin(&mut s);
    assert!(!s.can("remuneraciones.ver"));
    assert!(s.can("ventas.crear"));
    s.agent_call_end(id, true, "").unwrap();
    // Y una vendedora no puede cambiar lo que se le presta al agente.
    assert!(matches!(
        s.set_agent_delegation(&Delegation::default()),
        Err(AppError::Forbidden(_))
    ));
}

#[test]
fn los_topes_por_operacion_rigen_para_el_agente_y_no_para_la_persona() {
    let (_d, _app, mut s, _) = session();
    s.set_agent_delegation(&Delegation {
        max_sale_minor: Some(100_000),
        max_collect_minor: Some(50_000),
        max_spend_minor: Some(20_000),
        ..Default::default()
    })
    .unwrap();
    let chica = draft(&mut s, 100_000);
    let grande = draft(&mut s, 100_001);
    let credito = draft(&mut s, 90_000);
    let cliente = s.add_customer(&customer("Agroandes")).unwrap().uid;
    s.save_sale(
        &SaleInput {
            doc_type: "VEN".into(),
            customer_uid: Some(cliente),
            issue_date: day(0),
            lines: vec![LineInput {
                product_uid: None,
                description: "Servicio a crédito".into(),
                qty_milli: 1000,
                unit_price_minor: 90_000,
                discount_ppm: 0,
                taxable: false,
                detail: None,
            }],
            notes: None,
            terms: None,
        },
        Some(&credito),
    )
    .unwrap();

    let id = begin(&mut s);
    // Venta: justo en el tope pasa; un peso más, no.
    s.effect_sale(&chica, &contado()).unwrap();
    let m = msg(s.effect_sale(&grande, &contado()));
    assert!(m.contains("supera el tope delegado al agente"), "{m}");
    assert!(m.contains("$100.000") && m.contains("$100.001"), "{m}");
    // Cobro.
    s.effect_sale(
        &credito,
        &EffectInput {
            mode: "credito".into(),
            method: "Transferencia".into(),
            due_date: Some(day(30)),
            account_uid: None,
        },
    )
    .unwrap();
    s.register_payment(&credito, 50_000, "Transferencia", &day(0), None)
        .unwrap();
    // Gasto.
    let ok = expense(&s, 20_000);
    s.register_expense(&ok).unwrap();
    let caro = expense(&s, 20_001);
    let m = msg(s.register_expense(&caro));
    assert!(m.contains("gastos y pagos"), "{m}");
    s.agent_call_end(id, true, "").unwrap();

    // Fuera del tope de cobros: el saldo es 40.000, así que se prueba bajando el tope.
    s.set_agent_delegation(&Delegation {
        max_collect_minor: Some(39_999),
        ..Default::default()
    })
    .unwrap();
    let id = begin(&mut s);
    let m = msg(s.register_payment(&credito, 40_000, "Transferencia", &day(0), None));
    assert!(m.contains("cobros"), "{m}");
    s.agent_call_end(id, false, &m).unwrap();

    // La persona hace las tres cosas sin tope.
    s.effect_sale(&grande, &contado()).unwrap();
    s.register_payment(&credito, 40_000, "Transferencia", &day(0), None)
        .unwrap();
    s.register_expense(&caro).unwrap();
}

#[test]
fn una_delegacion_vencida_deja_al_agente_sin_nada_y_queda_anotado() {
    let (_d, _app, mut s, _) = session();
    let r = registry();
    // Vence hoy: hoy todavía vale.
    let v = s
        .set_agent_delegation(&Delegation {
            expires_on: Some(day(0)),
            ..Default::default()
        })
        .unwrap();
    assert!(!v.expired);
    let id = begin(&mut s);
    s.agent_call_end(id, true, "").unwrap();
    // Venció ayer: ni siquiera una consulta.
    let v = s
        .set_agent_delegation(&Delegation {
            expires_on: Some(day(-1)),
            ..Default::default()
        })
        .unwrap();
    assert!(v.expired);
    let m = msg(s.agent_call_begin(&r, "claude", "buscar", &json!({ "texto": "x" }), "completo"));
    assert!(m.contains("la delegación al agente venció"), "{m}");
    assert!(!s.is_via_agent());
    let calls = s.agent_calls(5).unwrap();
    assert_eq!(calls[0].outcome, "denegada");
    assert_eq!(calls[0].tool, "buscar");
    // La persona sigue trabajando normal y puede renovarla.
    s.add_customer(&customer("Termosur")).unwrap();
    s.set_agent_delegation(&Delegation::default()).unwrap();
    let id = begin(&mut s);
    s.agent_call_end(id, true, "").unwrap();
}

#[test]
fn el_agente_no_cambia_su_propia_delegacion_y_lo_invalido_se_rechaza() {
    let (_d, _app, mut s, _) = session();
    let id = begin(&mut s);
    let m = msg(s.set_agent_delegation(&Delegation::default()));
    assert!(m.contains("lo hace la persona"), "{m}");
    s.agent_call_end(id, false, &m).unwrap();

    let bad = |s: &mut CompanySession, d: Delegation| msg(s.set_agent_delegation(&d));
    let m = bad(
        &mut s,
        Delegation {
            permissions: Some(vec!["usuarios.gestionar".into()]),
            ..Default::default()
        },
    );
    assert!(m.contains("no se delega al agente"), "{m}");
    let m = bad(
        &mut s,
        Delegation {
            permissions: Some(vec!["todo.poderoso".into()]),
            ..Default::default()
        },
    );
    assert!(m.contains("permiso desconocido"), "{m}");
    let m = bad(
        &mut s,
        Delegation {
            max_sale_minor: Some(-1),
            ..Default::default()
        },
    );
    assert!(m.contains("tope de ventas"), "{m}");
    let m = bad(
        &mut s,
        Delegation {
            expires_on: Some("31-12-2026".into()),
            ..Default::default()
        },
    );
    assert!(m.contains("fecha de vencimiento"), "{m}");
    // Nada de lo rechazado quedó guardado.
    assert!(s.agent_delegation().unwrap().updated_by.is_none());
}

#[test]
fn un_pedido_de_otro_computador_es_de_una_persona_aunque_el_agente_este_trabajando() {
    let (_d, _app, mut s, _) = session();
    s.set_agent_delegation(&Delegation {
        permissions: Some(vec!["clientes.ver".into()]),
        ..Default::default()
    })
    .unwrap();
    let me = s.current_user().unwrap();
    let (_, perms) = s.roles().unwrap();
    let maria = Actor {
        user_id: 1,
        uid: me.uid.clone(),
        username: me.username.clone(),
        display_name: "María".into(),
        roles: vec!["dueno".into()],
        permissions: perms.into_iter().map(|p| p.code).collect(),
    };
    let id = begin(&mut s);
    // El agente no puede crear clientes; María, desde su computador, sí, y sin la marca del agente.
    assert!(s.add_customer(&customer("Del agente")).is_err());
    act_as(maria, || s.add_customer(&customer("De María")).unwrap());
    s.agent_call_end(id, true, "").unwrap();
    let log = s.audit_log("cliente.crear", None).unwrap();
    assert_eq!(log.len(), 1);
    assert_eq!(log[0].user_name, me.username);
}
