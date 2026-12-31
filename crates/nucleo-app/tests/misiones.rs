//! Capa agéntica, fases 1 (tarea 1.3b), 2, 4 y 5: política del negocio y bandeja de aprobaciones,
//! misiones persistentes con recuperación, y los tres flujos completos (cobranza, seguimiento
//! comercial y reposición) con un transporte de correo simulado. Ninguna prueba envía nada real.

use nucleo_app::agent_policy::{AgentPolicyInput, mail_out_hash};
use nucleo_app::agents::AgentProfileInput;
use nucleo_app::mail_ops::{MailDraft, MailSetup, MailTransport, OutgoingMail};
use nucleo_app::missions::{self, MissionNext};
use nucleo_app::purchase_ops::{BuyLineInput, NewSupplier, PurchaseInput};
use nucleo_app::sales_ops::{EffectInput, LineInput, NewProduct, QuoteInput, SaleInput};
use nucleo_app::wsp_ops::WspDraft;
use nucleo_app::{
    AppError, AppService, BusinessProfile, CompanySession, MemoryKeyStore, NewCustomer,
};
use serde_json::json;
use std::cell::RefCell;
use std::collections::BTreeMap;

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Data Logger de Prueba", BusinessProfile::Empresa)
        .unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
    (data, app, s)
}

fn day(n: i64) -> String {
    rusqlite::Connection::open_in_memory()
        .unwrap()
        .query_row(
            "SELECT date('now', 'localtime', ?1)",
            [format!("{n:+} days")],
            |r| r.get(0),
        )
        .unwrap()
}

#[derive(Default)]
struct Fake {
    sent: RefCell<Vec<OutgoingMail>>,
    /// Direcciones que fallan al enviar.
    fail: Vec<String>,
}
impl MailTransport for Fake {
    fn send(&self, m: &OutgoingMail) -> Result<(), String> {
        if self.fail.contains(&m.draft.to) {
            return Err("sin conexión".into());
        }
        self.sent.borrow_mut().push(m.clone());
        Ok(())
    }
}
impl Fake {
    fn to(&self) -> Vec<String> {
        let mut v: Vec<String> = self
            .sent
            .borrow()
            .iter()
            .map(|m| m.draft.to.clone())
            .collect();
        v.sort();
        v
    }
}

fn mailbox(s: &mut CompanySession) {
    s.mail_save(&MailSetup {
        host: "smtp.titan.email".into(),
        port: None,
        security: "tls".into(),
        username: "ventas@datalogger.cl".into(),
        password: "clave-de-prueba".into(),
        from_name: "Data Logger".into(),
        from_email: "ventas@datalogger.cl".into(),
        reply_to: String::new(),
        bcc_self: false,
        agent_send: true,
        ..Default::default()
    })
    .unwrap();
}

fn customer(s: &mut CompanySession, name: &str, email: Option<&str>) -> String {
    s.add_customer(&NewCustomer {
        name: name.into(),
        email: email.map(String::from),
        ..Default::default()
    })
    .unwrap()
    .uid
}

fn line(desc: &str, price: i64) -> LineInput {
    LineInput {
        product_uid: None,
        description: desc.into(),
        qty_milli: 1000,
        unit_price_minor: price,
        discount_ppm: 0,
        taxable: false,
        detail: None,
    }
}

fn credit_sale(s: &mut CompanySession, customer: &str, amount: i64, due: i64) {
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: Some(customer.into()),
                issue_date: day(-60),
                lines: vec![line("Servicio de mapeo térmico", amount)],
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
            due_date: Some(day(due)),
            account_uid: None,
        },
    )
    .unwrap();
}

/// Dos clientes con deuda vencida y correo, uno sin correo y uno al día.
fn debtors(s: &mut CompanySession) -> (String, String) {
    mailbox(s);
    let sur = customer(s, "Clínica Sur", Some("pagos@clinicasur.cl"));
    let norte = customer(s, "Frigorífico Norte", Some("admin@norte.cl"));
    let sin = customer(s, "Sin Correo Ltda.", None);
    let al_dia = customer(s, "Al Día SpA", Some("ok@aldia.cl"));
    credit_sale(s, &sur, 100_000, -5);
    credit_sale(s, &norte, 300_000, -40);
    credit_sale(s, &sin, 80_000, -10);
    credit_sale(s, &al_dia, 70_000, 15);
    (sur, norte)
}

fn msg<T: std::fmt::Debug>(r: Result<T, AppError>) -> String {
    r.expect_err("se esperaba un error").to_string()
}

fn draft(to: &str, body: &str) -> MailDraft {
    MailDraft {
        kind: "otro".into(),
        to: to.into(),
        subject: "Factura N° 596".into(),
        body: body.into(),
        ..Default::default()
    }
}

fn profile(s: &mut CompanySession, agent: &str, autonomy: &str) {
    s.set_agent_profile(&AgentProfileInput {
        agent: agent.into(),
        enabled: true,
        autonomy: autonomy.into(),
        budget_cents: 0,
        hours: None,
    })
    .unwrap();
}

fn policy(s: &mut CompanySession, p: &str) {
    s.set_agent_policy(&AgentPolicyInput {
        profile: p.into(),
        ask: BTreeMap::new(),
        hours: None,
    })
    .unwrap();
}

/* ───────────────────────── Política y compuerta de salida (1.3b) ───────────────────────── */

#[test]
fn un_negocio_nuevo_pregunta_todo_y_solo_la_persona_cambia_la_politica() {
    let (_d, _a, mut s) = session();
    let p = s.agent_policy().unwrap();
    assert_eq!(p.profile, "prudente");
    assert!(!p.paused && !p.inherited);
    for k in ["correo", "whatsapp", "cobranza", "compra"] {
        assert!(p.asks(k), "{k}");
    }
    policy(&mut s, "equilibrado");
    let p = s.agent_policy().unwrap();
    assert!(p.asks("correo") && !p.asks("cobranza"));
    // A medida: solo lo que la persona marcó deja de preguntarse.
    let p = s
        .set_agent_policy(&AgentPolicyInput {
            profile: "personalizado".into(),
            ask: BTreeMap::from([("correo".to_string(), false)]),
            hours: None,
        })
        .unwrap();
    assert!(!p.asks("correo") && p.asks("whatsapp") && p.asks("compra"));
    assert!(
        msg(s.set_agent_policy(&AgentPolicyInput {
            profile: "temerario".into(),
            ask: BTreeMap::new(),
            hours: None,
        }))
        .contains("perfil desconocido")
    );
    assert!(
        msg(s.set_agent_policy(&AgentPolicyInput {
            profile: "personalizado".into(),
            ask: BTreeMap::from([("sii".to_string(), false)]),
            hours: None,
        }))
        .contains("desconocido")
    );

    // El agente no cambia cuándo pide permiso, ni reanuda; pausar sí puede (es como «Detener»).
    s.set_via_agent(true);
    assert!(
        msg(s.set_agent_policy(&AgentPolicyInput {
            profile: "autonomo".into(),
            ask: BTreeMap::new(),
            hours: None,
        }))
        .contains("lo hace la persona")
    );
    assert!(s.agent_pause(true).unwrap().paused);
    assert!(msg(s.agent_pause(false)).contains("lo hace la persona"));
    s.set_via_agent(false);
    assert!(!s.agent_pause(false).unwrap().paused);
    assert_eq!(s.agent_policy().unwrap().profile, "personalizado");
}

