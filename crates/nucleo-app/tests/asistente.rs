//! Asistente de NÚCLEO: la llave no vuelve a la interfaz ni la guarda el agente, cada llamada sale
//! con el modelo que corresponde y con puntos de caché, el gasto queda anotado al nanodólar, el
//! tope mensual corta antes de llamar y el resumen del día se guarda.

use nucleo_app::assistant_ops::{
    self, AssistantCall, AssistantHttp, AssistantRequest, AssistantSetup, ModelPrice, Persona,
    UsageGroup, cost_nano, persona_tone,
};
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore};
use serde_json::{Value, json};
use std::cell::RefCell;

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

fn setup() -> AssistantSetup {
    AssistantSetup {
        key: KEY.into(),
        model_fast: "claude-haiku-5-5".into(),
        model_smart: "claude-sonnet-5-5".into(),
        api_version: "2023-06-01".into(),
        budget_cents: 0,
        usd_clp: 950,
        prices: vec![
            ModelPrice {
                model: "claude-haiku-5-5".into(),
                input: 100,
                output: 500,
                cache_write: 125,
                cache_read: 10,
            },
            ModelPrice {
                model: "claude-sonnet-5-5".into(),
                input: 2000,
                output: 10_000,
                cache_write: 2500,
                cache_read: 100,
            },
        ],
        auto_brief: true,
    }
}

/// Anthropic de mentira: anota lo que recibe y responde con un uso fijo.
#[derive(Default)]
struct Fake {
    calls: RefCell<Vec<AssistantCall>>,
}
impl AssistantHttp for Fake {
    fn send(&self, call: &AssistantCall) -> Result<Value, String> {
        assert_eq!(call.key, KEY);
        self.calls.borrow_mut().push(call.clone());
        Ok(json!({
            "model": format!("{}-20261001", call.model),
            "stop_reason": "end_turn",
            "content": [{ "type": "text", "text": "Hoy: nada urgente." }],
            "usage": { "input_tokens": 1000, "output_tokens": 200, "cache_creation_input_tokens": 4000, "cache_read_input_tokens": 20000 }
        }))
    }
}

fn request(role: &str) -> AssistantRequest {
    AssistantRequest {
        task: "Revisar ventas".into(),
        run_id: "run-1".into(),
        role: role.into(),
        system: "Eres el administrador.".into(),
        messages: json!([{ "role": "user", "content": "¿Cuánto vendí hoy?" }]),
        tools: json!([
            { "name": "a", "description": "A", "input_schema": { "type": "object" } },
            { "name": "b", "description": "B", "input_schema": { "type": "object" } }
        ]),
        max_tokens: 1024,
    }
}

#[test]
fn la_llave_no_vuelve_y_solo_la_guarda_la_persona() {
    let (_d, _a, mut s) = session();
    assert!(!s.assistant_status().unwrap().configured);
    assert!(s.assistant_plan(&request("rapido")).is_err());

    assert!(
        s.assistant_save(&AssistantSetup {
            key: "una-llave-cualquiera".into(),
            ..setup()
        })
        .is_err()
    );
    s.set_via_agent(true);
    assert!(s.assistant_save(&setup()).is_err());
    assert!(s.assistant_disconnect().is_err());
    s.set_via_agent(false);

    let st = s.assistant_save(&setup()).unwrap();
    assert!(st.configured);
    assert_eq!(st.key_hint, "XYZ9");
    assert!(!serde_json::to_string(&st).unwrap().contains(KEY));

    // Guardar otra vez con la llave vacía conserva la guardada.
    let st = s
        .assistant_save(&AssistantSetup {
            key: String::new(),
            budget_cents: 2000,
            ..setup()
        })
        .unwrap();
    assert!(st.configured);
    assert_eq!(st.budget_cents, 2000);

    assert!(!s.assistant_disconnect().unwrap().configured);
    // Al quitar la llave se conservan modelos y precios.
    assert_eq!(s.assistant_status().unwrap().prices.len(), 2);
}

