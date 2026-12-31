//! Contrato IPC de Ventas: los JSON que envía la interfaz (TauriBackend) se leen en Rust y lo que
//! Rust devuelve tiene los campos que espera `src/data/types.ts`.

use nucleo_app::core_ops::BusinessPatch;
use nucleo_app::sales_ops::{
    EffectInput, ExternalRefInput, NewProduct, QuoteInput, SaleFilter, SaleInput, SaleSummary,
};
use serde_json::json;

#[test]
fn entradas_de_la_interfaz() {
    let line = json!({ "product_uid": null, "description": "Saco de cemento", "qty_milli": 2000, "unit_price_minor": 5990, "discount_ppm": 0, "taxable": true });
    let q: QuoteInput = serde_json::from_value(json!({
        "customer_uid": null, "prospect_name": "Juan", "issue_date": "2026-10-06", "valid_until": null, "lines": [line]
    }))
    .unwrap();
    assert_eq!(q.lines.len(), 1);
    let _: SaleInput = serde_json::from_value(json!({
        "doc_type": "FV", "customer_uid": "x", "issue_date": "2026-10-06", "lines": [line]
    }))
    .unwrap();
    let _: EffectInput = serde_json::from_value(
        json!({ "mode": "contado", "method": "Efectivo", "due_date": null }),
    )
    .unwrap();
    let _: ExternalRefInput = serde_json::from_value(json!({ "doc_kind": "Boleta" })).unwrap();
    let _: SaleFilter =
        serde_json::from_value(json!({ "query": null, "view": "por_cobrar" })).unwrap();
    let p: NewProduct = serde_json::from_value(json!({
        "name": "Taladro", "unit": "un", "kind": "producto", "price_minor": 45990, "cost_minor": 30000, "initial_stock_milli": 4000
    }))
    .unwrap();
    assert_eq!(p.initial_stock_milli, Some(4000));
    // La interfaz manda texto vacío para borrar datos y 0 para borrar la tasa anotada.
    let b: BusinessPatch =
        serde_json::from_value(json!({ "rut": "", "tax_enabled": true, "tax_rate_user_ppm": 0 }))
            .unwrap();
    assert_eq!(b.tax_rate_user_ppm, Some(0));
}

#[test]
fn salida_con_campos_de_types_ts() {
    let s = SaleSummary {
        uid: "u".into(),
        doc_type: "VEN".into(),
        number: "VEN-000001".into(),
        customer_name: "Cliente ocasional".into(),
        issue_date: "2026-10-06".into(),
        due_date: None,
        commercial_state: "efectuada".into(),
        payment_state: "pagada".into(),
        documentation_state: "pendiente".into(),
        total_minor: 100,
        paid_minor: 100,
        historical: false,
        created_by: Some("Sofía".into()),
        issued_by: None,
        guide: false,
        billed_by: None,
        credit_notes: None,
        ml_full: false,
    };
    let v = serde_json::to_value(&s).unwrap();
    for k in [
        "uid",
        "doc_type",
        "number",
        "customer_name",
        "issue_date",
        "due_date",
        "commercial_state",
        "payment_state",
        "documentation_state",
        "total_minor",
        "paid_minor",
        "created_by",
        "issued_by",
    ] {
        assert!(v.get(k).is_some(), "falta {k}");
    }
}

/// Lo que la interfaz guarda de una conversación y de una pasada del asistente se lee tal cual, y lo
/// que vuelve trae los campos de `types.ts` (D-ASIST-11 y D-ASIST-13).
#[test]
fn recuerdos_del_asistente() {
    use nucleo_app::recall_ops::{PassSave, TurnInput};
    use nucleo_app::{AppService, BusinessProfile, MemoryKeyStore};
    let t: TurnInput = serde_json::from_value(json!({
        "chat_uid": null, "ask": "Revisa el pedido", "answer": "Listo", "actions": [{ "name": "ver_venta", "status": "ok" }],
        "cost_nano": 12, "ended": "listo", "messages": [{ "role": "user", "content": "Revisa el pedido" }]
    }))
    .unwrap();
    let save: PassSave = serde_json::from_value(json!({
        "status": "lista", "extra": "", "report": "Todo al día", "cost_nano": 5,
        "steps": [{ "id": "banco", "label": "Banco", "state": "omitido", "result": "Falta «Autorizar por hoy»." }],
        "proposals": [{ "id": 1, "kind": "ayuda", "title": "Autoriza el banco", "detail": "", "tool": null, "args": {}, "state": "propuesta", "outcome": "" }]
    }))
    .unwrap();
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Laboratorio Uno", BusinessProfile::Empresa)
        .unwrap();
    let mut s = app.open_company(&c.company.uid).unwrap();
    let uid = s.assistant_chat_save(&t).unwrap();
    let chat = serde_json::to_value(s.assistant_chat(&uid).unwrap()).unwrap();
    for k in [
        "uid",
        "title",
        "started_at",
        "last_at",
        "turns",
        "preview",
        "list",
        "messages",
    ] {
        assert!(chat.get(k).is_some(), "falta {k}");
    }
    assert_eq!(chat["list"][0]["actions"][0]["name"], "ver_venta");
    let p = s.assistant_pass_start("", &save.steps, "").unwrap();
    let p = serde_json::to_value(s.assistant_pass_save(&p.uid, &save).unwrap()).unwrap();
    for k in [
        "uid",
        "day",
        "status",
        "extra",
        "steps",
        "proposals",
        "report",
        "cost_nano",
        "started_at",
        "updated_at",
    ] {
        assert!(p.get(k).is_some(), "falta {k}");
    }
    assert_eq!(p["proposals"][0]["tool"], serde_json::Value::Null);
}
