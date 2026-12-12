//! IA de NÚCLEO (D-IA-01): lo que NÚCLEO garantiza por programa aunque el modelo se equivoque.
//! Apagada no cambia nada; encenderla es de la persona y con aviso; lo que vuelve del servidor se
//! valida contra el contrato; precios, códigos y contrapartes inventados no pasan; y una falla del
//! servidor es «sin IA», nunca un error de la tarea. Todas las pruebas usan datos inventados.

use nucleo_app::ia_ops::{
    self, Borrador, Candidato, Clasificar, Conciliacion, Extraer, FichaEmpresa, Fuente, IaAsk,
    IaCall, IaEndpoint, IaFail, IaFailKind, IaHttp, IaMode, IaResult, IaSetup, Movimiento,
    Pregunta, UreqIa,
};
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore, ia_sim};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

const KEY: &str = "nia_prueba_0123456789abcdefghijklmnop";

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Ferretería El Roble", BusinessProfile::Empresa)
        .unwrap();
    let s = app.open_company(&c.company.uid).unwrap();
    (data, app, s)
}

fn simulated(s: &mut CompanySession) {
    s.ia_save(&IaSetup {
        mode: IaMode::Simulado,
        ..Default::default()
    })
    .unwrap();
}

fn local(s: &mut CompanySession, url: &str) {
    s.ia_save(&IaSetup {
        mode: IaMode::Local,
        url: url.into(),
        key: KEY.into(),
        consent: true,
    })
    .unwrap();
}

/// Transporte que no debe usarse (modo simulado) o que devuelve lo que se le diga.
struct Fixed(Result<(u16, Value), IaFail>);
impl IaHttp for Fixed {
    fn send(&self, _: &IaCall) -> Result<(u16, Value), IaFail> {
        self.0.clone()
    }
}
struct NoNetwork;
impl IaHttp for NoNetwork {
    fn send(&self, _: &IaCall) -> Result<(u16, Value), IaFail> {
        panic!("el modo simulado no usa la red");
    }
}

fn products() -> Value {
    json!({
        "empresa": { "nombre": "Ferretería El Roble" },
        "cliente": { "nombre": "Marta Ríos" },
        "productos": [
            { "sku": "TAL-13", "nombre": "Taladro percutor 13 mm" },
            { "sku": "BRO-06", "nombre": "Broca concreto 6 mm" },
        ],
    })
}

fn quote(text: &str) -> IaAsk {
    IaAsk::Extraer(Extraer {
        tipo: "cotizacion".into(),
        texto: text.into(),
        contexto: products(),
    })
}

/// Respuesta con la forma del contrato para el pedido `call`, con el resultado que se indique.
fn envelope(call: &IaCall, resultado: Value) -> Value {
    json!({
        "contrato": 1, "pedido": call.pedido, "nivel": 4,
        "tokens": { "entrada": 120, "salida": 40 }, "latencia_ms": 350, "resultado": resultado,
    })
}

#[test]
fn apagada_de_fabrica_no_prepara_ningun_pedido() {
    let (_d, _a, s) = session();
    let st = s.ia_status().unwrap();
    assert_eq!(st.mode, IaMode::Apagado);
    assert!(!st.has_key);
    let ask = IaAsk::Clasificar(Clasificar {
        canal: "correo".into(),
        texto: "Necesito una cotización".into(),
        ..Default::default()
    });
    assert!(s.ia_plan(&ask).unwrap().is_none());
    let e = s.ia_probe_plan().unwrap_err();
    assert!(e.to_string().contains("está apagada"), "{e}");
}

