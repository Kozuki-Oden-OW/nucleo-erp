//! Asistente de NÚCLEO: la llave no vuelve a la interfaz ni la guarda el agente, cada llamada sale
//! con el modelo que corresponde y con puntos de caché, el gasto queda anotado al nanodólar, el
//! tope mensual corta antes de llamar y el resumen del día se guarda. Con DeepSeek como proveedor
//! la llamada va a su dirección, con su llave y sin puntos de caché.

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
                ..Default::default()
            },
            ModelPrice {
                model: "claude-sonnet-5-5".into(),
                input: 2000,
                output: 10_000,
                cache_write: 2500,
                cache_read: 100,
                ..Default::default()
            },
        ],
        auto_brief: true,
        ..Default::default()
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
        ..Default::default()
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
    let e = assistant_ops::api_error("anthropic", 401, &json!({}), "m");
    assert!(e.contains("llave"));
    let e = assistant_ops::api_error(
        "anthropic",
        400,
        &json!({ "error": { "message": "Your credit balance is too low" } }),
        "m",
    );
    assert!(e.contains("saldo"));
    assert!(
        assistant_ops::api_error("anthropic", 404, &json!({}), "claude-x").contains("claude-x")
    );
    assert!(assistant_ops::api_error("anthropic", 529, &json!({}), "m").contains("sobrecarga"));
    // Cada proveedor se nombra a sí mismo y dice dónde se arregla.
    let e = assistant_ops::api_error("deepseek", 402, &json!({}), "deepseek-flash");
    assert!(e.contains("DeepSeek") && e.contains("saldo") && e.contains("platform.deepseek.com"));
    let e = assistant_ops::api_error("deepseek", 401, &json!({}), "deepseek-flash");
    assert!(e.contains("DeepSeek") && !e.contains("Anthropic"));
    let e = assistant_ops::api_error(
        "deepseek",
        400,
        &json!({ "message": "Model Not Exist" }),
        "x",
    );
    assert!(e.contains("Model Not Exist"));
}

const DS_KEY: &str = "sk-llave-de-prueba-deepseek-0123456789-cdef";

fn deepseek() -> AssistantSetup {
    AssistantSetup {
        key: DS_KEY.into(),
        provider: "deepseek".into(),
        model_fast: "deepseek-flash".into(),
        model_smart: "deepseek-flash".into(),
        prices: vec![ModelPrice {
            model: "deepseek-flash".into(),
            input: 150,
            output: 600,
            cache_write: 150,
            cache_read: 3,
            ..Default::default()
        }],
        ..setup()
    }
}

