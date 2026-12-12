//! Casos de prueba del contrato de la IA de NÚCLEO (`docs/ia/contrato_api.md`) sobre un negocio
//! inventado. Los usan las pruebas, el servidor de mentira y el verificador de un servidor real.

use nucleo_app::ia_ops::{self, IaAsk, IaFail, IaHttp, IaMode, IaReply};
use nucleo_app::ia_sim;
use serde_json::{Value, json};

pub const BUSINESS: &str = include_str!("../../ia/negocio_de_prueba.json");
pub const CASES: &str = include_str!("../../ia/casos.json");

#[derive(Debug)]
pub struct Case {
    pub name: String,
    pub ask: IaAsk,
    pub expect: Value,
}

/// Ficha compacta que acompaña a un pedido: lo mínimo del negocio, los productos **sin precios** y,
/// si el caso es de un cliente conocido, quién es.
pub fn context(business: &Value, customer: Option<&str>) -> Value {
    let e = &business["empresa"];
    let mut c = json!({
        "empresa": {
            "nombre": e["nombre"], "rubro": e["rubro"], "tono": e["tono"],
            "horario": e["horario"], "despacho": e["despacho"], "pagos": e["pagos"],
        },
        "productos": business["productos"].as_array().map(|a| {
            a.iter()
                .map(|p| json!({ "sku": p["sku"], "nombre": p["nombre"], "unidad": p["unidad"] }))
                .collect::<Vec<_>>()
        }),
    });
    let found = customer.and_then(|id| {
        business["clientes"]
            .as_array()?
            .iter()
            .find(|x| x["id"].as_str() == Some(id))
    });
    if let Some(x) = found {
        c["cliente"] =
            json!({ "nombre": x["nombre"], "comuna": x["comuna"], "condicion": x["condicion"] });
    }
    c
}

pub fn cases() -> Result<Vec<Case>, String> {
    let business: Value = serde_json::from_str(BUSINESS).map_err(|e| e.to_string())?;
    let file: Value = serde_json::from_str(CASES).map_err(|e| e.to_string())?;
    cases_from(&business, &file)
}

/// Casos de un archivo que no está en el repositorio (el conjunto real de un negocio, que nunca
/// se publica). Mismo formato que `tools/ia/casos.json`; puede traer su propio «negocio», con la
/// forma de `negocio_de_prueba.json`, y si no lo trae se usa el inventado.
pub fn cases_in(path: &std::path::Path) -> Result<Vec<Case>, String> {
    let text = std::fs::read_to_string(path)
        .map_err(|e| format!("no se pudo leer {}: {e}", path.display()))?;
    let file: Value =
        serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))?;
    let business = if file["negocio"].is_object() {
        file["negocio"].clone()
    } else {
        serde_json::from_str(BUSINESS).map_err(|e| e.to_string())?
    };
    cases_from(&business, &file)
}

fn cases_from(business: &Value, file: &Value) -> Result<Vec<Case>, String> {
    let mut out = Vec::new();
    for c in file["casos"]
        .as_array()
        .ok_or("el archivo de casos no tiene «casos»")?
    {
        let name = c["nombre"].as_str().unwrap_or("").to_string();
        let mut ask = c["pedido"].clone();
        let with_context = c["ficha"] == json!(true) || c["cliente"].is_string();
        let takes = matches!(
            ask["que"].as_str(),
            Some("clasificar" | "extraer" | "borrador")
        );
        if with_context && takes && ask["contexto"].is_null() {
            let mut ctx = context(business, c["cliente"].as_str());
            if c["ficha"] != json!(true) {
                ctx = json!({ "cliente": ctx["cliente"] });
            }
            ask["contexto"] = ctx;
        }
        let ask: IaAsk = serde_json::from_value(ask).map_err(|e| format!("{name}: {e}"))?;
        out.push(Case {
            name,
            ask,
            expect: c["espera"].clone(),
        });
    }
    Ok(out)
}