#[test]
fn un_correo_que_pide_el_agente_sale_solo_con_el_si_de_la_persona_para_ese_mismo_correo() {
    let (_d, _a, mut s) = session();
    mailbox(&mut s);
    let d = draft("cliente@ejemplo.cl", "Adjunto la factura.");
    // La persona envía sin que nadie le pregunte.
    assert!(s.mail_plan(&d).is_ok());
    assert!(!s.out_needs_approval("correo", &mail_out_hash(&d)).unwrap());

    s.set_via_agent(true);
    assert!(s.out_needs_approval("correo", &mail_out_hash(&d)).unwrap());
    assert!(msg(s.mail_plan(&d)).contains("hace falta la aprobación de la persona"));
    // Programarlo para después no es un atajo.
    // (Mañana a media tarde: dentro del horario de envío a cualquier hora que corra la prueba.)
    let later = format!("{}T15:00:00Z", day(1));
    assert!(msg(s.mail_schedule(&d, &later)).contains("aprobación de la persona"));

    // Lo que la persona ve lo arma NÚCLEO desde el correo real.
    let (ask, hash) = s.out_describe_mail(&d).unwrap();
    assert_eq!(hash, mail_out_hash(&d));
    assert!(ask.text.contains("cliente@ejemplo.cl") && ask.text.contains("Factura N° 596"));
    assert!(ask.text.contains("ventas@datalogger.cl") && ask.text.contains("Adjunto la factura."));

    // El «sí» vale para ese correo y no para otro texto ni otro destinatario.
    s.approval_grant("correo", &ask.subject, &hash).unwrap();
    assert!(
        msg(s.mail_plan(&draft(
            "cliente@ejemplo.cl",
            "Adjunto la factura y un cobro extra."
        )))
        .contains("aprobación")
    );
    assert!(
        msg(s.mail_plan(&draft("otro@ejemplo.cl", "Adjunto la factura."))).contains("aprobación")
    );
    let mail = s.mail_plan(&d).unwrap();
    // Y una sola vez: registrado el envío, el mismo correo vuelve a pedir permiso.
    s.mail_record(&mail, &Ok(())).unwrap();
    assert!(msg(s.mail_plan(&d)).contains("aprobación"));
    s.set_via_agent(false);

    // Con la política «autónomo» el negocio decidió no preguntar por los correos.
    policy(&mut s, "autonomo");
    s.set_via_agent(true);
    assert!(s.mail_plan(&d).is_ok());

    // Aun sin preguntar, lo que el agente deja programado tiene que salir dentro del horario de
    // envío del negocio (08:30 a 18:00 de partida). La persona programa a la hora que quiera.
    let night = format!("{}T03:00:00Z", day(1));
    let e = msg(s.mail_schedule(&d, &night));
    assert!(
        e.contains("fuera del horario") && e.contains("08:30 a 18:00"),
        "{e}"
    );
    assert!(s.mail_schedule(&d, &later).is_ok());
    s.set_via_agent(false);
    assert!(s.mail_schedule(&d, &night).is_ok());
    // Con el horario apagado, el agente también puede.
    s.set_agent_policy(&AgentPolicyInput {
        profile: "autonomo".into(),
        ask: BTreeMap::new(),
        hours: Some(nucleo_app::agent_policy::OutHours {
            enabled: false,
            ..Default::default()
        }),
    })
    .unwrap();
    s.set_via_agent(true);
    assert!(s.mail_schedule(&d, &night).is_ok());
    // Un horario al revés no se guarda.
    s.set_via_agent(false);
    assert!(
        msg(s.set_agent_policy(&AgentPolicyInput {
            profile: "autonomo".into(),
            ask: BTreeMap::new(),
            hours: Some(nucleo_app::agent_policy::OutHours {
                from: "19:00".into(),
                to: "08:00".into(),
                ..Default::default()
            }),
        }))
        .contains("HH:MM")
    );
}

#[test]
fn whatsapp_y_cobranza_del_agente_tambien_pasan_por_la_compuerta() {
    let (_d, _a, mut s) = session();
    let (sur, _norte) = debtors(&mut s);
    s.wsp_save(&nucleo_app::wsp_ops::WspSetup {
        agent_send: true,
        ..Default::default()
    })
    .unwrap();
    let w = WspDraft {
        chat: "Clínica Sur".into(),
        texto: "Hola, su pedido va en camino.".into(),
        ..Default::default()
    };
    assert!(s.wsp_plan(&w).is_ok(), "la persona no necesita permiso");
    s.set_via_agent(true);
    assert!(msg(s.wsp_plan(&w)).contains("aprobación de la persona"));
    let (ask, hash) = s.out_describe_wsp(&w).unwrap();
    assert!(ask.text.contains("Clínica Sur") && ask.text.contains("va en camino"));
    s.approval_grant("whatsapp", &ask.subject, &hash).unwrap();
    assert!(s.wsp_plan(&w).is_ok());
    assert!(
        msg(s.wsp_plan(&w)).contains("aprobación"),
        "el permiso se gastó al usarlo"
    );

    // Cobranza: una aprobación por la tanda (a quiénes y por cuánto), no una por correo.
    assert!(msg(s.collect_plan(None)).contains("aprobación de la persona"));
    let (ask, hash) = s.out_describe_collect(None).unwrap();
    assert!(ask.text.contains("Clínica Sur") && ask.text.contains("Frigorífico Norte"));
    assert!(ask.subject.contains("2 recordatorio(s)") && ask.subject.contains("$400.000"));
    s.approval_grant("cobranza", &ask.subject, &hash).unwrap();
    assert_eq!(s.collect_plan(None).unwrap().len(), 2);
    // Otra lista de clientes es otra huella.
    assert!(msg(s.collect_plan(Some(&[sur]))).contains("aprobación"));
}

#[test]
fn la_pausa_general_detiene_a_los_agentes_y_queda_anotada() {
    let (_d, _a, mut s) = session();
    let tools = nucleo_app::agentic::ToolRegistry::from_json(include_str!(
        "../../../apps/desktop/src/agent/tools.json"
    ))
    .unwrap();
    s.set_agent_access(true, "completo").unwrap();
    let id = s
        .agent_call(&tools, "claude", "buscar_clientes", &json!({}))
        .unwrap();
    s.agent_call_end(id, true, "").unwrap();
    std::thread::sleep(std::time::Duration::from_millis(10));
    s.agent_pause(true).unwrap();
    let why = msg(s.agent_call(&tools, "claude", "buscar_clientes", &json!({})));
    assert!(why.contains("en pausa"), "{why}");
    let calls = s.agent_calls(5).unwrap();
    assert_eq!(calls[0].outcome, "denegada");
    assert!(calls[0].detail.as_deref().unwrap_or("").contains("pausa"));
    assert!(!s.is_via_agent());
}

/* ───────────────────────── Cobranza como misión (flujo C) ───────────────────────── */

#[test]
fn cobranza_de_punta_a_punta_con_aprobacion_y_sin_repetir() {
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    let fake = Fake::default();
    let m = s
        .mission_create("cobranza", &json!({}), "persona", false)
        .unwrap();
    assert_eq!(
        (m.agent.as_str(), m.status.as_str(), m.steps.len()),
        ("cobranza", "en_curso", 5)
    );
    assert!(!m.shadow);

    // Avanza sola hasta lo que necesita a la persona.
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "espera_aprobacion");
    assert!(fake.to().is_empty(), "nada sale antes del «sí»");
    let pending = s.approval_requests(true, 10).unwrap();
    assert_eq!(pending.len(), 1);
    let req = &pending[0];
    assert_eq!(
        (req.kind.as_str(), req.origin.as_str()),
        ("cobranza", "mision")
    );
    assert_eq!(req.agent.as_deref(), Some("cobranza"));
    assert!(req.title.contains("2 recordatorio(s)") && req.title.contains("$400.000"));
    assert!(req.detail.contains("Clínica Sur") && req.detail.contains("Frigorífico Norte"));
    assert!(!req.detail.contains("Sin Correo") && !req.detail.contains("Al Día"));
    assert_eq!(
        s.mission_advance(m.id).unwrap(),
        MissionNext::Waiting(req.id)
    );

    // El agente no puede aprobarse a sí mismo.
    s.set_via_agent(true);
    assert!(msg(s.approval_decide(req.id, true, "")).contains("lo hace la persona"));
    s.set_via_agent(false);

    let done = s.approval_decide(req.id, true, "").unwrap();
    assert_eq!(done.status, "aprobada");
    assert!(msg(s.approval_decide(req.id, true, "")).contains("ya está aprobada"));
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "terminada", "{:?}", m.status_note);
    assert_eq!(fake.to(), ["admin@norte.cl", "pagos@clinicasur.cl"]);
    assert!(
        m.summary
            .as_deref()
            .unwrap()
            .contains("Envió 2 recordatorio(s)")
    );
    assert!(m.steps.iter().all(|st| st.status == "hecho"));
    let verify = m.steps.last().unwrap().result.clone().unwrap();
    assert_eq!(verify["cuadra"], json!(true));
    // Quedó en el registro de correos y en la auditoría como hecho por la misión.
    let log = s.mail_log(None, Some(10)).unwrap();
    assert_eq!(log.len(), 2);
    assert!(
        log.iter()
            .all(|r| r.kind == "cobro" && r.user_name.ends_with("(misión)"))
    );
    assert_eq!(s.collect_round().unwrap().last.last_sent, 2);

    // Una segunda misión el mismo día no vuelve a escribirles.
    let again = s
        .mission_create("cobranza", &json!({}), "persona", false)
        .unwrap();
    let again = missions::run(&mut s, again.id, &fake).unwrap();
    assert_eq!(again.status, "terminada");
    assert!(
        again
            .summary
            .as_deref()
            .unwrap()
            .contains("No hay clientes")
    );
    assert_eq!(fake.sent.borrow().len(), 2);
    assert!(s.verify_audit().unwrap().ok);
}

