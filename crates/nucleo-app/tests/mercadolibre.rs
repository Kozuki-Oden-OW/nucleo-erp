//! Mercado Libre: los pedidos pagados pasan a ventas que descuentan stock, sin duplicar; lo que no
//! calza queda por revisar; los que piden factura quedan como factura con receptor; una cancelación
//! posterior solo se avisa. Mercado Libre se simula con respuestas de ejemplo.

use nucleo_app::core_ops::BusinessPatch;
use nucleo_app::ml_ops::{self, HttpError, MlHttp, Tokens};
use nucleo_app::sales_ops::{NewProduct, SaleFilter};
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore};
use serde_json::{Value, json};
use std::cell::RefCell;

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
        ..Default::default()
    })
    .unwrap();
    (data, app, s)
}

fn product(s: &mut CompanySession, sku: &str, stock: i64) -> String {
    s.add_product(&NewProduct {
        sku: Some(sku.into()),
        name: format!("Producto {sku}"),
        unit: None,
        kind: "producto".into(),
        price_minor: 23_445,
        cost_minor: Some(17_100),
        taxable: Some(true),
        initial_stock_milli: Some(stock * 1000),
        category_uid: None,
        extra_category_uids: None,
        cost_sheet: None,
        stock_policy: None,
    })
    .unwrap()
    .uid
}

fn today() -> String {
    rusqlite::Connection::open_in_memory()
        .unwrap()
        .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
        .unwrap()
}

fn stock(s: &CompanySession, sku: &str) -> i64 {
    s.search_products(sku, 5)
        .unwrap()
        .into_iter()
        .find(|p| p.sku == sku)
        .unwrap()
        .on_hand_milli
        / 1000
}

/// Mercado Libre de mentira: pedidos, facturación y costos por URL.
#[derive(Default)]
struct Fake {
    orders: RefCell<Vec<Value>>,
    billing: RefCell<Vec<(String, Value)>>,
    refreshed: RefCell<u32>,
    /// Lo que responde `/shipments/{id}` (vacío: no existe).
    shipment: RefCell<Value>,
}

impl MlHttp for Fake {
    fn get(&self, url: &str, token: &str) -> Result<Value, HttpError> {
        assert!(!token.is_empty());
        if url.contains("/orders/search") {
            let o = self.orders.borrow().clone();
            return Ok(json!({ "results": o, "paging": { "total": o.len() } }));
        }
        if let Some(rest) = url.split("/orders/").nth(1)
            && let Some(id) = rest.strip_suffix("/billing_info")
        {
            return self
                .billing
                .borrow()
                .iter()
                .find(|(k, _)| k == id)
                .map(|(_, v)| v.clone())
                .ok_or(HttpError::Status(404, "not found".into()));
        }
        if url.contains("/shipments/") && !url.ends_with("/costs") {
            let v = self.shipment.borrow().clone();
            return if v.is_null() {
                Err(HttpError::Status(404, url.into()))
            } else {
                Ok(v)
            };
        }
        if url.contains("/shipments/") {
            return Ok(json!({ "senders": [{ "cost": 3_000 }] }));
        }
        if url.ends_with("/users/me") {
            return Ok(json!({ "id": 123456, "nickname": "DATALOGGER" }));
        }
        Err(HttpError::Status(404, url.into()))
    }
    fn post_form(&self, url: &str, form: &[(&str, &str)]) -> Result<Value, HttpError> {
        assert!(url.ends_with("/oauth/token"));
        assert!(
            form.iter()
                .any(|(k, v)| *k == "client_secret" && *v == "secreto")
        );
        *self.refreshed.borrow_mut() += 1;
        Ok(json!({ "access_token": "APP-nuevo", "refresh_token": "TG-nuevo", "expires_in": 21600 }))
    }
}

fn order(
    id: u64,
    pack: Option<u64>,
    status: &str,
    item: &str,
    sku: &str,
    qty: i64,
    price: f64,
) -> Value {
    json!({
        "id": id, "pack_id": pack, "status": status, "date_created": "2026-11-20T10:00:00.000-03:00",
        "total_amount": price * qty as f64,
        "buyer": { "id": 9, "nickname": "COMPRADOR1", "first_name": "Ana", "last_name": "Pérez" },
        "order_items": [{ "item": { "id": item, "title": format!("Publicación {item}"), "seller_sku": sku },
                          "quantity": qty, "unit_price": price, "sale_fee": 3_000.0 }],
        "payments": [{ "id": id + 1, "status": "approved", "shipping_cost": 0 }],
        "shipping": { "id": id + 2 }
    })
}