#[test]
fn encender_la_ia_es_de_la_persona_y_con_aviso() {
    let (_d, _a, mut s) = session();
    let mut setup = IaSetup {
        mode: IaMode::Local,
        url: "https://ia.ejemplo.cl/".into(),
        key: KEY.into(),
        consent: false,
    };
    // El agente no la configura.
    s.set_via_agent(true);
    let e = s.ia_save(&setup).unwrap_err();
    assert!(e.to_string().contains("la configura la persona"), "{e}");
    s.set_via_agent(false);
    // Sin leer el aviso no se enciende.
    let e = s.ia_save(&setup).unwrap_err();
    assert!(e.to_string().contains("leíste el aviso"), "{e}");
    assert_eq!(s.ia_status().unwrap().mode, IaMode::Apagado);
    setup.consent = true;
    let st = s.ia_save(&setup).unwrap();
    assert_eq!(st.mode, IaMode::Local);
    assert_eq!(st.url, "https://ia.ejemplo.cl");
    assert!(st.consent_at.is_some() && !st.needs_consent);
    // La llave no vuelve: solo sus últimos cuatro caracteres.
    assert_eq!(st.key_hint, "mnop");
    assert!(!serde_json::to_string(&st).unwrap().contains(KEY));
    // Si cambia el servidor, el aviso se acepta de nuevo.
    let e = s
        .ia_save(&IaSetup {
            mode: IaMode::Local,
            url: "https://otro.ejemplo.cl".into(),
            ..Default::default()
        })
        .unwrap_err();
    assert!(e.to_string().contains("leíste el aviso"), "{e}");
    // Quitar la llave la apaga.
    let st = s.ia_disconnect().unwrap();
    assert_eq!(st.mode, IaMode::Apagado);
    assert!(!st.has_key);
}

#[test]
fn la_direccion_del_servidor_va_cifrada_salvo_en_casa() {
    for ok in [
        "https://ia.nucleoerp.cl",
        "https://ia.nucleoerp.cl:8443/v1",
        "http://localhost:8787",
        "http://127.0.0.1:8787",
        "http://100.101.102.103:8000",
        "http://servidor-ia.tail1234.ts.net",
    ] {
        assert!(ia_ops::server_url(ok).is_ok(), "{ok}");
    }
    for bad in [
        "ia.nucleoerp.cl",
        "http://ia.nucleoerp.cl",
        "http://192.168.1.20:8000",
        "http://100.20.1.1",
        "https://usuario:clave@ia.nucleoerp.cl",
        "https://ia.nucleoerp.cl/?llave=1",
        "https://ia.nucleoerp.cl:0",
        "ftp://ia.nucleoerp.cl",
    ] {
        assert!(ia_ops::server_url(bad).is_err(), "{bad}");
    }
    let (_d, _a, mut s) = session();
    let e = s
        .ia_save(&IaSetup {
            mode: IaMode::Local,
            url: "https://ia.ejemplo.cl".into(),
            key: "sk-ant-otra-cosa-que-no-es-de-nucleo-0000".into(),
            consent: true,
        })
        .unwrap_err();
    assert!(e.to_string().contains("nia_"), "{e}");
}

#[test]
fn antes_de_salir_se_tapan_tarjetas_y_claves() {
    let (t, n) = ia_ops::redact(
        "Pagué con la tarjeta 4539 1488 0343 6467 y mi clave: Roble2026! RUT 76.123.456-7, fono +56 9 8765 4321",
    );
    assert_eq!(n, 2);
    assert!(
        t.contains("[tarjeta]") && t.contains("clave: [oculto]"),
        "{t}"
    );
    assert!(!t.contains("4539") && !t.contains("Roble2026"), "{t}");
    // RUT y teléfono no son secretos: se necesitan para trabajar.
    assert!(
        t.contains("76.123.456-7") && t.contains("+56 9 8765 4321"),
        "{t}"
    );
    // Una palabra «clave» sin valor no tapa nada.
    assert_eq!(ia_ops::redact("la palabra clave del aviso").1, 0);

    let (_d, _a, mut s) = session();
    simulated(&mut s);
    let call = s
        .ia_plan(&IaAsk::Clasificar(Clasificar {
            canal: "whatsapp".into(),
            texto: "mi contraseña es Secreta123 y quiero cotizar".into(),
            contexto: json!({ "cliente": { "nota": "pin: 4321" } }),
            ..Default::default()
        }))
        .unwrap()
        .unwrap();
    assert_eq!(call.redacted, 2);
    let sent = call.body.to_string();
    assert!(
        !sent.contains("Secreta123") && !sent.contains("4321"),
        "{sent}"
    );
    assert_eq!(call.body["contrato"], json!(1));
    assert_eq!(call.body["pedido"], json!(call.pedido));
}

