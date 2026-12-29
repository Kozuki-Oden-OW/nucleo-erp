//! Facturación electrónica propia: configuración, certificado y folios en la base cifrada, timbre con
//! control de folios y conversación con el SII (simulado). Certificado y CAF se generan aquí.

use data_encoding::BASE64;
use nucleo_app::core_ops::BusinessPatch;
use nucleo_app::sii_ops::{self, SiiEmisor, SiiHttp, SiiIssueInput, SiiSetup};
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore};
use nucleo_dte::sii::Ambiente;
use nucleo_dte::{Detalle, Receptor, Referencia};
use openssl::asn1::Asn1Time;
use openssl::bn::BigNum;
use openssl::hash::MessageDigest;
use openssl::pkcs12::Pkcs12;
use openssl::pkey::PKey;
use openssl::rsa::Rsa;
use openssl::x509::{X509, X509NameBuilder};
use std::cell::RefCell;

const RUT: &str = "76000000-0";

fn session() -> (tempfile::TempDir, AppService, CompanySession) {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Data Logger", BusinessProfile::Empresa)
        .unwrap();
    let mut s = app.open_company(&c.company.uid).unwrap();
    // Tasa de EJEMPLO anotada por el usuario (no es un valor normativo del código).
    s.update_business(&BusinessPatch {
        tax_rate_user_ppm: Some(190_000),
        rut: Some("76.000.000-0".into()),
        legal_name: Some("DATA LOGGER DE PRUEBA SPA".into()),
        address: Some("Av. Prueba 100".into()),
        ..Default::default()
    })
    .unwrap();
    (data, app, s)
}

fn pfx() -> Vec<u8> {
    let key = PKey::from_rsa(Rsa::generate(2048).unwrap()).unwrap();
    let mut name = X509NameBuilder::new().unwrap();
    name.append_entry_by_text("CN", "PERSONA DE PRUEBA")
        .unwrap();
    name.append_entry_by_text("serialNumber", "11.111.111-1")
        .unwrap();
    let name = name.build();
    let mut b = X509::builder().unwrap();
    b.set_version(2).unwrap();
    b.set_serial_number(&BigNum::from_u32(7).unwrap().to_asn1_integer().unwrap())
        .unwrap();
    b.set_subject_name(&name).unwrap();
    b.set_issuer_name(&name).unwrap();
    b.set_pubkey(&key).unwrap();
    b.set_not_before(&Asn1Time::days_from_now(0).unwrap())
        .unwrap();
    b.set_not_after(&Asn1Time::days_from_now(365).unwrap())
        .unwrap();
    b.sign(&key, MessageDigest::sha256()).unwrap();
    Pkcs12::builder()
        .name("p")
        .pkey(&key)
        .cert(&b.build())
        .build2("clave")
        .unwrap()
        .to_der()
        .unwrap()
}

fn caf(rut: &str, tipo: u16, desde: u64, hasta: u64) -> Vec<u8> {
    let rsa = Rsa::generate(1024).unwrap();
    format!(
        "<?xml version=\"1.0\"?>\n<AUTORIZACION><CAF version=\"1.0\"><DA><RE>{rut}</RE><RS>DATA LOGGER</RS><TD>{tipo}</TD><RNG><D>{desde}</D><H>{hasta}</H></RNG><FA>2026-11-22</FA><RSAPK><M>{}</M><E>{}</E></RSAPK><IDK>100</IDK></DA><FRMA algoritmo=\"SHA1withRSA\">ZmFsc2E=</FRMA></CAF><RSASK>{}</RSASK></AUTORIZACION>",
        BASE64.encode(&rsa.n().to_vec()),
        BASE64.encode(&rsa.e().to_vec()),
        String::from_utf8(rsa.private_key_to_pem().unwrap()).unwrap()
    )
    .into_bytes()
}

fn setup(s: &mut CompanySession) {
    s.sii_save_setup(&SiiSetup {
        ambiente: Ambiente::Certificacion,
        emisor: SiiEmisor {
            giro: "Venta de instrumentos de medición".into(),
            actecos: vec![465000],
            comuna: "Santiago".into(),
            ciudad: "Santiago".into(),
            ..Default::default()
        },
        resolucion_fecha: Some("2026-11-22".into()),
        resolucion_numero: Some(0),
    })
    .unwrap();
}

fn factura() -> SiiIssueInput {
    SiiIssueInput {
        tipo: 33,
        fecha: Some("2026-11-22".into()),
        receptor: Receptor {
            rut: "77.777.777-7".into(),
            razon_social: "Cliente de Prueba Ltda.".into(),
            giro: Some("Laboratorio".into()),
            direccion: Some("Calle 1".into()),
            comuna: Some("Ñuñoa".into()),
            ..Default::default()
        },
        detalle: vec![Detalle {
            nombre: "Registrador RC-5".into(),
            cantidad_milli: Some(2000),
            precio: Some(10_000),
            precio_dec: None,
            monto: 20_000,
            ..Default::default()
        }],
        referencias: vec![Referencia {
            tipo: "SET".into(),
            folio: "1".into(),
            fecha: "2026-11-22".into(),
            codigo: None,
            razon: Some("CASO 1".into()),
        }],
        descuentos_globales: vec![],
        forma_pago: Some(1),
        vencimiento: None,
        ind_traslado: None,
        tipo_despacho: None,
        sale_uid: None,
    }
}

/// SII de mentira: responde semilla, token, subida y estado; guarda lo que recibe.
#[derive(Default)]
struct FakeSii {
    calls: RefCell<Vec<String>>,
    uploaded: RefCell<Vec<u8>>,
    estado: RefCell<String>,
    /// Simula el SII de producción (palena) en vez del de certificación (maullin).
    produccion: bool,
    /// Lo que responde el registro de aceptación o reclamo.
    reclamos: RefCell<String>,
}

impl SiiHttp for FakeSii {
    fn post(
        &self,
        url: &str,
        ct: &str,
        headers: &[(&str, &str)],
        body: &[u8],
    ) -> Result<String, String> {
        self.calls.borrow_mut().push(url.to_string());
        if url.contains("/WSREGISTRORECLAMODTE/") {
            assert!(url.starts_with("https://ws1.sii.cl/"));
            assert!(headers.contains(&("Cookie", "TOKEN=TOK42")));
            assert!(String::from_utf8_lossy(body).contains("<rutEmisor>76000000</rutEmisor>"));
            return Ok(self.reclamos.borrow().clone());
        }
        let host = if self.produccion {
            "https://palena.sii.cl/"
        } else {
            "https://maullin.sii.cl/"
        };
        assert!(url.starts_with(host), "va a {host}: {url}");
        let text = String::from_utf8_lossy(body).to_string();
        if url.ends_with("CrSeed.jws") {
            assert!(text.contains("<getSeed>"));
            return Ok("<SOAP><getSeedReturn>&lt;SII:RESPUESTA&gt;&lt;SII:RESP_BODY&gt;&lt;SEMILLA&gt;000123456789&lt;/SEMILLA&gt;&lt;/SII:RESP_BODY&gt;&lt;SII:RESP_HDR&gt;&lt;ESTADO&gt;00&lt;/ESTADO&gt;&lt;/SII:RESP_HDR&gt;&lt;/SII:RESPUESTA&gt;</getSeedReturn></SOAP>".into());
        }
        if url.ends_with("GetTokenFromSeed.jws") {
            assert!(text.contains("000123456789") && text.contains("SignatureValue"));
            return Ok("<SOAP>&lt;SII:RESPUESTA&gt;&lt;SII:RESP_BODY&gt;&lt;TOKEN&gt;TOK42&lt;/TOKEN&gt;&lt;/SII:RESP_BODY&gt;&lt;SII:RESP_HDR&gt;&lt;ESTADO&gt;00&lt;/ESTADO&gt;&lt;/SII:RESP_HDR&gt;&lt;/SII:RESPUESTA&gt;</SOAP>".into());
        }
        if url.ends_with("DTEUpload") {
            assert!(ct.starts_with("multipart/form-data; boundary="));
            assert!(
                headers
                    .iter()
                    .any(|(k, v)| *k == "Cookie" && *v == "TOKEN=TOK42")
            );
            assert!(
                text.contains("name=\"rutSender\"\r\n\r\n11111111")
                    && text.contains("name=\"rutCompany\"\r\n\r\n76000000")
            );
            *self.uploaded.borrow_mut() = body.to_vec();
            return Ok(
                "<RECEPCIONDTE><STATUS>0</STATUS><TRACKID>9001</TRACKID></RECEPCIONDTE>".into(),
            );
        }
        if url.ends_with("QueryEstUp.jws") {
            assert!(text.contains("9001") && text.contains("TOK42"));
            return Ok(self.estado.borrow().clone());
        }
        Err(format!("URL inesperada {url}"))
    }
}

#[test]
fn configuracion_y_faltantes() {
    let (_d, _a, mut s) = session();
    let st = s.sii_status().unwrap();
    assert!(st.faltantes.iter().any(|f| f.contains("certificado")));
    assert!(st.faltantes.iter().any(|f| f.contains("folios")));
    setup(&mut s);
    // Clave equivocada: no se guarda nada.
    assert!(
        s.sii_load_certificate(&pfx(), "otra")
            .unwrap_err()
            .to_string()
            .contains("clave")
    );
    let st = s.sii_load_certificate(&pfx(), "clave").unwrap();
    let cert = st.certificado.unwrap();
    assert_eq!(cert.rut.as_deref(), Some("11111111-1"));
    assert_eq!(cert.nombre.as_deref(), Some("PERSONA DE PRUEBA"));
    // Folios de otra empresa: no.
    assert!(
        s.sii_load_caf(&caf("77777777-7", 33, 1, 10))
            .unwrap_err()
            .to_string()
            .contains("otra empresa")
    );
    let st = s.sii_load_caf(&caf(RUT, 33, 1, 3)).unwrap();
    assert!(st.faltantes.is_empty(), "{:?}", st.faltantes);
    assert_eq!(st.folios[0].restantes, 3);
    // El mismo rango dos veces: no.
    assert!(s.sii_load_caf(&caf(RUT, 33, 2, 5)).is_err());
    // Producción sin resolución: no.
    let mut bad = SiiSetup {
        ambiente: Ambiente::Produccion,
        emisor: st.emisor.clone(),
        resolucion_fecha: None,
        resolucion_numero: None,
    };
    assert!(s.sii_save_setup(&bad).is_err());
    bad.resolucion_fecha = Some("22-11-2026".into());
    bad.ambiente = Ambiente::Certificacion;
    assert!(s.sii_save_setup(&bad).is_err());
}