fn connect(s: &mut CompanySession, fake: &Fake) {
    s.ml_save_app("1234567890", "secreto", None).unwrap();
    let url = s.ml_auth_url(Some(49152)).unwrap();
    assert!(url.starts_with(
        "https://auth.mercadolibre.cl/authorization?response_type=code&client_id=1234567890"
    ));
    assert!(url.contains("code_challenge_method=S256") && url.contains("state=49152."));
    let state = url
        .split("state=")
        .nth(1)
        .unwrap()
        .split('&')
        .next()
        .unwrap()
        .to_string();
    assert!(s.ml_check_state(Some("otro")).is_err());
    let cfg = s.ml_check_state(Some(&state)).unwrap();
    let t = ml_ops::exchange_code(fake, &cfg, "TG-codigo").unwrap();
    let (id, nick) = ml_ops::me(fake, &t.access_token).unwrap();
    let st = s.ml_connected(&t, &id, nick.as_deref()).unwrap();
    assert!(st.connected && st.nickname.as_deref() == Some("DATALOGGER"));
    // La interfaz nunca recibe la clave ni los tokens.
    let shown = serde_json::to_string(&st).unwrap();
    assert!(!shown.contains("secreto") && !shown.contains("APP-nuevo"));
}

fn sync(s: &mut CompanySession, fake: &Fake) -> ml_ops::MlSyncReport {
    let mut plan = s.ml_sync_plan(Some("2026-11-01")).unwrap();
    let orders = ml_ops::fetch(fake, &mut plan).unwrap();
    s.ml_apply(&plan, &orders).unwrap()
}

#[test]
fn pedidos_pasan_a_ventas_sin_duplicar() {
    let (_d, _app, mut s) = session();
    product(&mut s, "P-00004", 10);
    let fake = Fake::default();
    connect(&mut s, &fake);
    fake.orders.borrow_mut().push(order(
        2_000_001, None, "paid", "MLC1", "P-00004", 2, 27_900.0,
    ));

    let r = sync(&mut s, &fake);
    assert_eq!((r.imported, r.to_review), (1, 0), "{:?}", r.messages);
    assert_eq!(stock(&s, "P-00004"), 8, "descuenta stock");
    let sales = s
        .list_sales(&SaleFilter {
            query: None,
            view: Some("todas".into()),
        })
        .unwrap();
    let sale = s.sale(&sales[0].uid).unwrap();
    // Precio con IVA → neto por unidad (23.445); el total es el que pagó el comprador.
    assert_eq!(sale.summary.total_minor, 55_800);
    assert_eq!(sale.summary.payment_state, "pagada");
    assert_eq!(sale.terms.as_ref().unwrap().references[0].kind, "ML");
    assert_eq!(sale.terms.as_ref().unwrap().references[0].folio, "2000001");

    let o = &s.ml_orders(None).unwrap()[0];
    assert_eq!(
        (
            o.total_minor,
            o.sale_fee_minor,
            o.shipping_cost_minor,
            o.net_minor
        ),
        (55_800, 6_000, 3_000, 46_800)
    );

    // Otra vez: no duplica.
    let r = sync(&mut s, &fake);
    assert_eq!((r.imported, r.unchanged), (0, 1));
    assert_eq!(stock(&s, "P-00004"), 8);
    assert_eq!(
        s.list_sales(&SaleFilter {
            query: None,
            view: Some("todas".into())
        })
        .unwrap()
        .len(),
        1
    );

    // Cancelado después: solo aviso.
    fake.orders.borrow_mut()[0]["status"] = json!("cancelled");
    let r = sync(&mut s, &fake);
    assert_eq!(r.cancelled, 1);
    assert_eq!(s.ml_orders(None).unwrap()[0].status, "cancelada");
    assert!(
        s.ml_orders(None).unwrap()[0]
            .issue
            .as_deref()
            .unwrap()
            .contains("anula la venta")
    );
    assert_eq!(stock(&s, "P-00004"), 8, "NÚCLEO no anula solo");
}