#[test]
fn un_pedido_lleva_solo_lo_necesario() {
    let (_d, _a, mut s) = session();
    simulated(&mut s);
    // El texto largo se recorta y se avisa.
    let long = "palabra ".repeat(3_000);
    let call = s
        .ia_plan(&IaAsk::Clasificar(Clasificar {
            canal: "correo".into(),
            texto: long,
            ..Default::default()
        }))
        .unwrap()
        .unwrap();
    assert_eq!(call.body["truncado"], json!(true));
    assert!(call.body["texto"].as_str().unwrap().chars().count() <= 8_000);
    // Una ficha enorme no sale: las fichas van resumidas.
    let e = s
        .ia_plan(&IaAsk::Extraer(Extraer {
            tipo: "cotizacion".into(),
            texto: "2 taladros".into(),
            contexto: json!({ "productos": vec![json!({ "sku": "X", "nombre": "y".repeat(200) }); 100] }),
        }))
        .unwrap_err();
    assert!(e.to_string().contains("demasiado grande"), "{e}");
    // Canal o tipo desconocido: no sale.
    let e = s
        .ia_plan(&IaAsk::Clasificar(Clasificar {
            canal: "telegram".into(),
            texto: "hola".into(),
            ..Default::default()
        }))
        .unwrap_err();
    assert!(e.to_string().contains("el canal"), "{e}");
}