#[test]
fn deepseek_como_proveedor_del_asistente() {
    let (_d, _a, mut s) = session();
    // Sin tocar nada, el proveedor es Anthropic y la lista ofrece los dos.
    let st = s.assistant_status().unwrap();
    assert_eq!(st.provider, "anthropic");
    assert_eq!(st.providers.len(), 3);
    assert_eq!(st.providers[1].model_fast, "deepseek-flash");
    assert!(st.providers[1].data_note.contains("China"));

    // Un proveedor inventado no se acepta, y una llave de Anthropic no sale hacia DeepSeek.
    assert!(
        s.assistant_save(&AssistantSetup {
            provider: "otro".into(),
            ..deepseek()
        })
        .is_err()
    );
    let e = s
        .assistant_save(&AssistantSetup {
            key: KEY.into(),
            ..deepseek()
        })
        .unwrap_err()
        .to_string();
    assert!(e.contains("DeepSeek"), "{e}");

    // Con la llave de Anthropic ya guardada, se cambia a DeepSeek con su propia llave.
    s.assistant_save(&setup()).unwrap();
    let st = s.assistant_save(&deepseek()).unwrap();
    assert!(st.configured);
    assert_eq!(st.provider, "deepseek");
    assert_eq!(st.provider_name, "DeepSeek");
    assert_eq!(st.key_hint, "cdef");
    assert_eq!(st.with_key, vec!["anthropic", "deepseek"]);
    let text = serde_json::to_string(&st).unwrap();
    assert!(!text.contains(DS_KEY) && !text.contains(KEY));

    // La llamada va a DeepSeek con su llave, sin puntos de caché y pensando según el papel.
    let c = s.assistant_plan(&request("rapido")).unwrap();
    assert_eq!(c.provider, "deepseek");
    assert_eq!(c.url, "https://api.deepseek.com/anthropic/v1/messages");
    assert_eq!(c.key, DS_KEY);
    assert_eq!(c.body["model"], "deepseek-flash");
    assert!(!c.body.to_string().contains("cache_control"));
    assert!(c.body["messages"][0]["content"].is_string());
    assert_eq!(c.body["system"][0]["text"], "Eres el administrador.");
    assert_eq!(c.body["thinking"]["type"], "enabled");
    assert_eq!(c.body["output_config"]["effort"], "low");
    // Lo pensado cuenta como salida: el tope lleva espacio para pensar.
    assert_eq!(c.body["max_tokens"], 1024 + 4096);
    let c = s.assistant_plan(&request("criterio")).unwrap();
    assert_eq!(c.body["output_config"]["effort"], "high");

    // Sin pensar: se pide apagado y el tope queda como lo pidió la interfaz.
    s.assistant_save(&AssistantSetup {
        key: String::new(),
        thinking: Some(false),
        ..deepseek()
    })
    .unwrap();
    let c = s.assistant_plan(&request("rapido")).unwrap();
    assert_eq!(c.body["thinking"]["type"], "disabled");
    assert!(c.body.get("output_config").is_none());
    assert_eq!(c.body["max_tokens"], 1024);
    // Guardar sin decir nada de pensar lo deja como estaba.
    let st = s
        .assistant_save(&AssistantSetup {
            key: String::new(),
            ..deepseek()
        })
        .unwrap();
    assert!(!st.thinking);

    // El gasto se calcula con el precio del modelo pedido aunque responda con otro nombre.
    struct Ds;
    impl AssistantHttp for Ds {
        fn send(&self, call: &AssistantCall) -> Result<Value, String> {
            assert_eq!(call.key, DS_KEY);
            Ok(json!({
                "model": "DeepSeek-V4.1-Flash-1017",
                "stop_reason": "end_turn",
                "content": [{ "type": "thinking", "thinking": "…" }, { "type": "text", "text": "listo" }],
                "usage": { "input_tokens": 1000, "output_tokens": 200, "cache_creation_input_tokens": 0, "cache_read_input_tokens": 20000 }
            }))
        }
    }
    let call = s.assistant_plan(&request("rapido")).unwrap();
    let resp = assistant_ops::send(&Ds, &call).unwrap();
    let r = s.assistant_record(&call, &resp).unwrap();
    // 1000×150 + 200×600 + 20000×3 = 330.000 nanodólares (US$0,00033).
    assert_eq!(r.cost_nano, 330_000);
    assert_eq!(r.content[1]["text"], "listo");

    // Quitar la llave quita la de DeepSeek; al volver a Anthropic su llave sigue ahí.
    assert!(!s.assistant_disconnect().unwrap().configured);
    let st = s
        .assistant_save(&AssistantSetup {
            key: String::new(),
            provider: "anthropic".into(),
            ..setup()
        })
        .unwrap();
    assert!(st.configured);
    assert_eq!(st.key_hint, "XYZ9");
    let c = s.assistant_plan(&request("rapido")).unwrap();
    assert_eq!(c.url, "https://api.anthropic.com/v1/messages");
    assert_eq!(c.key, KEY);
    assert!(c.body.get("thinking").is_none());
    assert_eq!(c.body["tools"][1]["cache_control"]["type"], "ephemeral");
}

const KIMI_KEY: &str = "sk-llave-de-prueba-kimi-0123456789-wxyz";

