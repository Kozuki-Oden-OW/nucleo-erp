//! IA simulada: responde el contrato de `docs/ia/contrato_api.md` con reglas fijas, sin modelo y sin
//! red. Sirve para tres cosas: el modo «De prueba» de NÚCLEO, las pruebas del programa y el servidor
//! de mentira (`cargo run -p nucleo-tools --bin ia-simulada`). No pretende acertar como un modelo:
//! pretende responder **siempre lo mismo** ante lo mismo y con la forma exacta del contrato.

use crate::bank_ops::fold;
use crate::ia_ops::CONTRACT;
use serde_json::{Value, json};

pub const VERSION: &str = "simulada-1";

fn error(status: u16, code: &str, message: &str) -> (u16, Value) {
    (
        status,
        json!({ "error": { "codigo": code, "mensaje": message } }),
    )
}

/// Responde un pedido como lo haría el servidor (la llave la revisa quien atiende la red).
pub fn answer(path: &str, body: &Value) -> (u16, Value) {
    respond(path, body, "valida")
}

/// Igual que [`answer`], informando en `/ia/salud` el estado de la llave que vio la capa de red.
pub fn respond(path: &str, body: &Value, key_state: &str) -> (u16, Value) {
    let Some(pedido) = body["pedido"].as_str().filter(|p| !p.is_empty()) else {
        return error(400, "pedido_invalido", "falta «pedido»");
    };
    if body["contrato"].as_u64() != Some(u64::from(CONTRACT)) {
        return error(
            426,
            "contrato_no_soportado",
            "este servidor habla el contrato 1",
        );
    }
    let (nivel, resultado) = match path {
        "/ia/salud" => (
            0,
            json!({
                "estado": "ok", "contratos": [CONTRACT], "version": VERSION,
                "modelos": ["reglas"], "cola": { "vivo": 0, "lote": 0 }, "llave": key_state,
            }),
        ),
        "/ia/clasificar" => classify(body),
        "/ia/extraer" => match extract(body) {
            Ok(r) => r,
            Err(m) => return error(400, "pedido_invalido", m),
        },
        "/ia/borrador" => draft(body),
        "/ia/sugerir_conciliacion" => suggest(body),
        "/ia/ficha_empresa" => profile(body),
        _ => return error(404, "no_existe", "ese camino no es del contrato"),
    };
    let size = |v: &Value| (v.to_string().chars().count() / 4) as i64;
    (
        200,
        json!({
            "contrato": CONTRACT, "pedido": pedido, "nivel": nivel,
            "tokens": { "entrada": size(body), "salida": size(&resultado) },
            "latencia_ms": 1, "resultado": resultado,
        }),
    )
}

/* ─────────────────────────────── Clasificar ─────────────────────────────── */