#[test]
fn el_simulado_responde_el_contrato_completo_sin_red() {
    let (_d, _a, mut s) = session();
    simulated(&mut s);
    let run = |s: &CompanySession, ask: IaAsk| {
        let call = s.ia_plan(&ask).unwrap().unwrap();
        ia_ops::run(&NoNetwork, &call).unwrap()
    };

    let r = run(
        &s,
        IaAsk::Clasificar(Clasificar {
            canal: "correo".into(),
            asunto: "Cotización urgente".into(),
            texto: "Hola, necesito el precio de 4 taladros, lo antes posible.".into(),
            ..Default::default()
        }),
    );
    let IaResult::Clasificar(c) = &r.result else {
        panic!("{r:?}")
    };
    assert_eq!(
        (c.categoria.as_str(), c.urgencia.as_str(), c.proceso),
        ("cotizacion", "alta", Some(6))
    );
    assert_eq!(r.meta.nivel, 0);

    let r = run(
        &s,
        quote(
            "Hola, necesito cotizar 4 taladros percutor 13 mm y 20 brocas de concreto 6 mm, además de 3 escaleras",
        ),
    );
    let IaResult::Extraer(x) = &r.result else {
        panic!("{r:?}")
    };
    let got: Vec<(f64, Option<&str>)> = x
        .lineas
        .iter()
        .map(|l| (l.cantidad, l.sku.as_deref()))
        .collect();
    assert_eq!(
        got,
        vec![(4.0, Some("TAL-13")), (20.0, Some("BRO-06")), (3.0, None)],
        "{x:?}"
    );
    assert!(x.faltantes.is_empty());

    let r = run(
        &s,
        IaAsk::Extraer(Extraer {
            tipo: "datos_cliente".into(),
            texto: "Razón social: Constructora Los Aromos SpA\nRUT: 76.123.456-0\nGiro: Construcción\nDirección: Av. Central 100\nComuna: Ñuñoa\ncontacto@aromos.cl".into(),
            ..Default::default()
        }),
    );
    let IaResult::Extraer(x) = &r.result else {
        panic!("{r:?}")
    };
    assert_eq!(x.cliente.nombre, "Constructora Los Aromos SpA");
    assert_eq!(x.cliente.correo, "contacto@aromos.cl");
    assert_eq!(x.cliente.comuna, "Ñuñoa");

    // Una pregunta ya aprobada se responde con ese texto, sin redactar nada (nivel 1).
    let r = run(
        &s,
        IaAsk::Borrador(Borrador {
            canal: "whatsapp".into(),
            mensaje: "hola, hacen despacho a regiones?".into(),
            aprobadas: vec![Pregunta {
                pregunta: "¿Hacen despacho a regiones?".into(),
                respuesta: "Sí, despachamos a todo Chile por Bluexpress.".into(),
            }],
            ..Default::default()
        }),
    );
    let IaResult::Borrador(b) = &r.result else {
        panic!("{r:?}")
    };
    assert_eq!(r.meta.nivel, 1);
    assert_eq!(b.texto, "Sí, despachamos a todo Chile por Bluexpress.");
    assert!(!b.bloqueado);

    // Con hechos: la plantilla los repite y nada queda sin respaldo.
    let r = run(
        &s,
        IaAsk::Borrador(Borrador {
            canal: "correo".into(),
            mensaje: "¿Cuánto vale el taladro?".into(),
            hechos: vec![
                "El taladro percutor 13 mm vale $ 54.990 con IVA".into(),
                "Hay 12 en stock".into(),
            ],
            contexto: products(),
            ..Default::default()
        }),
    );
    let IaResult::Borrador(b) = &r.result else {
        panic!("{r:?}")
    };
    assert!(
        b.texto.starts_with("Hola Marta, gracias por escribirnos."),
        "{}",
        b.texto
    );
    assert!(b.texto.contains("$ 54.990") && !b.bloqueado, "{b:?}");

    let r = run(
        &s,
        IaAsk::SugerirConciliacion(Conciliacion {
            movimiento: Movimiento {
                fecha: "2026-12-10".into(),
                monto: 119_000,
                glosa: "TRANSF DE CONSTRUCTORA AROMOS".into(),
                tipo: "abono".into(),
            },
            candidatos: vec![
                Candidato {
                    id: "VEN-000101".into(),
                    tipo: "venta".into(),
                    nombre: "Constructora Los Aromos SpA".into(),
                    monto: 119_000,
                    ..Default::default()
                },
                Candidato {
                    id: "VEN-000102".into(),
                    tipo: "venta".into(),
                    nombre: "Marta Ríos".into(),
                    monto: 119_000,
                    ..Default::default()
                },
            ],
        }),
    );
    let IaResult::SugerirConciliacion(g) = &r.result else {
        panic!("{r:?}")
    };
    assert_eq!(g.candidato.as_deref(), Some("VEN-000101"));
    assert!(g.exacto);

    let r = run(
        &s,
        IaAsk::FichaEmpresa(FichaEmpresa {
            fuentes: vec![Fuente {
                tipo: "web".into(),
                titulo: "Inicio".into(),
                texto: "Ferretería El Roble vende herramientas en Ñuñoa. Atendemos de lunes a viernes de 9 a 18 horas. Despacho a todo Chile. Pago con transferencia o Webpay.".into(),
            }],
            ficha_actual: json!({ "rubro": "Ferretería" }),
        }),
    );
    let IaResult::FichaEmpresa(f) = &r.result else {
        panic!("{r:?}")
    };
    assert_eq!(f.ficha.rubro, "Ferretería");
    assert!(
        f.ficha.horario.contains("lunes") && f.ficha.pagos.contains("Webpay"),
        "{f:?}"
    );
    assert_eq!(f.pendientes, vec!["tono"]);
}