#[test]
fn publicacion_sin_producto_queda_por_revisar_y_se_completa_al_enlazar() {
    let (_d, _app, mut s) = session();
    let uid = product(&mut s, "RC-17N", 50);
    let fake = Fake::default();
    connect(&mut s, &fake);
    fake.orders.borrow_mut().push(order(
        3_000_001,
        Some(9_000),
        "paid",
        "MLC9",
        "SIN-SKU",
        3,
        9_900.0,
    ));
    fake.orders.borrow_mut().push(order(
        3_000_002,
        Some(9_000),
        "paid",
        "MLC9",
        "SIN-SKU",
        1,
        9_900.0,
    ));

    let r = sync(&mut s, &fake);
    assert_eq!(r.to_review, 1, "un carrito = una venta");
    let o = s.ml_orders(None).unwrap();
    assert!(
        o.iter()
            .all(|x| x.status == "por_revisar" && x.issue.as_deref().unwrap().contains("MLC9"))
    );
    assert_eq!(stock(&s, "RC-17N"), 50);

    s.ml_link_item("mlc9", None, &uid, Some("Publicación MLC9"))
        .unwrap();
    let r = sync(&mut s, &fake);
    assert_eq!(r.completed, 1, "{:?}", r.messages);
    assert_eq!(stock(&s, "RC-17N"), 46);
    assert_eq!(
        s.list_sales(&SaleFilter {
            query: None,
            view: Some("todas".into())
        })
        .unwrap()
        .len(),
        1
    );
}

#[test]
fn comprador_con_factura_y_token_renovado() {
    let (_d, _app, mut s) = session();
    product(&mut s, "GSP6", 5);
    let fake = Fake::default();
    connect(&mut s, &fake);
    // Token vencido: se renueva solo y se guarda el nuevo.
    s.ml_connected(
        &Tokens {
            access_token: "viejo".into(),
            refresh_token: Some("TG-viejo".into()),
            expires_at: 0,
        },
        "123456",
        Some("DATALOGGER"),
    )
    .unwrap();
    let before = *fake.refreshed.borrow();
    fake.orders
        .borrow_mut()
        .push(order(4_000_001, None, "paid", "MLC5", "GSP6", 1, 49_900.0));
    fake.billing.borrow_mut().push((
        "4000001".into(),
        json!({ "billing_info": { "doc_type": "RUT", "doc_number": "76123456-0", "additional_info": [
            { "type": "BUSINESS_NAME", "value": "Panadería La Espiga SpA" },
            { "type": "STREET_NAME", "value": "Merced" }, { "type": "STREET_NUMBER", "value": "838" } ] } }),
    ));
    // Un pedido cancelado que nunca se importó no se registra.
    fake.orders.borrow_mut().push(order(
        4_000_002,
        None,
        "cancelled",
        "MLC5",
        "GSP6",
        1,
        49_900.0,
    ));

    let r = sync(&mut s, &fake);
    assert_eq!(*fake.refreshed.borrow(), before + 1);
    assert_eq!((r.imported, r.to_invoice), (1, 1), "{:?}", r.messages);
    let sales = s
        .list_sales(&SaleFilter {
            query: None,
            view: Some("todas".into()),
        })
        .unwrap();
    assert_eq!(sales.len(), 1);
    let sale = s.sale(&sales[0].uid).unwrap();
    assert_eq!(sale.summary.doc_type, "FV");
    let rec = sale.terms.unwrap().receiver.unwrap();
    assert_eq!(rec.name.as_deref(), Some("Panadería La Espiga SpA"));
    assert_eq!(rec.address.as_deref(), Some("Merced 838"));
    assert!(s.ml_orders(None).unwrap()[0].needs_invoice);
    assert_eq!(s.ml_orders(None).unwrap().len(), 1);
    // El token nuevo quedó guardado: la próxima vez no renueva.
    let _ = sync(&mut s, &fake);
    assert_eq!(*fake.refreshed.borrow(), before + 1);
}

/// Ventas leídas en el portal de vendedores (sin la conexión por API).
fn manual(id: &str, sku: &str, qty: i64, price: i64) -> ml_ops::MlManualOrder {
    ml_ops::MlManualOrder {
        order_id: id.into(),
        date: "2026-11-22".into(),
        buyer: Some("Comprador Dos".into()),
        buyer_rut: Some("12006679-K".into()),
        lines: vec![ml_ops::MlManualLine {
            sku: sku.into(),
            title: "Elitech Rc-5+ Datalogger".into(),
            qty,
            unit_price_minor: price,
        }],
        sale_fee_minor: 3_588 * qty,
        shipping_cost_minor: 3_050 * qty,
        payment_id: Some("191064002454".into()),
        move_stock: true,
        ..Default::default()
    }
}