#[test]
fn si_la_persona_rechaza_no_sale_nada() {
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    let fake = Fake::default();
    let m = s
        .mission_create("cobranza", &json!({}), "claude", false)
        .unwrap();
    missions::run(&mut s, m.id, &fake).unwrap();
    let req = s.approval_requests(true, 10).unwrap().remove(0);
    s.approval_decide(req.id, false, "esta semana no").unwrap();
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "cancelada");
    assert!(m.summary.as_deref().unwrap().contains("esta semana no"));
    assert!(fake.to().is_empty());
    assert_eq!(s.mission_advance(m.id).unwrap(), MissionNext::Done);
    assert!(s.approval_requests(true, 10).unwrap().is_empty());
}

#[test]
fn en_modo_sombra_anota_lo_que_haria_y_no_hace_nada() {
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    let fake = Fake::default();
    // Un especialista en «propone» trabaja siempre en sombra, aunque no se pida.
    profile(&mut s, "cobranza", "propone");
    let m = s
        .mission_create("cobranza", &json!({}), "evento", false)
        .unwrap();
    assert!(m.shadow);
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "terminada");
    assert!(fake.to().is_empty());
    assert!(
        s.approval_requests(false, 10).unwrap().is_empty(),
        "en sombra no se le pide nada a la persona"
    );
    assert!(s.mail_log(None, Some(10)).unwrap().is_empty());
    let sum = m.summary.unwrap();
    assert!(
        sum.contains("Modo sombra") && sum.contains("2 cliente(s)"),
        "{sum}"
    );
    assert!(sum.contains("habría"), "{sum}");
    // La ronda real sigue intacta: mañana se puede cobrar de verdad.
    assert_eq!(s.collect_round().unwrap().ready, 2);
}

#[test]
fn un_especialista_que_trabaja_solo_no_pregunta_si_la_politica_no_lo_pide() {
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    let fake = Fake::default();
    profile(&mut s, "cobranza", "solo");
    // Con la política prudente igual pregunta: la autonomía no pasa por encima del negocio.
    let m = s
        .mission_create("cobranza", &json!({}), "evento", false)
        .unwrap();
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "espera_aprobacion");
    s.mission_cancel(m.id, "prueba").unwrap();

    policy(&mut s, "equilibrado"); // la cobranza no se pregunta
    let m = s
        .mission_create("cobranza", &json!({}), "evento", false)
        .unwrap();
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "terminada", "{:?}", m.summary);
    assert_eq!(fake.to().len(), 2);
    let approval = m.steps.iter().find(|st| st.effect == "aprobacion").unwrap();
    assert_eq!(
        approval.result.as_ref().unwrap()["aprobacion"],
        json!("politica")
    );
    assert!(s.approval_requests(true, 10).unwrap().is_empty());
}

#[test]
fn si_cambia_lo_aprobado_la_mision_vuelve_a_pedir_permiso() {
    let (_d, _a, mut s) = session();
    let (sur, _norte) = debtors(&mut s);
    let fake = Fake::default();
    let m = s
        .mission_create("cobranza", &json!({}), "persona", false)
        .unwrap();
    missions::run(&mut s, m.id, &fake).unwrap();
    let first = s.approval_requests(true, 10).unwrap().remove(0);
    s.approval_decide(first.id, true, "").unwrap();
    // Entre el «sí» y el envío, la deuda de un cliente cambió.
    credit_sale(&mut s, &sur, 55_000, -2);
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "espera_aprobacion");
    assert!(
        fake.to().is_empty(),
        "no se envía con una aprobación de otros montos"
    );
    let second = s.approval_requests(true, 10).unwrap().remove(0);
    assert_ne!(second.id, first.id);
    assert!(second.title.contains("$455.000"), "{}", second.title);
    s.approval_decide(second.id, true, "").unwrap();
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "terminada");
    assert_eq!(fake.to().len(), 2);
}

#[test]
fn una_mision_por_plantilla_y_la_pausa_general_la_detiene() {
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    let fake = Fake::default();
    let m = s
        .mission_create("cobranza", &json!({}), "persona", false)
        .unwrap();
    assert!(
        msg(s.mission_create("cobranza", &json!({}), "evento", false))
            .contains("ya hay una misión igual")
    );
    assert!(
        msg(s.mission_create("inventada", &json!({}), "persona", false))
            .contains("no existe la misión")
    );

    s.agent_pause(true).unwrap();
    assert!(
        matches!(s.mission_advance(m.id).unwrap(), MissionNext::Blocked(w) if w.contains("pausa"))
    );
    assert_eq!(
        missions::run(&mut s, m.id, &fake).unwrap().steps[0].status,
        "pendiente"
    );
    s.agent_pause(false).unwrap();

    // Pausar una misión sola; reanudarla es de la persona.
    s.mission_pause(m.id, true).unwrap();
    assert!(matches!(
        s.mission_advance(m.id).unwrap(),
        MissionNext::Blocked(_)
    ));
    s.set_via_agent(true);
    assert!(msg(s.mission_pause(m.id, false)).contains("lo hace la persona"));
    s.set_via_agent(false);
    s.mission_pause(m.id, false).unwrap();
    assert_eq!(
        missions::run(&mut s, m.id, &fake).unwrap().status,
        "espera_aprobacion"
    );
    let c = s.mission_cancel(m.id, "ya no").unwrap();
    assert_eq!(c.status, "cancelada");
    assert!(
        s.approval_requests(true, 10).unwrap().is_empty(),
        "la solicitud se anula con la misión"
    );
    assert!(msg(s.mission_cancel(m.id, "")).contains("ya está cancelada"));
}

/* ───────────────────────── Recuperación e idempotencia (Fase 2) ───────────────────────── */

/// Deja una misión de cobranza aprobada y lista para enviar.
fn approved_mission(s: &mut CompanySession, fake: &Fake) -> i64 {
    let m = s
        .mission_create("cobranza", &json!({}), "persona", false)
        .unwrap();
    missions::run(s, m.id, fake).unwrap();
    let req = s.approval_requests(true, 10).unwrap().remove(0);
    s.approval_decide(req.id, true, "").unwrap();
    m.id
}

#[test]
fn si_nucleo_se_cierra_a_mitad_de_un_envio_queda_desconocido_y_no_se_repite() {
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    let fake = Fake::default();
    let id = approved_mission(&mut s, &fake);

    // Sale el primer correo y NÚCLEO se cae antes de anotar cómo le fue.
    let MissionNext::External(step) = s.mission_advance(id).unwrap() else {
        panic!("tocaba enviar")
    };
    let work = s.mission_external_plan(step).unwrap().unwrap();
    assert_eq!(work.len(), 2);
    assert!(s.mission_effect_begin(step, &work[0]).unwrap());
    fake.send(&work[0].mail).unwrap();

    // Al abrir de nuevo: el envío queda «desconocido» y la misión en pausa.
    let rec = s.missions_recover(true).unwrap();
    assert_eq!((rec.unknown_effects, rec.paused_missions), (1, 1));
    let m = s.mission_get(id).unwrap();
    assert_eq!(m.status, "pausada");
    assert!(matches!(
        s.mission_advance(id).unwrap(),
        MissionNext::Blocked(_)
    ));
    assert!(missions::run(&mut s, id, &fake).unwrap().status == "pausada");
    assert_eq!(fake.sent.borrow().len(), 1, "no reintenta por su cuenta");
    assert!(msg(s.mission_pause(id, false)).contains("no se sabe si salió"));
    let unknown = s.effects_unknown().unwrap();
    assert_eq!(unknown.len(), 1);
    assert!(unknown[0].subject.contains("Cobranza a"));

    // El agente no decide si salió; la persona dice que sí: no se repite y sigue con el resto.
    s.set_via_agent(true);
    assert!(msg(s.effect_resolve(unknown[0].id, true)).contains("lo hace la persona"));
    s.set_via_agent(false);
    s.effect_resolve(unknown[0].id, true).unwrap();
    let m = missions::run(&mut s, id, &fake).unwrap();
    assert_eq!(m.status, "terminada", "{:?}", m.summary);
    assert_eq!(
        fake.sent.borrow().len(),
        2,
        "el que ya salió no sale otra vez"
    );
    assert_eq!(fake.to(), ["admin@norte.cl", "pagos@clinicasur.cl"]);
    assert!(m.summary.unwrap().contains("Envió 2"));
}