#[test]
fn lo_que_no_cumple_el_contrato_se_descarta() {
    let (_d, _a, mut s) = session();
    simulated(&mut s);
    let ask = IaAsk::Clasificar(Clasificar {
        canal: "correo".into(),
        texto: "Necesito una cotización".into(),
        ..Default::default()
    });
    let call = s.ia_plan(&ask).unwrap().unwrap();
    let good = json!({ "categoria": "cotizacion", "confianza": 0.8, "urgencia": "normal", "proceso": 6, "motivo": "pide precio" });
    assert!(ia_ops::check(&call, &envelope(&call, good.clone())).is_ok());

    let mut cases: Vec<(Value, &str)> = Vec::new();
    for (key, value, why) in [
        ("categoria", json!("venta_segura"), "categoria"),
        ("confianza", json!(1.4), "confianza"),
        ("confianza", json!("alta"), "confianza"),
        ("urgencia", json!("inmediata"), "urgencia"),
        ("proceso", json!(27), "proceso"),
    ] {
        let mut r = good.clone();
        r[key] = value;
        cases.push((envelope(&call, r), why));
    }
    let mut other = envelope(&call, good.clone());
    other["pedido"] = json!("otro-pedido");
    cases.push((other, "no corresponde a este pedido"));
    let mut level = envelope(&call, good.clone());
    level["nivel"] = json!(9);
    cases.push((level, "nivel"));
    let mut tokens = envelope(&call, good);
    tokens["tokens"] = json!({ "entrada": -1, "salida": 2 });
    cases.push((tokens, "tokens.entrada"));
    cases.push((json!({ "contrato": 1, "pedido": call.pedido, "nivel": 0, "tokens": { "entrada": 1, "salida": 1 }, "latencia_ms": 1 }), "resultado"));
    for (v, why) in cases {
        let e = ia_ops::check(&call, &v).unwrap_err();
        assert_eq!(e.kind, IaFailKind::Contrato, "{v}");
        assert!(e.message.contains(why), "{} / {why}", e.message);
    }
}

#[test]
fn la_ia_no_pone_precios_ni_inventa_codigos_ni_rut() {
    let (_d, _a, mut s) = session();
    simulated(&mut s);
    let call = s.ia_plan(&quote("2 taladros y 1 sierra")).unwrap().unwrap();
    let r = json!({
        "lineas": [
            { "descripcion": "Taladro percutor", "cantidad": 2, "sku": "tal-13", "precio": 1, "total": 2 },
            { "descripcion": "Sierra circular", "cantidad": 1, "sku": "SIE-99" },
            { "descripcion": "", "cantidad": 5 },
            { "descripcion": "Guantes", "cantidad": -3 },
        ],
        "cliente": { "nombre": "Marta Ríos", "rut": "12.345.678-9", "correo": "marta arroba correo" },
        "descuento": 15, "faltantes": [],
    });
    let reply = ia_ops::check(&call, &envelope(&call, r)).unwrap();
    let IaResult::Extraer(x) = &reply.result else {
        panic!("{reply:?}")
    };
    assert_eq!(x.lineas.len(), 2);
    assert_eq!(x.lineas[0].sku.as_deref(), Some("tal-13"));
    assert_eq!(
        x.lineas[1].sku, None,
        "un código que NÚCLEO no envió no pasa"
    );
    assert_eq!(
        (x.cliente.rut.as_str(), x.cliente.correo.as_str()),
        ("", "")
    );
    // Lo leído no tiene dónde guardar un precio; y queda el aviso para corregir el servidor.
    let seen = serde_json::to_string(&reply.result).unwrap();
    assert!(
        !seen.contains("precio") && !seen.contains("descuento") && !seen.contains("total"),
        "{seen}"
    );
    let all = reply.avisos.join(" | ");
    for part in [
        "campos de precio",
        "SIE-99",
        "RUT",
        "correo",
        "cantidad no válida",
    ] {
        assert!(all.contains(part), "{all}");
    }
}

#[test]
fn un_borrador_con_cifras_o_enlaces_sin_respaldo_queda_bloqueado() {
    let (_d, _a, mut s) = session();
    simulated(&mut s);
    let ask = IaAsk::Borrador(Borrador {
        canal: "whatsapp".into(),
        mensaje: "¿Cuánto sale el taladro y dónde lo veo?".into(),
        hechos: vec![
            "Taladro percutor 13 mm: 54990 pesos con IVA".into(),
            "Ficha: https://elroble.ejemplo.cl/taladro".into(),
        ],
        ..Default::default()
    });
    let call = s.ia_plan(&ask).unwrap().unwrap();
    let draft = |texto: &str| {
        let v = envelope(&call, json!({ "texto": texto, "confianza": 0.7 }));
        match ia_ops::check(&call, &v).unwrap().result {
            IaResult::Borrador(b) => b,
            other => panic!("{other:?}"),
        }
    };
    // La misma cifra escrita de otra forma y el mismo sitio: pasa.
    let b = draft(
        "Hola, el taladro vale $54.990 con IVA. Lo ves en www.elroble.ejemplo.cl/taladro. Llevamos 15 años en Ñuñoa.",
    );
    assert!(!b.bloqueado, "{b:?}");
    // Precio inventado, descuento inventado y un enlace que nadie entregó: bloqueado.
    let b = draft(
        "Hola, te lo dejo en $49.990 con 10% de descuento, o 45 mil al contado. Paga aquí: https://pagos-rapidos.ejemplo.com/x",
    );
    assert!(b.bloqueado);
    assert_eq!(b.cifras_sin_respaldo, vec!["49.990", "10", "45"], "{b:?}");
    assert_eq!(
        b.enlaces_sin_respaldo,
        vec!["https://pagos-rapidos.ejemplo.com/x"]
    );
    // Texto vacío o sin confianza: fuera del contrato.
    for r in [
        json!({ "texto": "  ", "confianza": 0.5 }),
        json!({ "texto": "Hola" }),
    ] {
        assert!(ia_ops::check(&call, &envelope(&call, r)).is_err());
    }
}

