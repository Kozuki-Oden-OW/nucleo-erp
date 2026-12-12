//! Servidor de IA de mentira y verificador del contrato (`docs/ia/contrato_api.md`).
//!
//! Uso:
//!   cargo run -p nucleo-tools --bin ia-simulada -- casos [archivo]
//!       Corre los casos de `tools/ia/casos.json` contra la IA simulada, sin red.
//!   cargo run -p nucleo-tools --bin ia-simulada -- servir [puerto]
//!       Atiende el contrato en http://127.0.0.1:<puerto> (8787 si no se indica) con reglas fijas.
//!       Si la variable IA_LLAVE existe, exige esa llave; si no, acepta cualquiera.
//!   cargo run -p nucleo-tools --bin ia-simulada -- verificar <dirección> [archivo]
//!       Corre los mismos casos contra un servidor real y dice cuáles cumplen el contrato y cuáles
//!       además aciertan. La llave se lee de la variable IA_LLAVE (no se escribe en la línea de
//!       comandos para que no quede en el historial).
//!
//! Sin `archivo`, los datos son del negocio inventado de `tools/ia/negocio_de_prueba.json`. Con
//! `archivo` se usa un conjunto propio (por ejemplo el real y anonimizado de un negocio), que vive
//! fuera del repositorio: este repositorio es público y ese material no se sube nunca.

use nucleo_app::ia_ops::{self, IaCall, IaFail, IaHttp, IaMode, UreqIa};
use nucleo_app::ia_sim;
use nucleo_tools::ia::{Case, Outcome, cases, cases_in, run_cases};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::process::ExitCode;
use std::time::Duration;

const MAX_BODY: usize = 200_000;

struct NoNetwork;
impl IaHttp for NoNetwork {
    fn send(&self, _: &IaCall) -> Result<(u16, Value), IaFail> {
        Err(IaFail {
            kind: ia_ops::IaFailKind::Red,
            message: "la simulada no usa la red".into(),
        })
    }
}

fn report(all: &[Outcome]) -> ExitCode {
    let (mut conform, mut hits, mut tokens, mut ms) = (0, 0, 0i64, 0i64);
    for o in all {
        let line = match (&o.reply, &o.hit) {
            (Err(e), _) => format!("NO CUMPLE  {e}"),
            (Ok(r), hit) => {
                conform += 1;
                tokens += r.meta.tokens_entrada + r.meta.tokens_salida;
                ms += r.meta.total_ms;
                let quality = match hit {
                    Some(Ok(())) => {
                        hits += 1;
                        "acierta".to_string()
                    }
                    Some(Err(why)) => format!("no acierta: {why}"),
                    None => String::new(),
                };
                let notes = if r.avisos.is_empty() {
                    String::new()
                } else {
                    format!(" · NÚCLEO descartó: {}", r.avisos.join("; "))
                };
                format!(
                    "cumple · nivel {} · {} ms · {quality}{notes}",
                    r.meta.nivel, r.meta.total_ms
                )
            }
        };
        println!("{:<26} {:<58} {line}", o.path, o.name);
    }
    let n = all.len();
    println!(
        "\n{conform} de {n} cumplen el contrato · {hits} de {n} aciertan · {tokens} tokens · {ms} ms en total"
    );
    if conform == n {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}

fn reply(stream: &mut TcpStream, status: u16, body: &Value) {
    let text = body.to_string();
    let _ = write!(
        stream,
        "HTTP/1.1 {status} -\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}",
        text.len()
    );
}

fn error(code: &str, message: &str) -> Value {
    json!({ "error": { "codigo": code, "mensaje": message } })
}

fn handle(mut stream: TcpStream, key: Option<&str>) -> std::io::Result<String> {
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut first = String::new();
    reader.read_line(&mut first)?;
    let mut parts = first.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let path = parts.next().unwrap_or("").to_string();
    let (mut length, mut auth, mut pedido) = (0usize, String::new(), String::new());
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? == 0 || line.trim_end().is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            match k.trim().to_lowercase().as_str() {
                "content-length" => length = v.trim().parse().unwrap_or(0),
                "authorization" => auth = v.trim().to_string(),
                "x-nucleo-pedido" => pedido = v.trim().to_string(),
                _ => {}
            }
        }
    }
    if length > MAX_BODY {
        reply(
            &mut stream,
            413,
            &error("pedido_invalido", "el pedido es demasiado grande"),
        );
        return Ok(format!("{method} {path} → 413"));
    }
    let mut raw = vec![0u8; length];
    reader.read_exact(&mut raw)?;
    let sent = auth.strip_prefix("Bearer ").unwrap_or("");
    let key_state = match key {
        _ if sent.is_empty() => "ausente",
        Some(k) if k != sent => "invalida",
        _ => "valida",
    };
    let health = path == "/ia/salud";
    let (status, answer) = if health != (method == "GET") || (!health && method != "POST") {
        (405, error("no_existe", "ese camino no acepta ese método"))
    } else if !health && key_state != "valida" {
        (
            401,
            error("llave_invalida", "el servidor no reconoce la llave"),
        )
    } else {
        let body = if health {
            json!({ "contrato": ia_ops::CONTRACT, "pedido": pedido })
        } else {
            serde_json::from_slice(&raw).unwrap_or(Value::Null)
        };
        ia_sim::respond(&path, &body, key_state)
    };
    reply(&mut stream, status, &answer);
    // Lo único que se anota: camino y resultado. Nada del contenido.
    Ok(format!("{method} {path} → {status}"))
}