#[test]
fn si_la_persona_dice_que_no_salio_se_reintenta() {
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    let fake = Fake::default();
    let id = approved_mission(&mut s, &fake);
    let MissionNext::External(step) = s.mission_advance(id).unwrap() else {
        panic!()
    };
    let work = s.mission_external_plan(step).unwrap().unwrap();
    assert!(s.mission_effect_begin(step, &work[0]).unwrap());
    // Se cae antes de salir a la red.
    s.missions_recover(true).unwrap();
    let e = s.effects_unknown().unwrap().remove(0);
    s.effect_resolve(e.id, false).unwrap();
    let m = missions::run(&mut s, id, &fake).unwrap();
    assert_eq!(m.status, "terminada");
    assert_eq!(fake.to().len(), 2);
}

#[test]
fn con_la_misma_llave_nada_sale_dos_veces_y_lo_interno_se_retoma() {
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    let fake = Fake::default();
    let id = approved_mission(&mut s, &fake);
    let MissionNext::External(step) = s.mission_advance(id).unwrap() else {
        panic!()
    };
    let work = s.mission_external_plan(step).unwrap().unwrap();
    // El primero sale completo; NÚCLEO se cierra antes del segundo (sin nada en el aire).
    assert!(s.mission_effect_begin(step, &work[0]).unwrap());
    let r = fake.send(&work[0].mail);
    s.mission_effect_done(step, &work[0], &r).unwrap();
    assert!(
        !s.mission_effect_begin(step, &work[0]).unwrap(),
        "con la misma llave no sale otra vez"
    );

    let rec = s.missions_recover(true).unwrap();
    assert_eq!((rec.unknown_effects, rec.resumed_steps), (0, 1));
    let m = missions::run(&mut s, id, &fake).unwrap();
    assert_eq!(m.status, "terminada");
    assert_eq!(fake.sent.borrow().len(), 2, "solo salió el que faltaba");
    // Recuperar otra vez no cambia nada.
    assert_eq!(
        s.missions_recover(true).unwrap(),
        missions::Recovery::default()
    );
}

#[test]
fn un_correo_que_falla_queda_anotado_y_no_detiene_a_los_demas() {
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    let fake = Fake {
        fail: vec!["admin@norte.cl".into()],
        ..Default::default()
    };
    let id = approved_mission(&mut s, &fake);
    let m = missions::run(&mut s, id, &fake).unwrap();
    assert_eq!(m.status, "terminada");
    assert_eq!(fake.to(), ["pagos@clinicasur.cl"]);
    let sum = m.summary.unwrap();
    assert!(
        sum.contains("Envió 1") && sum.contains("1 no salieron"),
        "{sum}"
    );
    let effects = s.mission_effects(id).unwrap();
    assert_eq!(effects.iter().filter(|e| e.status == "fallido").count(), 1);
    let log = s.mail_log(None, Some(10)).unwrap();
    assert_eq!(log.iter().filter(|r| r.status == "fallido").count(), 1);
}

#[test]
fn si_no_sale_ninguno_la_mision_falla_y_lo_dice() {
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    let fake = Fake {
        fail: vec!["admin@norte.cl".into(), "pagos@clinicasur.cl".into()],
        ..Default::default()
    };
    let id = approved_mission(&mut s, &fake);
    let m = missions::run(&mut s, id, &fake).unwrap();
    assert_eq!(m.status, "fallida");
    assert!(m.summary.unwrap().contains("No salió ninguno"));
}

/* ───────────────────────── Seguimiento comercial (flujo A) ───────────────────────── */

fn quote(
    s: &mut CompanySession,
    customer: &str,
    amount: i64,
    days_ago: i64,
    valid: Option<i64>,
) -> String {
    let q = s
        .save_quote(
            &QuoteInput {
                customer_uid: Some(customer.into()),
                prospect_name: None,
                issue_date: day(-days_ago),
                valid_until: valid.map(day),
                lines: vec![line("Data logger RC-51H", amount)],
                notes: None,
            },
            None,
        )
        .unwrap();
    s.set_quote_status(&q.summary.uid, "enviada").unwrap();
    q.summary.uid
}

#[test]
fn seguimiento_de_cotizaciones_sin_respuesta_de_punta_a_punta() {
    let (_d, _a, mut s) = session();
    mailbox(&mut s);
    let beta = customer(&mut s, "Instituto Beta", Some("compras@beta.cl"));
    let lyg = customer(&mut s, "Servicios TyR", Some("compras@tyr.cl"));
    let sin = customer(&mut s, "Sin Correo", None);
    let vieja = quote(&mut s, &beta, 1_200_000, 6, Some(20));
    quote(&mut s, &lyg, 250_000, 1, Some(20)); // muy reciente
    quote(&mut s, &sin, 90_000, 9, None); // sin correo
    quote(&mut s, &lyg, 70_000, 40, Some(-5)); // vencida
    let aceptada = quote(&mut s, &lyg, 300_000, 8, None);
    s.set_quote_status(&aceptada, "aceptada").unwrap();

    let fake = Fake::default();
    let m = s
        .mission_create("seguimiento", &json!({ "dias": 3 }), "persona", false)
        .unwrap();
    assert_eq!(m.agent, "comercial");
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "espera_aprobacion");
    let req = s.approval_requests(true, 10).unwrap().remove(0);
    assert_eq!(req.kind, "correo");
    assert!(
        req.title.contains("1 correo(s) de seguimiento"),
        "{}",
        req.title
    );
    assert!(req.detail.contains("Instituto Beta") && req.detail.contains("$1.200.000"));
    assert!(
        req.detail.contains("¿Pudiste revisar la cotización"),
        "la persona ve el texto que va a salir"
    );
    assert!(!req.detail.contains("Servicios TyR") && !req.detail.contains("Sin Correo"));
    s.approval_decide(req.id, true, "").unwrap();
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "terminada", "{:?}", m.summary);
    assert_eq!(fake.to(), ["compras@beta.cl"]);
    let sent = &fake.sent.borrow()[0];
    assert!(sent.draft.subject.contains("COT-") && sent.draft.body.contains("Instituto Beta"));
    assert!(sent.draft.body.contains("Está vigente hasta el"));
    assert!(
        m.summary
            .unwrap()
            .contains("Envió 1 correo(s) de seguimiento")
    );

    // El contacto quedó anotado: una segunda misión no vuelve a escribirle antes de los días de espera.
    let again = s
        .mission_create("seguimiento", &json!({ "dias": 3 }), "persona", false)
        .unwrap();
    let again = missions::run(&mut s, again.id, &fake).unwrap();
    assert_eq!(again.status, "terminada");
    assert!(again.summary.unwrap().contains("No hay cotizaciones"));
    assert_eq!(fake.sent.borrow().len(), 1);

    // Si el cliente responde entre la búsqueda y el envío, no se le escribe.
    let otra = quote(&mut s, &lyg, 410_000, 5, None);
    let m = s
        .mission_create("seguimiento", &json!({}), "persona", false)
        .unwrap();
    missions::run(&mut s, m.id, &fake).unwrap();
    let req = s.approval_requests(true, 10).unwrap().remove(0);
    s.set_quote_status(&otra, "aceptada").unwrap();
    s.approval_decide(req.id, true, "").unwrap();
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "terminada");
    assert!(
        m.summary
            .unwrap()
            .contains("Ya no queda ninguna cotización")
    );
    assert_eq!(fake.sent.borrow().len(), 1);
    let _ = vieja;
}