/// Categoría, proceso de NÚCLEO que le corresponde y frases que la delatan. El orden desempata.
const RULES: &[(&str, Option<u8>, &[&str])] = &[
    (
        "reclamo",
        None,
        &[
            "reclamo",
            "molesto",
            "pesimo",
            "devolucion",
            "garantia",
            "llego danado",
            "llego malo",
            "sernac",
            "mala atencion",
        ],
    ),
    (
        "pago",
        Some(16),
        &[
            "transferencia",
            "transferi",
            "comprobante",
            "pague",
            "pago realizado",
            "deposito",
            "ya pague",
            "adjunto pago",
        ],
    ),
    (
        "pedido",
        Some(4),
        &[
            "orden de compra",
            "quiero comprar",
            "confirmo el pedido",
            "hacer un pedido",
            "necesito comprar",
            "adjunto oc",
            "confirmo la compra",
        ],
    ),
    (
        "cotizacion",
        Some(6),
        &[
            "cotiza",
            "presupuesto",
            "precio",
            "cuanto cuesta",
            "cuanto vale",
            "valor de",
            "cuanto sale",
        ],
    ),
    (
        "estado_pedido",
        Some(4),
        &[
            "seguimiento",
            "cuando llega",
            "estado de mi pedido",
            "donde esta mi",
            "numero de envio",
            "aun no llega",
            "no ha llegado",
            "cuando despachan",
        ],
    ),
    (
        "factura",
        Some(10),
        &[
            "factura",
            "boleta",
            "nota de credito",
            "datos de facturacion",
            "razon social",
        ],
    ),
    (
        "soporte",
        Some(7),
        &[
            "no funciona",
            "no enciende",
            "como se usa",
            "manual",
            "configurar",
            "error",
            "ayuda con",
            "calibracion",
            "certificado",
            "no conecta",
        ],
    ),
    (
        "consulta_producto",
        Some(7),
        &[
            "tienen stock",
            "disponible",
            "caracteristicas",
            "ficha tecnica",
            "sirve para",
            "rango",
            "bateria",
            "tienen el",
            "tienen la",
        ],
    ),
    (
        "proveedor",
        None,
        &[
            "somos proveedores",
            "ofrecemos",
            "nuestros servicios",
            "catalogo adjunto",
            "lista de precios adjunta",
            "somos fabricantes",
        ],
    ),
    (
        "spam",
        None,
        &[
            "unsubscribe",
            "darse de baja",
            "promocion exclusiva",
            "ganaste",
            "posicionamiento web",
            "prestamo",
            "criptomoneda",
        ],
    ),
];

fn classify(body: &Value) -> (u8, Value) {
    let text = fold(&format!(
        "{} {}",
        body["asunto"].as_str().unwrap_or(""),
        body["texto"].as_str().unwrap_or("")
    ));
    let mut best: Option<(&str, Option<u8>, usize, &str)> = None;
    let mut second = 0usize;
    for (cat, proc, words) in RULES {
        let hits: Vec<&&str> = words.iter().filter(|w| text.contains(**w)).collect();
        let n = hits.len();
        if n == 0 {
            continue;
        }
        match best {
            Some((_, _, top, _)) if n <= top => second = second.max(n),
            _ => {
                second = second.max(best.map_or(0, |b| b.2));
                best = Some((cat, *proc, n, hits[0]));
            }
        }
    }
    let urgent = [
        "urgente",
        "hoy mismo",
        "lo antes posible",
        "cuanto antes",
        "para manana",
    ]
    .iter()
    .any(|w| text.contains(w));
    let r = match best {
        None => json!({
            "categoria": "otro", "confianza": 0.3, "urgencia": if urgent { "alta" } else { "normal" },
            "proceso": null, "motivo": "ninguna frase conocida",
        }),
        Some((cat, proc, top, word)) => {
            let low = cat == "spam" || cat == "proveedor";
            json!({
                "categoria": cat,
                "confianza": if top > second && top >= 2 { 0.9 } else if top > second { 0.75 } else { 0.55 },
                "urgencia": if urgent { "alta" } else if low { "baja" } else { "normal" },
                "proceso": proc,
                "motivo": format!("menciona «{word}»"),
            })
        }
    };
    (0, r)
}

/* ─────────────────────────────── Extraer ─────────────────────────────── */

const FILLERS: &[&str] = &[
    "necesito",
    "necesitamos",
    "cotizar",
    "cotizacion",
    "quiero",
    "queremos",
    "favor",
    "por",
    "hola",
    "me",
    "pueden",
    "puedes",
    "enviar",
    "unidades",
    "unidad",
    "uds",
    "ud",
    "un",
    "de",
    "x",
    "comprar",
    "pedir",
    "son",
    "serian",
    "y",
    "tambien",
    "ademas",
    "buenas",
    "buenos",
    "dias",
    "tardes",
    "estimados",
    "junto",
    "con",
];

