//! Proveedor simulado del asistente (AG-06): responde sin red y sin gastar, **siempre lo mismo
//! ante lo mismo**. Sirve para probar y evaluar una conversación o una misión de punta a punta:
//! el gasto se mide con las mismas reglas que con un proveedor de verdad, porque el uso que
//! informa sale del tamaño de lo que recibe.
//!
//! Tres formas de usarlo:
//! - [`SimAssistant::default`]: reglas fijas. Si el último mensaje de la persona dice
//!   `usa <herramienta>` y esa herramienta viene en la lista, responde pidiéndola; si no, responde
//!   un texto que repite el pedido.
//! - [`SimAssistant::scripted`]: responde, en orden, lo que el caso de prueba dejó escrito.
//! - [`SimAssistant::fail_times`]: las primeras llamadas fallan (para probar que la reserva de
//!   presupuesto se suelta y que nada queda a medias).

use crate::assistant_ops::{AssistantCall, AssistantHttp};
use serde_json::{Value, json};
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;

/// Caracteres por token con que el simulado informa su uso.
pub const SIM_CHARS_PER_TOKEN: usize = 4;

#[derive(Default)]
pub struct SimAssistant {
    script: RefCell<VecDeque<Value>>,
    fail: Cell<u32>,
    /// Todo lo que recibió, en orden (para que la prueba revise qué salió).
    pub calls: RefCell<Vec<AssistantCall>>,
}

fn tokens(chars: usize) -> i64 {
    chars.div_ceil(SIM_CHARS_PER_TOKEN) as i64
}

/// El texto del último mensaje de la persona.
fn last_user_text(body: &Value) -> String {
    let Some(list) = body["messages"].as_array() else {
        return String::new();
    };
    for m in list.iter().rev() {
        if m["role"] != "user" {
            continue;
        }
        if let Some(t) = m["content"].as_str() {
            return t.to_string();
        }
        if let Some(blocks) = m["content"].as_array() {
            let t: Vec<&str> = blocks.iter().filter_map(|b| b["text"].as_str()).collect();
            if !t.is_empty() {
                return t.join("\n");
            }
        }
    }
    String::new()
}

/// El último mensaje trae el resultado de una herramienta (la vuelta siguiente de una conversación).
fn last_is_tool_result(body: &Value) -> bool {
    body["messages"]
        .as_array()
        .and_then(|l| l.last())
        .and_then(|m| m["content"].as_array())
        .is_some_and(|b| b.iter().any(|x| x["type"] == "tool_result"))
}

impl SimAssistant {
    /// Responde, en orden, cada bloque `content` de la lista; al acabarse, vuelve a las reglas.
    pub fn scripted(replies: Vec<Value>) -> Self {
        Self {
            script: RefCell::new(replies.into()),
            ..Default::default()
        }
    }

    /// Las primeras `n` llamadas fallan con un error de red.
    pub fn fail_times(n: u32) -> Self {
        let s = Self::default();
        s.fail.set(n);
        s
    }

    fn content(&self, body: &Value) -> (Value, &'static str) {
        if let Some(next) = self.script.borrow_mut().pop_front() {
            let stop = if next
                .as_array()
                .is_some_and(|b| b.iter().any(|x| x["type"] == "tool_use"))
            {
                "tool_use"
            } else {
                "end_turn"
            };
            return (next, stop);
        }
        if last_is_tool_result(body) {
            return (
                json!([{ "type": "text", "text": "Listo: hice lo que pediste y revisé el resultado." }]),
                "end_turn",
            );
        }
        let ask = last_user_text(body);
        let wanted = ask
            .split_whitespace()
            .skip_while(|w| !w.eq_ignore_ascii_case("usa"))
            .nth(1)
            .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric() && c != '_'))
            .unwrap_or("");
        let has_tool = !wanted.is_empty()
            && body["tools"]
                .as_array()
                .is_some_and(|t| t.iter().any(|x| x["name"] == wanted));
        if has_tool {
            let n = self.calls.borrow().len() + 1;
            return (
                json!([{ "type": "tool_use", "id": format!("sim-{n}"), "name": wanted, "input": {} }]),
                "tool_use",
            );
        }
        let short: String = ask.chars().take(120).collect();
        (
            json!([{ "type": "text", "text": format!("Simulado: {short}") }]),
            "end_turn",
        )
    }
}

impl AssistantHttp for SimAssistant {
    fn send(&self, call: &AssistantCall) -> Result<Value, String> {
        self.calls.borrow_mut().push(call.clone());
        if self.fail.get() > 0 {
            self.fail.set(self.fail.get() - 1);
            return Err("simulado: no se pudo conectar".into());
        }
        let (content, stop) = self.content(&call.body);
        let sent = serde_json::to_string(&call.body)
            .map(|s| s.len())
            .unwrap_or(0);
        let answered = serde_json::to_string(&content)
            .map(|s| s.len())
            .unwrap_or(0);
        Ok(json!({
            "id": format!("sim-{}", self.calls.borrow().len()),
            "model": call.model,
            "content": content,
            "stop_reason": stop,
            "usage": {
                "input_tokens": tokens(sent),
                "output_tokens": tokens(answered),
                "cache_creation_input_tokens": 0,
                "cache_read_input_tokens": 0
            }
        }))
    }
}