#[test]
fn la_conciliacion_solo_puede_elegir_entre_lo_enviado() {
    let (_d, _a, mut s) = session();
    simulated(&mut s);
    let ask = IaAsk::SugerirConciliacion(Conciliacion {
        movimiento: Movimiento {
            fecha: "2026-12-10".into(),
            monto: 50_000,
            glosa: "TRANSF".into(),
            tipo: "abono".into(),
        },
        candidatos: vec![
            Candidato {
                id: "VEN-1".into(),
                monto: 50_000,
                ..Default::default()
            },
            Candidato {
                id: "VEN-2".into(),
                monto: 48_000,
                ..Default::default()
            },
        ],
    });
    let call = s.ia_plan(&ask).unwrap().unwrap();
    let e = ia_ops::check(
        &call,
        &envelope(&call, json!({ "candidato": "VEN-999", "confianza": 0.9 })),
    )
    .unwrap_err();
    assert!(e.message.contains("no estaba entre los enviados"), "{e}");
    let reply = ia_ops::check(
        &call,
        &envelope(&call, json!({ "candidato": "VEN-2", "confianza": 0.6 })),
    )
    .unwrap();
    let IaResult::SugerirConciliacion(g) = &reply.result else {
        panic!("{reply:?}")
    };
    assert!(!g.exacto);
    assert!(
        reply.avisos[0].contains("no es igual"),
        "{:?}",
        reply.avisos
    );
    let reply = ia_ops::check(
        &call,
        &envelope(&call, json!({ "candidato": null, "confianza": 0.1 })),
    )
    .unwrap();
    assert!(matches!(reply.result, IaResult::SugerirConciliacion(ref g) if g.candidato.is_none()));
    // Sin candidatos o con identificadores repetidos, el pedido no sale.
    let dup = IaAsk::SugerirConciliacion(Conciliacion {
        movimiento: Movimiento {
            monto: 1,
            tipo: "cargo".into(),
            ..Default::default()
        },
        candidatos: vec![
            Candidato {
                id: "A".into(),
                ..Default::default()
            },
            Candidato {
                id: "A".into(),
                ..Default::default()
            },
        ],
    });
    assert!(s.ia_plan(&dup).is_err());
}

#[test]
fn una_falla_del_servidor_es_sin_ia_y_dice_que_hacer() {
    let (_d, _a, mut s) = session();
    local(&mut s, "https://ia.ejemplo.cl");
    let ask = IaAsk::Clasificar(Clasificar {
        canal: "correo".into(),
        texto: "Necesito una cotización".into(),
        ..Default::default()
    });
    let call = s.ia_plan(&ask).unwrap().unwrap();
    let err =
        |status: u16, body: Value| ia_ops::run(&Fixed(Ok((status, body))), &call).unwrap_err();
    assert_eq!(err(401, json!({})).kind, IaFailKind::Llave);
    assert_eq!(
        err(429, json!({ "error": { "codigo": "sin_cupo" } })).kind,
        IaFailKind::Cupo
    );
    assert_eq!(err(402, json!({})).kind, IaFailKind::Cupo);
    assert_eq!(err(503, json!({})).kind, IaFailKind::Ocupado);
    assert_eq!(err(429, json!({})).kind, IaFailKind::Ocupado);
    assert_eq!(err(426, json!({})).kind, IaFailKind::Contrato);
    assert_eq!(err(302, json!({})).kind, IaFailKind::Servidor);
    let e = err(
        400,
        json!({ "error": { "codigo": "pedido_invalido", "mensaje": "falta «texto»" } }),
    );
    assert_eq!(e.kind, IaFailKind::Pedido);
    assert!(e.message.contains("falta «texto»"), "{e}");
    assert_eq!(err(200, json!({ "hola": 1 })).kind, IaFailKind::Contrato);
    let net = IaFail {
        kind: IaFailKind::Red,
        message: "sin conexión".into(),
    };
    assert_eq!(
        ia_ops::run(&Fixed(Err(net)), &call).unwrap_err().kind,
        IaFailKind::Red
    );
}