/// Cantidad escrita como palabra suelta: «10», «10x», «x10».
fn quantity(word: &str) -> Option<f64> {
    let w = word
        .trim_matches(|c: char| ",.;:()".contains(c))
        .to_lowercase();
    let digits = w.trim_start_matches('x').trim_end_matches('x');
    if digits.is_empty() || digits.len() > 5 || !digits.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    digits.parse::<f64>().ok().filter(|n| *n > 0.0)
}

fn tidy(words: &[&str]) -> String {
    let mut w: Vec<&str> = words.to_vec();
    while w
        .first()
        .is_some_and(|x| FILLERS.contains(&fold(x).as_str()))
    {
        w.remove(0);
    }
    w.join(" ")
        .trim_matches(|c: char| c.is_whitespace() || "?.!,;:".contains(c))
        .to_string()
}

fn sku_for(description: &str, products: &[Value]) -> Option<String> {
    let d = format!(" {} ", fold(description));
    products.iter().find_map(|p| {
        let sku = p["sku"].as_str()?.trim();
        let name = fold(p["nombre"].as_str().unwrap_or(""));
        let words: Vec<&str> = name.split(' ').filter(|w| w.len() > 2).collect();
        let hits = words
            .iter()
            // Comienzo de palabra: «taladro» calza con «taladros».
            .filter(|w| d.contains(&format!(" {w}")))
            .count();
        let by_sku = !sku.is_empty() && d.contains(&format!(" {} ", fold(sku)));
        let by_name = !words.is_empty() && hits * 10 >= words.len() * 6;
        (by_sku || by_name).then(|| sku.to_string())
    })
}

fn lines(text: &str, products: &[Value]) -> Vec<Value> {
    let mut out: Vec<(String, f64)> = Vec::new();
    let marked = text.replace(" y ", "\n y ").replace([';', ','], "\n");
    for seg in marked.lines() {
        let seg = seg.trim();
        if seg.is_empty() || seg.contains('@') {
            continue;
        }
        let words: Vec<&str> = seg.split_whitespace().collect();
        match words.iter().position(|w| quantity(w).is_some()) {
            Some(i) => {
                let after = tidy(&words[i + 1..]);
                let description = if after.chars().any(char::is_alphabetic) {
                    after
                } else {
                    tidy(&words[..i])
                };
                if description.chars().count() >= 3 {
                    out.push((description, quantity(words[i]).unwrap_or(1.0)));
                }
            }
            // Un tramo sin cantidad sigue describiendo la línea anterior («… de temperatura y humedad»).
            None => {
                if let Some(last) = out.last_mut() {
                    let more = seg.trim_matches(|c: char| "?.!".contains(c));
                    if seg.starts_with("y ") && more.split_whitespace().count() <= 5 {
                        last.0 = format!("{} {more}", last.0);
                    }
                }
            }
        }
    }
    out.into_iter()
        .map(|(description, n)| {
            json!({
                "descripcion": description, "cantidad": n, "unidad": "un",
                "sku": sku_for(&description, products),
            })
        })
        .collect()
}

/// «Etiqueta: valor» en cada línea (así llegan los datos de facturación y de despacho).
fn labelled(text: &str, labels: &[&str]) -> String {
    text.lines()
        .find_map(|l| {
            let (k, v) = l.split_once(':')?;
            let k = fold(k);
            labels
                .iter()
                .any(|x| k == *x || k.ends_with(&format!(" {x}")))
                .then(|| v.trim().to_string())
                .filter(|v| !v.is_empty())
        })
        .unwrap_or_default()
}

fn find_rut(text: &str) -> String {
    text.split(|c: char| c.is_whitespace() || ",;()".contains(c))
        .map(|w| w.trim_matches(|c: char| ".:".contains(c)))
        .find(|w| {
            let Some((body, dv)) = w.rsplit_once('-') else {
                return false;
            };
            let digits = body.replace('.', "");
            (7..=8).contains(&digits.len())
                && digits.chars().all(|c| c.is_ascii_digit())
                && dv.len() == 1
                && dv
                    .chars()
                    .all(|c| c.is_ascii_digit() || c == 'k' || c == 'K')
        })
        .unwrap_or("")
        .to_string()
}

