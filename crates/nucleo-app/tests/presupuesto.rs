//! Capa agéntica, Fase 3: el presupuesto de IA se reserva antes de llamar y se cobra lo real al
//! responder; el costo respeta el precio por tramo; y todo se puede probar con el proveedor
//! simulado, sin red y sin gastar. Los casos de costo van en tablas: cada fila es un caso.

use nucleo_app::agents::AgentProfileInput;
use nucleo_app::assistant_ops::{
    self, AssistantRequest, AssistantSetup, ModelPrice, UsageGroup, cost_nano, price_for,
};
use nucleo_app::assistant_sim::SimAssistant;
use nucleo_app::budget::estimate_nano;
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore};
use serde_json::json;

const KEY: &str = "sk-ant-api03-llave-de-prueba-0123456789-abcdefghij-XYZ9";

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Data Logger", BusinessProfile::Empresa)
        .unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
    (data, app, s)
}

/// Rápido sin tramo; criterio con tramo sobre 200.000 tokens de entrada (el doble en entrada,
/// 1,5 veces en salida), como publican los proveedores para el contexto largo.
fn prices() -> Vec<ModelPrice> {
    vec![
        ModelPrice {
            model: "rapido-1".into(),
            input: 100,
            output: 500,
            cache_write: 125,
            cache_read: 10,
            ..Default::default()
        },
        ModelPrice {
            model: "criterio-1".into(),
            input: 2000,
            output: 10_000,
            cache_write: 2500,
            cache_read: 200,
            tier_tokens: 200_000,
            input_above: 4000,
            output_above: 15_000,
            cache_write_above: 5000,
            cache_read_above: 400,
        },
    ]
}

fn setup(budget_cents: i64) -> AssistantSetup {
    AssistantSetup {
        key: KEY.into(),
        model_fast: "rapido-1".into(),
        model_smart: "criterio-1".into(),
        api_version: "2023-06-01".into(),
        budget_cents,
        usd_clp: 950,
        prices: prices(),
        ..Default::default()
    }
}

fn request(role: &str, text: &str, max_tokens: i64) -> AssistantRequest {
    AssistantRequest {
        task: "Prueba".into(),
        run_id: "run".into(),
        role: role.into(),
        system: "Eres el administrador.".into(),
        messages: json!([{ "role": "user", "content": text }]),
        max_tokens,
        ..Default::default()
    }
}

fn usage(i: i64, o: i64, w: i64, r: i64) -> UsageGroup {
    UsageGroup {
        input_tokens: i,
        output_tokens: o,
        cache_write_tokens: w,
        cache_read_tokens: r,
        ..Default::default()
    }
}

/* ───────────────────────── Costo por llamada (tabla de casos) ───────────────────────── */