/* ───────────── Modo «local» contra un servidor de verdad (en este mismo computador) ───────────── */

/// Método, camino y cabeceras de cada pedido que llegó.
type Request = (String, String, Vec<(String, String)>);

#[derive(Default)]
struct Seen {
    requests: Vec<Request>,
}

/// Servidor HTTP mínimo que responde con la IA simulada y anota lo que recibió.
fn server(connections: usize, override_status: Option<u16>) -> (String, Arc<Mutex<Seen>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Seen::default()));
    let log = seen.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming().take(connections) {
            let mut stream = stream.unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut first = String::new();
            reader.read_line(&mut first).unwrap();
            let mut parts = first.split_whitespace();
            let (method, path) = (
                parts.next().unwrap_or("").to_string(),
                parts.next().unwrap_or("").to_string(),
            );
            let mut headers = Vec::new();
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                let line = line.trim_end();
                if line.is_empty() {
                    break;
                }
                if let Some((k, v)) = line.split_once(':') {
                    headers.push((k.trim().to_lowercase(), v.trim().to_string()));
                }
            }
            let header = |name: &str| {
                headers
                    .iter()
                    .find(|(k, _)| k == name)
                    .map(|(_, v)| v.clone())
                    .unwrap_or_default()
            };
            let len: usize = header("content-length").parse().unwrap_or(0);
            let mut raw = vec![0u8; len];
            reader.read_exact(&mut raw).unwrap();
            let mut body: Value = serde_json::from_slice(&raw).unwrap_or_else(|_| json!({}));
            if method == "GET" {
                body = json!({ "contrato": 1, "pedido": header("x-nucleo-pedido") });
            }
            let key_ok = header("authorization") == format!("Bearer {KEY}");
            let (status, answer) = match override_status {
                Some(code) => (
                    code,
                    json!({ "error": { "codigo": "ocupado", "mensaje": "prueba" } }),
                ),
                None if !key_ok && path != "/ia/salud" => (
                    401,
                    json!({ "error": { "codigo": "llave_invalida", "mensaje": "llave" } }),
                ),
                None => ia_sim::respond(&path, &body, if key_ok { "valida" } else { "invalida" }),
            };
            log.lock().unwrap().requests.push((method, path, headers));
            let text = answer.to_string();
            let extra = if status == 302 {
                "Location: http://127.0.0.1:9/otro\r\n"
            } else {
                ""
            };
            write!(stream, "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\n{extra}Content-Length: {}\r\nConnection: close\r\n\r\n{text}", text.len()).unwrap();
        }
    });
    (url, seen)
}