#[test]
fn ventas_leidas_en_el_portal() {
    let (_d, _app, mut s) = session();
    product(&mut s, "P-00004", 10);
    let ventas = |s: &CompanySession| {
        s.list_sales(&SaleFilter {
            query: None,
            view: Some("todas".into()),
        })
        .unwrap()
        .len()
    };
    // Una factura ya emitida por una venta de Mercado Libre, importada como historial (no mueve stock).
    let factura: nucleo_app::history_ops::HistoricalSale = serde_json::from_value(json!({
        "doc_kind": "Factura electrónica", "number": "514", "issue_date": "2026-11-16",
        "customer": {"name": "Horizonte Ejemplo SpA", "rut": "70222226-5"},
        "lines": [{"product_sku": "P-00004", "description": "RC-5+", "qty_milli": 3000,
                   "unit_price_minor": 25126, "net_minor": 75378}],
        "net_minor": 75378, "tax_minor": 14322, "total_minor": 89700
    }))
    .unwrap();
    s.import_historical_sales(&[factura]).unwrap();
    assert_eq!((stock(&s, "P-00004"), ventas(&s)), (10, 1));

    // 1) Venta de hoy, sin factura: venta nueva que descuenta stock, con comisión y envío.
    let hoy = manual("2000999097919421", "P-00004", 1, 29_900);
    // 2) Venta de empresa por despachar: queda como factura «por facturar».
    let mut empresa = manual("2000999093546005", "P-00004", 1, 29_900);
    empresa.buyer = Some("Paola Valenzuela".into());
    empresa.buyer_rut = Some("78270468-0".into());
    empresa.business_name = Some("Soto y Rojas Limitada".into());
    empresa.activity = Some("Atención de enfermería".into());
    // 3) Venta antigua con factura ya emitida: se enlaza a esa venta, sin mover stock.
    let mut facturada = manual("2000999058167709", "P-00004", 3, 29_900);
    facturada.invoice_folio = Some("514".into());
    facturada.move_stock = false;
    // 4) Venta antigua sin factura: solo queda anotada por revisar.
    let mut antigua = manual("2000999057847519", "P-00004", 1, 35_900);
    antigua.move_stock = false;
    // 5) Factura que NÚCLEO no tiene.
    let mut sin_factura = manual("2000999003388493", "P-00004", 1, 59_900);
    sin_factura.invoice_folio = Some("FE-999".into());
    sin_factura.move_stock = false;

    let r = s
        .ml_register_manual(&[
            hoy.clone(),
            empresa,
            facturada.clone(),
            antigua,
            sin_factura,
        ])
        .unwrap();
    assert_eq!(
        (r.imported, r.to_review, r.to_invoice),
        (3, 2, 1),
        "{:?}",
        r.messages
    );
    // Solo las dos de hoy descontaron stock; se crearon dos ventas nuevas (la facturada no se duplica).
    assert_eq!((stock(&s, "P-00004"), ventas(&s)), (8, 3));
    let orders = s.ml_orders(None).unwrap();
    let by = |id: &str| orders.iter().find(|o| o.order_id == id).unwrap();
    let o = by("2000999097919421");
    assert_eq!(
        (
            o.status.as_str(),
            o.total_minor,
            o.sale_fee_minor,
            o.shipping_cost_minor,
            o.net_minor
        ),
        ("importada", 29_900, 3_588, 3_050, 23_262)
    );
    assert!(by("2000999093546005").needs_invoice);
    let f = by("2000999058167709");
    assert_eq!(
        (f.status.as_str(), f.net_minor),
        ("importada", 89_700 - 3 * 6_638)
    );
    assert_eq!(
        s.sale(f.sale_uid.as_deref().unwrap())
            .unwrap()
            .external_ref
            .unwrap()
            .external_number
            .as_deref(),
        Some("514")
    );
    let a = by("2000999057847519");
    assert!(a.status == "por_revisar" && a.sale_uid.is_none());
    assert!(a.issue.as_deref().unwrap().contains("Sin venta en NÚCLEO"));
    assert!(
        by("2000999003388493")
            .issue
            .as_deref()
            .unwrap()
            .contains("factura N° 999 no está en NÚCLEO")
    );

    // Otra vez: nada se duplica.
    let r = s.ml_register_manual(&[hoy, facturada.clone()]).unwrap();
    assert_eq!((r.imported, r.unchanged), (0, 2));
    assert_eq!((stock(&s, "P-00004"), ventas(&s)), (8, 3));

    // Una venta ya facturada cuyo despacho aún no se descuenta: ajuste de stock que nombra la factura.
    let mut despacho = facturada;
    despacho.order_id = "2000999058167710".into();
    despacho.move_stock = true;
    let r = s.ml_register_manual(&[despacho]).unwrap();
    assert_eq!(r.imported, 1, "{:?}", r.messages);
    assert_eq!((stock(&s, "P-00004"), ventas(&s)), (5, 3));

    // Datos incompletos: se informa y no se registra.
    let mut mala = manual("ABC", "P-00004", 1, 100);
    mala.lines[0].qty = 0;
    let r = s.ml_register_manual(&[mala]).unwrap();
    assert_eq!(r.messages.len(), 1);
}