#[test]
fn la_plantilla_de_seguimiento_la_cambia_la_persona() {
    let (_d, _a, mut s) = session();
    mailbox(&mut s);
    let beta = customer(&mut s, "Instituto Beta", Some("compras@beta.cl"));
    let q = quote(&mut s, &beta, 500_000, 4, None);
    let mut t = s.followup_template().unwrap();
    assert!(t.subject.contains("{numero}"));
    t.body = "Estimado {cliente}: ¿alguna novedad con la {numero} por {total}?\n{firma}".into();
    s.set_via_agent(true);
    assert!(msg(s.followup_template_save(&t)).contains("lo hace la persona"));
    s.set_via_agent(false);
    s.followup_template_save(&t).unwrap();
    let d = s.mail_draft_followup(&q).unwrap();
    assert!(
        d.body
            .starts_with("Estimado Instituto Beta: ¿alguna novedad con la COT-")
    );
    assert!(d.body.contains("$500.000"));
    assert_eq!(
        d.reference.as_deref().map(|r| r.starts_with("COT-")),
        Some(true)
    );
}

/* ───────────────────────── Reposición (flujo B) ───────────────────────── */

fn product(s: &mut CompanySession, name: &str, price: i64, cost: i64, stock: i64) -> String {
    s.add_product(&NewProduct {
        sku: None,
        name: name.into(),
        unit: None,
        kind: "producto".into(),
        price_minor: price,
        cost_minor: Some(cost),
        taxable: Some(true),
        initial_stock_milli: Some(stock * 1000),
        category_uid: None,
        extra_category_uids: None,
        cost_sheet: None,
        stock_policy: None,
    })
    .unwrap()
    .uid
}

fn sell(s: &mut CompanySession, product: &str, units: i64, price: i64, days_ago: i64) {
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: None,
                issue_date: day(-days_ago),
                lines: vec![LineInput {
                    product_uid: Some(product.into()),
                    description: "x".into(),
                    qty_milli: units * 1000,
                    unit_price_minor: price,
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
            method: "Efectivo".into(),
            due_date: None,
            account_uid: None,
        },
    )
    .unwrap();
}

fn bought_from(s: &mut CompanySession, supplier: &str, product: &str, units: i64, cost: i64) {
    s.register_purchase(&PurchaseInput {
        supplier_uid: supplier.into(),
        doc_kind: Some("Factura".into()),
        doc_number: Some(format!("F-{units}-{cost}")),
        issue_date: day(-30),
        due_date: None,
        order_uid: None,
        receive_stock: true,
        lines: vec![BuyLineInput {
            product_uid: Some(product.into()),
            description: "x".into(),
            qty_milli: units * 1000,
            unit_cost_minor: cost,
            taxable: true,
        }],
        notes: None,
        paid_method: None,
        paid_account_uid: None,
    })
    .unwrap();
}

#[test]
fn reposicion_deja_ordenes_en_borrador_solo_con_aprobacion() {
    let (_d, _a, mut s) = session();
    let elitech = s
        .add_supplier(&NewSupplier {
            name: "Elitech".into(),
            ..Default::default()
        })
        .unwrap()
        .uid;
    // RC-5+: se venden 60 en 90 días y quedan 10 → cubre 15 días. Sugerido: 60·60/90 − 10 = 30.
    let rc5 = product(&mut s, "RC-5+ con sonda", 23_445, 9_000, 0);
    bought_from(&mut s, &elitech, &rc5, 70, 9_500);
    sell(&mut s, &rc5, 60, 23_445, 10);
    // GSP-6: stock de sobra. Tlog: se agota pero nunca se compró en NÚCLEO (sin proveedor conocido).
    let gsp = product(&mut s, "GSP-6 PRO", 41_933, 20_000, 500);
    sell(&mut s, &gsp, 10, 41_933, 10);
    let tlog = product(&mut s, "Tlog 10E", 27_647, 12_000, 12);
    sell(&mut s, &tlog, 10, 27_647, 5);

    let fake = Fake::default();
    let m = s
        .mission_create("reposicion", &json!({}), "persona", false)
        .unwrap();
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "espera_aprobacion", "{:?}", m.summary);
    let found = m.steps[0].result.clone().unwrap();
    assert_eq!(found["productos"].as_array().unwrap().len(), 2);
    let req = s.approval_requests(true, 10).unwrap().remove(0);
    assert_eq!(req.kind, "compra");
    assert!(
        req.title.contains("1 orden(es) de compra en borrador"),
        "{}",
        req.title
    );
    assert!(
        req.detail.contains("Elitech:") && req.detail.contains("30 × RC-5+ con sonda"),
        "{}",
        req.detail
    );
    assert!(req.detail.contains("EN BORRADOR"));
    assert!(req.detail.contains("Sin proveedor conocido") && req.detail.contains("Tlog 10E"));
    assert!(!req.detail.contains("GSP-6 PRO"));
    assert!(
        s.list_purchase_orders("").unwrap().is_empty(),
        "nada se crea antes del «sí»"
    );

    s.approval_decide(req.id, true, "").unwrap();
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "terminada", "{:?}", m.summary);
    let orders = s.list_purchase_orders("").unwrap();
    assert_eq!(orders.len(), 1);
    assert_eq!(orders[0].status, "borrador");
    assert_eq!(orders[0].supplier_name, "Elitech");
    // 30 unidades a $9.500 (el último costo de compra), más IVA si el negocio lo tiene.
    let sum = m.summary.unwrap();
    assert!(
        sum.contains("Dejó 1 orden(es) de compra en borrador") && sum.contains("Elitech"),
        "{sum}"
    );
    assert!(
        sum.contains("1 producto(s) sin proveedor conocido"),
        "{sum}"
    );
    assert_eq!(
        m.steps.last().unwrap().result.as_ref().unwrap()["cuadra"],
        json!(true)
    );
    assert!(fake.to().is_empty(), "la reposición no envía nada a nadie");
}

#[test]
fn reposicion_respeta_la_sombra_y_hace_una_orden_por_proveedor() {
    let (_d, _a, mut s) = session();
    let a = s
        .add_supplier(&NewSupplier {
            name: "Proveedor A".into(),
            ..Default::default()
        })
        .unwrap()
        .uid;
    let b = s
        .add_supplier(&NewSupplier {
            name: "Proveedor B".into(),
            ..Default::default()
        })
        .unwrap()
        .uid;
    let p1 = product(&mut s, "Producto 1", 10_000, 4_000, 0);
    let p2 = product(&mut s, "Producto 2", 10_000, 4_000, 0);
    bought_from(&mut s, &a, &p1, 40, 4_000);
    bought_from(&mut s, &b, &p2, 40, 4_100);
    sell(&mut s, &p1, 35, 10_000, 3);
    sell(&mut s, &p2, 35, 10_000, 3);
    let fake = Fake::default();

    // En sombra: lo anota y no crea nada.
    let m = s
        .mission_create("reposicion", &json!({}), "evento", true)
        .unwrap();
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "terminada");
    assert!(m.summary.unwrap().contains("habría"));
    assert!(s.list_purchase_orders("").unwrap().is_empty());

    // De verdad: una orden por proveedor.
    let m = s
        .mission_create("reposicion", &json!({}), "persona", false)
        .unwrap();
    missions::run(&mut s, m.id, &fake).unwrap();
    let req = s.approval_requests(true, 10).unwrap().remove(0);
    assert!(req.title.contains("2 orden(es)"));
    s.approval_decide(req.id, true, "").unwrap();
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "terminada");
    assert_eq!(s.list_purchase_orders("").unwrap().len(), 2);
}

#[test]
fn sin_nada_que_reponer_o_cobrar_la_mision_termina_sin_molestar() {
    let (_d, _a, mut s) = session();
    mailbox(&mut s);
    let fake = Fake::default();
    for t in ["cobranza", "seguimiento", "reposicion"] {
        let m = s.mission_create(t, &json!({}), "evento", false).unwrap();
        let m = missions::run(&mut s, m.id, &fake).unwrap();
        assert_eq!(m.status, "terminada", "{t}: {:?}", m.summary);
    }
    assert!(s.approval_requests(false, 10).unwrap().is_empty());
    assert!(fake.to().is_empty());
}

/* ───────────────────────── Director: eventos y objetivos (Fase 6) ───────────────────────── */