#[test]
fn el_modo_local_habla_el_contrato_por_la_red() {
    let (url, seen) = server(3, None);
    let (_d, _a, mut s) = session();
    local(&mut s, &url);
    let http = UreqIa::default();

    let calls = s.ia_probe_plan().unwrap();
    assert_eq!(
        calls.iter().map(|c| c.endpoint).collect::<Vec<_>>(),
        vec![IaEndpoint::Salud, IaEndpoint::Clasificar]
    );
    let check = ia_ops::probe(&http, &calls);
    assert!(check.ok, "{check:?}");
    assert_eq!(check.version, ia_sim::VERSION);
    assert!(check.message.contains("«cotizacion»"), "{}", check.message);
    let st = s.ia_checked(&check).unwrap();
    assert!(st.checked_at.is_some() && st.check.unwrap().ok);

    let call = s
        .ia_plan(&quote("3 brocas concreto 6 mm"))
        .unwrap()
        .unwrap();
    let reply = ia_ops::run(&http, &call).unwrap();
    assert!(
        matches!(&reply.result, IaResult::Extraer(x) if x.lineas[0].sku.as_deref() == Some("BRO-06"))
    );

    let seen = seen.lock().unwrap();
    let shape: Vec<(&str, &str)> = seen
        .requests
        .iter()
        .map(|r| (r.0.as_str(), r.1.as_str()))
        .collect();
    assert_eq!(
        shape,
        vec![
            ("GET", "/ia/salud"),
            ("POST", "/ia/clasificar"),
            ("POST", "/ia/extraer")
        ]
    );
    for (_, _, headers) in &seen.requests {
        let get = |n: &str| {
            headers
                .iter()
                .find(|(k, _)| k == n)
                .map(|(_, v)| v.as_str())
                .unwrap_or("")
        };
        assert_eq!(get("authorization"), format!("Bearer {KEY}"));
        assert_eq!(get("x-nucleo-contrato"), "1");
        assert_eq!(get("x-nucleo-pedido").len(), 36);
        assert!(get("user-agent").starts_with("NucleoERP/"));
    }
}

#[test]
fn servidor_ocupado_caido_o_que_redirige_no_detiene_nada() {
    let (_d, _a, mut s) = session();
    let http = UreqIa::default();
    let ask = IaAsk::Clasificar(Clasificar {
        canal: "correo".into(),
        texto: "Necesito una cotización".into(),
        ..Default::default()
    });

    let (url, _) = server(1, Some(503));
    local(&mut s, &url);
    let call = s.ia_plan(&ask).unwrap().unwrap();
    assert_eq!(
        ia_ops::run(&http, &call).unwrap_err().kind,
        IaFailKind::Ocupado
    );

    // No sigue redirecciones: la llave no se entrega a otro sitio.
    let (url, seen) = server(1, Some(302));
    local(&mut s, &url);
    let call = s.ia_plan(&ask).unwrap().unwrap();
    assert_eq!(
        ia_ops::run(&http, &call).unwrap_err().kind,
        IaFailKind::Servidor
    );
    assert_eq!(seen.lock().unwrap().requests.len(), 1);

    // Nadie escucha en esa dirección.
    let free = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap();
    local(&mut s, &format!("http://{free}"));
    let calls = s.ia_probe_plan().unwrap();
    let check = ia_ops::probe(&http, &calls);
    assert!(!check.ok);
    assert!(
        check.message.contains("NÚCLEO sigue sin IA"),
        "{}",
        check.message
    );
}

#[test]
fn con_una_llave_que_el_servidor_no_conoce_la_prueba_lo_dice() {
    let (url, _) = server(1, None);
    let (_d, _a, mut s) = session();
    s.ia_save(&IaSetup {
        mode: IaMode::Local,
        url,
        key: "nia_otra_llave_0000000000000000000000".into(),
        consent: true,
    })
    .unwrap();
    let check = ia_ops::probe(&UreqIa::default(), &s.ia_probe_plan().unwrap());
    assert!(!check.ok);
    assert!(
        check.message.contains("no reconoce la llave"),
        "{}",
        check.message
    );
}

#[test]
fn el_simulado_rechaza_lo_que_no_es_del_contrato() {
    let (status, v) = ia_sim::answer("/ia/clasificar", &json!({ "contrato": 2, "pedido": "p" }));
    assert_eq!(
        (status, v["error"]["codigo"].as_str()),
        (426, Some("contrato_no_soportado"))
    );
    let (status, _) = ia_sim::answer("/ia/clasificar", &json!({ "contrato": 1 }));
    assert_eq!(status, 400);
    let (status, _) = ia_sim::answer("/ia/otra_cosa", &json!({ "contrato": 1, "pedido": "p" }));
    assert_eq!(status, 404);
}