#[test]
fn cada_llamada_elige_modelo_y_marca_cache() {
    let (_d, _a, mut s) = session();
    s.assistant_save(&setup()).unwrap();

    let fast = s.assistant_plan(&request("rapido")).unwrap();
    assert_eq!(fast.model, "claude-haiku-5-5");
    assert_eq!(fast.body["model"], "claude-haiku-5-5");
    let smart = s.assistant_plan(&request("criterio")).unwrap();
    assert_eq!(smart.model, "claude-sonnet-5-5");

    // Tres puntos de caché: última herramienta, instrucciones y último mensaje.
    let b = &fast.body;
    assert!(b["tools"][0].get("cache_control").is_none());
    assert_eq!(b["tools"][1]["cache_control"]["type"], "ephemeral");
    assert_eq!(b["system"][0]["cache_control"]["type"], "ephemeral");
    assert_eq!(
        b["messages"][0]["content"][0]["cache_control"]["type"],
        "ephemeral"
    );
    assert_eq!(b["messages"][0]["content"][0]["text"], "¿Cuánto vendí hoy?");
    // La llave no viaja en el cuerpo.
    assert!(!b.to_string().contains(KEY));

    // Con resultados de herramientas, la marca va en el último bloque.
    let mut r = request("rapido");
    r.messages = json!([
        { "role": "user", "content": "hola" },
        { "role": "assistant", "content": [{ "type": "tool_use", "id": "t1", "name": "a", "input": {} }] },
        { "role": "user", "content": [{ "type": "tool_result", "tool_use_id": "t1", "content": "ok" }] }
    ]);
    let c = s.assistant_plan(&r).unwrap();
    assert!(c.body["messages"][0]["content"].is_string());
    assert_eq!(
        c.body["messages"][2]["content"][0]["cache_control"]["type"],
        "ephemeral"
    );

    // Sin herramientas ni instrucciones, el cuerpo no las lleva.
    let mut r = request("rapido");
    r.tools = Value::Null;
    r.system = String::new();
    let c = s.assistant_plan(&r).unwrap();
    assert!(c.body.get("tools").is_none() && c.body.get("system").is_none());
    r.messages = json!([]);
    assert!(s.assistant_plan(&r).is_err());
}

#[test]
fn el_gasto_queda_anotado_y_el_tope_corta() {
    let (_d, _a, mut s) = session();
    s.assistant_save(&setup()).unwrap();
    let http = Fake::default();

    let call = s.assistant_plan(&request("rapido")).unwrap();
    let resp = assistant_ops::send(&http, &call).unwrap();
    let r = s.assistant_record(&call, &resp).unwrap();
    // Haiku: 1000×100 + 200×500 + 4000×125 + 20000×10 = 900.000 nanodólares (US$0,0009).
    assert_eq!(r.cost_nano, 900_000);
    assert_eq!(r.model, "claude-haiku-5-5-20261001");
    assert_eq!(r.stop_reason, "end_turn");
    assert_eq!(r.content[0]["text"], "Hoy: nada urgente.");

    let mut q = request("criterio");
    q.task = "Analizar compras".into();
    q.run_id = "run-2".into();
    let call = s.assistant_plan(&q).unwrap();
    let resp = assistant_ops::send(&http, &call).unwrap();
    let r = s.assistant_record(&call, &resp).unwrap();
    // Sonnet: 1000×2000 + 200×10000 + 4000×2500 + 20000×100 = 16.000.000 nanodólares (US$0,016).
    assert_eq!(r.cost_nano, 16_000_000);
    assert_eq!(r.month_cost_nano, 16_900_000);

    let u = s.assistant_usage("").unwrap();
    assert_eq!(u.total.calls, 2);
    assert_eq!(u.total.cost_nano, 16_900_000);
    assert_eq!(u.by_model.len(), 2);
    assert_eq!(u.by_model[0].key, "claude-sonnet-5-5-20261001");
    assert_eq!(u.by_task[0].key, "Analizar compras");
    assert_eq!(u.runs.len(), 2);
    assert_eq!(u.by_day.len(), 1);
    assert_eq!(s.assistant_status().unwrap().month_calls, 2);

    // Tope de 1 centavo: ya se gastó más, la siguiente llamada no sale.
    s.assistant_save(&AssistantSetup {
        key: String::new(),
        budget_cents: 1,
        ..setup()
    })
    .unwrap();
    let e = s
        .assistant_plan(&request("rapido"))
        .unwrap_err()
        .to_string();
    assert!(e.contains("tope"), "{e}");
    assert_eq!(http.calls.borrow().len(), 2);

    // Un modelo sin precio cargado no inventa costo.
    let u = UsageGroup {
        input_tokens: 10,
        ..Default::default()
    };
    assert_eq!(cost_nano(&setup().prices, "otro-modelo", &u), 0);
    assert_eq!(cost_nano(&setup().prices, "claude-haiku-5-5", &u), 1000);
}