/// ¿Lo esperado está contenido en lo que llegó? «contiene» busca textos dentro de «texto».
pub fn subset(expected: &Value, actual: &Value, at: &str) -> Result<(), String> {
    match expected {
        Value::Object(o) => {
            for (k, v) in o {
                if k == "contiene" {
                    let text = actual["texto"].as_str().unwrap_or("");
                    for part in v.as_array().map(Vec::as_slice).unwrap_or(&[]) {
                        let part = part.as_str().unwrap_or("");
                        if !text.contains(part) {
                            return Err(format!("{at}texto no contiene «{part}»"));
                        }
                    }
                } else {
                    subset(v, &actual[k], &format!("{at}{k}."))?;
                }
            }
            Ok(())
        }
        Value::Array(a) => {
            let got = actual.as_array().map(Vec::as_slice).unwrap_or(&[]);
            if got.len() != a.len() {
                return Err(format!(
                    "{at} esperaba {} elementos y llegaron {}",
                    a.len(),
                    got.len()
                ));
            }
            a.iter()
                .zip(got)
                .enumerate()
                .try_for_each(|(i, (e, g))| subset(e, g, &format!("{at}{i}.")))
        }
        Value::Number(n) if actual.is_number() => {
            if n.as_f64() == actual.as_f64() {
                Ok(())
            } else {
                Err(format!("{at} esperaba {n} y llegó {actual}"))
            }
        }
        other if other == actual => Ok(()),
        other => Err(format!("{at} esperaba {other} y llegó {actual}")),
    }
}

pub struct Outcome {
    pub name: String,
    pub path: &'static str,
    /// La respuesta ya validada contra el contrato, o por qué no pasó.
    pub reply: Result<IaReply, IaFail>,
    /// Si además acertó lo que el caso espera (solo cuando cumplió el contrato).
    pub hit: Option<Result<(), String>>,
}

/// Corre los casos contra la simulada (`IaMode::Simulado`) o contra un servidor.
pub fn run_cases(
    http: &dyn IaHttp,
    mode: IaMode,
    url: &str,
    key: &str,
    all: Vec<Case>,
) -> Result<Vec<Outcome>, String> {
    let mut out = Vec::new();
    for case in all {
        let call =
            ia_ops::call(mode, url, key, &case.ask).map_err(|e| format!("{}: {e}", case.name))?;
        let reply = ia_ops::run(http, &call);
        let hit = reply.as_ref().ok().map(|r| {
            let seen = serde_json::to_value(&r.result).unwrap_or_default();
            subset(&case.expect, &seen, "")
        });
        out.push(Outcome {
            name: case.name,
            path: call.endpoint.path(),
            reply,
            hit,
        });
    }
    Ok(out)
}