#[test]
fn emite_envia_y_consulta() {
    let (_d, _a, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    s.sii_load_caf(&caf(RUT, 33, 1, 2)).unwrap();

    let d1 = s.sii_issue(&factura()).unwrap();
    assert_eq!(
        (d1.folio, d1.total_minor, d1.estado.as_str()),
        (1, 23_800, "firmado")
    );
    assert_eq!(d1.receptor_rut, "77777777-7");
    let d2 = s.sii_issue(&factura()).unwrap();
    assert_eq!(d2.folio, 2);
    // Sin folios: error y ningún documento nuevo.
    assert!(
        s.sii_issue(&factura())
            .unwrap_err()
            .to_string()
            .contains("no quedan folios")
    );
    assert_eq!(s.sii_documents(None).unwrap().len(), 2);
    // Un documento inválido no consume folio.
    s.sii_load_caf(&caf(RUT, 33, 3, 3)).unwrap();
    let mut mala = factura();
    mala.receptor.giro = None;
    assert!(s.sii_issue(&mala).is_err());
    assert_eq!(s.sii_issue(&factura()).unwrap().folio, 3);

    let xml = s.sii_document_xml(d1.id).unwrap();
    assert!(xml.starts_with(b"<?xml version=\"1.0\" encoding=\"ISO-8859-1\"?>"));

    let fake = FakeSii::default();
    let plan = s.sii_send_plan(&[d1.id, d2.id]).unwrap();
    let track = sii_ops::send(&fake, &plan).unwrap();
    assert_eq!(track, "9001");
    let up = String::from_utf8_lossy(&fake.uploaded.borrow()).to_string();
    assert!(
        up.contains("<EnvioDTE")
            && up.contains("<NroDTE>2</NroDTE>")
            && up.contains("<RutEnvia>11111111-1</RutEnvia>")
    );
    let docs = s.sii_send_apply(&plan, &track).unwrap();
    assert!(
        docs.iter()
            .all(|d| d.estado == "enviado" && d.track_id.as_deref() == Some("9001"))
    );
    // Ya enviado: no se reenvía.
    assert!(s.sii_send_plan(&[d1.id]).is_err());

    // Estado: primero en proceso, luego aceptado.
    *fake.estado.borrow_mut() =
        "<SII:RESP_HDR><ESTADO>SOK</ESTADO><GLOSA>Schema Validado</GLOSA></SII:RESP_HDR>".into();
    let (cred, t) = s.sii_status_plan(d1.id).unwrap();
    let e = sii_ops::check(&fake, &cred, &t).unwrap();
    assert!(e.pendiente);
    s.sii_status_apply(&t, &e).unwrap();
    *fake.estado.borrow_mut() = "<SII:RESP_HDR><ESTADO>EPR</ESTADO><GLOSA>Envio Procesado</GLOSA></SII:RESP_HDR><SII:RESP_BODY><ACEPTADOS>2</ACEPTADOS><RECHAZADOS>0</RECHAZADOS><REPAROS>0</REPAROS></SII:RESP_BODY>".into();
    let e = sii_ops::check(&fake, &cred, &t).unwrap();
    let docs = s.sii_status_apply(&t, &e).unwrap();
    assert_eq!(docs.len(), 2);
    assert!(docs.iter().all(|d| d.estado == "aceptado"));

    // Representación impresa: se lee del XML firmado y trae el timbre como PDF417.
    let p = s.sii_document_print(d1.id).unwrap();
    assert_eq!((p.tipo, p.folio, p.totales.total), (33, 1, 23_800));
    assert_eq!(
        (p.totales.neto, p.totales.iva, p.totales.tasa_iva),
        (Some(20_000), Some(3_800), Some(19.0))
    );
    assert_eq!(p.emisor.rut, "76000000-0");
    assert_eq!(p.receptor.razon_social, "Cliente de Prueba Ltda.");
    assert_eq!(p.receptor.comuna.as_deref(), Some("Ñuñoa"));
    assert_eq!(
        (
            p.lineas.len(),
            p.lineas[0].cantidad,
            p.lineas[0].precio,
            p.lineas[0].monto
        ),
        (1, Some(2.0), Some(10_000.0), 20_000)
    );
    assert_eq!(p.referencias[0].tipo_nombre, "Set de pruebas");
    assert!(p.cedible && p.timbre_svg.starts_with("<svg"));
    assert_eq!(
        (p.resolucion_numero, p.resolucion_anio.as_str()),
        (0, "2026")
    );
    // El PDF se guarda con un ejemplar por archivo: el cedible lleva su propio nombre.
    let pdfs = tempfile::tempdir().unwrap();
    let pdf = data_encoding::BASE64.encode(b"%PDF-1.4 muestra");
    let tributario = s.sii_save_pdf(p.id, pdfs.path(), &pdf, false).unwrap();
    let cedible = s.sii_save_pdf(p.id, pdfs.path(), &pdf, true).unwrap();
    assert_eq!(
        (tributario.name.clone(), cedible.name.clone()),
        (
            format!("33-{}.pdf", p.folio),
            format!("33-{}-cedible.pdf", p.folio)
        )
    );
    assert!(
        pdfs.path().join(&tributario.name).is_file() && pdfs.path().join(&cedible.name).is_file()
    );
    assert!(
        s.sii_save_pdf(p.id, pdfs.path(), "no-es-pdf", false)
            .is_err()
    );

    // Libro de ventas con lo enviado del período (el folio 3 sigue firmado y no entra).
    let libro = s
        .sii_libro_create(&sii_ops::SiiLibroInput {
            operacion: nucleo_dte::libro::Operacion::Venta,
            periodo: "2026-11".into(),
            tipo_libro: "ESPECIAL".into(),
            folio_notificacion: Some(5_198_397),
            fct_prop: None,
            documentos: vec![],
            compras: vec![],
            guias: vec![],
        })
        .unwrap();
    assert_eq!((libro.documentos, libro.estado.as_str()), (2, "firmado"));
    let xml = String::from_utf8_lossy(&s.sii_libro_xml(libro.id).unwrap()).replace('\n', "");
    assert!(xml.contains("<TipoOperacion>VENTA</TipoOperacion>"));
    assert!(xml.contains("<TotDoc>2</TotDoc><TotMntExe>0</TotMntExe><TotMntNeto>40000</TotMntNeto><TotMntIVA>7600</TotMntIVA><TotMntTotal>47600</TotMntTotal>"));
    assert!(xml.contains("<FolioNotificacion>5198397</FolioNotificacion>"));
    let plan = s.sii_libro_send_plan(libro.id).unwrap();
    assert!(plan.file_name.starts_with("LibroCV_760000000_VENTA_202611"));
    let track = sii_ops::send(&fake, &plan).unwrap();
    assert!(String::from_utf8_lossy(&fake.uploaded.borrow()).contains("<LibroCompraVenta"));
    let l = s.sii_libro_send_apply(libro.id, &track).unwrap();
    assert_eq!(l.estado, "enviado");
    assert!(s.sii_libro_send_plan(libro.id).is_err());
    *fake.estado.borrow_mut() =
        "<SII:RESP_HDR><ESTADO>LOK</ESTADO><GLOSA>Libro Cuadrado</GLOSA></SII:RESP_HDR>".into();
    let (cred, t) = s.sii_libro_status_plan(libro.id).unwrap();
    let e = sii_ops::check(&fake, &cred, &t).unwrap();
    assert_eq!(
        s.sii_libro_status_apply(libro.id, &e).unwrap().estado,
        "aceptado"
    );

    // Libro de compras con líneas manuales.
    let c = s
        .sii_libro_create(&sii_ops::SiiLibroInput {
            operacion: nucleo_dte::libro::Operacion::Compra,
            periodo: "2026-11".into(),
            tipo_libro: "ESPECIAL".into(),
            folio_notificacion: Some(5_198_398),
            fct_prop: Some(0.6),
            documentos: vec![],
            compras: vec![nucleo_dte::libro::LineaLibro {
                tipo: 30,
                folio: 234,
                tasa_iva: Some(19.0),
                fecha: "2026-11-22".into(),
                rut: "11.111.111-1".into(),
                razon_social: "Proveedor".into(),
                neto: 58_129,
                iva: 11_045,
                total: 69_174,
                ..Default::default()
            }],
            guias: vec![],
        })
        .unwrap();
    assert_eq!(c.operacion, "compra");
    assert!(
        String::from_utf8_lossy(&s.sii_libro_xml(c.id).unwrap())
            .contains("<RUTDoc>11111111-1</RUTDoc>")
    );
    assert_eq!(s.sii_libros().unwrap().len(), 2);
}

/// Muestra de impresión del caso 4 del set (descuento global, línea exenta, unidad del SII): los datos
/// salen del XML firmado. Deja el JSON en el directorio temporal para revisar la página a ojo.
/// Libro de guías: una guía de traslado interno (sin precios, con cantidad), una de venta facturada
/// en el período y una de venta anulada.
#[test]
fn libro_de_guias() {
    let (_d, _a, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    s.sii_load_caf(&caf(RUT, 52, 1, 3)).unwrap();
    let guia = |traslado: u8, precio: Option<i64>| {
        let mut g = factura();
        g.tipo = 52;
        g.forma_pago = None;
        g.ind_traslado = Some(traslado);
        g.tipo_despacho = Some(2);
        g.detalle[0].precio = precio;
        g.detalle[0].monto = precio.map(|p| p * 2).unwrap_or(0);
        g
    };
    let interna = s.sii_issue(&guia(5, None)).unwrap();
    // El traslado interno no lleva precios pero sí la cantidad: el SII repara la guía sin ella.
    let xml = String::from_utf8_lossy(&s.sii_document_xml(interna.id).unwrap()).replace('\n', "");
    assert!(xml.contains("<QtyItem>2</QtyItem>") && !xml.contains("<PrcItem>"));
    let venta = s.sii_issue(&guia(1, Some(10_000))).unwrap();
    let anulada = s.sii_issue(&guia(1, Some(10_000))).unwrap();
    let entrada = |documentos: Vec<i64>| sii_ops::SiiLibroInput {
        operacion: nucleo_dte::libro::Operacion::Guia,
        periodo: "2026-11".into(),
        tipo_libro: "ESPECIAL".into(),
        folio_notificacion: Some(5_212_376),
        fct_prop: None,
        documentos,
        compras: vec![],
        guias: vec![
            sii_ops::GuiaLibro {
                documento: venta.id,
                folio_factura: Some(7),
                fecha_factura: Some("2026-11-23".into()),
                ..Default::default()
            },
            sii_ops::GuiaLibro {
                documento: anulada.id,
                anulada: true,
                ..Default::default()
            },
        ],
    };
    // Sin indicar documentos solo entran las guías ya enviadas: todavía no hay ninguna.
    assert!(s.sii_libro_create(&entrada(vec![])).is_err());
    let libro = s
        .sii_libro_create(&entrada(vec![interna.id, venta.id, anulada.id]))
        .unwrap();
    assert_eq!(
        (
            libro.operacion.as_str(),
            libro.documentos,
            libro.estado.as_str()
        ),
        ("guia", 3, "firmado")
    );
    let xml = String::from_utf8_lossy(&s.sii_libro_xml(libro.id).unwrap()).replace('\n', "");
    assert!(
        xml.contains("<LibroGuia ")
            && xml.contains("<FolioNotificacion>5212376</FolioNotificacion>")
    );
    assert!(xml.contains("<TotGuiaAnulada>1</TotGuiaAnulada><TotGuiaVenta>1</TotGuiaVenta><TotMntGuiaVta>23800</TotMntGuiaVta><TotTraslado><TpoTraslado>5</TpoTraslado><CantGuia>1</CantGuia><MntGuia>0</MntGuia></TotTraslado>"));
    assert!(xml.contains(
        "<TpoDocRef>33</TpoDocRef><FolioDocRef>7</FolioDocRef><FchDocRef>2026-11-23</FchDocRef>"
    ));
    assert!(xml.contains("<Folio>3</Folio><Anulado>2</Anulado>"));
    // Se sube por el mismo servicio que los demás libros.
    let plan = s.sii_libro_send_plan(libro.id).unwrap();
    assert!(plan.file_name.contains("GUIA"));
}

#[test]
fn muestra_impresa() {
    let (_d, _a, mut s) = session();
    setup(&mut s);
    let mut st = s.sii_status().unwrap();
    st.emisor.unidad_sii = "santiago oriente".into();
    s.sii_save_setup(&SiiSetup {
        ambiente: Ambiente::Certificacion,
        emisor: st.emisor.clone(),
        resolucion_fecha: Some("2026-11-22".into()),
        resolucion_numero: Some(0),
    })
    .unwrap();
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    s.sii_load_caf(&caf(RUT, 33, 1, 5)).unwrap();
    let l = |n: &str, q: i64, p: i64, pct: f64, exento: bool| {
        let bruto = q * p;
        let desc = (bruto as f64 * pct / 100.0).round() as i64;
        Detalle {
            nombre: n.into(),
            cantidad_milli: Some(q * 1000),
            precio: Some(p),
            precio_dec: None,
            descuento_pct: (pct > 0.0).then_some(pct),
            descuento_monto: (desc > 0).then_some(desc),
            monto: bruto - desc,
            exento,
            ..Default::default()
        }
    };
    let mut f = factura();
    f.detalle = vec![
        l("ITEM 1 AFECTO", 100, 1910, 0.0, false),
        l("Pañuelo AFECTO", 43, 1730, 4.0, false),
        l("ITEM 3 SERVICIO EXENTO", 2, 6771, 0.0, true),
    ];
    f.descuentos_globales = vec![nucleo_dte::DescuentoGlobal {
        glosa: Some("Descuento global".into()),
        porcentaje: Some(7.0),
        ..Default::default()
    }];
    f.forma_pago = Some(2);
    f.vencimiento = Some("2026-12-22".into());
    let d = s.sii_issue(&f).unwrap();
    let p = s.sii_document_print(d.id).unwrap();
    assert_eq!(p.unidad_sii, "SANTIAGO ORIENTE");
    assert_eq!(
        (
            p.globales.len(),
            p.globales[0].tipo_valor.as_str(),
            p.globales[0].valor
        ),
        (1, "%", 7.0)
    );
    assert_eq!(p.lineas[1].descuento_monto, Some(2_976));
    assert!(p.lineas[2].exento && !p.lineas[0].exento);
    assert_eq!(
        (p.forma_pago, p.vencimiento.as_deref()),
        (Some(2), Some("2026-12-22"))
    );
    assert_eq!(p.totales.total, d.total_minor);
    std::fs::write(
        concat!(env!("CARGO_TARGET_TMPDIR"), "/muestra_impresa.json"),
        serde_json::to_string(&p).unwrap(),
    )
    .unwrap();
}

/// Intercambio: llega un sobre de un proveedor con una factura para esta empresa y otra para un RUT
/// ajeno; NÚCLEO lo lee y arma las tres respuestas firmadas.
#[test]
fn intercambio_responde_un_sobre() {
    use nucleo_app::sii_intercambio::IntercambioInput;
    use nucleo_dte::envio::{Caratula, envio_dte};
    use nucleo_dte::{Caf, Certificate, Dte, Emisor, TipoDte};
    let (_d, _a, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();

    // El proveedor (otra empresa) emite y firma con sus propios folios y certificado.
    let prov = "88888888-8";
    let cert_prov = Certificate::from_pkcs12(&pfx(), "clave").unwrap();
    let caf_prov = Caf::parse(&caf(prov, 33, 1, 5)).unwrap();
    let doc = |folio: u64, receptor: &str| Dte {
        tipo: TipoDte::Factura,
        folio,
        fecha: "2026-11-22".into(),
        forma_pago: Some(1),
        vencimiento: None,
        ind_traslado: None,
        tipo_despacho: None,
        emisor: Emisor {
            rut: prov.into(),
            razon_social: "PROVEEDOR DE PRUEBA".into(),
            giro: "Venta de insumos".into(),
            actecos: vec![469000],
            direccion: "Calle 2".into(),
            comuna: "Santiago".into(),
            ..Default::default()
        },
        receptor: Receptor {
            rut: receptor.into(),
            ..factura().receptor
        },
        detalle: factura().detalle,
        referencias: vec![],
        descuentos_globales: vec![],
        tasa_iva_ppm: 190_000,
    };
    let firmados = vec![
        doc(1, RUT)
            .sign(&caf_prov, &cert_prov, "2026-11-22T09:00:00")
            .unwrap(),
        doc(2, "99999999-9")
            .sign(&caf_prov, &cert_prov, "2026-11-22T09:00:01")
            .unwrap(),
    ];
    let mut car = Caratula::al_sii(prov, "11111111-1", "2026-11-22", 0);
    car.rut_receptor = RUT.into();
    let sobre = envio_dte(&car, &firmados, &cert_prov, "2026-11-22T09:01:00").unwrap();

    let r = s.sii_intercambio_leer(&sobre).unwrap();
    assert_eq!((r.estado_envio, r.documentos.len()), (0, 2));
    assert_eq!((r.documentos[0].estado, r.documentos[1].estado), (0, 3));
    assert_eq!(r.documentos[0].razon_social, "PROVEEDOR DE PRUEBA");

    let input = IntercambioInput {
        contacto: Some("Persona de Prueba".into()),
        mail: Some("facturas@ejemplo.cl".into()),
        recinto: "Bodega".into(),
        ..Default::default()
    };
    let out = s
        .sii_intercambio_responder(&sobre, "ENVIO_DTE_77.xml", &input)
        .unwrap();
    let t = |b: &[u8]| String::from_utf8_lossy(b).replace('\n', "");
    let a = t(&out.recepcion);
    assert!(a.contains("<RutResponde>76000000-0</RutResponde><RutRecibe>88888888-8</RutRecibe>"));
    assert!(
        a.contains("<NmbEnvio>ENVIO_DTE_77.xml</NmbEnvio>") && a.contains("<NroDTE>2</NroDTE>")
    );
    assert!(
        a.contains("<EstadoRecepDTE>0</EstadoRecepDTE>")
            && a.contains("<EstadoRecepDTE>3</EstadoRecepDTE>")
    );
    let b = t(out.resultado.as_deref().unwrap());
    assert_eq!(b.matches("<ResultadoDTE>").count(), 1);
    assert!(b.contains("<Folio>1</Folio>") && b.contains("<EstadoDTE>0</EstadoDTE>"));
    let c = t(out.recibos.as_deref().unwrap());
    assert!(c.contains("<Recinto>Bodega</Recinto><RutFirma>11111111-1</RutFirma>"));
    assert_eq!(c.matches("<DocumentoRecibo ").count(), 1);
    // Sin recinto no hay recibo.
    assert!(
        s.sii_intercambio_responder(&sobre, "x.xml", &IntercambioInput::default())
            .is_err()
    );

    // Un sobre dirigido a otro RUT se rechaza completo: solo hay acuse.
    car.rut_receptor = "99999999-9".into();
    let ajeno = envio_dte(&car, &firmados, &cert_prov, "2026-11-22T09:02:00").unwrap();
    let out = s
        .sii_intercambio_responder(&ajeno, "y.xml", &input)
        .unwrap();
    assert_eq!(out.resumen.estado_envio, 3);
    assert!(out.resultado.is_none() && out.recibos.is_none());
    assert!(t(&out.recepcion).contains("<EstadoRecepEnv>3</EstadoRecepEnv>"));
}

/// Factura desde una venta: el borrador toma el receptor de la ficha del cliente, las líneas con su
/// descuento y la forma de pago; al timbrarla queda unida a la venta y no se emite dos veces.
#[test]
fn factura_desde_una_venta() {
    use nucleo_app::NewCustomer;
    use nucleo_app::sales_ops::{EffectInput, LineInput, SaleInput};
    let (_d, _a, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    s.sii_load_caf(&caf(RUT, 33, 1, 5)).unwrap();
    let c = s
        .add_customer(&NewCustomer {
            name: "Clínica Sur SpA".into(),
            rut: Some("77.777.777-7".into()),
            email: Some("pagos@clinicasur.cl".into()),
            profile: nucleo_db::customers::CustomerProfile {
                business_activity: Some("Servicios de salud".into()),
                address: Some("Av. Lyon 1801".into()),
                commune: Some("Curicó".into()),
                ..Default::default()
            },
            ..Default::default()
        })
        .unwrap();
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: Some(c.uid.clone()),
                issue_date: "2026-11-20".into(),
                lines: vec![
                    LineInput {
                        product_uid: None,
                        description: "Registrador de temperatura RC-5".into(),
                        qty_milli: 3000,
                        unit_price_minor: 25_000,
                        discount_ppm: 100_000,
                        taxable: true,
                        detail: None,
                    },
                    LineInput {
                        product_uid: None,
                        description: "Despacho".into(),
                        qty_milli: 1000,
                        unit_price_minor: 5_000,
                        discount_ppm: 0,
                        taxable: true,
                        detail: None,
                    },
                ],
                notes: None,
                terms: None,
            },
            None,
        )
        .unwrap();
    let uid = v.summary.uid.clone();
    // Una venta en borrador no se factura.
    assert!(
        s.sii_sale_draft(&uid)
            .unwrap_err()
            .to_string()
            .contains("efectuada")
    );
    s.effect_sale(
        &uid,
        &EffectInput {
            mode: "credito".into(),
            method: String::new(),
            due_date: Some("2026-12-20".into()),
            account_uid: None,
        },
    )
    .unwrap();
    let b = s.sii_sale_draft(&uid).unwrap();
    assert_eq!(b.tipo, 33);
    assert_eq!(
        (b.receptor.rut.as_str(), b.receptor.razon_social.as_str()),
        ("77777777-7", "Clínica Sur SpA")
    );
    assert_eq!(b.receptor.giro.as_deref(), Some("Servicios de salud"));
    assert_eq!(b.receptor.comuna.as_deref(), Some("Curicó"));
    assert_eq!(b.detalle.len(), 2);
    assert_eq!(
        (
            b.detalle[0].cantidad_milli,
            b.detalle[0].precio,
            b.detalle[0].descuento_pct,
            b.detalle[0].descuento_monto,
            b.detalle[0].monto
        ),
        (Some(3000), Some(25_000), Some(10.0), Some(7_500), 67_500)
    );
    assert_eq!(b.sale_uid.as_deref(), Some(uid.as_str()));
    let antes = s.sale(&uid).unwrap().summary.documentation_state;
    let d = s.sii_issue(&b).unwrap();
    assert_eq!(
        (d.folio, d.total_minor),
        (1, s.sale(&uid).unwrap().summary.total_minor)
    );
    // En certificación la venta no cambia; y no se emite dos veces.
    assert_eq!(s.sale(&uid).unwrap().summary.documentation_state, antes);
    assert!(
        s.sii_sale_draft(&uid)
            .unwrap_err()
            .to_string()
            .contains("ya tiene factura electrónica N° 1")
    );

    // En producción (con resolución y folios reales) la venta queda documentada con el folio.
    let st = s.sii_status().unwrap();
    s.sii_save_setup(&SiiSetup {
        ambiente: Ambiente::Produccion,
        emisor: st.emisor.clone(),
        resolucion_fecha: Some("2026-12-10".into()),
        resolucion_numero: Some(80),
    })
    .unwrap();
    s.sii_load_caf(&caf(RUT, 33, 100, 105)).unwrap();
    let b = s.sii_sale_draft(&uid).unwrap();
    let d = s.sii_issue(&b).unwrap();
    assert_eq!((d.folio, d.ambiente), (100, Ambiente::Produccion));
    let venta = s.sale(&uid).unwrap();
    assert_eq!(venta.summary.documentation_state, "documentada");
    // Queda a la vista quién hizo la venta y quién la firmó en el SII.
    let yo = s.current_user().unwrap().display_name;
    assert_eq!(venta.summary.created_by.as_deref(), Some(yo.as_str()));
    assert_eq!(venta.summary.issued_by.as_deref(), Some(yo.as_str()));
    let r = venta.external_ref.unwrap();
    assert_eq!(
        (r.doc_kind.as_deref(), r.external_number.as_deref()),
        (Some("Factura electrónica"), Some("100"))
    );

    // El aviso al cliente adjunta la factura del pedido (el PDF lo arma la interfaz).
    use nucleo_app::mail_ops::{MailDraft, MailSetup, SiiPdfAttachment};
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
        agent_send: false,
        ..Default::default()
    })
    .unwrap();
    let pedido = s.desk_order_by_uid(&uid).unwrap();
    assert_eq!(pedido.invoice_label.as_deref(), Some("Factura 100"));
    assert_eq!(pedido.sii_doc_id, Some(d.id));
    let aviso = s.desk_notice(&uid).unwrap();
    assert_eq!(aviso.attachment.as_deref(), Some("Factura 100.pdf"));
    assert!(
        aviso.mail.body.contains("Te adjuntamos la factura 100."),
        "{}",
        aviso.mail.body
    );
    let pdf = data_encoding::BASE64.encode(b"%PDF-1.4 factura de prueba");
    let plan = s
        .mail_plan(&MailDraft {
            sii_pdfs: vec![SiiPdfAttachment {
                sii_doc_id: d.id,
                pdf_base64: pdf,
            }],
            ..aviso.mail.clone()
        })
        .unwrap();
    assert_eq!(plan.attachments.len(), 1);
    assert_eq!(plan.attachments[0].name, "Factura 100.pdf");
    // Algo que no es PDF no se adjunta.
    assert!(
        s.mail_plan(&MailDraft {
            sii_pdfs: vec![SiiPdfAttachment {
                sii_doc_id: d.id,
                pdf_base64: data_encoding::BASE64.encode(b"MZ ejecutable")
            }],
            ..aviso.mail
        })
        .is_err()
    );
}