#[test]
fn el_costo_de_cada_llamada_sale_del_precio_del_modelo_y_de_su_tramo() {
    let p = prices();
    // (caso, modelo, entrada, salida, escribe caché, lee caché, nanodólares esperados)
    let cases: &[(&str, &str, i64, i64, i64, i64, i64)] = &[
        ("solo entrada", "rapido-1", 1000, 0, 0, 0, 100_000),
        ("solo salida", "rapido-1", 0, 1000, 0, 0, 500_000),
        ("entrada y salida", "rapido-1", 1000, 200, 0, 0, 200_000),
        (
            "con caché escrita",
            "rapido-1",
            1000,
            200,
            4000,
            0,
            700_000,
        ),
        (
            "con caché leída",
            "rapido-1",
            1000,
            200,
            4000,
            20_000,
            900_000,
        ),
        ("sin uso", "rapido-1", 0, 0, 0, 0, 0),
        ("un token", "rapido-1", 1, 0, 0, 0, 100),
        (
            "versión con fecha",
            "rapido-1-20261001",
            1000,
            0,
            0,
            0,
            100_000,
        ),
        ("modelo sin precio", "desconocido", 1000, 1000, 0, 0, 0),
        (
            "criterio bajo el tramo",
            "criterio-1",
            1000,
            200,
            0,
            0,
            4_000_000,
        ),
        (
            "criterio justo en el tramo (no lo supera)",
            "criterio-1",
            200_000,
            0,
            0,
            0,
            400_000_000,
        ),
        (
            "criterio un token sobre el tramo",
            "criterio-1",
            200_001,
            0,
            0,
            0,
            800_004_000,
        ),
        (
            "sobre el tramo, toda la llamada va al precio alto",
            "criterio-1",
            250_000,
            1000,
            0,
            0,
            1_015_000_000,
        ),
        (
            "el tramo cuenta la caché leída",
            "criterio-1",
            1000,
            100,
            0,
            199_500,
            85_300_000,
        ),
        (
            "el tramo cuenta la caché escrita",
            "criterio-1",
            1000,
            0,
            199_500,
            0,
            1_001_500_000,
        ),
        (
            "bajo el tramo con caché",
            "criterio-1",
            1000,
            100,
            1000,
            100_000,
            25_500_000,
        ),
        (
            "rápido no tiene tramo aunque mande mucho",
            "rapido-1",
            900_000,
            0,
            0,
            0,
            90_000_000,
        ),
    ];
    for (name, model, i, o, w, r, want) in cases {
        assert_eq!(
            cost_nano(&p, model, &usage(*i, *o, *w, *r)),
            *want,
            "caso: {name}"
        );
    }
    // El precio que calza es el de nombre más largo.
    let mut two = prices();
    two.push(ModelPrice {
        model: "rapido-1-mini".into(),
        input: 7,
        ..Default::default()
    });
    assert_eq!(price_for(&two, "rapido-1-mini-2026").unwrap().input, 7);
    assert_eq!(price_for(&two, "rapido-1").unwrap().input, 100);
    assert!(price_for(&two, "otro").is_none());
}

#[test]
fn la_reserva_se_calcula_por_lo_alto() {
    let p = prices();
    let small = json!({ "model": "rapido-1", "max_tokens": 1000, "messages": [{ "role": "user", "content": "Hola" }] });
    let est = estimate_nano(&p, "rapido-1", &small);
    // La salida completa (1000 × 500) más la entrada al precio de escribir caché.
    assert!(est > 500_000 && est < 520_000, "{est}");
    // Un modelo sin precio no reserva nada (tampoco se le puede cobrar).
    assert_eq!(estimate_nano(&p, "desconocido", &small), 0);
    // La reserva nunca queda por debajo de lo que después se cobra con el simulado.
    let big = json!({ "model": "criterio-1", "max_tokens": 2000,
        "messages": [{ "role": "user", "content": "x".repeat(40_000) }] });
    let est = estimate_nano(&p, "criterio-1", &big);
    let real = cost_nano(&p, "criterio-1", &usage(10_020, 2000, 0, 0));
    assert!(est >= real, "{est} < {real}");
    // Si lo que se manda supera el tramo, la reserva usa el precio alto.
    let huge = json!({ "model": "criterio-1", "max_tokens": 100,
        "messages": [{ "role": "user", "content": "x".repeat(700_000) }] });
    let est = estimate_nano(&p, "criterio-1", &huge);
    assert!(est > 233_000 * 5000, "{est}");
}

/* ───────────────────────── Reserva y cobro ───────────────────────── */

#[test]
fn con_dos_tareas_a_la_vez_lo_gastado_mas_lo_reservado_no_pasa_el_tope() {
    let (_d, _a, mut s) = session();
    // Tope de 2 centavos (20.000.000 nanodólares). Cada llamada de criterio reserva ~15 millones
    // (1.500 tokens de salida a 10.000): la primera cabe, la segunda no mientras la primera siga.
    s.assistant_save(&setup(2)).unwrap();
    let sim = SimAssistant::default();
    let first = s
        .assistant_plan(&request("criterio", "Analiza", 1500))
        .unwrap();
    let e = s
        .assistant_plan(&request("criterio", "Analiza otra", 1500))
        .unwrap_err()
        .to_string();
    assert!(e.contains("no cabe en el tope"), "{e}");
    assert!(e.contains("reservados"), "{e}");
    let v = s.budget_view().unwrap();
    assert_eq!(v.spent_nano, 0);
    assert!(
        v.held_nano > 15_000_000 && v.held_nano < 16_000_000,
        "{}",
        v.held_nano
    );
    // Llega la respuesta: la reserva se cambia por el costo real (mucho menor) y la otra ya cabe.
    let resp = assistant_ops::send(&sim, &first).unwrap();
    let r = s.assistant_record(&first, &resp).unwrap();
    assert!(r.cost_nano > 0 && r.cost_nano < 1_000_000, "{}", r.cost_nano);
    let v = s.budget_view().unwrap();
    assert_eq!(v.held_nano, 0);
    assert_eq!(v.spent_nano, r.cost_nano);
    assert_eq!(v.budget_nano, 20_000_000);
    assert!(v.not_measured.contains("extensión"));
    let second = s
        .assistant_plan(&request("criterio", "Analiza otra", 1500))
        .unwrap();
    // Anotar dos veces la misma respuesta no cobra la reserva dos veces.
    let resp = assistant_ops::send(&sim, &second).unwrap();
    s.assistant_record(&second, &resp).unwrap();
    assert_eq!(s.budget_view().unwrap().held_nano, 0);
}