#[test]
fn el_director_anota_cada_cosa_una_vez_y_pone_a_trabajar_al_especialista_encendido() {
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    let beta = customer(&mut s, "Instituto Beta", Some("compras@beta.cl"));
    quote(&mut s, &beta, 1_200_000, 6, Some(20));

    // La revisión anota lo que encontró; repetirla el mismo día no duplica nada.
    let found = s.events_scan().unwrap();
    let mut kinds: Vec<&str> = found.iter().map(|e| e.kind.as_str()).collect();
    kinds.sort();
    assert_eq!(kinds, ["cobranza.vencida", "cotizacion.sin_respuesta"]);
    assert!(s.events_scan().unwrap().is_empty());
    let open = s.agent_events(true, 10).unwrap();
    assert_eq!(open.len(), 2);
    assert!(open.iter().all(|e| !e.agent_enabled && e.status == "nuevo"));

    // Sin especialistas encendidos el Director no empieza nada: los eventos quedan a la vista.
    let tick = s.director_tick().unwrap();
    assert!(tick.missions.is_empty() && !tick.paused);
    assert!(s.missions(true, 10).unwrap().is_empty());

    // Con Cobranza encendido, su evento se convierte en misión y llega hasta pedir permiso.
    profile(&mut s, "cobranza", "aprobacion");
    let tick = s.director_tick().unwrap();
    assert_eq!(tick.missions.len(), 1, "{:?}", tick.skipped);
    let m = &tick.missions[0];
    assert_eq!(
        (m.template.as_str(), m.origin.as_str(), m.status.as_str()),
        ("cobranza", "evento", "espera_aprobacion")
    );
    assert!(m.event_id.is_some());
    assert_eq!(s.approval_requests(true, 10).unwrap().len(), 1);
    let ev = s.agent_events(false, 10).unwrap();
    let taken = ev.iter().find(|e| e.kind == "cobranza.vencida").unwrap();
    assert_eq!(
        (taken.status.as_str(), taken.mission_id),
        ("tomado", Some(m.id))
    );
    // Otra vuelta no crea una segunda misión ni otra solicitud.
    let tick = s.director_tick().unwrap();
    assert!(tick.missions.is_empty() && tick.events.is_empty());
    assert_eq!(s.approval_requests(true, 10).unwrap().len(), 1);

    // La persona puede tomar a mano el evento de un especialista apagado, o descartarlo.
    let other = ev
        .iter()
        .find(|e| e.kind == "cotizacion.sin_respuesta")
        .unwrap();
    assert!(msg(s.event_dismiss(9999)).contains("no se encontró"));
    s.event_dismiss(other.id).unwrap();
    assert!(msg(s.event_take(other.id, "persona")).contains("ya fue atendido"));
    assert!(s.agent_events(true, 10).unwrap().is_empty());

    // En pausa el Director no hace nada; mientras trabaja el agente, tampoco.
    s.agent_pause(true).unwrap();
    assert!(s.director_tick().unwrap().paused);
    s.agent_pause(false).unwrap();
    s.set_via_agent(true);
    let idle = s.director_tick().unwrap();
    assert!(idle.missions.is_empty() && idle.events.is_empty() && !idle.paused);
    s.set_via_agent(false);
    assert!(s.verify_audit().unwrap().ok);
}

#[test]
fn lo_programado_no_repite_la_cobranza_cuando_la_lleva_el_especialista() {
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    let base = s.collect_round().unwrap().settings;
    s.collect_save_settings(&nucleo_app::collect_ops::CollectSettings {
        enabled: true,
        mode: "enviar".into(),
        weekdays: vec![1, 2, 3, 4, 5, 6, 7],
        hour: 0,
        ..base
    })
    .unwrap();
    // Sin especialista: la ronda programada arma sus correos.
    let jobs = s.auto_plan().unwrap();
    let job = jobs.iter().find(|j| j.kind == "cobranza").unwrap();
    assert_eq!(job.mails.len(), 2);
    // Con el especialista encendido, lo programado se hace a un lado.
    profile(&mut s, "cobranza", "aprobacion");
    let jobs = s.auto_plan().unwrap();
    assert!(jobs.iter().all(|j| !j.kind.starts_with("cobranza")));
    // Y si los agentes están en pausa, lo programado vuelve a hacerse cargo.
    s.agent_pause(true).unwrap();
    let jobs = s.auto_plan().unwrap();
    assert!(jobs.iter().any(|j| j.kind == "cobranza"));
}

#[test]
fn los_objetivos_se_miden_con_indicadores_que_calcula_nucleo() {
    use nucleo_app::director::GoalInput;
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    let overdue = s.metric_value("cobranza.vencido").unwrap();
    assert_eq!(overdue, 480_000);
    assert!(msg(s.metric_value("inventado")).contains("indicador desconocido"));

    let input = GoalInput {
        title: "Bajar la plata vencida".into(),
        metric: "cobranza.vencido".into(),
        target: 100_000,
        due_on: Some(day(30)),
        ..Default::default()
    };
    // Solo la persona fija objetivos.
    s.set_via_agent(true);
    assert!(msg(s.goal_save(&input)).contains("lo hace la persona"));
    s.set_via_agent(false);
    let g = s.goal_save(&input).unwrap();
    assert_eq!(
        (g.baseline, g.current, g.progress, g.direction.as_str()),
        (480_000, 480_000, 0, "bajar")
    );
    assert_eq!((g.unit.as_str(), g.status.as_str()), ("pesos", "activo"));
    assert!(
        msg(s.goal_save(&GoalInput {
            metric: "ganas".into(),
            ..input.clone()
        }))
        .contains("indicador desconocido")
    );
    assert!(
        msg(s.goal_save(&GoalInput {
            due_on: Some("mañana".into()),
            ..input.clone()
        }))
        .contains("AAAA-MM-DD")
    );

    // La misión que nace de un evento queda enlazada al objetivo que ayuda a mover.
    profile(&mut s, "cobranza", "aprobacion");
    let tick = s.director_tick().unwrap();
    assert!(tick.missions[0].goal_id.is_some());
    assert!(tick.goals_reached.is_empty());

    // Cuando el indicador alcanza la meta, el Director lo da por logrado (aquí: se sube la meta).
    let g = s
        .goal_save(&GoalInput {
            uid: g.uid.clone(),
            target: 500_000,
            ..input.clone()
        })
        .unwrap();
    assert_eq!(g.progress, 100);
    let tick = s.director_tick().unwrap();
    assert_eq!(tick.goals_reached, ["Bajar la plata vencida"]);
    assert_eq!(s.goals(false).unwrap()[0].status, "logrado");
    s.goal_archive(&g.uid).unwrap();
    assert!(s.goals(false).unwrap().is_empty());
    assert_eq!(s.goals(true).unwrap().len(), 1);
}

/* ───────────────────────── Memoria del negocio (Fase 7) ───────────────────────── */

