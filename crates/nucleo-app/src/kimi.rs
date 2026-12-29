//! Kimi (Moonshot AI) como proveedor del asistente (D-ASIST-10).
//!
//! NÚCLEO arma cada llamada con la forma de los mensajes de Anthropic (texto, `tool_use`,
//! `tool_result`, `thinking`), que es la que usan la interfaz, el presupuesto y el registro del
//! gasto. Kimi K3.2 Flash se publica en la API de «chat completions» (la de OpenAI): aquí se traduce
//! la llamada de ida y la respuesta de vuelta, sin que el resto del programa note la diferencia.
//!
//! - Lo que el modelo pensó (`reasoning_content`) vuelve como un bloque `thinking` y se le devuelve
//!   igual en la vuelta siguiente: Kimi pide recibir el mensaje completo del asistente.
//! - Kimi siempre piensa; el esfuerzo (`reasoning_effort`) sale de `output_config.effort`.
//! - La caché de Kimi es automática: lo leído de caché y lo escrito en ella vuelven separados del
//!   resto de la entrada, igual que en Anthropic.
//! - La temperatura y el muestreo son fijos en Kimi: no se mandan.

use serde_json::{Map, Value, json};

/// Texto de un bloque o de una lista de bloques (lo demás se ignora).
fn text_of(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Array(blocks) => blocks
            .iter()
            .filter_map(|b| match b["type"].as_str() {
                Some("text") => b["text"].as_str().map(str::to_string),
                _ => b.as_str().map(str::to_string),
            })
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

/// Imagen en base64 de Anthropic → parte `image_url` con URL de datos (Kimi no acepta enlaces).
fn image_part(b: &Value) -> Option<Value> {
    let src = &b["source"];
    if src["type"].as_str() != Some("base64") {
        return None;
    }
    let media = src["media_type"].as_str().unwrap_or("image/png");
    let data = src["data"].as_str()?;
    Some(
        json!({ "type": "image_url", "image_url": { "url": format!("data:{media};base64,{data}") } }),
    )
}

/// Cuerpo de una llamada de NÚCLEO (forma Anthropic) → cuerpo de chat completions de Kimi.
pub fn to_chat(body: &Value) -> Value {
    let mut msgs: Vec<Value> = Vec::new();
    let system = text_of(&body["system"]);
    if !system.trim().is_empty() {
        msgs.push(json!({ "role": "system", "content": system }));
    }
    for m in body["messages"].as_array().into_iter().flatten() {
        let role = m["role"].as_str().unwrap_or("user");
        let blocks = match &m["content"] {
            Value::String(s) => {
                msgs.push(json!({ "role": role, "content": s }));
                continue;
            }
            Value::Array(b) => b,
            _ => continue,
        };
        if role == "assistant" {
            let mut reasoning = String::new();
            let mut text = Vec::new();
            let mut calls = Vec::new();
            for b in blocks {
                match b["type"].as_str() {
                    Some("thinking") => reasoning.push_str(b["thinking"].as_str().unwrap_or("")),
                    Some("text") => text.push(b["text"].as_str().unwrap_or("").to_string()),
                    Some("tool_use") => calls.push(json!({
                        "id": b["id"],
                        "type": "function",
                        "function": {
                            "name": b["name"],
                            "arguments": b.get("input").cloned().unwrap_or_else(|| json!({})).to_string(),
                        },
                    })),
                    _ => {}
                }
            }
            let mut out = Map::new();
            out.insert("role".into(), json!("assistant"));
            out.insert("content".into(), json!(text.join("\n")));
            if !reasoning.is_empty() {
                out.insert("reasoning_content".into(), json!(reasoning));
            }
            if !calls.is_empty() {
                out.insert("tool_calls".into(), Value::Array(calls));
            }
            msgs.push(Value::Object(out));
            continue;
        }
        // Mensaje de la persona: primero los resultados de herramientas (deben ir justo después
        // del mensaje que las pidió), después el texto y las imágenes.
        let mut parts: Vec<Value> = Vec::new();
        for b in blocks {
            match b["type"].as_str() {
                Some("tool_result") => {
                    let mut content = text_of(&b["content"]);
                    if b["is_error"].as_bool() == Some(true) {
                        content = format!("Error: {content}");
                    }
                    msgs.push(json!({
                        "role": "tool",
                        "tool_call_id": b["tool_use_id"],
                        "content": content,
                    }));
                    if let Some(imgs) = b["content"].as_array() {
                        parts.extend(imgs.iter().filter_map(image_part));
                    }
                }
                Some("text") => {
                    let t = b["text"].as_str().unwrap_or("");
                    if !t.is_empty() {
                        parts.push(json!({ "type": "text", "text": t }));
                    }
                }
                Some("image") => parts.extend(image_part(b)),
                _ => {}
            }
        }
        if parts.is_empty() {
            continue;
        }
        let only_text = parts.iter().all(|p| p["type"] == "text");
        let content = if only_text {
            json!(
                parts
                    .iter()
                    .filter_map(|p| p["text"].as_str())
                    .collect::<Vec<_>>()
                    .join("\n")
            )
        } else {
            Value::Array(parts)
        };
        msgs.push(json!({ "role": "user", "content": content }));
    }
    let mut out = json!({
        "model": body["model"],
        "messages": msgs,
        "max_completion_tokens": body["max_tokens"],
    });
    if let Some(tools) = body["tools"].as_array().filter(|t| !t.is_empty()) {
        out["tools"] = Value::Array(
            tools
                .iter()
                .map(|t| {
                    json!({
                        "type": "function",
                        "function": {
                            "name": t["name"],
                            "description": t["description"],
                            "parameters": t.get("input_schema").cloned().unwrap_or_else(|| json!({ "type": "object" })),
                        },
                    })
                })
                .collect(),
        );
        match body["tool_choice"]["type"].as_str() {
            Some("any") => out["tool_choice"] = json!("required"),
            Some("none") => out["tool_choice"] = json!("none"),
            Some("tool") => {
                out["tool_choice"] = json!({ "type": "function", "function": { "name": body["tool_choice"]["name"] } })
            }
            _ => {}
        }
    }
    if let Some(e) = body["output_config"]["effort"].as_str() {
        out["reasoning_effort"] = json!(e);
    }
    out
}

/// Respuesta de chat completions de Kimi → respuesta con la forma de Anthropic.
pub fn from_chat(resp: &Value, asked_model: &str) -> Value {
    let choice = &resp["choices"][0];
    let msg = &choice["message"];
    let mut content: Vec<Value> = Vec::new();
    if let Some(r) = msg["reasoning_content"].as_str().filter(|r| !r.is_empty()) {
        content.push(json!({ "type": "thinking", "thinking": r, "signature": "" }));
    }
    if let Some(t) = msg["content"].as_str().filter(|t| !t.trim().is_empty()) {
        content.push(json!({ "type": "text", "text": t }));
    }
    let mut used_tools = false;
    for c in msg["tool_calls"].as_array().into_iter().flatten() {
        let raw = c["function"]["arguments"].as_str().unwrap_or("{}");
        let input: Value = serde_json::from_str(raw)
            .ok()
            .filter(Value::is_object)
            .unwrap_or_else(|| json!({}));
        content.push(json!({
            "type": "tool_use",
            "id": c["id"],
            "name": c["function"]["name"],
            "input": input,
        }));
        used_tools = true;
    }
    let stop = match choice["finish_reason"].as_str() {
        Some("tool_calls") => "tool_use",
        Some("length") => "max_tokens",
        Some("content_filter") => "refusal",
        _ if used_tools => "tool_use",
        _ => "end_turn",
    };
    let u = &resp["usage"];
    let n = |v: &Value| v.as_i64().unwrap_or(0).max(0);
    let prompt = n(&u["prompt_tokens"]);
    let cached = match n(&u["prompt_tokens_details"]["cached_tokens"]) {
        0 => n(&u["cached_tokens"]),
        c => c,
    };
    let written = n(&u["prompt_tokens_details"]["cache_write_tokens"]);
    json!({
        "model": resp["model"].as_str().unwrap_or(asked_model),
        "content": content,
        "stop_reason": stop,
        "usage": {
            "input_tokens": (prompt - cached - written).max(0),
            "output_tokens": n(&u["completion_tokens"]),
            "cache_read_input_tokens": cached,
            "cache_creation_input_tokens": written,
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn una_vuelta_con_herramientas_va_y_vuelve() {
        let body = json!({
            "model": "kimi-k3.2-flash",
            "max_tokens": 5120,
            "system": [{ "type": "text", "text": "Eres el administrador." }],
            "output_config": { "effort": "low" },
            "tools": [{ "name": "buscar", "description": "Busca", "input_schema": { "type": "object", "properties": { "texto": { "type": "string" } } } }],
            "messages": [
                { "role": "user", "content": "¿Quién me debe?" },
                { "role": "assistant", "content": [
                    { "type": "thinking", "thinking": "Debo buscar.", "signature": "" },
                    { "type": "text", "text": "Reviso." },
                    { "type": "tool_use", "id": "call_1", "name": "buscar", "input": { "texto": "deuda" } }
                ] },
                { "role": "user", "content": [
                    { "type": "tool_result", "tool_use_id": "call_1", "content": "3 clientes" },
                    { "type": "text", "text": "y apúrate", "cache_control": { "type": "ephemeral" } }
                ] }
            ]
        });
        let c = to_chat(&body);
        assert_eq!(c["model"], "kimi-k3.2-flash");
        assert_eq!(c["max_completion_tokens"], 5120);
        assert_eq!(c["reasoning_effort"], "low");
        assert!(c.get("temperature").is_none() && c.get("max_tokens").is_none());
        let m = c["messages"].as_array().unwrap();
        assert_eq!(m.len(), 5);
        assert_eq!(
            m[0],
            json!({ "role": "system", "content": "Eres el administrador." })
        );
        assert_eq!(m[1]["content"], "¿Quién me debe?");
        assert_eq!(m[2]["reasoning_content"], "Debo buscar.");
        assert_eq!(m[2]["content"], "Reviso.");
        assert_eq!(m[2]["tool_calls"][0]["function"]["name"], "buscar");
        assert_eq!(
            m[2]["tool_calls"][0]["function"]["arguments"],
            r#"{"texto":"deuda"}"#
        );
        assert_eq!(
            m[3],
            json!({ "role": "tool", "tool_call_id": "call_1", "content": "3 clientes" })
        );
        assert_eq!(m[4], json!({ "role": "user", "content": "y apúrate" }));
        assert!(!c.to_string().contains("cache_control"));
        assert_eq!(
            c["tools"][0]["function"]["parameters"]["properties"]["texto"]["type"],
            "string"
        );

        let resp = json!({
            "model": "kimi-k3.2-flash",
            "choices": [{ "finish_reason": "tool_calls", "message": {
                "role": "assistant", "content": "", "reasoning_content": "Busco la deuda.",
                "tool_calls": [{ "id": "call_2", "type": "function", "function": { "name": "buscar", "arguments": "{\"texto\":\"vencido\"}" } }]
            } }],
            "usage": { "prompt_tokens": 1000, "completion_tokens": 120, "prompt_tokens_details": { "cached_tokens": 700, "cache_write_tokens": 200 }, "completion_tokens_details": { "reasoning_tokens": 90 } }
        });
        let r = from_chat(&resp, "kimi-k3.2-flash");
        assert_eq!(r["stop_reason"], "tool_use");
        assert_eq!(r["content"][0]["type"], "thinking");
        assert_eq!(r["content"][1]["type"], "tool_use");
        assert_eq!(r["content"][1]["input"]["texto"], "vencido");
        assert_eq!(r["usage"]["input_tokens"], 100);
        assert_eq!(r["usage"]["cache_read_input_tokens"], 700);
        assert_eq!(r["usage"]["cache_creation_input_tokens"], 200);
        assert_eq!(r["usage"]["output_tokens"], 120);
        // Lo pensado vuelve en la vuelta siguiente.
        let again = to_chat(
            &json!({ "model": "kimi-k3.2-flash", "max_tokens": 10, "messages": [
            { "role": "user", "content": "x" }, { "role": "assistant", "content": r["content"] }
        ] }),
        );
        assert_eq!(again["messages"][1]["reasoning_content"], "Busco la deuda.");
        assert_eq!(again["messages"][1]["tool_calls"][0]["id"], "call_2");
    }

    #[test]
    fn respuesta_final_errores_e_imagenes() {
        let r = from_chat(
            &json!({ "choices": [{ "finish_reason": "stop", "message": { "content": "Listo" } }], "usage": { "prompt_tokens": 50, "completion_tokens": 5, "cached_tokens": 20 } }),
            "kimi-k3.2-flash",
        );
        assert_eq!(r["model"], "kimi-k3.2-flash");
        assert_eq!(r["stop_reason"], "end_turn");
        assert_eq!(r["content"], json!([{ "type": "text", "text": "Listo" }]));
        assert_eq!(r["usage"]["cache_read_input_tokens"], 20);
        assert_eq!(r["usage"]["input_tokens"], 30);
        let cut = from_chat(
            &json!({ "choices": [{ "finish_reason": "length", "message": { "content": "a" } }] }),
            "m",
        );
        assert_eq!(cut["stop_reason"], "max_tokens");
        // Argumentos que no son JSON: la herramienta recibe un objeto vacío (y lo dirá).
        let bad = from_chat(
            &json!({ "choices": [{ "message": { "tool_calls": [{ "id": "x", "function": { "name": "buscar", "arguments": "{roto" } }] } }] }),
            "m",
        );
        assert_eq!(bad["stop_reason"], "tool_use");
        assert_eq!(bad["content"][0]["input"], json!({}));

        let c = to_chat(
            &json!({ "model": "m", "max_tokens": 10, "tool_choice": { "type": "any" },
            "tools": [{ "name": "a", "description": "b", "input_schema": { "type": "object" } }],
            "messages": [{ "role": "user", "content": [
                { "type": "tool_result", "tool_use_id": "t1", "content": "falló", "is_error": true },
                { "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": "QUJD" } },
                { "type": "text", "text": "mira" }
            ] }] }),
        );
        assert_eq!(c["tool_choice"], "required");
        assert_eq!(c["messages"][0]["content"], "Error: falló");
        assert_eq!(
            c["messages"][1]["content"][0]["image_url"]["url"],
            "data:image/png;base64,QUJD"
        );
        assert_eq!(c["messages"][1]["content"][1]["text"], "mira");
    }
}