#[test]
fn si_la_llamada_falla_la_reserva_se_suelta_y_no_cuesta() {
    let (_d, _a, mut s) = session();
    s.assistant_save(&setup(2)).unwrap();
    let sim = SimAssistant::fail_times(1);
    let call = s
        .assistant_plan(&request("criterio", "Analiza", 1500))
        .unwrap();
    assert!(assistant_ops::send(&sim, &call).is_err());
    assert!(s.budget_view().unwrap().held_nano > 0);
    s.assistant_release(&call).unwrap();
    let v = s.budget_view().unwrap();
    assert_eq!((v.held_nano, v.spent_nano), (0, 0));
    // Soltar dos veces no hace nada, y la siguiente llamada sale.
    s.assistant_release(&call).unwrap();
    let call = s
        .assistant_plan(&request("criterio", "Analiza", 1500))
        .unwrap();
    let resp = assistant_ops::send(&sim, &call).unwrap();
    let r = s.assistant_record(&call, &resp).unwrap();
    assert_eq!(s.assistant_usage("").unwrap().total.calls, 1);
    assert_eq!(s.budget_view().unwrap().spent_nano, r.cost_nano);
}

#[test]
fn sin_tope_no_hay_limite_y_una_llamada_que_no_cabe_no_sale() {
    let (_d, _a, mut s) = session();
    s.assistant_save(&setup(0)).unwrap();
    let sim = SimAssistant::default();
    // Sin tope: varias llamadas a la vez, ninguna se frena.
    let a = s.assistant_plan(&request("criterio", "Uno", 8000)).unwrap();
    let b = s.assistant_plan(&request("criterio", "Dos", 8000)).unwrap();
    for c in [&a, &b] {
        let resp = assistant_ops::send(&sim, c).unwrap();
        s.assistant_record(c, &resp).unwrap();
    }
    let spent = s.budget_view().unwrap().spent_nano;
    assert!(spent > 0);
    // Ahora con tope y un precio altísimo: la llamada no cabe ni siquiera sola.
    s.assistant_save(&AssistantSetup {
        key: String::new(),
        budget_cents: 1,
        prices: vec![ModelPrice {
            model: "rapido-1".into(),
            input: 100_000_000,
            output: 100_000_000,
            ..Default::default()
        }],
        ..setup(1)
    })
    .unwrap();
    let call = s.assistant_plan(&request("rapido", "Caro", 256));
    // Esta no cabe por la reserva (el precio es altísimo), no por lo gastado.
    assert!(call.unwrap_err().to_string().contains("no cabe en el tope"));
}