#[test]
fn la_memoria_guarda_origen_y_vigencia_y_el_agente_solo_propone() {
    use nucleo_app::agent_memory::MemoryInput;
    let (_d, mut app, mut s) = session();
    let rule = MemoryInput {
        kind: "regla".into(),
        topic: "Correo".into(),
        text: "Los correos a clientes salen solo en horario hábil, de 8:30 a 18:00.".into(),
        ..Default::default()
    };
    let m = s.memory_add(&rule).unwrap();
    assert_eq!(
        (m.status.as_str(), m.source.as_str(), m.topic.as_str()),
        ("vigente", "persona", "correo")
    );
    assert!(!m.expired && m.valid_until.is_none());
    // Lo mismo no se anota dos veces.
    assert_eq!(s.memory_add(&rule).unwrap().uid, m.uid);

    // El agente propone; su propuesta no rige ni aparece en la búsqueda hasta que la aceptan.
    s.set_via_agent(true);
    let p = s
        .memory_add(&MemoryInput {
            kind: "aprendizaje".into(),
            topic: "envios".into(),
            text: "Los pedidos con verificación de puntos no se despachan hasta verificar.".into(),
            source_ref: Some("misión 12".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(
        (p.status.as_str(), p.source.as_str()),
        ("propuesta", "agente")
    );
    assert!(p.author.contains("Claude"), "{}", p.author);
    assert!(msg(s.memory_resolve(&p.uid, true)).contains("lo hace la persona"));
    assert!(msg(s.memory_retire(&m.uid)).contains("lo hace la persona"));
    assert!(msg(s.memory_correct(&m.uid, &rule)).contains("lo hace la persona"));
    s.set_via_agent(false);
    assert!(
        s.memory_search("verificación de puntos", 5)
            .unwrap()
            .is_empty()
    );
    let hits = s
        .memory_search("¿a qué hora salen los correos?", 5)
        .unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].uid, m.uid);
    s.memory_resolve(&p.uid, true).unwrap();
    assert_eq!(
        s.memory_search("verificacion puntos", 5).unwrap()[0].uid,
        p.uid
    );
    assert!(msg(s.memory_resolve(&p.uid, false)).contains("ya fue resuelta"));

    // Un recuerdo vencido sigue a la vista de la persona, pero no llega a los agentes.
    let old = s
        .memory_add(&MemoryInput {
            kind: "hecho".into(),
            topic: "envios".into(),
            text: "Bluexpress está con retraso por el paro portuario.".into(),
            valid_until: Some(day(-1)),
            ..Default::default()
        })
        .unwrap();
    assert!(old.expired);
    assert!(s.memory_search("paro portuario", 5).unwrap().is_empty());
    assert!(!s.memory_context("envios", 2000).unwrap().contains("paro"));
    assert!(
        s.memory_list("", "envios")
            .unwrap()
            .iter()
            .any(|x| x.uid == old.uid)
    );

    // Corregir retira lo anterior y deja lo nuevo, con su origen.
    let fixed = s
        .memory_correct(
            &m.uid,
            &MemoryInput {
                text: "Los correos a clientes salen de lunes a viernes, de 8:30 a 18:00.".into(),
                ..rule.clone()
            },
        )
        .unwrap();
    assert_eq!(fixed.source, "correccion");
    let hits = s.memory_search("correos clientes", 5).unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].uid, fixed.uid);
    assert_eq!(s.memory_list("retirada", "").unwrap().len(), 1);
    let ctx = s.memory_context("correo", 2000).unwrap();
    assert!(
        ctx.contains("[regla]") && ctx.contains("lunes a viernes") && ctx.contains("correccion")
    );

    // Lo que no se guarda.
    for (bad, why) in [
        (
            MemoryInput {
                kind: "secreto".into(),
                ..rule.clone()
            },
            "tipo de recuerdo desconocido",
        ),
        (
            MemoryInput {
                text: "corto".into(),
                ..rule.clone()
            },
            "demasiado corto",
        ),
        (
            MemoryInput {
                text: "La cuenta del banco es 1234 5678 9012 3456".into(),
                ..rule.clone()
            },
            "no guarda números de cuenta",
        ),
        (
            MemoryInput {
                valid_until: Some("pronto".into()),
                ..rule.clone()
            },
            "AAAA-MM-DD",
        ),
    ] {
        assert!(msg(s.memory_add(&bad)).contains(why), "{why}");
    }

    // La memoria de un negocio no se ve desde otro.
    let other = app
        .create_company("Otra Empresa", BusinessProfile::Empresa)
        .unwrap();
    let s2 = app.open_company(&other.company.uid).unwrap();
    assert!(s2.memory_list("", "").unwrap().is_empty());
    assert!(s2.memory_search("correos clientes", 5).unwrap().is_empty());
    assert!(s.verify_audit().unwrap().ok);
}

/* ───────────────── Evaluación: plantilla × autonomía × política (27 casos) ───────────────── */

/// Cada especialista, con cada grado de autonomía y cada perfil de permisos, termina exactamente
/// donde debe: en sombra no hace nada, con aprobación espera a la persona, y solo actúa por su
/// cuenta cuando trabaja solo **y** el negocio no pide aprobar ese tipo de salida.
#[test]
fn evaluacion_cada_especialista_respeta_su_autonomia_y_la_politica_del_negocio() {
    // (plantilla, especialista, tipo de salida que mira la política)
    let flows = [
        ("cobranza", "cobranza", "cobranza"),
        ("seguimiento", "comercial", "correo"),
        ("reposicion", "reposicion", "compra"),
    ];
    let asks = |policy: &str, kind: &str| match policy {
        "prudente" => true,
        "equilibrado" => kind != "cobranza",
        _ => false,
    };
    let mut cases = 0;
    for (template, agent, kind) in flows {
        for autonomy in ["propone", "aprobacion", "solo"] {
            for pol in ["prudente", "equilibrado", "autonomo"] {
                let (_d, _a, mut s) = session();
                // Un negocio con algo que hacer en los tres frentes.
                debtors(&mut s);
                let beta = customer(&mut s, "Instituto Beta", Some("compras@beta.cl"));
                quote(&mut s, &beta, 1_200_000, 6, Some(20));
                let elitech = s
                    .add_supplier(&NewSupplier {
                        name: "Elitech".into(),
                        ..Default::default()
                    })
                    .unwrap()
                    .uid;
                let rc5 = product(&mut s, "RC-5+ con sonda", 23_445, 9_000, 0);
                bought_from(&mut s, &elitech, &rc5, 70, 9_500);
                sell(&mut s, &rc5, 60, 23_445, 10);
                profile(&mut s, agent, autonomy);
                policy(&mut s, pol);

                let fake = Fake::default();
                let m = s
                    .mission_create(template, &json!({}), "persona", false)
                    .unwrap();
                let m = missions::run(&mut s, m.id, &fake).unwrap();
                let case = format!("{template} · {autonomy} · {pol}");
                let orders = s.list_purchase_orders("").unwrap().len();
                let pending = s.approval_requests(true, 10).unwrap().len();
                match autonomy {
                    "propone" => {
                        assert!(m.shadow, "{case}");
                        assert_eq!(m.status, "terminada", "{case}");
                        assert_eq!(
                            (fake.sent.borrow().len(), orders, pending),
                            (0, 0, 0),
                            "{case}"
                        );
                    }
                    _ if autonomy == "aprobacion" || asks(pol, kind) => {
                        assert_eq!(m.status, "espera_aprobacion", "{case}");
                        assert_eq!(
                            (fake.sent.borrow().len(), orders, pending),
                            (0, 0, 1),
                            "{case}"
                        );
                    }
                    _ => {
                        assert_eq!(m.status, "terminada", "{case}: {:?}", m.status_note);
                        assert_eq!(pending, 0, "{case}");
                        if template == "reposicion" {
                            assert_eq!((fake.sent.borrow().len(), orders), (0, 1), "{case}");
                        } else {
                            assert!(!fake.sent.borrow().is_empty(), "{case}");
                            assert_eq!(orders, 0, "{case}");
                        }
                    }
                }
                assert!(s.verify_audit().unwrap().ok, "{case}");
                cases += 1;
            }
        }
    }
    assert_eq!(cases, 27);
}

/* ───────────────────────── Pedidos (Fase 8) y arreglos del uso real ───────────────────────── */

fn oc_hint(from: &str, oc: Option<&str>, uid: u32) -> nucleo_app::orders_watch::OrderHint {
    nucleo_app::orders_watch::OrderHint {
        account: "ventas@datalogger.cl".into(),
        uid,
        date: format!("{}T10:53:00-03:00", day(-14)),
        from_email: from.into(),
        from_name: "Paula Muñoz".into(),
        subject: format!("Fwd: orden de compra N°{}", oc.unwrap_or("")),
        attachments: vec![format!("ORDEN DE COMPRA N°{}.pdf", oc.unwrap_or(""))],
        oc: oc.map(String::from),
        public_buying: false,
    }
}

/// Una venta confirmada hace `days_ago` días, con la OC en sus referencias si se indica.
fn sale_with_oc(s: &mut CompanySession, customer: &str, oc: Option<&str>, days_ago: i64) -> String {
    let terms = oc.map(|n| nucleo_app::sale_terms::SaleTerms {
        references: vec![nucleo_app::sale_terms::SaleReference {
            kind: "801".into(),
            folio: n.into(),
            date: Some(day(-days_ago)),
            note: None,
        }],
        ..Default::default()
    });
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: Some(customer.into()),
                issue_date: day(-days_ago),
                lines: vec![line("7 RC-5+ con sonda", 164_115)],
                notes: None,
                terms,
            },
            None,
        )
        .unwrap();
    s.effect_sale(
        &v.summary.uid,
        &EffectInput {
            mode: "credito".into(),
            method: String::new(),
            due_date: Some(day(30)),
            account_uid: None,
        },
    )
    .unwrap();
    v.summary.number
}