/// Las series anotadas en una venta ya efectuada salen en la descripción de su línea al facturar.
#[test]
fn factura_con_las_series_de_la_venta() {
    use nucleo_app::NewCustomer;
    use nucleo_app::sales_ops::{EffectInput, LineInput, NewProduct, SaleInput};
    use nucleo_app::serial_ops::SerialFilter;
    let (_d, _a, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    s.sii_load_caf(&caf(RUT, 33, 1, 5)).unwrap();
    let c = s
        .add_customer(&NewCustomer {
            name: "Laboratorio Norte SpA".into(),
            rut: Some("77.777.777-7".into()),
            profile: nucleo_db::customers::CustomerProfile {
                business_activity: Some("Laboratorio".into()),
                address: Some("Av. Uno 100".into()),
                commune: Some("Huechuraba".into()),
                ..Default::default()
            },
            ..Default::default()
        })
        .unwrap();
    let p = s
        .add_product(&NewProduct {
            sku: None,
            name: "GSP-6 PRO".into(),
            unit: None,
            kind: "servicio".into(),
            price_minor: 41_933,
            cost_minor: None,
            taxable: Some(true),
            initial_stock_milli: None,
            category_uid: None,
            extra_category_uids: None,
            cost_sheet: None,
            stock_policy: None,
        })
        .unwrap()
        .uid;
    let linea = |detail: Option<&str>| LineInput {
        product_uid: Some(p.clone()),
        description: "GSP-6 PRO".into(),
        qty_milli: 2000,
        unit_price_minor: 41_933,
        discount_ppm: 0,
        taxable: true,
        detail: detail.map(String::from),
    };
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: Some(c.uid.clone()),
                issue_date: "2026-11-30".into(),
                lines: vec![linea(None)],
                notes: None,
                terms: None,
            },
            None,
        )
        .unwrap()
        .summary
        .uid;
    s.effect_sale(
        &v,
        &EffectInput {
            mode: "contado".into(),
            method: "Transferencia".into(),
            due_date: None,
            account_uid: None,
        },
    )
    .unwrap();
    // Sin series anotadas, la línea no lleva descripción.
    assert_eq!(s.sii_sale_draft(&v).unwrap().detalle[0].descripcion, None);
    s.add_serials(&p, &["EFT26A100397".into(), "EFT26A100398".into()])
        .unwrap();
    let uids: Vec<String> = s
        .serials(&SerialFilter {
            product_uid: Some(p.clone()),
            ..Default::default()
        })
        .unwrap()
        .into_iter()
        .map(|x| x.uid)
        .collect();
    s.assign_serials(&v, &uids).unwrap();
    let b = s.sii_sale_draft(&v).unwrap();
    let d = b.detalle[0].descripcion.clone().unwrap();
    assert!(d.starts_with("N° de serie: "));
    // La primera completa y la continuidad abreviada, como en la factura de Data Logger.
    assert_eq!(d, "N° de serie: EFT26A100397, 398.");
    // Y quedan en el XML timbrado.
    let doc = s.sii_issue(&b).unwrap();
    let xml = String::from_utf8_lossy(&s.sii_document_xml(doc.id).unwrap()).into_owned();
    // El XML va en ISO-8859-1: el «°» no se lee como UTF-8.
    assert!(xml.contains("<DscItem>N") && xml.contains(" de serie: EFT26A100397, 398.</DscItem>"));
}