fn find_mail(text: &str) -> String {
    text.split(|c: char| c.is_whitespace() || ",;()<>".contains(c))
        .map(|w| w.trim_matches(|c: char| ".:".contains(c)))
        .find(|w| {
            w.split_once('@')
                .is_some_and(|(a, b)| !a.is_empty() && b.contains('.'))
        })
        .unwrap_or("")
        .to_string()
}

fn find_phone(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '+' || chars[i].is_ascii_digit() {
            let mut j = i + 1;
            while j < chars.len() && (chars[j].is_ascii_digit() || chars[j] == ' ') {
                j += 1;
            }
            let raw: String = chars[i..j].iter().collect();
            let digits: String = raw.chars().filter(char::is_ascii_digit).collect();
            let mobile = (digits.len() == 9 && digits.starts_with('9'))
                || (digits.len() == 11 && digits.starts_with("569"));
            let alone = (i == 0 || !chars[i - 1].is_alphanumeric())
                && chars
                    .get(j)
                    .is_none_or(|c| *c != '-' && !c.is_alphanumeric());
            if mobile && alone {
                return raw.trim().to_string();
            }
            i = j;
        } else {
            i += 1;
        }
    }
    String::new()
}

fn changes(text: &str) -> Vec<Value> {
    let low = fold(text);
    let Some(at) = low.find("cambia") else {
        return Vec::new();
    };
    let rest = &low[at..];
    let Some((from, to)) = rest.split_once(" por ") else {
        return Vec::new();
    };
    let from = from
        .split_whitespace()
        .skip(1)
        .filter(|w| !["el", "la", "los", "las", "de"].contains(w))
        .collect::<Vec<_>>()
        .join(" ");
    let to = to.split_whitespace().take(8).collect::<Vec<_>>().join(" ");
    if to.is_empty() {
        return Vec::new();
    }
    let numeric = |t: &str| t.split(' ').next().is_some_and(|w| quantity(w).is_some());
    let campo = if numeric(&from) && numeric(&to) {
        "cantidad"
    } else if low.contains("direccion") {
        "direccion"
    } else if low.contains("factura") || low.contains("boleta") {
        "documento"
    } else {
        "producto"
    };
    vec![json!({ "campo": campo, "de": from, "a": to, "linea": null })]
}

fn extract(body: &Value) -> Result<(u8, Value), &'static str> {
    let text = body["texto"].as_str().unwrap_or("");
    let kind = body["tipo"].as_str().unwrap_or("");
    let products: Vec<Value> = body["contexto"]["productos"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut cliente = json!({
        "nombre": labelled(text, &["nombre", "razon social", "empresa"]),
        "rut": labelled(text, &["rut"]),
        "giro": labelled(text, &["giro"]),
        "direccion": labelled(text, &["direccion"]),
        "comuna": labelled(text, &["comuna"]),
        "correo": labelled(text, &["correo", "email", "mail"]),
        "telefono": labelled(text, &["telefono", "fono", "celular"]),
    });
    for (key, found) in [
        ("rut", find_rut(text)),
        ("correo", find_mail(text)),
        ("telefono", find_phone(text)),
    ] {
        if cliente[key] == json!("") {
            cliente[key] = json!(found);
        }
    }
    let despacho = json!({
        "destinatario": labelled(text, &["destinatario", "recibe", "contacto", "nombre"]),
        "telefono": cliente["telefono"],
        "direccion": cliente["direccion"],
        "comuna": cliente["comuna"],
        "region": labelled(text, &["region"]),
    });
    let missing = |v: &Value, keys: &[&str]| -> Vec<String> {
        keys.iter()
            .filter(|k| v[**k] == json!(""))
            .map(|k| (*k).to_string())
            .collect()
    };
    let (lineas, cambios, faltantes) = match kind {
        "cotizacion" | "pedido" => {
            let l = lines(text, &products);
            let f = if l.is_empty() {
                vec!["productos y cantidades".to_string()]
            } else {
                Vec::new()
            };
            (l, Vec::new(), f)
        }
        "correccion" => {
            let c = changes(text);
            let f = if c.is_empty() {
                vec!["qué hay que cambiar".to_string()]
            } else {
                Vec::new()
            };
            (Vec::new(), c, f)
        }
        "datos_cliente" => (
            Vec::new(),
            Vec::new(),
            missing(&cliente, &["nombre", "rut", "giro", "direccion", "comuna"]),
        ),
        "despacho" => (
            Vec::new(),
            Vec::new(),
            missing(
                &despacho,
                &["destinatario", "telefono", "direccion", "comuna"],
            ),
        ),
        _ => return Err("«tipo» no es del contrato"),
    };
    Ok((
        0,
        json!({
            "lineas": lineas, "cliente": cliente, "despacho": despacho, "cambios": cambios,
            "notas": "", "faltantes": faltantes,
        }),
    ))
}