#[test]
fn una_oc_que_llega_por_correo_sin_venta_queda_a_la_vista_hasta_que_tiene_su_venta() {
    let (_d, _a, mut s) = session();
    let valle = s
        .add_customer(&NewCustomer {
            name: "Ilustre Municipalidad de Valle Verde".into(),
            email: Some("paula.munoz@municipioejemplo.cl".into()),
            ..Default::default()
        })
        .unwrap()
        .uid;
    let new = s
        .orders_from_mail(&[oc_hint(
            "paula.munoz@municipioejemplo.cl",
            Some("228"),
            3135,
        )])
        .unwrap();
    assert_eq!(new.len(), 1);
    assert_eq!(new[0].kind, "pedido.oc_correo");
    assert!(
        new[0]
            .title
            .contains("OC 228 de Ilustre Municipalidad de Valle Verde")
            && new[0].title.contains("no hay una venta"),
        "{}",
        new[0].title
    );
    assert_eq!(new[0].template, "pedidos");
    // Otro correo sobre la misma OC (la respuesta de la clienta) no la anota de nuevo.
    assert!(
        s.orders_from_mail(&[oc_hint(
            "paula.munoz@municipioejemplo.cl",
            Some("228"),
            3153
        )])
        .unwrap()
        .is_empty()
    );
    // La revisión diaria no la descarta: no vence con el día.
    s.events_scan().unwrap();
    s.events_scan().unwrap();
    let open: Vec<_> = s
        .agent_events(true, 50)
        .unwrap()
        .into_iter()
        .filter(|e| e.kind == "pedido.oc_correo")
        .collect();
    assert_eq!(open.len(), 1);
    assert_eq!(s.metric_value("pedidos.sin_venta").unwrap(), 1);
    // Un proveedor que escribe sobre «la OC» es una compra nuestra: no se anota.
    s.add_supplier(&NewSupplier {
        name: "Elitech".into(),
        email: Some("ventas@elitech.com".into()),
        ..Default::default()
    })
    .unwrap();
    assert!(
        s.orders_from_mail(&[oc_hint("ventas@elitech.com", Some("9911"), 1)])
            .unwrap()
            .is_empty()
    );
    // Una OC que ya tiene su venta tampoco.
    sale_with_oc(&mut s, &valle, Some("777"), 1);
    assert!(
        s.orders_from_mail(&[oc_hint("paula.munoz@municipioejemplo.cl", Some("777"), 2)])
            .unwrap()
            .is_empty()
    );
    // Cuando la venta de la OC 228 se crea con la OC en Referencias, el evento se cierra solo.
    sale_with_oc(&mut s, &valle, Some("228"), 0);
    assert_eq!(s.metric_value("pedidos.sin_venta").unwrap(), 0);
    assert!(
        s.agent_events(true, 50)
            .unwrap()
            .iter()
            .all(|e| e.kind != "pedido.oc_correo")
    );
    // Sin número pero con el documento adjunto: se anota por correo, sin juntar con otras.
    let doc = s
        .orders_from_mail(&[oc_hint("compras@otra.cl", None, 55)])
        .unwrap();
    assert_eq!(doc.len(), 1);
    assert!(doc[0].title.starts_with("OC de "), "{}", doc[0].title);
    // Encontrada buscando en correos viejos: no es un pedido que espere.
    let mut old = oc_hint("compras@vieja.cl", Some("4455"), 60);
    old.date = format!("{}T10:00:00-03:00", day(-80));
    assert!(s.orders_from_mail(&[old]).unwrap().is_empty());
    // La OC sin número se cierra cuando a ese cliente se le vende.
    let otra = customer(&mut s, "Otra Empresa", Some("compras@otra.cl"));
    sale_with_oc(&mut s, &otra, None, 1);
    assert_eq!(s.metric_value("pedidos.sin_venta").unwrap(), 0);
}

#[test]
fn la_mision_de_pedidos_informa_la_siguiente_accion_y_no_toca_nada() {
    let (_d, _a, mut s) = session();
    let beta = customer(&mut s, "Instituto Beta", Some("compras@beta.cl"));
    let stuck = sale_with_oc(&mut s, &beta, None, 5);
    let fresh = sale_with_oc(&mut s, &beta, None, 0);
    s.orders_from_mail(&[oc_hint(
        "paula.munoz@municipioejemplo.cl",
        Some("228"),
        3135,
    )])
    .unwrap();
    let sales_before = s
        .list_sales(&nucleo_app::sales_ops::SaleFilter::default())
        .unwrap()
        .len();

    let fake = Fake::default();
    let m = s
        .mission_create("pedidos", &json!({}), "persona", false)
        .unwrap();
    assert_eq!((m.agent.as_str(), m.steps.len()), ("pedidos", 2));
    let m = missions::run(&mut s, m.id, &fake).unwrap();
    assert_eq!(m.status, "terminada", "{:?}", m.status_note);
    let sum = m.summary.unwrap();
    assert!(
        sum.contains("1 OC sin venta") && sum.contains("1 venta(s) detenida(s)"),
        "{sum}"
    );
    assert!(
        sum.contains("OC 228") && sum.contains("crear la venta con la OC en Referencias"),
        "{sum}"
    );
    assert!(sum.contains(&stuck), "{sum}");
    assert!(
        !sum.contains(&fresh),
        "una venta de hoy no está detenida: {sum}"
    );
    // No crea ventas, no envía nada, no pide aprobación.
    assert_eq!(
        s.list_sales(&nucleo_app::sales_ops::SaleFilter::default())
            .unwrap()
            .len(),
        sales_before
    );
    assert!(fake.to().is_empty());
    assert!(s.approval_requests(false, 10).unwrap().is_empty());
    // La OC sigue a la vista: la misión la informó, pero todavía no tiene venta.
    assert!(
        s.agent_events(true, 50)
            .unwrap()
            .iter()
            .any(|e| e.kind == "pedido.oc_correo")
    );

    // En sombra informa lo mismo.
    profile(&mut s, "pedidos", "propone");
    let sh = s
        .mission_create("pedidos", &json!({}), "persona", false)
        .unwrap();
    let sh = missions::run(&mut s, sh.id, &fake).unwrap();
    assert!(sh.shadow);
    assert!(sh.summary.unwrap().contains("OC 228"));

    // Sin nada pendiente termina sin molestar.
    let (_d2, _a2, mut empty) = session();
    let e = empty
        .mission_create("pedidos", &json!({}), "persona", false)
        .unwrap();
    let e = missions::run(&mut empty, e.id, &fake).unwrap();
    assert!(e.summary.unwrap().contains("Todo al día"));
}

#[test]
fn el_director_no_repite_lo_que_ya_se_hizo_hoy_a_mano() {
    let (_d, _a, mut s) = session();
    debtors(&mut s);
    // La persona corre a mano la cobranza en sombra (como en la prueba del dueño).
    s.mission_create("cobranza", &json!({}), "persona", true)
        .unwrap();
    // Después enciende el especialista: el Director ve que hoy ya se hizo y no empieza otra.
    profile(&mut s, "cobranza", "propone");
    let tick = s.director_tick().unwrap();
    assert!(
        tick.missions.iter().all(|m| m.template != "cobranza"),
        "{:?}",
        tick.missions
    );
    assert_eq!(
        s.missions(false, 10)
            .unwrap()
            .iter()
            .filter(|m| m.template == "cobranza")
            .count(),
        1
    );
    let ev: Vec<_> = s
        .agent_events(false, 20)
        .unwrap()
        .into_iter()
        .filter(|e| e.kind == "cobranza.vencida")
        .collect();
    assert_eq!(ev.len(), 1);
    assert_eq!(ev[0].status, "tomado");

    // Pedidos: con el especialista encendido, el Director hace una sola misión por día aunque
    // haya varias OC, y las OC siguen abiertas.
    s.orders_from_mail(&[
        oc_hint("paula.munoz@municipioejemplo.cl", Some("228"), 1),
        oc_hint("compras@otra.cl", Some("4500062046"), 2),
    ])
    .unwrap();
    profile(&mut s, "pedidos", "solo");
    let tick = s.director_tick().unwrap();
    let pedidos: Vec<_> = tick
        .missions
        .iter()
        .filter(|m| m.template == "pedidos")
        .collect();
    assert_eq!(pedidos.len(), 1, "{:?}", tick.skipped);
    assert_eq!(pedidos[0].status, "terminada");
    assert!(s.director_tick().unwrap().missions.is_empty());
    assert_eq!(
        s.agent_events(true, 50)
            .unwrap()
            .iter()
            .filter(|e| e.kind == "pedido.oc_correo")
            .count(),
        2
    );
}