/// Corregir una venta cuya factura se timbró pero no se envió al SII: vuelve a borrador, devuelve el
/// stock, anula el cobro del contado y descarta la factura timbrada, cuyo folio se vuelve a usar.
/// Una vez enviada al SII ya no se corrige así: va con nota de crédito.
#[test]
fn corregir_una_venta_con_la_factura_timbrada_sin_enviar() {
    use nucleo_app::NewCustomer;
    use nucleo_app::sales_ops::{EffectInput, LineInput, NewProduct, SaleInput};
    use nucleo_app::serial_ops::SerialFilter;
    let (_d, _a, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    let st = s.sii_status().unwrap();
    s.sii_save_setup(&SiiSetup {
        ambiente: Ambiente::Produccion,
        emisor: st.emisor.clone(),
        resolucion_fecha: Some("2026-12-10".into()),
        resolucion_numero: Some(80),
    })
    .unwrap();
    s.sii_load_caf(&caf(RUT, 33, 100, 105)).unwrap();
    let c = s
        .add_customer(&NewCustomer {
            name: "J&P Servicios Industriales SpA".into(),
            rut: Some("77.777.777-7".into()),
            profile: nucleo_db::customers::CustomerProfile {
                business_activity: Some("Calibración de instrumentos".into()),
                address: Some("Balmaceda 0211".into()),
                commune: Some("El Bosque".into()),
                ..Default::default()
            },
            ..Default::default()
        })
        .unwrap();
    let p = s
        .add_product(&NewProduct {
            sku: None,
            name: "RC-4H PRO".into(),
            unit: None,
            kind: "producto".into(),
            price_minor: 33_529,
            cost_minor: Some(20_425),
            taxable: Some(true),
            initial_stock_milli: Some(10_000),
            category_uid: None,
            extra_category_uids: None,
            cost_sheet: None,
            stock_policy: None,
        })
        .unwrap()
        .uid;
    let stock = |s: &CompanySession| s.search_products("RC-4H", 5).unwrap()[0].on_hand_milli / 1000;
    let linea = |detail: Option<&str>| LineInput {
        product_uid: Some(p.clone()),
        description: "RC-4H PRO".into(),
        qty_milli: 2000,
        unit_price_minor: 33_529,
        discount_ppm: 0,
        taxable: true,
        detail: detail.map(String::from),
    };
    let venta = |lineas: Vec<LineInput>| SaleInput {
        doc_type: "VEN".into(),
        customer_uid: Some(c.uid.clone()),
        issue_date: "2026-12-09".into(),
        lines: lineas,
        notes: None,
        terms: None,
    };
    let contado = EffectInput {
        mode: "contado".into(),
        method: "Transferencia".into(),
        due_date: None,
        account_uid: None,
    };
    // Se escribió mal la descripción de las series.
    let v = s
        .save_sale(&venta(vec![linea(Some("N° de serie: 201, 214"))]), None)
        .unwrap()
        .summary
        .uid;
    s.effect_sale(&v, &contado).unwrap();
    s.add_serials(&p, &["EFX26A100214".into(), "EFX26A100201".into()])
        .unwrap();
    let uids: Vec<String> = s
        .serials(&SerialFilter {
            product_uid: Some(p.clone()),
            ..Default::default()
        })
        .unwrap()
        .into_iter()
        .map(|x| x.uid)
        .collect();
    s.assign_serials(&v, &uids).unwrap();
    assert_eq!(stock(&s), 8);
    let total = s.sale(&v).unwrap().summary.total_minor;
    assert_eq!(s.sale(&v).unwrap().summary.paid_minor, total);
    let d = s.sii_issue(&s.sii_sale_draft(&v).unwrap()).unwrap();
    assert_eq!((d.folio, d.estado.as_str()), (100, "firmado"));
    assert_eq!(
        s.sale(&v).unwrap().summary.documentation_state,
        "documentada"
    );

    // Corregir: vuelve a borrador con su número, el stock y el cobro se deshacen.
    assert!(s.reopen_sale(&v, " ").is_err(), "pide el motivo");
    let r = s.reopen_sale(&v, "formato de las series").unwrap();
    assert_eq!(r.summary.commercial_state, "borrador");
    assert_eq!(r.summary.paid_minor, 0);
    assert_eq!(r.summary.documentation_state, "no_aplica");
    assert!(r.external_ref.is_none());
    assert_eq!(stock(&s), 10);
    assert!(
        r.timeline
            .iter()
            .any(|t| t.text.contains("Factura electrónica N° 100") && t.text.contains("descartada"))
    );
    // La factura timbrada queda descartada y su folio es el próximo.
    let f = &s.sii_status().unwrap().folios[0];
    assert_eq!((f.siguiente, f.reutilizables), (100, 1));
    // Las series siguen en la venta.
    assert_eq!(
        s.serials(&SerialFilter {
            product_uid: Some(p.clone()),
            ..Default::default()
        })
        .unwrap()
        .iter()
        .filter(|x| x.sale_uid.as_deref() == Some(v.as_str()))
        .count(),
        2
    );

    // Se corrige (sin descripción: NÚCLEO pone las series) y se confirma otra vez.
    let r = s.save_sale(&venta(vec![linea(None)]), Some(&v)).unwrap();
    assert_eq!(r.summary.number, s.sale(&v).unwrap().summary.number);
    s.effect_sale(&v, &contado).unwrap();
    assert_eq!(stock(&s), 8);
    assert_eq!(s.sale(&v).unwrap().summary.paid_minor, total);
    let b = s.sii_sale_draft(&v).unwrap();
    assert_eq!(
        b.detalle[0].descripcion.as_deref(),
        Some("N° de serie: EFX26A100201, 214.")
    );
    let d2 = s.sii_issue(&b).unwrap();
    assert_eq!(d2.folio, 100, "reutiliza el folio descartado");

    // Enviada al SII ya no se corrige: va con nota de crédito.
    let plan = s.sii_send_plan(&[d2.id]).unwrap();
    s.sii_send_apply(&plan, "7001").unwrap();
    let e = s.reopen_sale(&v, "otra cosa").unwrap_err().to_string();
    assert!(
        e.contains("ya se envió al SII") && e.contains("nota de crédito"),
        "{e}"
    );
}

/// Archivo automático: un documento enviado queda esperando respuesta; apenas el SII lo acepta, queda
/// pendiente de PDF, y al guardarlo en la carpeta de facturas deja de estarlo.
#[test]
fn el_pdf_de_lo_aceptado_se_archiva_en_la_carpeta_de_facturas() {
    let (_d, _a, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    let st = s.sii_status().unwrap();
    s.sii_save_setup(&SiiSetup {
        ambiente: Ambiente::Produccion,
        emisor: st.emisor.clone(),
        resolucion_fecha: Some("2026-12-10".into()),
        resolucion_numero: Some(80),
    })
    .unwrap();
    s.sii_load_caf(&caf(RUT, 33, 100, 105)).unwrap();
    let d = s.sii_issue(&factura()).unwrap();
    assert!(s.sii_pdf_pending().unwrap().is_empty(), "firmado: aún no");
    assert!(s.sii_awaiting_status().unwrap().is_empty());

    let plan = s.sii_send_plan(&[d.id]).unwrap();
    s.sii_send_apply(&plan, "9001").unwrap();
    let esperando = s.sii_awaiting_status().unwrap();
    assert_eq!(
        esperando.iter().map(|x| x.id).collect::<Vec<_>>(),
        vec![d.id]
    );
    assert!(s.sii_pdf_pending().unwrap().is_empty(), "enviado: aún no");

    let fake = FakeSii {
        produccion: true,
        ..Default::default()
    };
    *fake.estado.borrow_mut() = "<SII:RESP_HDR><ESTADO>EPR</ESTADO><GLOSA>Envio Procesado</GLOSA></SII:RESP_HDR><SII:RESP_BODY><ACEPTADOS>1</ACEPTADOS><RECHAZADOS>0</RECHAZADOS><REPAROS>0</REPAROS></SII:RESP_BODY>".into();
    let (cred, t) = s.sii_status_plan(d.id).unwrap();
    let e = sii_ops::check(&fake, &cred, &t).unwrap();
    s.sii_status_apply(&t, &e).unwrap();
    assert!(s.sii_awaiting_status().unwrap().is_empty());
    let pend = s.sii_pdf_pending().unwrap();
    assert_eq!(pend.iter().map(|x| x.id).collect::<Vec<_>>(), vec![d.id]);

    // La carpeta de facturas tiene que existir.
    assert!(s.sii_set_pdf_folder(Some("Z:/no/existe/facturas")).is_err());
    let carpeta = tempfile::tempdir().unwrap();
    let ruta = carpeta.path().to_string_lossy().into_owned();
    assert_eq!(
        s.sii_set_pdf_folder(Some(&ruta)).unwrap(),
        Some(ruta.clone())
    );
    assert_eq!(s.sii_pdf_folder().unwrap(), Some(ruta));
    let pdf = BASE64.encode(b"%PDF-1.4 factura");
    let f = s.sii_save_pdf(d.id, carpeta.path(), &pdf, false).unwrap();
    assert_eq!(f.name, "33-100.pdf");
    assert!(carpeta.path().join("33-100.pdf").exists());
    assert!(s.sii_pdf_pending().unwrap().is_empty(), "ya guardado");
    assert_eq!(s.sii_set_pdf_folder(None).unwrap(), None);
}

/// Pedido de la tienda: la factura lleva el domicilio de la ficha del cliente, no la dirección de
/// entrega que venía en el pedido. Una venta que no es de la tienda respeta lo escrito en el documento.
#[test]
fn factura_de_un_pedido_de_la_tienda_usa_el_domicilio_de_la_ficha() {
    use nucleo_app::NewCustomer;
    use nucleo_app::sale_terms::{Receiver, SaleReference, SaleTerms};
    use nucleo_app::sales_ops::{EffectInput, LineInput, SaleInput};
    let (_d, _a, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    s.sii_load_caf(&caf(RUT, 33, 1, 5)).unwrap();
    let c = s
        .add_customer(&NewCustomer {
            name: "Biosur SpA".into(),
            rut: Some("77.777.777-7".into()),
            profile: nucleo_db::customers::CustomerProfile {
                business_activity: Some("Venta por internet".into()),
                address: Some("La Capitanía 80 of. 108".into()),
                commune: Some("Las Condes".into()),
                city: Some("Santiago".into()),
                ..Default::default()
            },
            ..Default::default()
        })
        .unwrap();
    let mut venta = |kind: &str| {
        let v = s
            .save_sale(
                &SaleInput {
                    doc_type: "VEN".into(),
                    customer_uid: Some(c.uid.clone()),
                    issue_date: "2026-12-03".into(),
                    lines: vec![LineInput {
                        product_uid: None,
                        description: "RC-5+ con sonda".into(),
                        qty_milli: 10_000,
                        unit_price_minor: 23_445,
                        discount_ppm: 0,
                        taxable: true,
                        detail: None,
                    }],
                    notes: None,
                    terms: Some(SaleTerms {
                        payment: "transferencia".into(),
                        references: vec![SaleReference {
                            kind: kind.into(),
                            folio: "1266".into(),
                            date: Some("2026-12-03".into()),
                            note: None,
                        }],
                        receiver: Some(Receiver {
                            address: Some("Cadaqués 8025".into()),
                            commune: Some("Renca".into()),
                            ..Default::default()
                        }),
                        ..Default::default()
                    }),
                },
                None,
            )
            .unwrap()
            .summary
            .uid;
        s.effect_sale(
            &v,
            &EffectInput {
                mode: "contado".into(),
                method: "Transferencia".into(),
                due_date: None,
                account_uid: None,
            },
        )
        .unwrap();
        let b = s.sii_sale_draft(&v).unwrap();
        (b.receptor.direccion, b.receptor.comuna, b.receptor.ciudad)
    };
    assert_eq!(
        venta("WEB"),
        (
            Some("La Capitanía 80 of. 108".into()),
            Some("Las Condes".into()),
            Some("Santiago".into())
        )
    );
    let (dir, comuna, _) = venta("801");
    assert_eq!(
        (dir.as_deref(), comuna.as_deref()),
        (Some("Cadaqués 8025"), Some("Renca"))
    );
}

#[test]
fn folio_de_un_documento_rechazado_se_reutiliza() {
    let (_d, _a, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    s.sii_load_caf(&caf(RUT, 33, 1, 3)).unwrap();
    let d1 = s.sii_issue(&factura()).unwrap();
    let d2 = s.sii_issue(&factura()).unwrap();
    assert_eq!((d1.folio, d2.folio), (1, 2));

    // El SII rechaza el envío completo: esos documentos no quedaron registrados allá.
    let fake = FakeSii::default();
    let plan = s.sii_send_plan(&[d1.id, d2.id]).unwrap();
    let track = sii_ops::send(&fake, &plan).unwrap();
    s.sii_send_apply(&plan, &track).unwrap();
    *fake.estado.borrow_mut() = "<SII:RESP_HDR><ESTADO>RSC</ESTADO><GLOSA>Rechazado por Error en Schema</GLOSA></SII:RESP_HDR>".into();
    let (cred, t) = s.sii_status_plan(d1.id).unwrap();
    let e = sii_ops::check(&fake, &cred, &t).unwrap();
    let docs = s.sii_status_apply(&t, &e).unwrap();
    assert!(docs.iter().all(|d| d.estado == "rechazado"));

    // Los folios vuelven a estar disponibles: 1 sin usar + 2 reutilizables; el próximo es el 1.
    let f = &s.sii_status().unwrap().folios[0];
    assert_eq!((f.siguiente, f.restantes, f.reutilizables), (1, 3, 2));

    // Se reutilizan de menor a mayor y después sigue el folio nuevo.
    let n1 = s.sii_issue(&factura()).unwrap();
    assert_eq!((n1.folio, n1.estado.as_str()), (1, "firmado"));
    assert_ne!(n1.id, d1.id);
    let f = &s.sii_status().unwrap().folios[0];
    assert_eq!((f.siguiente, f.restantes, f.reutilizables), (2, 2, 1));
    assert_eq!(s.sii_issue(&factura()).unwrap().folio, 2);
    assert_eq!(s.sii_issue(&factura()).unwrap().folio, 3);
    assert!(
        s.sii_issue(&factura())
            .unwrap_err()
            .to_string()
            .contains("no quedan folios")
    );
    // Quedan los tres vigentes; los dos rechazados ya no están en la lista ni se pueden reenviar.
    let lista = s.sii_documents(None).unwrap();
    assert_eq!(lista.len(), 3);
    assert!(lista.iter().all(|d| d.estado == "firmado"));
    assert!(s.sii_send_plan(&[d1.id]).is_err());

    // Rechazo «por repetido»: ese folio ya existe en el SII y no se vuelve a usar.
    s.sii_load_caf(&caf(RUT, 33, 4, 5)).unwrap();
    let r = s.sii_issue(&factura()).unwrap();
    assert_eq!(r.folio, 4);
    let plan = s.sii_send_plan(&[r.id]).unwrap();
    s.sii_send_apply(&plan, "9001").unwrap();
    *fake.estado.borrow_mut() =
        "<SII:RESP_HDR><ESTADO>RPT</ESTADO><GLOSA>Rechazado por Envio Repetido</GLOSA></SII:RESP_HDR>".into();
    let e = sii_ops::check(&fake, &cred, "9001").unwrap();
    // El número de seguimiento es el mismo del sobre anterior, que ya no tiene documentos vigentes.
    let docs = s.sii_status_apply("9001", &e).unwrap();
    assert_eq!(docs.len(), 1);
    assert_eq!(docs[0].estado, "rechazado");
    let f = s.sii_status().unwrap().folios;
    assert_eq!(f.iter().map(|x| x.reutilizables).sum::<u64>(), 0);
    assert_eq!(s.sii_issue(&factura()).unwrap().folio, 5);
}

/// Guía de despacho «ventas por efectuar»: al confirmarla sale el stock y no queda deuda; se emite
/// como guía (52). Al recibir, se factura la guía: la factura cita la guía y la OC, cobra, lleva las
/// series de la guía y no vuelve a descontar stock. Un traslado interno no mueve stock ni se factura.
#[test]
fn guia_de_despacho_y_su_factura() {
    use nucleo_app::NewCustomer;
    use nucleo_app::guide_ops::GuideInvoiceInput;
    use nucleo_app::sale_terms::SaleTerms;
    use nucleo_app::sales_ops::{EffectInput, LineInput, NewProduct, SaleInput};
    let (_d, _a, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    s.sii_load_caf(&caf(RUT, 52, 1, 5)).unwrap();
    s.sii_load_caf(&caf(RUT, 33, 1, 5)).unwrap();
    let c = s
        .add_customer(&NewCustomer {
            name: "Lácteos Ejemplo S.A.".into(),
            rut: Some("77.777.777-7".into()),
            profile: nucleo_db::customers::CustomerProfile {
                business_activity: Some("Lechería".into()),
                address: Some("Fundo Mulpulmo km 16".into()),
                commune: Some("Osorno".into()),
                city: Some("Osorno".into()),
                ..Default::default()
            },
            ..Default::default()
        })
        .unwrap();
    let p = s
        .add_product(&NewProduct {
            sku: None,
            name: "RC-17N".into(),
            unit: None,
            kind: "producto".into(),
            price_minor: 4_790,
            cost_minor: Some(2_000),
            taxable: Some(true),
            initial_stock_milli: Some(10_000),
            category_uid: None,
            extra_category_uids: None,
            cost_sheet: None,
            stock_policy: None,
        })
        .unwrap()
        .uid;
    let stock =
        |s: &CompanySession| s.product_inventory(&p, None).unwrap().by_warehouse[0].on_hand_milli;
    let guia = |s: &mut CompanySession, kind: u8| {
        let uid = s
            .save_sale(
                &SaleInput {
                    doc_type: "VEN".into(),
                    customer_uid: Some(c.uid.clone()),
                    issue_date: "2026-12-04".into(),
                    lines: vec![LineInput {
                        product_uid: Some(p.clone()),
                        description: "RC-17N".into(),
                        qty_milli: 3_000,
                        unit_price_minor: 4_790,
                        discount_ppm: 0,
                        taxable: true,
                        detail: None,
                    }],
                    notes: None,
                    terms: Some(SaleTerms {
                        document: "guia".into(),
                        transfer_kind: Some(kind),
                        ..Default::default()
                    }),
                },
                None,
            )
            .unwrap()
            .summary
            .uid;
        s.effect_sale(
            &uid,
            &EffectInput {
                mode: "contado".into(),
                method: "Transferencia".into(),
                due_date: None,
                account_uid: None,
            },
        )
        .unwrap();
        uid
    };

    let g = guia(&mut s, 2);
    assert_eq!(
        stock(&s),
        7_000,
        "la guía de venta por efectuar descuenta stock"
    );
    let gv = s.sale(&g).unwrap();
    assert_eq!(gv.summary.paid_minor, 0);
    assert_eq!(gv.summary.payment_state, "pagada", "la guía no deja deuda");
    s.add_serials(&p, &["CMN0001".into(), "CMN0002".into(), "CMN0003".into()])
        .unwrap();
    let uids: Vec<String> = s
        .serials(&nucleo_app::serial_ops::SerialFilter {
            product_uid: Some(p.clone()),
            ..Default::default()
        })
        .unwrap()
        .into_iter()
        .map(|x| x.uid)
        .collect();
    s.assign_serials(&g, &uids).unwrap();

    // Facturar antes de emitir la guía: se pide emitirla primero.
    let e = s
        .invoice_from_guide(
            &g,
            &GuideInvoiceInput {
                mode: "credito".into(),
                due_date: Some("2027-01-03".into()),
                ..Default::default()
            },
        )
        .unwrap_err()
        .to_string();
    assert!(e.contains("emite la guía"), "{e}");

    let b = s.sii_sale_draft(&g).unwrap();
    assert_eq!(b.tipo, 52);
    assert_eq!(b.ind_traslado, Some(2));
    assert_eq!(b.forma_pago, None);
    let doc = s.sii_issue(&b).unwrap();
    assert_eq!(doc.tipo, 52);
    let st = s.guide_status(&g).unwrap();
    assert_eq!(st.folio, Some(doc.folio as i64));
    assert!(st.invoice_uid.is_none());

    let f = s
        .invoice_from_guide(
            &g,
            &GuideInvoiceInput {
                po_folio: Some("22.112".into()),
                po_date: Some("2026-10-20".into()),
                mode: "credito".into(),
                due_date: Some("2027-01-03".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(
        stock(&s),
        7_000,
        "la factura de la guía no vuelve a descontar stock"
    );
    assert_eq!(f.summary.total_minor, gv.summary.total_minor);
    assert_eq!(
        f.summary.payment_state, "sin_pago",
        "la factura sí queda por cobrar"
    );
    let fb = s.sii_sale_draft(&f.summary.uid).unwrap();
    assert_eq!(fb.tipo, 33);
    let refs: Vec<(String, String)> = fb
        .referencias
        .iter()
        .map(|r| (r.tipo.clone(), r.folio.clone()))
        .collect();
    assert!(
        refs.contains(&("52".into(), doc.folio.to_string())),
        "{refs:?}"
    );
    assert!(refs.contains(&("801".into(), "22.112".into())), "{refs:?}");
    assert!(
        fb.detalle[0]
            .descripcion
            .as_deref()
            .is_some_and(|d| d.contains("CMN0001")),
        "las series de la guía salen en la factura"
    );
    assert_eq!(
        s.guide_status(&g).unwrap().invoice_number.as_deref(),
        Some(f.summary.number.as_str())
    );
    assert!(
        s.invoice_from_guide(
            &g,
            &GuideInvoiceInput {
                mode: "contado".into(),
                method: "Transferencia".into(),
                ..Default::default()
            }
        )
        .is_err(),
        "una guía se factura una vez"
    );

    // Traslado interno: no mueve stock ni se factura.
    let t = guia(&mut s, 5);
    assert_eq!(stock(&s), 7_000);
    let bt = s.sii_sale_draft(&t).unwrap();
    s.sii_issue(&bt).unwrap();
    assert!(
        s.invoice_from_guide(
            &t,
            &GuideInvoiceInput {
                mode: "contado".into(),
                method: "Transferencia".into(),
                ..Default::default()
            }
        )
        .is_err()
    );
}

/// La guía no es una venta: la venta es su factura (D-GUIA-02). Ninguna guía entra en los totales
/// de ventas; la mercadería sale del stock una sola vez (con la guía o, si la guía fue un traslado
/// que no es venta, con la factura); una factura armada a mano que cita la guía queda unida a ella
/// al confirmarse, y las que quedaron sueltas antes se unen con `link_guide_invoices` devolviendo
/// el stock descontado dos veces. En la Mesa, la guía y su factura son un solo pedido.
#[test]
fn la_guia_no_es_venta_y_su_factura_se_cuenta_una_sola_vez() {
    use nucleo_app::NewCustomer;
    use nucleo_app::guide_ops::GuideInvoiceInput;
    use nucleo_app::report_ops::ReportParams;
    use nucleo_app::sale_terms::{SaleReference, SaleTerms};
    use nucleo_app::sales_ops::{EffectInput, ExternalRefInput, LineInput, NewProduct, SaleInput};
    let (_d, _a, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    s.sii_load_caf(&caf(RUT, 52, 1, 9)).unwrap();
    s.sii_load_caf(&caf(RUT, 33, 1, 9)).unwrap();
    let c = s
        .add_customer(&NewCustomer {
            name: "Servicio de Salud Sur Oriente".into(),
            rut: Some("77.777.777-7".into()),
            profile: nucleo_db::customers::CustomerProfile {
                business_activity: Some("Salud".into()),
                address: Some("Concha y Toro 3459".into()),
                commune: Some("Puente Alto".into()),
                city: Some("Santiago".into()),
                ..Default::default()
            },
            ..Default::default()
        })
        .unwrap();
    let p = s
        .add_product(&NewProduct {
            sku: None,
            name: "RC-5+".into(),
            unit: None,
            kind: "producto".into(),
            price_minor: 22_000,
            cost_minor: Some(10_000),
            taxable: Some(true),
            initial_stock_milli: Some(20_000),
            category_uid: None,
            extra_category_uids: None,
            cost_sheet: None,
            stock_policy: None,
        })
        .unwrap()
        .uid;
    let stock =
        |s: &CompanySession| s.product_inventory(&p, None).unwrap().by_warehouse[0].on_hand_milli;
    let line = |qty: i64| LineInput {
        product_uid: Some(p.clone()),
        description: "RC-5+".into(),
        qty_milli: qty * 1_000,
        unit_price_minor: 22_000,
        discount_ppm: 0,
        taxable: true,
        detail: None,
    };
    let credit = EffectInput {
        mode: "credito".into(),
        method: String::new(),
        due_date: Some("2027-01-21".into()),
        account_uid: None,
    };
    let sale = |s: &mut CompanySession, terms: SaleTerms, qty: i64| {
        let uid = s
            .save_sale(
                &SaleInput {
                    doc_type: "VEN".into(),
                    customer_uid: Some(c.uid.clone()),
                    issue_date: "2026-12-15".into(),
                    lines: vec![line(qty)],
                    notes: None,
                    terms: Some(terms),
                },
                None,
            )
            .unwrap()
            .summary
            .uid;
        s.effect_sale(&uid, &credit).unwrap();
        uid
    };
    let guia = |s: &mut CompanySession, kind: u8, qty: i64| {
        let uid = sale(
            s,
            SaleTerms {
                document: "guia".into(),
                transfer_kind: Some(kind),
                ..Default::default()
            },
            qty,
        );
        let b = s.sii_sale_draft(&uid).unwrap();
        let folio = s.sii_issue(&b).unwrap().folio;
        (uid, folio.to_string())
    };
    let factura_que_cita = |folio: &str| SaleTerms {
        document: "factura".into(),
        payment: "credito".into(),
        references: vec![SaleReference {
            kind: "52".into(),
            folio: folio.into(),
            date: Some("2026-12-15".into()),
            note: None,
        }],
        ..Default::default()
    };
    let december = |s: &CompanySession| {
        let r = s
            .report(&ReportParams {
                id: "ventas_periodo".into(),
                from: Some("2026-12-01".into()),
                to: Some("2026-12-31".into()),
                group: None,
            })
            .unwrap();
        let t = r.totals.unwrap();
        (t[1].int(), t[4].int())
    };
    let one = 5 * 22_000 + 5 * 22_000 * 19 / 100;

    // 1. Una guía de venta: sale el stock, pero no es una venta.
    let (g1, f1) = guia(&mut s, 1, 5);
    assert_eq!(stock(&s), 15_000);
    assert_eq!(december(&s), (0, 0), "la guía no se cuenta como venta");

    // 2. Su factura armada a mano (como la hizo Claude): cita la guía y queda unida al confirmarse.
    let inv1 = sale(&mut s, factura_que_cita(&f1), 5);
    assert_eq!(
        stock(&s),
        15_000,
        "la factura de la guía no descuenta otra vez"
    );
    assert_eq!(december(&s), (1, one), "guía + factura = una sola venta");
    let st = s.guide_status(&g1).unwrap();
    assert_eq!(
        st.invoice_uid.as_deref(),
        Some(inv1.as_str()),
        "la guía ya tiene su factura"
    );
    assert!(
        s.invoice_from_guide(
            &g1,
            &GuideInvoiceInput {
                mode: "contado".into(),
                method: "Transferencia".into(),
                ..Default::default()
            }
        )
        .is_err(),
        "y no se factura otra vez"
    );
    let desk = s.order_desk(Some(366)).unwrap();
    let g1n = s.sale(&g1).unwrap().summary.number;
    assert!(
        !desk.iter().any(|o| o.sale.number == g1n),
        "la guía facturada no es otro pedido en la Mesa"
    );

    // 3. «Otros traslados no venta» que después se vende: la guía no mueve stock y la factura sí.
    let (g2, _) = guia(&mut s, 6, 4);
    assert_eq!(stock(&s), 15_000);
    let st2 = s.guide_status(&g2).unwrap();
    assert!(st2.invoiceable && st2.invoice_moves_stock);
    let g2n = s.sale(&g2).unwrap().summary.number;
    let o = s
        .order_desk(Some(366))
        .unwrap()
        .into_iter()
        .find(|o| o.sale.number == g2n)
        .unwrap();
    assert_eq!(o.payment.label, "Se cobra con su factura");
    // Firmada sin enviar: primero se envía al SII; después pide «falta factura».
    assert!(
        o.invoice.label.starts_with("Guía de despacho"),
        "{:?}",
        o.invoice
    );
    s.invoice_from_guide(
        &g2,
        &GuideInvoiceInput {
            mode: "credito".into(),
            due_date: Some("2027-01-21".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(
        stock(&s),
        11_000,
        "la mercadería sale una vez, con la factura"
    );
    assert_eq!(december(&s).0, 2);

    // 4. Una factura que quedó suelta antes (aquí: confirmada antes de existir la guía que cita):
    //    descontó stock y la guía también. La reparación la une y devuelve lo descontado de más.
    let next = (f1.parse::<i64>().unwrap() + 2).to_string();
    let inv3 = sale(&mut s, factura_que_cita(&next), 3);
    assert_eq!(stock(&s), 8_000);
    let (g3, f3) = guia(&mut s, 1, 3);
    assert_eq!(f3, next);
    assert_eq!(stock(&s), 5_000, "stock descontado dos veces");
    let linked = s.link_guide_invoices().unwrap();
    assert_eq!(linked.len(), 1, "{linked:?}");
    assert!(linked[0].stock_returned);
    assert_eq!(stock(&s), 8_000, "volvió lo que la factura descontó de más");
    assert_eq!(
        s.guide_status(&g3).unwrap().invoice_uid.as_deref(),
        Some(inv3.as_str())
    );
    assert!(
        s.link_guide_invoices().unwrap().is_empty(),
        "lo ya unido no se vuelve a tocar"
    );
    assert_eq!(december(&s).0, 3);

    // 5. Una venta anotada con una guía emitida en otro sistema (con su cobro), y su factura:
    //    la factura cobra y la guía queda sin deuda; el stock salió una vez, con la venta-guía.
    let vg = sale(&mut s, SaleTerms::default(), 2);
    s.mark_documented(
        &vg,
        &ExternalRefInput {
            doc_kind: Some("Guía de despacho".into()),
            external_number: Some("34".into()),
            issue_date: Some("2026-11-23".into()),
            observation: None,
        },
    )
    .unwrap();
    assert_eq!(stock(&s), 6_000);
    assert_eq!(
        december(&s).0,
        3,
        "una venta anotada con una guía tampoco es venta"
    );
    let vgn = s.sale(&vg).unwrap().summary.number;
    let o = s
        .order_desk(Some(366))
        .unwrap()
        .into_iter()
        .find(|o| o.sale.number == vgn)
        .unwrap();
    assert!(
        o.invoice.label.ends_with("falta factura"),
        "{:?}",
        o.invoice
    );
    let inv34 = sale(&mut s, factura_que_cita("34"), 2);
    assert_eq!(stock(&s), 6_000);
    assert_eq!(december(&s).0, 4);
    let g = s.sale(&vg).unwrap();
    assert_eq!(
        g.summary.payment_state, "pagada",
        "la deuda es la de la factura"
    );

    // 6. Una guía se factura una sola vez (D-GUIA-03): otra factura que la cita no se confirma.
    let otra = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: Some(c.uid.clone()),
                issue_date: "2026-12-22".into(),
                lines: vec![line(2)],
                notes: None,
                terms: Some(factura_que_cita("34")),
            },
            None,
        )
        .unwrap()
        .summary
        .uid;
    let e = s.effect_sale(&otra, &credit).unwrap_err().to_string();
    assert!(e.contains("ya está facturada"), "{e}");
    assert_eq!(stock(&s), 6_000);

    // 7. Si la factura que cobraba una venta anotada con guía se anula (era un duplicado), esa
    //    venta vuelve a «Te deben» con su saldo.
    s.void_sale(&inv34, "duplicaba la factura del portal")
        .unwrap();
    let g = s.sale(&vg).unwrap();
    assert_eq!(g.summary.payment_state, "sin_pago");
    assert!(
        s.list_sales(&nucleo_app::sales_ops::SaleFilter {
            query: None,
            view: Some("por_cobrar".into()),
        })
        .unwrap()
        .iter()
        .any(|x| x.uid == vg)
    );
    assert!(s.restore_guide_debts().unwrap().is_empty());

    // 8. Anular la factura de una guía no devuelve stock que la factura nunca sacó.
    s.void_sale(&inv1, "prueba").unwrap();
    assert_eq!(stock(&s), 6_000);
    assert!(
        s.guide_status(&g1).unwrap().invoice_uid.is_none(),
        "la guía queda por facturar"
    );
}

/// Servicio REST de boletas simulado (apicert / pangal).
#[derive(Default)]
struct FakeBoletas {
    subido: RefCell<Vec<u8>>,
}

impl SiiHttp for FakeBoletas {
    fn get(&self, url: &str, headers: &[(&str, &str)]) -> Result<String, String> {
        if url == "https://apicert.sii.cl/recursos/v1/boleta.electronica.semilla" {
            return Ok("<SII:RESPUESTA><SII:RESP_BODY><SEMILLA>000999</SEMILLA></SII:RESP_BODY><SII:RESP_HDR><ESTADO>00</ESTADO></SII:RESP_HDR></SII:RESPUESTA>".into());
        }
        if url == "https://apicert.sii.cl/recursos/v1/boleta.electronica.envio/76000000-0-777" {
            assert!(
                headers
                    .iter()
                    .any(|(k, v)| *k == "Cookie" && *v == "TOKEN=TB1")
            );
            return Ok(r#"{"estado":"EPR","estadistica":[{"tipo":39,"informados":1,"aceptados":1,"rechazados":0,"reparos":0}]}"#.into());
        }
        Err(format!("GET inesperado {url}"))
    }
    fn post(
        &self,
        url: &str,
        ct: &str,
        headers: &[(&str, &str)],
        body: &[u8],
    ) -> Result<String, String> {
        let text = String::from_utf8_lossy(body).to_string();
        if url == "https://apicert.sii.cl/recursos/v1/boleta.electronica.token" {
            assert_eq!(ct, "application/xml");
            assert!(text.contains("000999") && text.contains("SignatureValue"));
            return Ok("<SII:RESPUESTA><SII:RESP_BODY><TOKEN>TB1</TOKEN></SII:RESP_BODY><SII:RESP_HDR><ESTADO>00</ESTADO></SII:RESP_HDR></SII:RESPUESTA>".into());
        }
        if url == "https://pangal.sii.cl/recursos/v1/boleta.electronica.envio" {
            assert!(ct.starts_with("multipart/form-data"));
            assert!(
                headers
                    .iter()
                    .any(|(k, v)| *k == "Cookie" && *v == "TOKEN=TB1")
            );
            assert!(
                text.contains("name=\"rutCompany\"\r\n\r\n76000000")
                    && text.contains("<EnvioBOLETA")
            );
            *self.subido.borrow_mut() = body.to_vec();
            return Ok(r#"{"rut_emisor":"76000000-0","rut_envia":"11111111-1","trackid":777,"estado":"REC"}"#.into());
        }
        Err(format!("POST inesperado {url}"))
    }
}

/// Boleta desde una venta: precios con IVA incluido calculados con la tasa del negocio, receptor
/// genérico sin cliente, envío por el servicio REST de boletas y estado del envío. Las boletas no se
/// mezclan con facturas en un envío.
#[test]
fn boleta_desde_una_venta_y_su_envio() {
    use nucleo_app::sale_terms::SaleTerms;
    use nucleo_app::sales_ops::{EffectInput, LineInput, SaleInput};
    let (_d, _a, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    s.sii_load_caf(&caf(RUT, 39, 1, 5)).unwrap();
    s.sii_load_caf(&caf(RUT, 33, 1, 5)).unwrap();
    let v = s
        .save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: None,
                issue_date: "2026-12-04".into(),
                lines: vec![LineInput {
                    product_uid: None,
                    description: "RC-5+ con sonda".into(),
                    qty_milli: 2_000,
                    // 27.900 con IVA en la tienda.
                    unit_price_minor: 23_445,
                    discount_ppm: 0,
                    taxable: true,
                    detail: None,
                }],
                notes: None,
                terms: Some(SaleTerms {
                    document: "boleta".into(),
                    payment: "tarjeta".into(),
                    ..Default::default()
                }),
            },
            None,
        )
        .unwrap()
        .summary
        .uid;
    s.effect_sale(
        &v,
        &EffectInput {
            mode: "contado".into(),
            method: "Tarjeta de débito".into(),
            due_date: None,
            account_uid: None,
        },
    )
    .unwrap();
    let b = s.sii_sale_draft(&v).unwrap();
    assert_eq!(b.tipo, 39);
    assert_eq!(b.detalle[0].precio, Some(27_900), "precio con IVA incluido");
    assert_eq!(b.detalle[0].monto, 55_800);
    assert!(b.receptor.rut.is_empty(), "sin cliente: receptor genérico");
    let doc = s.sii_issue(&b).unwrap();
    assert_eq!(
        (doc.tipo, doc.receptor_rut.as_str(), doc.total_minor),
        (39, "66666666-6", 55_800)
    );
    assert!(s.sii_sale_draft(&v).is_err(), "una venta, una boleta");

    // Una factura no viaja en el mismo envío que una boleta.
    let f = s.sii_issue(&factura()).unwrap();
    assert!(s.sii_send_plan(&[doc.id, f.id]).is_err());

    let fake = FakeBoletas::default();
    let plan = s.sii_send_plan(&[doc.id]).unwrap();
    assert!(plan.file_name.starts_with("EnvioBOLETA_"));
    let track = sii_ops::send(&fake, &plan).unwrap();
    assert_eq!(track, "777");
    s.sii_send_apply(&plan, &track).unwrap();
    let (cred, t) = s.sii_status_plan(doc.id).unwrap();
    assert!(cred.boleta);
    let e = sii_ops::check(&fake, &cred, &t).unwrap();
    let docs = s.sii_status_apply(&t, &e).unwrap();
    assert_eq!(docs[0].estado, "aceptado");
}

/// Enviar al SII no se deshace: si lo pide el agente, exige la aprobación de la persona, que vale
/// para esos mismos documentos, una sola vez. La persona, por su cuenta, envía como siempre.
#[test]
fn enviar_al_sii_pedido_por_el_agente_exige_aprobacion_de_la_persona() {
    use nucleo_app::agentic::{ToolRegistry, approval_hash_ids};
    use serde_json::json;
    let reg = ToolRegistry::from_json(
        r#"[{"name":"enviar_documentos_sii","nivel":"completo","riesgo":"R5"}]"#,
    )
    .unwrap();
    let (_d, _app, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    s.sii_load_caf(&caf(RUT, 33, 1, 5)).unwrap();
    let d1 = s.sii_issue(&factura()).unwrap();
    let d2 = s.sii_issue(&factura()).unwrap();
    let d3 = s.sii_issue(&factura()).unwrap();

    // La persona, sin el agente: no hace falta nada más que su propio clic.
    let h3 = approval_hash_ids("sii_enviar", &[d3.id]);
    assert!(!s.approval_needed("sii_enviar", &h3).unwrap());
    let plan = s.sii_send_plan(&[d3.id]).unwrap();
    s.sii_send_apply(&plan, "7000").unwrap();

    // El agente pide enviar d1 y d2: sin aprobación no hay sobre.
    let call = s
        .agent_call_begin(
            &reg,
            "claude",
            "enviar_documentos_sii",
            &json!({ "documentos": ["33-1", "33-2"] }),
            "completo",
        )
        .unwrap();
    let h12 = approval_hash_ids("sii_enviar", &[d1.id, d2.id]);
    assert!(s.approval_needed("sii_enviar", &h12).unwrap());
    let e = s.sii_send_plan(&[d1.id, d2.id]).err().unwrap().to_string();
    assert!(e.contains("aprobación de la persona"), "{e}");
    // El aviso se arma desde la base: tipo, folio, receptor y total de cada documento.
    let ask = s.approval_describe("sii_enviar", &[d1.id, d2.id]).unwrap();
    assert!(
        ask.text.contains("N° 1")
            && ask.text.contains("N° 2")
            && ask.text.contains("no se puede deshacer"),
        "{}",
        ask.text
    );
    assert!(ask.subject.starts_with("2 documentos"), "{}", ask.subject);
    assert!(s.approval_describe("sii_enviar", &[d1.id, 9_999]).is_err());

    // Una aprobación para otra lista no sirve para esta.
    s.approval_grant(
        "sii_enviar",
        "solo el 1",
        &approval_hash_ids("sii_enviar", &[d1.id]),
    )
    .unwrap();
    assert!(s.sii_send_plan(&[d1.id, d2.id]).is_err());
    // La persona aprueba exactamente d1 y d2 (en cualquier orden): ahora sí.
    s.approval_grant(
        "sii_enviar",
        &ask.subject,
        &approval_hash_ids("sii_enviar", &[d2.id, d1.id]),
    )
    .unwrap();
    assert!(!s.approval_needed("sii_enviar", &h12).unwrap());
    let plan = s.sii_send_plan(&[d1.id, d2.id]).unwrap();
    let docs = s.sii_send_apply(&plan, "7001").unwrap();
    assert!(docs.iter().all(|d| d.estado == "enviado"));
    s.agent_call_end(call, true, "").unwrap();

    // Quedó en la auditoría quién aprobó (la persona, sin la marca del agente).
    let log = s.audit_log("aprobacion", None).unwrap();
    assert!(
        log.iter()
            .any(|r| r.entity == "aprobacion" && !r.user_name.contains("(Claude)"))
    );

    // De un solo uso: la misma lista ya no tiene aprobación vigente (el margen tras la llamada
    // sigue contando como del agente). La de «solo el 1», sin usar, se anula con el interruptor.
    assert!(s.approval_needed("sii_enviar", &h12).unwrap(), "ya se usó");
    assert_eq!(s.approvals_revoke_all().unwrap(), 1);
    assert_eq!(s.approvals_revoke_all().unwrap(), 0);
    // Tipo desconocido: no se anota.
    assert!(s.approval_grant("pagar", "x", "abc").is_err());
}

/// La factura llega al cliente: aceptada por el SII, NÚCLEO avisa que falta el XML; con la casilla
/// anotada en su ficha se lo envía solo, en un sobre dirigido a su RUT, y no lo repite. Si el
/// cliente la reclama en el SII, queda a la vista hasta que una nota de crédito la anula.
#[test]
fn el_xml_llega_a_la_casilla_del_cliente_y_se_ven_los_reclamos() {
    use nucleo_app::NewCustomer;
    use nucleo_app::agent_policy::{AgentPolicyInput, OutHours};
    use nucleo_app::auto_ops::run_due;
    use nucleo_app::mail_ops::{MailSetup, MailTransport, OutgoingMail};
    use nucleo_app::sales_ops::{EffectInput, LineInput, SaleInput};
    use nucleo_app::sii_exchange::check_claims;
    #[derive(Default)]
    struct Casilla {
        sent: RefCell<Vec<OutgoingMail>>,
        fail: bool,
    }
    impl MailTransport for Casilla {
        fn send(&self, m: &OutgoingMail) -> Result<(), String> {
            if self.fail {
                return Err("sin conexión".into());
            }
            self.sent.borrow_mut().push(m.clone());
            Ok(())
        }
    }
    let (_d, _a, mut s) = session();
    setup(&mut s);
    s.sii_load_certificate(&pfx(), "clave").unwrap();
    let st = s.sii_status().unwrap();
    s.sii_save_setup(&SiiSetup {
        ambiente: Ambiente::Produccion,
        emisor: st.emisor.clone(),
        resolucion_fecha: Some("2026-12-10".into()),
        resolucion_numero: Some(80),
    })
    .unwrap();
    s.sii_load_caf(&caf(RUT, 33, 100, 105)).unwrap();
    s.sii_load_caf(&caf(RUT, 61, 1, 5)).unwrap();
    s.mail_save(&MailSetup {
        host: "smtp.titan.email".into(),
        port: None,
        security: "tls".into(),
        username: "ventas@datalogger.cl".into(),
        password: "clave-de-prueba".into(),
        from_name: "Data Logger".into(),
        from_email: "ventas@datalogger.cl".into(),
        ..Default::default()
    })
    .unwrap();
    // La prueba corre a cualquier hora: sin horario de envío.
    let policy = s.agent_policy().unwrap();
    s.set_agent_policy(&AgentPolicyInput {
        profile: policy.profile.clone(),
        ask: policy.ask.clone(),
        hours: Some(OutHours {
            enabled: false,
            ..Default::default()
        }),
    })
    .unwrap();
    let c = s
        .add_customer(&NewCustomer {
            name: "Servicio de Salud de Prueba".into(),
            rut: Some("77.777.777-7".into()),
            profile: nucleo_db::customers::CustomerProfile {
                business_activity: Some("Servicio de salud".into()),
                address: Some("Av. Uno 100".into()),
                commune: Some("Curicó".into()),
                ..Default::default()
            },
            ..Default::default()
        })
        .unwrap();
    let terms: nucleo_app::sale_terms::SaleTerms = serde_json::from_value(serde_json::json!({
        "references": [{ "kind": "801", "folio": "1000001-12-AG26", "date": "2026-12-10" }]
    }))
    .unwrap();
    let vender = |s: &mut CompanySession| {
        let v = s
            .save_sale(
                &SaleInput {
                    doc_type: "VEN".into(),
                    customer_uid: Some(c.uid.clone()),
                    issue_date: "2026-12-17".into(),
                    lines: vec![LineInput {
                        product_uid: None,
                        description: "GSP-6 PRO".into(),
                        qty_milli: 2000,
                        unit_price_minor: 33_000,
                        discount_ppm: 0,
                        taxable: true,
                        detail: None,
                    }],
                    notes: None,
                    terms: Some(terms.clone()),
                },
                None,
            )
            .unwrap()
            .summary
            .uid;
        s.effect_sale(
            &v,
            &EffectInput {
                mode: "credito".into(),
                method: String::new(),
                due_date: Some("2027-01-16".into()),
                account_uid: None,
            },
        )
        .unwrap();
        let b = s.sii_sale_draft(&v).unwrap();
        s.sii_issue(&b).unwrap()
    };
    let fake = FakeSii {
        produccion: true,
        ..Default::default()
    };
    *fake.estado.borrow_mut() = "<SII:RESP_HDR><ESTADO>EPR</ESTADO><GLOSA>Envio Procesado</GLOSA></SII:RESP_HDR><SII:RESP_BODY><ACEPTADOS>1</ACEPTADOS><RECHAZADOS>0</RECHAZADOS><REPAROS>0</REPAROS></SII:RESP_BODY>".into();
    let aceptar = |s: &mut CompanySession, id: i64| {
        let plan = s.sii_send_plan(&[id]).unwrap();
        let track = sii_ops::send(&fake, &plan).unwrap();
        s.sii_send_apply(&plan, &track).unwrap();
        let (cred, t) = s.sii_status_plan(id).unwrap();
        let e = sii_ops::check(&fake, &cred, &t).unwrap();
        s.sii_status_apply(&t, &e).unwrap();
    };
    let alerta = |s: &CompanySession, kind: &str| {
        s.alerts()
            .unwrap()
            .into_iter()
            .find(|a| a.kind == kind)
            .map(|a| a.count)
    };

    let d = vender(&mut s);
    // Antes de que el SII la acepte no hay nada que enviarle al cliente.
    assert!(s.sii_client_envelope(d.id).is_err());
    assert_eq!(alerta(&s, "xml_clientes"), None);
    aceptar(&mut s, d.id);

    // Compra con orden de Mercado Público y no tiene casilla: se avisa y no sale nada.
    let w = s.sii_xml_waiting().unwrap();
    assert_eq!((w.len(), w[0].xml_to.clone()), (1, None));
    assert_eq!(alerta(&s, "xml_clientes"), Some(1));
    let mail = Casilla::default();
    run_due(&mut s, &mail).unwrap();
    assert!(mail.sent.borrow().is_empty());

    // Casilla mal escrita o del propio negocio: no.
    assert!(s.sii_set_casilla(d.id, "sin-arroba").is_err());
    assert!(s.sii_set_casilla(d.id, "ventas@datalogger.cl").is_err());
    let con = s
        .sii_set_casilla(d.id, "Recepcion@Casilla.cl; dte@casilla.cl")
        .unwrap();
    assert_eq!(
        con.xml_to.as_deref(),
        Some("recepcion@casilla.cl, dte@casilla.cl")
    );

    // Un fallo no se reintenta en la vuelta siguiente, y sigue por enviar.
    let caida = Casilla {
        fail: true,
        ..Default::default()
    };
    assert_eq!(run_due(&mut s, &caida).unwrap()[0].failed, 1);
    assert!(run_due(&mut s, &mail).unwrap().is_empty());
    assert_eq!(s.sii_xml_waiting().unwrap().len(), 1);

    // El envío a mano: el sobre va al RUT del cliente, con el mismo documento firmado.
    let draft = s.sii_xml_draft(d.id).unwrap();
    assert!(draft.body.contains("1000001-12-AG26") && draft.body.contains("$78.540"));
    let m = s.mail_plan(&draft).unwrap();
    assert_eq!(m.attachments[0].name, "EnvioDTE-33-100.xml");
    let xml = String::from_utf8_lossy(&m.attachments[0].data).to_string();
    assert!(xml.contains("<EnvioDTE") && xml.contains("<RutReceptor>77777777-7</RutReceptor>"));
    assert!(!xml.contains("60803000-K") && xml.contains("<NroResol>80</NroResol>"));
    s.mail_record(&m, &Ok(())).unwrap();
    let listo = &s.sii_documents(None).unwrap()[0];
    assert!(listo.xml_sent_at.is_some() && !listo.xml_needed);
    assert_eq!(alerta(&s, "xml_clientes"), None);

    // La segunda sale sola apenas el SII la acepta, una sola vez.
    let d2 = vender(&mut s);
    aceptar(&mut s, d2.id);
    let done = run_due(&mut s, &mail).unwrap();
    assert_eq!((done[0].kind.as_str(), done[0].sent), ("xml_cliente", 1));
    assert_eq!(mail.sent.borrow().len(), 1);
    assert_eq!(
        mail.sent.borrow()[0].draft.to,
        "recepcion@casilla.cl, dte@casilla.cl"
    );
    assert!(run_due(&mut s, &mail).unwrap().is_empty());

    // Uno programado a mano tampoco se duplica, y queda entregado cuando de verdad sale.
    let d3 = vender(&mut s);
    aceptar(&mut s, d3.id);
    let draft = s.sii_xml_draft(d3.id).unwrap();
    let cuando = (time::OffsetDateTime::now_utc() + time::Duration::milliseconds(1200))
        .format(&time::format_description::well_known::Rfc3339)
        .unwrap();
    s.mail_schedule(&draft, &cuando).unwrap();
    assert!(run_due(&mut s, &mail).unwrap().is_empty());
    std::thread::sleep(std::time::Duration::from_millis(1500));
    let due = s.mail_due().unwrap();
    assert_eq!(due[0].mail.attachments[0].name, "EnvioDTE-33-102.xml");
    s.mail_due_done(&due[0], &Ok(())).unwrap();
    assert!(s.sii_xml_waiting().unwrap().is_empty());

    // Editar la ficha sin mandar la casilla la conserva; mandarla vacía la quita.
    let ficha = |dte: Option<&str>| NewCustomer {
        name: "Servicio de Salud de Prueba".into(),
        rut: Some("77.777.777-7".into()),
        profile: nucleo_db::customers::CustomerProfile {
            dte_email: dte.map(String::from),
            ..Default::default()
        },
        ..Default::default()
    };
    let casilla = |c: nucleo_db::customers::CustomerRow| c.profile.dte_email;
    assert!(casilla(s.update_customer(&c.uid, &ficha(None)).unwrap()).is_some());
    assert!(casilla(s.update_customer(&c.uid, &ficha(Some(""))).unwrap()).is_none());
    let con = s.update_customer(&c.uid, &ficha(Some("dte@casilla.cl")));
    assert_eq!(casilla(con.unwrap()).as_deref(), Some("dte@casilla.cl"));

    // El SII dice que el cliente reclamó la primera; por las otras no hay nada.
    let (cred, ask) = s.sii_claims_plan(None).unwrap();
    assert_eq!(ask.len(), 3);
    *fake.reclamos.borrow_mut() = "<S><return><codResp>15</codResp><descResp>Listado</descResp><listaEventosDoc><codEvento>RCD</codEvento><descEvento>Reclamo al Contenido del Documento</descEvento><fechaEvento>25-12-2026 10:00:00</fechaEvento></listaEventosDoc></return></S>".into();
    let una: Vec<_> = ask.iter().filter(|a| a.id == d.id).cloned().collect();
    let r = check_claims(&fake, &cred, &una).unwrap();
    let nuevas = s.sii_claims_apply(&r).unwrap();
    assert_eq!(
        (nuevas.len(), nuevas[0].claim.as_deref()),
        (1, Some("reclamada"))
    );
    assert!(s.sii_claims_apply(&r).unwrap().is_empty(), "avisa una vez");
    assert_eq!(alerta(&s, "reclamadas"), Some(1));
    *fake.reclamos.borrow_mut() =
        "<S><return><codResp>16</codResp><descResp>Sin eventos</descResp></return></S>".into();
    let (_, ask) = s.sii_claims_plan(None).unwrap();
    assert_eq!(
        ask.iter().map(|a| a.id).collect::<Vec<_>>(),
        vec![d3.id, d2.id]
    );
    let r = check_claims(&fake, &cred, &ask).unwrap();
    assert!(s.sii_claims_apply(&r).unwrap().is_empty());
    assert!(
        s.sii_claims_plan(None).unwrap().1.is_empty(),
        "recién vista"
    );
    // Si el SII no responde, es un error y no «sin reclamos».
    *fake.reclamos.borrow_mut() = "<html>mantención</html>".into();
    assert!(check_claims(&fake, &cred, &una).is_err());

    // Anulada con nota de crédito: deja de pedir atención, y la nota también va a la casilla.
    let nc = s
        .sii_issue(&SiiIssueInput {
            tipo: 61,
            receptor: Receptor {
                rut: "77.777.777-7".into(),
                razon_social: "Servicio de Salud de Prueba".into(),
                giro: Some("Servicio de salud".into()),
                direccion: Some("Av. Uno 100".into()),
                comuna: Some("Curicó".into()),
                ..Default::default()
            },
            detalle: vec![Detalle {
                nombre: "GSP-6 PRO".into(),
                cantidad_milli: Some(2000),
                precio: Some(33_000),
                monto: 66_000,
                ..Default::default()
            }],
            referencias: vec![Referencia {
                tipo: "33".into(),
                folio: "100".into(),
                fecha: "2026-12-17".into(),
                codigo: Some(1),
                razon: Some("Anula factura para reemitirla".into()),
            }],
            forma_pago: None,
            fecha: None,
            descuentos_globales: vec![],
            vencimiento: None,
            ind_traslado: None,
            tipo_despacho: None,
            sale_uid: None,
        })
        .unwrap();
    aceptar(&mut s, nc.id);
    assert_eq!(alerta(&s, "reclamadas"), None);
    assert_eq!(run_due(&mut s, &mail).unwrap()[0].sent, 1);
    assert_eq!(
        mail.sent.borrow()[1].attachments[0].name,
        "EnvioDTE-61-1.xml"
    );
}