/* ─────────────────────────────── Borrador ─────────────────────────────── */

fn tokens(text: &str) -> Vec<String> {
    fold(text)
        .split(' ')
        .filter(|w| w.chars().count() > 3)
        .map(str::to_string)
        .collect()
}

fn draft(body: &Value) -> (u8, Value) {
    let message = body["mensaje"].as_str().unwrap_or("");
    let said = tokens(message);
    // Nivel 1: una pregunta ya respondida y aprobada por el negocio.
    for qa in body["aprobadas"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[])
    {
        let q = tokens(qa["pregunta"].as_str().unwrap_or(""));
        let hits = q.iter().filter(|w| said.contains(w)).count();
        let answer = qa["respuesta"].as_str().unwrap_or("").trim();
        if !q.is_empty() && hits * 2 >= q.len() && !answer.is_empty() {
            return (
                1,
                json!({ "texto": answer, "asunto": "", "falta": [], "confianza": 0.9 }),
            );
        }
    }
    // Nivel 2: plantilla con los hechos que entregó NÚCLEO, sin agregar nada.
    let first = |v: &Value| {
        v.as_str()
            .unwrap_or("")
            .split_whitespace()
            .next()
            .unwrap_or("")
            .to_string()
    };
    let name = first(&body["contexto"]["cliente"]["nombre"]);
    let facts: Vec<String> = body["hechos"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .map(|h| {
                    let h = h.trim();
                    if h.ends_with(['.', '!', '?']) {
                        h.to_string()
                    } else {
                        format!("{h}.")
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    let hello = if name.is_empty() {
        "Hola, gracias por escribirnos.".to_string()
    } else {
        format!("Hola {name}, gracias por escribirnos.")
    };
    let business = body["contexto"]["empresa"]["nombre"].as_str().unwrap_or("");
    let mut text = if facts.is_empty() {
        format!("{hello} Revisamos tu consulta y te respondemos a la brevedad.")
    } else {
        format!("{hello} {} Quedamos atentos.", facts.join(" "))
    };
    if !business.is_empty() && body["canal"] == json!("correo") {
        text = format!("{text}\n\n{business}");
    }
    let subject = if body["canal"] == json!("correo") {
        "Re: tu consulta"
    } else {
        ""
    };
    let falta: Vec<&str> = if facts.is_empty() {
        vec!["datos para responder (precio, stock o plazo)"]
    } else {
        Vec::new()
    };
    (
        2,
        json!({
            "texto": text, "asunto": subject, "falta": falta,
            "confianza": if facts.is_empty() { 0.3 } else { 0.6 },
        }),
    )
}

/* ─────────────────────────────── Conciliación ─────────────────────────────── */

fn suggest(body: &Value) -> (u8, Value) {
    let amount = body["movimiento"]["monto"].as_i64();
    let glosa = format!(
        " {} ",
        fold(body["movimiento"]["glosa"].as_str().unwrap_or(""))
    );
    let all = body["candidatos"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let same: Vec<&Value> = all
        .iter()
        .filter(|c| c["monto"].as_i64() == amount)
        .collect();
    let named = |c: &Value| {
        fold(c["nombre"].as_str().unwrap_or(""))
            .split(' ')
            .any(|w| w.len() > 3 && glosa.contains(&format!(" {w} ")))
    };
    let r = match same.as_slice() {
        [] => json!({
            "candidato": null, "confianza": 0.2, "motivo": "ningún candidato tiene el mismo monto",
        }),
        [one] => json!({
            "candidato": one["id"], "confianza": if named(one) { 0.95 } else { 0.8 },
            "motivo": "es el único candidato con el mismo monto",
        }),
        many => match many
            .iter()
            .filter(|c| named(c))
            .collect::<Vec<_>>()
            .as_slice()
        {
            [one] => json!({
                "candidato": one["id"], "confianza": 0.85,
                "motivo": "mismo monto y la glosa nombra a la contraparte",
            }),
            _ => json!({
                "candidato": null, "confianza": 0.3,
                "motivo": "hay varios candidatos con el mismo monto y la glosa no los distingue",
            }),
        },
    };
    (0, r)
}

/* ─────────────────────────────── Ficha del negocio ─────────────────────────────── */

fn profile(body: &Value) -> (u8, Value) {
    let sources: Vec<&str> = body["fuentes"]
        .as_array()
        .map(|a| a.iter().filter_map(|f| f["texto"].as_str()).collect())
        .unwrap_or_default();
    let sentences: Vec<String> = sources
        .iter()
        .flat_map(|t| t.split(['.', '\n']))
        .map(|s| s.trim().to_string())
        .filter(|s| s.chars().count() >= 12)
        .collect();
    let about = |words: &[&str]| -> String {
        sentences
            .iter()
            .find(|s| {
                let f = fold(s);
                words.iter().any(|w| f.contains(w))
            })
            .cloned()
            .unwrap_or_default()
    };
    let current = &body["ficha_actual"];
    // Lo que el negocio ya confirmó se conserva; solo se llena lo que falta.
    let keep = |key: &str, found: String| -> Value {
        match current[key].as_str().filter(|v| !v.trim().is_empty()) {
            Some(v) => json!(v),
            None => json!(found),
        }
    };
    let list = |key: &str| -> Value {
        if current[key].is_array() {
            current[key].clone()
        } else {
            json!([])
        }
    };
    let description: String = sources
        .first()
        .map(|t| t.split_whitespace().collect::<Vec<_>>().join(" "))
        .unwrap_or_default()
        .chars()
        .take(300)
        .collect();
    let ficha = json!({
        "rubro": keep("rubro", String::new()),
        "descripcion": keep("descripcion", description),
        "productos_clave": list("productos_clave"),
        "clientes_tipo": list("clientes_tipo"),
        "tono": keep("tono", String::new()),
        "horario": keep("horario", about(&["horario", "lunes", "atendemos"])),
        "despacho": keep("despacho", about(&["despacho", "envio", "retiro"])),
        "pagos": keep("pagos", about(&["transferencia", "webpay", "tarjeta", "pago"])),
        "politicas": list("politicas"),
        "preguntas_frecuentes": list("preguntas_frecuentes"),
    });
    let pendientes: Vec<&str> = ["rubro", "tono", "horario", "despacho", "pagos"]
        .into_iter()
        .filter(|k| ficha[*k] == json!(""))
        .collect();
    (0, json!({ "ficha": ficha, "pendientes": pendientes }))
}