#[test]
fn errores_de_la_api_se_explican() {
    let e = assistant_ops::api_error(401, &json!({}), "m");
    assert!(e.contains("llave"));
    let e = assistant_ops::api_error(
        400,
        &json!({ "error": { "message": "Your credit balance is too low" } }),
        "m",
    );
    assert!(e.contains("saldo"));
    assert!(assistant_ops::api_error(404, &json!({}), "claude-x").contains("claude-x"));
    assert!(assistant_ops::api_error(529, &json!({}), "m").contains("sobrecarga"));
}

#[test]
fn datos_del_dia_y_resumen_guardado() {
    let (_d, _a, mut s) = session();
    s.assistant_save(&setup()).unwrap();
    let facts = s.assistant_facts().unwrap();
    assert!(facts.starts_with("FECHA DE HOY: "), "{facts}");
    assert!(facts.contains("PAGOS QUE VENCEN"), "{facts}");

    assert!(s.assistant_brief_today().unwrap().is_none());
    let http = Fake::default();
    let call = s.assistant_brief_plan().unwrap();
    assert_eq!(call.model, "claude-sonnet-5-5");
    assert_eq!(call.task, "Resumen del día");
    let sent = call.body["messages"][0]["content"][0]["text"]
        .as_str()
        .unwrap()
        .to_string();
    assert!(sent.contains("Data Logger") && sent.contains("FECHA DE HOY"));
    let resp = assistant_ops::send(&http, &call).unwrap();
    let b = s.assistant_brief_finish(&call, &resp).unwrap();
    assert_eq!(b.text, "Hoy: nada urgente.");
    assert_eq!(b.cost_nano, 16_000_000);
    assert_eq!(
        s.assistant_brief_today().unwrap().unwrap().text,
        "Hoy: nada urgente."
    );
    assert_eq!(
        s.assistant_usage("").unwrap().by_task[0].key,
        "Resumen del día"
    );
}

#[test]
fn cara_y_personalidad_las_elige_la_persona_y_cambian_el_tono() {
    let (_d, _a, mut s) = session();
    let st = s.assistant_status().unwrap();
    assert_eq!(st.persona, Persona::default());
    assert!(st.tone.contains("Te llamas Núcleo."));

    let p = Persona {
        name: "  Maca ".into(),
        skin: 4,
        beard: 3,
        sincerity: 100,
        enthusiasm: 10,
        humor: 90,
        directness: 0,
        ..Persona::default()
    };
    s.set_via_agent(true);
    assert!(s.assistant_save_persona(&p).is_err());
    s.set_via_agent(false);
    let st = s.assistant_save_persona(&p).unwrap();
    assert_eq!(st.persona.name, "Maca");
    assert_eq!(st.persona.beard, 3);
    assert!(st.tone.contains("Te llamas Maca."));
    assert!(st.tone.contains("sin rodeos"));
    assert!(st.tone.contains("sobrio"));
    assert!(st.tone.contains("chispa"));
    assert!(st.tone.contains("porqué antes"));
    // El tono nunca toca los datos, con cualquier personalidad.
    for v in [0u8, 50, 100] {
        let t = persona_tone(&Persona {
            sincerity: v,
            ..Persona::default()
        });
        assert!(t.contains("nunca los datos"), "{t}");
    }

    assert!(
        s.assistant_save_persona(&Persona {
            skin: 5,
            ..p.clone()
        })
        .is_err()
    );
    assert!(
        s.assistant_save_persona(&Persona {
            humor: 101,
            ..p.clone()
        })
        .is_err()
    );
    assert!(
        s.assistant_save_persona(&Persona {
            name: "x".into(),
            ..p.clone()
        })
        .is_err()
    );

    // Guardar la conexión no pisa la cara, y el resumen del día sale con ese tono.
    s.assistant_save(&setup()).unwrap();
    assert_eq!(s.assistant_status().unwrap().persona.name, "Maca");
    let call = s.assistant_brief_plan().unwrap();
    assert!(
        call.body["system"][0]["text"]
            .as_str()
            .unwrap()
            .contains("Te llamas Maca.")
    );
}
