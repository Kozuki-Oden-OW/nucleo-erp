//! Pruebas de la capa agéntica que necesitan mover el reloj tocando la base directamente (una
//! reserva vieja, una solicitud vencida). Las demás están en `tests/misiones.rs` y
//! `tests/presupuesto.rs`, por la interfaz pública.

use crate::assistant_ops::{AssistantRequest, AssistantSetup, ModelPrice};
use crate::budget::HOLD_MINUTES;
use crate::mail_ops::MailSetup;
use crate::sales_ops::{EffectInput, LineInput, SaleInput};
use crate::{AppService, BusinessProfile, CompanySession, MemoryKeyStore, NewCustomer};
use serde_json::json;

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Pruebas con reloj", BusinessProfile::Empresa)
        .unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
    (data, app, s)
}

#[test]
fn una_reserva_que_nadie_cerro_deja_de_contar() {
    let (_d, _a, mut s) = session();
    s.assistant_save(&AssistantSetup {
        key: "sk-ant-api03-llave-de-prueba-0123456789-abcdefghij-XYZ9".into(),
        model_fast: "rapido-1".into(),
        model_smart: "criterio-1".into(),
        api_version: "2023-06-01".into(),
        budget_cents: 2,
        usd_clp: 950,
        prices: vec![ModelPrice {
            model: "criterio-1".into(),
            input: 2000,
            output: 10_000,
            cache_write: 2500,
            cache_read: 200,
            ..Default::default()
        }],
        ..Default::default()
    })
    .unwrap();
    let req = AssistantRequest {
        task: "Prueba".into(),
        run_id: "run".into(),
        role: "criterio".into(),
        messages: json!([{ "role": "user", "content": "Analiza" }]),
        max_tokens: 1500,
        ..Default::default()
    };
    // La primera llamada reserva casi todo el tope y se queda sin respuesta (se cortó la luz).
    let lost = s.assistant_plan(&req).unwrap();
    assert!(s.assistant_plan(&req).is_err());
    // Pasado el plazo, esa reserva ya no cuenta y el presupuesto vuelve a estar disponible.
    s.db.conn()
        .execute(
            "UPDATE agent_budget_holds SET at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?2) WHERE id = ?1",
            rusqlite::params![lost.hold_id, format!("-{} minutes", HOLD_MINUTES + 1)],
        )
        .unwrap();
    let v = s.budget_view().unwrap();
    assert_eq!(v.held_nano, 0);
    s.assistant_plan(&req).unwrap();
    let status: String =
        s.db.conn()
            .query_row(
                "SELECT status FROM agent_budget_holds WHERE id = ?1",
                [lost.hold_id],
                |r| r.get(0),
            )
            .unwrap();
    assert_eq!(status, "liberada");
}

#[test]
fn una_solicitud_que_vence_cancela_su_mision_sin_enviar_nada() {
    let (_d, _a, mut s) = session();
    s.mail_save(&MailSetup {
        host: "smtp.titan.email".into(),
        security: "tls".into(),
        username: "ventas@prueba.cl".into(),
        password: "clave-de-prueba".into(),
        from_name: "Prueba".into(),
        from_email: "ventas@prueba.cl".into(),
        agent_send: true,
        ..Default::default()
    })
    .unwrap();
    let c = s
        .add_customer(&NewCustomer {
            name: "Clínica Sur".into(),
            email: Some("pagos@clinicasur.cl".into()),
            ..Default::default()
        })
        .unwrap()
        .uid;
    let day = |n: i64| -> String {
        s.db.conn()
            .query_row(
                "SELECT date('now', 'localtime', ?1)",
                [format!("{n:+} days")],
                |r| r.get(0),
            )
            .unwrap()
    };
    let (issued, due) = (day(-60), day(-5));
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: Some(c),
                issue_date: issued,
                lines: vec![LineInput {
                    product_uid: None,
                    description: "Servicio".into(),
                    qty_milli: 1000,
                    unit_price_minor: 100_000,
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
            mode: "credito".into(),
            method: String::new(),
            due_date: Some(due),
            account_uid: None,
        },
    )
    .unwrap();

    let m = s
        .mission_create("cobranza", &json!({}), "persona", false)
        .unwrap();
    s.mission_advance(m.id).unwrap();
    assert_eq!(s.mission_get(m.id).unwrap().status, "espera_aprobacion");
    let req = s.approval_requests(true, 10).unwrap().remove(0);

    // Pasan los días y nadie responde.
    s.db.conn()
        .execute(
            "UPDATE agent_approval_requests SET expires_at = '2020-01-01T00:00:00Z' WHERE id = ?1",
            [req.id],
        )
        .unwrap();
    assert!(s.approval_requests(true, 10).unwrap().is_empty());
    let all = s.approval_requests(false, 10).unwrap();
    assert_eq!(all[0].status, "vencida");
    let m = s.mission_get(m.id).unwrap();
    assert_eq!(m.status, "cancelada");
    assert!(m.status_note.as_deref().unwrap().contains("venció"));
    assert!(m.steps.iter().all(|st| st.status != "espera_aprobacion"));
    // Ya vencida no se puede aprobar, y no salió ningún correo.
    assert!(s.approval_decide(req.id, true, "").is_err());
    assert!(s.mail_log(None, Some(10)).unwrap().is_empty());
    // Y se puede empezar otra misión igual.
    assert!(
        s.mission_create("cobranza", &json!({}), "persona", false)
            .is_ok()
    );
}