/// Los casos tal como viajan por la red: el cuerpo que envía NÚCLEO y lo que responde la simulada.
/// Con esto se escribe `docs/ia/ejemplos.json` (una prueba revisa que esté al día).
pub fn examples() -> Result<Value, String> {
    let mut out = Vec::new();
    for (i, case) in cases()?.into_iter().enumerate() {
        let id = format!("00000000-0000-7000-8000-{:012}", i + 1);
        let (body, _) = ia_ops::body(&case.ask, &id).map_err(|e| e.to_string())?;
        let path = case.ask.endpoint().path();
        let (status, answer) = ia_sim::answer(path, &body);
        out.push(json!({
            "nombre": case.name, "camino": path, "pedido": body,
            "estado": status, "respuesta": answer,
        }));
    }
    Ok(json!({
        "nota": "Generado desde tools/ia/casos.json con la IA simulada: así viaja cada pedido (lo que envía NÚCLEO) y así debe venir la respuesta. Los datos son inventados. No editar a mano.",
        "ejemplos": out,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use nucleo_app::ia_ops::IaCall;

    struct NoNetwork;
    impl IaHttp for NoNetwork {
        fn send(&self, _: &IaCall) -> Result<(u16, Value), IaFail> {
            panic!("la simulada no usa la red");
        }
    }

    #[test]
    fn la_simulada_cumple_el_contrato_y_acierta_todos_los_casos() {
        let all = run_cases(&NoNetwork, IaMode::Simulado, "", "", cases().unwrap()).unwrap();
        assert!(all.len() >= 19);
        for o in &all {
            let reply = o
                .reply
                .as_ref()
                .unwrap_or_else(|e| panic!("{}: {e}", o.name));
            assert!(reply.avisos.is_empty(), "{}: {:?}", o.name, reply.avisos);
            if let Some(Err(why)) = &o.hit {
                panic!("{}: {why}\n{:?}", o.name, reply.result);
            }
        }
    }

    #[test]
    fn los_casos_de_un_negocio_real_se_leen_de_un_archivo_fuera_del_repositorio() {
        let dir = std::env::temp_dir().join(format!("nucleo-casos-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("conjunto.json");
        let file = json!({
            "negocio": {
                "empresa": { "nombre": "Negocio Propio" },
                "productos": [{ "sku": "ABC-1", "nombre": "Sensor de puerta", "unidad": "un" }],
            },
            "casos": [{
                "nombre": "pedido propio", "ficha": true,
                "pedido": { "que": "extraer", "tipo": "cotizacion", "texto": "necesito 5 sensores de puerta" },
                "espera": { "lineas": [{ "cantidad": 5.0, "sku": "ABC-1" }] },
            }],
        });
        std::fs::write(&path, file.to_string()).unwrap();
        let all = run_cases(
            &NoNetwork,
            IaMode::Simulado,
            "",
            "",
            cases_in(&path).unwrap(),
        )
        .unwrap();
        std::fs::remove_dir_all(&dir).ok();
        assert_eq!(all.len(), 1);
        assert!(matches!(all[0].hit, Some(Ok(()))), "{:?}", all[0].hit);
        assert!(
            cases_in(std::path::Path::new("/no/existe.json"))
                .unwrap_err()
                .contains("no se pudo leer")
        );
    }

    #[test]
    fn ninguna_ficha_de_los_casos_lleva_precios() {
        for case in cases().unwrap() {
            let (body, _) = ia_ops::body(&case.ask, "p").unwrap();
            let ctx = body["contexto"].to_string();
            assert!(!ctx.contains("precio"), "{}: {ctx}", case.name);
        }
    }

    #[test]
    fn el_openapi_nombra_lo_mismo_que_el_programa() {
        use nucleo_app::ia_ops::IaEndpoint::*;
        let api: Value =
            serde_json::from_str(include_str!("../../../docs/ia/openapi.json")).unwrap();
        let paths = api["paths"].as_object().unwrap();
        let all = [
            Salud,
            Clasificar,
            Extraer,
            Borrador,
            SugerirConciliacion,
            FichaEmpresa,
        ];
        assert_eq!(paths.len(), all.len());
        for e in all {
            assert!(paths.contains_key(e.path()), "{}", e.path());
        }
        let s = &api["components"]["schemas"];
        let list = |v: &Value| v["enum"].clone();
        assert_eq!(
            list(&s["ClasificarResultado"]["properties"]["categoria"]),
            json!(ia_ops::CATEGORIES)
        );
        assert_eq!(
            list(&s["ClasificarPedido"]["properties"]["canal"]),
            json!(ia_ops::CHANNELS)
        );
        assert_eq!(
            list(&s["ExtraerPedido"]["properties"]["tipo"]),
            json!(ia_ops::EXTRACT_KINDS)
        );
        assert_eq!(
            list(&s["ExtraerResultado"]["properties"]["cambios"]["items"]["properties"]["campo"]),
            json!(ia_ops::CHANGE_FIELDS)
        );
        assert_eq!(
            s["Meta"]["properties"]["nivel"]["maximum"],
            json!(ia_ops::MAX_LEVEL)
        );
    }

    #[test]
    fn los_ejemplos_del_contrato_estan_al_dia() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../docs/ia/ejemplos.json");
        let fresh = examples().unwrap();
        if std::env::var("IA_ESCRIBIR_EJEMPLOS").is_ok() {
            let text = format!("{}\n", serde_json::to_string_pretty(&fresh).unwrap());
            std::fs::write(path, text).unwrap();
        }
        // Se compara el contenido, no el texto: en Windows los saltos de línea pueden cambiar.
        let saved: Value = std::fs::read_to_string(path)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        assert!(
            saved == fresh,
            "docs/ia/ejemplos.json no está al día: vuelve a generarlo con IA_ESCRIBIR_EJEMPLOS=1 cargo test -p nucleo-tools ia"
        );
    }
}