#[test]
fn cada_especialista_y_cada_mision_tienen_su_propio_tope() {
    let (_d, _a, mut s) = session();
    s.assistant_save(&setup(0)).unwrap();
    // Cobranza con 1 centavo al mes; el asistente de siempre, sin tope.
    s.set_agent_profile(&AgentProfileInput {
        agent: "cobranza".into(),
        enabled: true,
        autonomy: "aprobacion".into(),
        budget_cents: 1,
    })
    .unwrap();
    let sim = SimAssistant::default();
    let mut req = request("criterio", "Redacta el recordatorio", 900);
    req.agent = "cobranza".into();
    // 900 tokens de salida a 10.000 = 9 millones: cabe en 10 millones.
    let call = s.assistant_plan(&req).unwrap();
    assert_eq!(call.agent, "cobranza");
    // La segunda del mismo especialista ya no cabe; la del asistente sí.
    let e = s.assistant_plan(&req).unwrap_err().to_string();
    assert!(e.contains("«cobranza»") && e.contains("tope"), "{e}");
    s.assistant_plan(&request("criterio", "Otra cosa", 900))
        .unwrap();
    let resp = assistant_ops::send(&sim, &call).unwrap();
    let r = s.assistant_record(&call, &resp).unwrap();
    let v = s.budget_view().unwrap();
    let row = v.by_agent.iter().find(|a| a.agent == "cobranza").unwrap();
    assert_eq!(
        (row.spent_nano, row.calls, row.budget_nano),
        (r.cost_nano, 1, 10_000_000)
    );
    // Con los agentes en pausa, un especialista no gasta; la conversación con la persona sigue.
    s.agent_pause(true).unwrap();
    let e = s.assistant_plan(&req).unwrap_err().to_string();
    assert!(e.contains("en pausa"), "{e}");
    s.assistant_plan(&request("rapido", "Hola", 256)).unwrap();
}

/* ───────────────────────── Proveedor simulado ───────────────────────── */

#[test]
fn el_simulado_responde_siempre_lo_mismo_y_sirve_para_una_conversacion_con_herramientas() {
    let (_d, _a, mut s) = session();
    s.assistant_save(&setup(0)).unwrap();
    let mut req = request("rapido", "Por favor usa resumen_negocio y dime cómo vamos", 512);
    req.tools = json!([{ "name": "resumen_negocio", "description": "Resumen", "input_schema": { "type": "object" } }]);
    let one = SimAssistant::default();
    let two = SimAssistant::default();
    let call = s.assistant_plan(&req).unwrap();
    let ra = assistant_ops::send(&one, &call).unwrap();
    let rb = assistant_ops::send(&two, &call).unwrap();
    assert_eq!(ra, rb, "lo mismo ante lo mismo");
    assert_eq!(ra["stop_reason"], "tool_use");
    assert_eq!(ra["content"][0]["name"], "resumen_negocio");
    let r = s.assistant_record(&call, &ra).unwrap();
    assert!(r.input_tokens > 0 && r.output_tokens > 0);
    // Segunda vuelta: llega el resultado de la herramienta y el simulado cierra.
    req.messages = json!([
        { "role": "user", "content": "Por favor usa resumen_negocio y dime cómo vamos" },
        { "role": "assistant", "content": ra["content"] },
        { "role": "user", "content": [{ "type": "tool_result", "tool_use_id": "sim-1", "content": "Ventas del mes: $1.200.000" }] }
    ]);
    let call = s.assistant_plan(&req).unwrap();
    let rc = assistant_ops::send(&one, &call).unwrap();
    assert_eq!(rc["stop_reason"], "end_turn");
    s.assistant_record(&call, &rc).unwrap();
    assert_eq!(one.calls.borrow().len(), 2);
    assert_eq!(s.assistant_usage("").unwrap().total.calls, 2);
    // Sin la herramienta en la lista no la inventa: responde con texto.
    let call = s
        .assistant_plan(&request("rapido", "usa algo_que_no_existe", 256))
        .unwrap();
    let rd = assistant_ops::send(&one, &call).unwrap();
    assert_eq!(rd["stop_reason"], "end_turn");
    s.assistant_release(&call).unwrap();
    // Con guion responde lo que el caso dejó escrito, en orden.
    let scripted = SimAssistant::scripted(vec![
        json!([{ "type": "text", "text": "Primero" }]),
        json!([{ "type": "tool_use", "id": "t1", "name": "x", "input": { "a": 1 } }]),
    ]);
    let call = s.assistant_plan(&request("rapido", "Hola", 256)).unwrap();
    assert_eq!(
        assistant_ops::send(&scripted, &call).unwrap()["content"][0]["text"],
        "Primero"
    );
    assert_eq!(
        assistant_ops::send(&scripted, &call).unwrap()["stop_reason"],
        "tool_use"
    );
    s.assistant_release(&call).unwrap();
}