#[test]
fn equivalencia_de_codigo_total_exacto_despacho_y_cambios() {
    use nucleo_app::ml_ops::{MlManualLine, MlManualOrder, MlShipping};
    let (_d, _app, mut s) = session();
    let uid = product(&mut s, "P-00004", 100);
    let fake = Fake::default();
    connect(&mut s, &fake);
    // El código de la publicación no es el de NÚCLEO: queda por revisar y dice qué código falta.
    fake.orders.borrow_mut().push(order(
        7_000_001,
        None,
        "paid",
        "MLC77",
        "CMN249100",
        10,
        35_900.0,
    ));
    *fake.shipment.borrow_mut() = json!({ "status": "shipped", "tracking_number": "MLT-1",
        "logistic_type": "cross_docking",
        "receiver_address": { "receiver_name": "Ana Pérez", "street_name": "Los Aromos", "street_number": "12",
                              "city": { "name": "Ñuñoa" }, "state": { "name": "Metropolitana" } } });
    let r = sync(&mut s, &fake);
    assert_eq!(r.to_review, 1);
    assert!(r.messages[0].contains("CMN249100"), "{:?}", r.messages);

    // Con la equivalencia, la sincronización siguiente la completa: total exacto y envío creado.
    s.ml_link_sku("cmn249100", &uid).unwrap();
    assert_eq!(s.ml_links().unwrap()[0].item_id, "SKU:CMN249100");
    let r = sync(&mut s, &fake);
    assert_eq!((r.completed, r.shipments), (1, 1), "{:?}", r.messages);
    let row = s.ml_orders(None).unwrap().remove(0);
    let sale = s.sale(row.sale_uid.as_deref().unwrap()).unwrap();
    assert_eq!(
        sale.summary.total_minor, 359_000,
        "suma lo que pagó el comprador"
    );
    assert_eq!(sale.totals.net_minor + sale.totals.tax_minor, 359_000);
    let e = s.shipments(Some(&sale.summary.uid)).unwrap().remove(0);
    assert_eq!(
        (
            e.status.as_str(),
            e.tracking.as_deref(),
            e.carrier.as_deref()
        ),
        ("en_camino", Some("MLT-1"), Some("Mercado Envíos"))
    );
    assert_eq!(e.commune.as_deref(), Some("Ñuñoa"));
    let desk = s.order_desk(Some(366)).unwrap();
    let o = desk.iter().find(|o| o.sale.uid == sale.summary.uid);
    if let Some(o) = o {
        assert_eq!(o.shipping.state, "hecho", "{}", o.shipping.label);
    }

    // Sin cambios no hay nada que contar; al entregarse, se informa y el envío avanza.
    let r = sync(&mut s, &fake);
    assert_eq!(r.unchanged, 1);
    assert!(r.changes.is_empty(), "{:?}", r.changes);
    fake.shipment.borrow_mut()["status"] = json!("delivered");
    let r = sync(&mut s, &fake);
    assert_eq!(r.unchanged, 0);
    assert!(r.changes[0].contains("entregado"), "{:?}", r.changes);
    let e = s.shipments(Some(&sale.summary.uid)).unwrap().remove(0);
    assert_eq!(e.status, "entregado");
    assert_eq!(e.tracking.as_deref(), Some("MLT-1"));

    // Reembolso parcial después de importada: se informa el monto, sin tocar venta ni stock.
    let before = stock(&s, "P-00004");
    fake.orders.borrow_mut()[0]["total_amount"] = json!(323_100.0);
    let r = sync(&mut s, &fake);
    assert!(r.changes[0].contains("revisa la venta"), "{:?}", r.changes);
    assert_eq!(stock(&s, "P-00004"), before);

    // Leída del portal, con Full: el envío queda a nombre de Mercado Libre y la Mesa no pide enviar.
    let full = MlManualOrder {
        order_id: "2000999006915379".into(),
        date: today(),
        buyer: Some("Compradora Tres".into()),
        lines: vec![MlManualLine {
            sku: "CMN249100".into(),
            title: "Rc-5".into(),
            qty: 3,
            unit_price_minor: 29_900,
        }],
        move_stock: true,
        shipping: Some(MlShipping {
            status: "entregado".into(),
            full: true,
            ..Default::default()
        }),
        ..Default::default()
    };
    let r = s.ml_register_manual(std::slice::from_ref(&full)).unwrap();
    assert_eq!((r.imported, r.shipments), (1, 1), "{:?}", r.messages);
    let row = s
        .ml_orders(None)
        .unwrap()
        .into_iter()
        .find(|o| o.order_id == "2000999006915379")
        .unwrap();
    let sale_uid = row.sale_uid.unwrap();
    assert_eq!(s.sale(&sale_uid).unwrap().summary.total_minor, 89_700);
    let o = s
        .order_desk(None)
        .unwrap()
        .into_iter()
        .find(|o| o.sale.uid == sale_uid)
        .unwrap();
    assert_eq!(o.shipping.state, "hecho");

    // Full: la documenta Mercado Libre. No espera boleta, ni la Mesa pide emitirla ni sus series.
    s.add_serials(&uid, &["EF-1".into()]).unwrap();
    assert!(s.sale(&sale_uid).unwrap().summary.ml_full);
    let waiting: Vec<String> = s
        .list_sales(&SaleFilter {
            query: None,
            view: Some("pendientes_doc".into()),
        })
        .unwrap()
        .into_iter()
        .map(|x| x.uid)
        .collect();
    assert!(!waiting.contains(&sale_uid) && waiting.contains(&sale.summary.uid));
    let o = s.desk_order_by_uid(&sale_uid).unwrap();
    assert_eq!(o.invoice.label, "La emite Mercado Libre");
    assert_eq!(o.serials.state, "no_aplica");
    s.set_via_agent(true);
    let e = s.sii_sale_draft(&sale_uid).unwrap_err().to_string();
    assert!(e.contains("venta Full"), "{e}");
    s.set_via_agent(false);
    // La que despacha el negocio sí espera su documento; las series, solo si el negocio las usa.
    let own = |s: &CompanySession| s.desk_order_by_uid(&sale.summary.uid).unwrap();
    assert_eq!(own(&s).invoice.state, "pendiente");
    assert_eq!(own(&s).serials.state, "no_aplica");
    s.save_ship_rules(&nucleo_app::ship_ops::ShipRules {
        ml_serials: true,
        ..s.ship_rules().unwrap()
    })
    .unwrap();
    assert_eq!(own(&s).serials.state, "pendiente");

    // Repetirla no duplica; cancelada después, avisa y no devuelve stock sola.
    let r = s.ml_register_manual(std::slice::from_ref(&full)).unwrap();
    assert_eq!((r.imported, r.unchanged), (0, 1), "{:?}", r.changes);
    let before = stock(&s, "P-00004");
    let r = s
        .ml_register_manual(&[MlManualOrder {
            cancelled: true,
            ..full
        }])
        .unwrap();
    assert_eq!(r.cancelled, 1);
    assert!(r.messages[0].contains("anula la venta"), "{:?}", r.messages);
    assert_eq!(stock(&s, "P-00004"), before);

    // Sin saber cómo va el despacho, la Mesa pide despacharla con la etiqueta del portal: no detiene
    // el pedido por datos que solo exige un courier propio.
    let mut plain = manual("20009990000000001", "CMN249100", 1, 29_900);
    plain.move_stock = true;
    let r = s.ml_register_manual(std::slice::from_ref(&plain)).unwrap();
    assert_eq!(r.imported, 1, "{:?}", r.messages);
    let uid = s
        .ml_orders(None)
        .unwrap()
        .into_iter()
        .find(|o| o.order_id == plain.order_id)
        .and_then(|o| o.sale_uid)
        .unwrap();
    let o = s.desk_order_by_uid(&uid).unwrap();
    assert_eq!(o.shipping.state, "pendiente");
    assert!(o.ship_missing.is_empty(), "{:?}", o.ship_missing);
    assert_eq!(
        (o.next.as_str(), o.next_label.as_str()),
        ("enviar", "Despachar por Mercado Libre")
    );
}