#[test]
fn kimi_como_proveedor_del_asistente() {
    let (_d, _a, mut s) = session();
    let info = s
        .assistant_status()
        .unwrap()
        .providers
        .into_iter()
        .find(|p| p.id == "kimi")
        .expect("Kimi en la lista");
    assert_eq!(info.model_fast, "kimi-k3.2-flash");
    assert!(info.data_note.contains("China") && !info.can_think);
    let st = s
        .assistant_save(&AssistantSetup {
            key: KIMI_KEY.into(),
            provider: "kimi".into(),
            model_fast: "kimi-k3.2-flash".into(),
            model_smart: "kimi-k3.2-flash".into(),
            prices: info.prices.clone(),
            ..setup()
        })
        .unwrap();
    assert_eq!(
        (st.provider.as_str(), st.provider_name.as_str()),
        ("kimi", "Kimi")
    );
    assert_eq!(st.key_hint, "wxyz");

    // Va a la API de chat completions de Kimi, siempre con espacio para pensar y el esfuerzo
    // según el papel; sin puntos de caché de Anthropic.
    let c = s.assistant_plan(&request("rapido")).unwrap();
    assert_eq!(c.url, "https://api.moonshot.ai/v1/chat/completions");
    assert_eq!(c.key, KIMI_KEY);
    assert_eq!(c.body["max_tokens"], 1024 + 4096);
    assert_eq!(c.body["output_config"]["effort"], "low");
    assert!(c.body.get("thinking").is_none());
    assert!(!c.body.to_string().contains("cache_control"));
    let chat = nucleo_app::kimi::to_chat(&c.body);
    assert_eq!(chat["reasoning_effort"], "low");
    assert_eq!(chat["messages"][0]["role"], "system");
    assert_eq!(chat["tools"].as_array().unwrap().len(), 2);
    assert_eq!(
        s.assistant_plan(&request("criterio")).unwrap().body["output_config"]["effort"],
        "high"
    );

    // La respuesta de Kimi vuelve con la forma de siempre y el gasto se calcula con sus precios:
    // 1.000 sin caché × 300 + 9.000 leídos de caché × 6 + 500 de salida × 1.200 = 954.000
    // nanodólares (US$0,000954).
    struct Kimi;
    impl AssistantHttp for Kimi {
        fn send(&self, call: &AssistantCall) -> Result<Value, String> {
            Ok(nucleo_app::kimi::from_chat(
                &json!({
                    "model": "kimi-k3.2-flash",
                    "choices": [{ "finish_reason": "stop", "message": { "content": "listo", "reasoning_content": "Pienso." } }],
                    "usage": { "prompt_tokens": 10_000, "completion_tokens": 500,
                               "prompt_tokens_details": { "cached_tokens": 9_000 } }
                }),
                &call.model,
            ))
        }
    }
    let call = s.assistant_plan(&request("rapido")).unwrap();
    let resp = assistant_ops::send(&Kimi, &call).unwrap();
    let r = s.assistant_record(&call, &resp).unwrap();
    assert_eq!(r.cost_nano, 954_000);
    assert_eq!(r.content[0]["type"], "thinking");
    assert_eq!(r.content[1]["text"], "listo");
    assert_eq!(r.cache_read_tokens, 9_000);
    // Errores con la forma de chat completions se explican igual.
    let e = assistant_ops::api_error(
        "kimi",
        402,
        &json!({ "error": { "message": "insufficient balance" } }),
        "kimi-k3.2-flash",
    );
    assert!(e.contains("Kimi") && e.contains("platform.kimi.ai"), "{e}");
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

    // El modelo del avatar: de fábrica es Core; se puede elegir Sentinel o la cara clásica, y nada más.
    assert_eq!(
        (Persona::default().model.as_str(), Persona::default().accent),
        ("core", 0)
    );
    let robot = s
        .assistant_save_persona(&Persona {
            model: "sentinel".into(),
            accent: 2,
            ..p.clone()
        })
        .unwrap();
    assert_eq!(
        (robot.persona.model.as_str(), robot.persona.accent),
        ("sentinel", 2)
    );
    for (model, accent) in [("dragon", 0), ("core", 4)] {
        assert!(
            s.assistant_save_persona(&Persona {
                model: model.into(),
                accent,
                ..p.clone()
            })
            .is_err()
        );
    }
    // Una configuración guardada antes de que existiera el modelo se lee con el de fábrica.
    let old: Persona = serde_json::from_str(r#"{"name":"Maca","beard":3}"#).unwrap();
    assert_eq!((old.name.as_str(), old.model.as_str()), ("Maca", "core"));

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

/// Cuándo pide permiso el asistente lo decide solo la persona; de fábrica pregunta por lo que no se
/// deshace y por lo que envía a terceros, no por cada clic.
#[test]
fn el_nivel_de_confirmacion_lo_elige_la_persona() {
    let (_d, _app, mut s) = session();
    assert_eq!(s.assistant_status().unwrap().confirm, "envios");
    let mut set = setup();
    set.confirm = "minimo".into();
    assert_eq!(s.assistant_save(&set).unwrap().confirm, "minimo");
    // Vacío conserva lo elegido; un valor desconocido se rechaza.
    set.confirm = String::new();
    assert_eq!(s.assistant_save(&set).unwrap().confirm, "minimo");
    set.confirm = "nunca".into();
    assert!(s.assistant_save(&set).is_err());
    // El agente no puede bajarse las confirmaciones.
    s.set_via_agent(true);
    set.confirm = "minimo".into();
    assert!(s.assistant_save(&set).is_err());
    s.set_via_agent(false);
    set.confirm = "todo".into();
    assert_eq!(s.assistant_save(&set).unwrap().confirm, "todo");
}

/// Los modelos nuevos de Anthropic piensan siempre y lo pensado ocupa salida: se les da espacio y el
/// esfuerzo que eligió la persona. A los anteriores no se les manda nada que no entiendan.
#[test]
fn anthropic_piensa_con_su_esfuerzo_y_con_espacio_para_responder() {
    use nucleo_app::assistant_ops::strip_thinking;
    let (_d, _a, mut s) = session();
    let opus = AssistantSetup {
        model_smart: "claude-opus-5-6".into(),
        effort_smart: "xhigh".into(),
        ..setup()
    };
    let st = s.assistant_save(&opus).unwrap();
    assert_eq!(
        (st.effort_fast.as_str(), st.effort_smart.as_str()),
        ("low", "xhigh")
    );
    let c = s.assistant_plan(&request("criterio")).unwrap();
    assert_eq!(c.body["output_config"]["effort"], "xhigh");
    assert!(c.body["max_tokens"].as_i64().unwrap() > 50_000);
    assert!(c.body.get("thinking").is_none());
    let c = s.assistant_plan(&request("rapido")).unwrap();
    assert_eq!(c.body["output_config"]["effort"], "low");
    assert_eq!(c.body["max_tokens"], 7024);
    // Un esfuerzo que no existe no se guarda; vacío deja el que estaba.
    assert!(
        s.assistant_save(&AssistantSetup {
            effort_smart: "extra".into(),
            ..setup()
        })
        .is_err()
    );
    // Un modelo antiguo: sin esfuerzo y con el tope de siempre.
    s.assistant_save(&AssistantSetup {
        model_smart: "claude-haiku-4-5".into(),
        ..setup()
    })
    .unwrap();
    let c = s.assistant_plan(&request("criterio")).unwrap();
    assert!(c.body.get("output_config").is_none());
    assert_eq!(c.body["max_tokens"], 1024);

    // Búsqueda en internet: la agrega NÚCLEO, y cada búsqueda se suma al gasto.
    s.assistant_save(&opus).unwrap();
    let mut r = request("criterio");
    r.web_search = 5;
    let c = s.assistant_plan(&r).unwrap();
    assert_eq!(c.body["tools"][0]["type"], "web_search_20250305");
    assert_eq!(c.body["tools"][0]["max_uses"], 5);
    assert_eq!(c.body["tools"][2]["cache_control"]["type"], "ephemeral");
    let base = json!({ "model": "claude-opus-5-6", "stop_reason": "end_turn", "content": [],
        "usage": { "input_tokens": 1000, "output_tokens": 100, "server_tool_use": { "web_search_requests": 3 } } });
    // Opus no estaba en los precios guardados: vale el de partida (US$4 y US$20 por millón).
    let done = s.assistant_record(&c, &base).unwrap();
    assert_eq!(done.cost_nano, 1000 * 4000 + 100 * 20_000 + 3 * 10_000_000);

    // Sin lo pensado, la conversación sigue entera y ningún mensaje queda vacío.
    let mut m = json!([
        { "role": "user", "content": "hola" },
        { "role": "assistant", "content": [{ "type": "thinking", "thinking": "…", "signature": "x" }, { "type": "tool_use", "id": "t", "name": "a", "input": {} }] },
        { "role": "assistant", "content": [{ "type": "redacted_thinking", "data": "y" }] }
    ]);
    assert!(strip_thinking(&mut m));
    assert_eq!(m[1]["content"].as_array().unwrap().len(), 1);
    assert_eq!(m[2]["content"][0]["type"], "text");
    assert!(!strip_thinking(&mut m));
}