fn serve(port: u16) -> ExitCode {
    let listener = match TcpListener::bind(("127.0.0.1", port)) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("no se pudo abrir el puerto {port}: {e}");
            return ExitCode::FAILURE;
        }
    };
    let key = std::env::var("IA_LLAVE").ok().filter(|k| !k.is_empty());
    println!(
        "IA simulada ({}) en http://127.0.0.1:{port} · {} · Ctrl+C para detener",
        ia_sim::VERSION,
        if key.is_some() {
            "exige la llave de IA_LLAVE"
        } else {
            "acepta cualquier llave"
        }
    );
    for stream in listener.incoming().flatten() {
        let key = key.clone();
        std::thread::spawn(move || match handle(stream, key.as_deref()) {
            Ok(line) => println!("{line}"),
            Err(e) => eprintln!("conexión cortada: {e}"),
        });
    }
    ExitCode::SUCCESS
}

/// Los casos del repositorio (inventados) o los del archivo que se indique.
fn load(path: Option<&String>) -> Result<Vec<Case>, String> {
    match path {
        Some(p) => cases_in(std::path::Path::new(p)),
        None => cases(),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let outcome = match args.first().map(String::as_str) {
        Some("casos") => {
            load(args.get(1)).and_then(|all| run_cases(&NoNetwork, IaMode::Simulado, "", "", all))
        }
        Some("servir") => {
            let port = args.get(1).and_then(|p| p.parse().ok()).unwrap_or(8787);
            return serve(port);
        }
        Some("verificar") => {
            let Some(url) = args.get(1) else {
                eprintln!("falta la dirección: ia-simulada verificar https://servidor");
                return ExitCode::FAILURE;
            };
            let url = match ia_ops::server_url(url) {
                Ok(u) => u,
                Err(e) => {
                    eprintln!("{e}");
                    return ExitCode::FAILURE;
                }
            };
            let key = std::env::var("IA_LLAVE").unwrap_or_default();
            if key.is_empty() {
                eprintln!("falta la llave: ponla en la variable IA_LLAVE");
                return ExitCode::FAILURE;
            }
            load(args.get(2))
                .and_then(|all| run_cases(&UreqIa::default(), IaMode::Local, &url, &key, all))
        }
        _ => {
            eprintln!(
                "uso: ia-simulada casos [archivo] | servir [puerto] | verificar <dirección> [archivo]"
            );
            return ExitCode::FAILURE;
        }
    };
    match outcome {
        Ok(all) => report(&all),
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
