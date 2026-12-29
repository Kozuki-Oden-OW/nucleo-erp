//! Envíos: agencia, número de orden de transporte o seguimiento, destinatario, dirección, fechas y
//! estado (no despachado, en camino, entregado, no entregado por problemas).

use crate::company::CompanySession;
use crate::sales_ops::{local_today, log, opt_text, parse_date};
use crate::{AppError, AppResult};
use nucleo_db::core as dbcore;
use nucleo_db::customers::CustomerRow;
use nucleo_db::now_utc;
use nucleo_db::shipments::{self as db, ShipmentRow, ShipmentWrite};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/* ───────── Reglas de despacho y datos que exige el courier (D-ENVIO-01) ───────── */

const RULES_SETTING: &str = "envios.reglas";
/// Datos que se pueden exigir para despachar.
pub const SHIP_FIELDS: [(&str, &str); 9] = [
    ("nombre", "nombre de quien recibe"),
    ("apellido", "apellido de quien recibe"),
    ("telefono", "teléfono"),
    ("correo", "correo"),
    ("region", "región"),
    ("comuna", "comuna"),
    ("calle", "calle"),
    ("numero", "número de la dirección"),
    ("talla", "talla del paquete"),
];
/// La talla no se exige de fábrica: sale de la regla de unidades cuando el negocio la define, y
/// sin regla aparecería como faltante en todos los pedidos.
const REQUIRED_DEFAULT: [&str; 6] = [
    "nombre", "apellido", "telefono", "comuna", "calle", "numero",
];

/// Hasta cuántas unidades va cada talla: «hasta 16 → S», «hasta 60 → M».
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SizeRule {
    pub up_to_units: i64,
    pub size: String,
}

/// Cómo despacha este negocio: lo que no hay que preguntar en cada envío.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct ShipRules {
    /// Qué se declara como contenido («Datalogger»). Vacío: los productos de la venta.
    pub content: String,
    /// Talla según las unidades de la venta, de menor a mayor.
    pub sizes: Vec<SizeRule>,
    /// Datos sin los cuales el courier no recibe el envío (ver `SHIP_FIELDS`).
    pub required: Vec<String>,
    /// Flujo web guardado con que se crea el envío en el sitio del courier.
    pub flow: String,
    /// Nombre del courier con que queda el envío en NÚCLEO.
    pub carrier: String,
    /// Las ventas de Mercado Libre también llevan número de serie. Apagado, la Mesa no los pide.
    pub ml_serials: bool,
}

impl Default for ShipRules {
    fn default() -> Self {
        Self {
            content: String::new(),
            sizes: Vec::new(),
            required: REQUIRED_DEFAULT.iter().map(|s| s.to_string()).collect(),
            flow: String::new(),
            carrier: String::new(),
            ml_serials: false,
        }
    }
}

/// Un dato que falta para despachar.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ShipGap {
    pub field: String,
    pub label: String,
}

/// Lo que NÚCLEO sabe de un despacho antes de hacerlo: los datos listos y los que faltan.
#[derive(Debug, Clone, Serialize)]
pub struct ShipCheck {
    pub sale_uid: String,
    pub sale_number: String,
    pub shipment_uid: Option<String>,
    /// nombre, apellido, telefono, correo, region, comuna, ciudad, calle, numero, depto,
    /// referencia, contenido, valor, talla, unidades, venta y cliente.
    pub values: BTreeMap<String, String>,
    pub missing: Vec<ShipGap>,
    /// De dónde salió la talla: "envio", "medidas", "regla" o "" si falta.
    pub size_source: String,
    /// La talla anotada no es la que dice la regla del negocio para esas unidades.
    pub size_warning: Option<String>,
    /// Retira en bodega: no hay nada que despachar.
    pub pickup: bool,
    /// Ya tiene N° de seguimiento o está entregado.
    pub dispatched: bool,
    pub rules: ShipRules,
}

/// «Av. Los Leones 1234, depto 5» → («Av. Los Leones», «1234», «depto 5»).
pub fn split_address(address: &str) -> (String, String, String) {
    let clean = address.trim();
    let tokens: Vec<&str> = clean.split_whitespace().collect();
    for (i, t) in tokens.iter().enumerate().skip(1) {
        let core = t.trim_matches(|c: char| c == ',' || c == '.' || c == '#');
        let core = core
            .strip_prefix("N°")
            .or_else(|| core.strip_prefix("Nº"))
            .or_else(|| core.strip_prefix("n°"))
            .unwrap_or(core);
        let digits = core.chars().take_while(|c| c.is_ascii_digit()).count();
        let tail = &core[digits..];
        if digits > 0 && tail.chars().count() <= 1 && tail.chars().all(|c| c.is_alphabetic()) {
            let mut street = tokens[..i].join(" ");
            for suffix in [" N°", " Nº", " n°", " No.", " no.", " #"] {
                if let Some(s) = street.strip_suffix(suffix) {
                    street = s.to_string();
                }
            }
            let street = street.trim_end_matches(',').trim().to_string();
            let rest = tokens[i + 1..].join(" ");
            return (
                street,
                core.to_string(),
                rest.trim_start_matches(',').trim().to_string(),
            );
        }
    }
    (clean.to_string(), String::new(), String::new())
}

/// Talla que dice la regla del negocio para esas unidades (en milésimas), si hay una.
pub fn rule_size(rules: &ShipRules, units_milli: i64) -> Option<&str> {
    let units = units_milli / 1000;
    rules
        .sizes
        .iter()
        .find(|r| units > 0 && units <= r.up_to_units)
        .map(|r| r.size.as_str())
}

/// Aviso cuando la talla anotada no es la de la regla: «la regla dice M para 20 unidades…».
pub fn size_warning(rules: &ShipRules, units_milli: i64, size: Option<&str>) -> Option<String> {
    let given = size.map(str::trim).filter(|s| !s.is_empty())?;
    let rule = rule_size(rules, units_milli)?;
    (!rule.eq_ignore_ascii_case(given)).then(|| {
        format!(
            "talla {given}, pero la regla del negocio dice {rule} para {} unidades",
            units_milli / 1000
        )
    })
}

/// Lo que hay para armar un despacho.
pub struct ShipSources<'a> {
    pub shipment: Option<&'a ShipmentRow>,
    pub receiver: Option<&'a crate::sale_terms::Receiver>,
    pub customer: Option<&'a CustomerRow>,
    /// Unidades de productos (no servicios) de la venta, en milésimas.
    pub units_milli: i64,
    pub total_minor: i64,
    pub products: Option<&'a str>,
}

/// Arma los datos del despacho y dice cuáles faltan. Primero lo anotado en el envío, después el
/// receptor del documento y por último la ficha del cliente.
pub fn ship_values(
    src: &ShipSources<'_>,
    rules: &ShipRules,
) -> (BTreeMap<String, String>, Vec<ShipGap>, String) {
    fn pick(list: &[Option<&String>]) -> String {
        list.iter()
            .flatten()
            .map(|s| s.trim())
            .find(|s| !s.is_empty())
            .unwrap_or("")
            .to_string()
    }
    let e = src.shipment;
    let rc = src.receiver;
    let cu = src.customer;
    let contact = pick(&[
        rc.and_then(|r| r.contact.as_ref()),
        cu.and_then(|c| c.profile.contact_name.as_ref()),
    ]);
    let mut words = contact.split_whitespace();
    let first = words.next().unwrap_or("").to_string();
    let rest = words.collect::<Vec<_>>().join(" ");
    let address = pick(&[
        e.and_then(|x| x.address.as_ref()),
        rc.and_then(|r| r.address.as_ref()),
        cu.and_then(|c| c.profile.address.as_ref()),
    ]);
    let (street, number, extra) = split_address(&address);
    let has_street = e.is_some_and(|x| x.street.as_deref().is_some_and(|s| !s.trim().is_empty()));
    let phone: String = pick(&[
        e.and_then(|x| x.phone.as_ref()),
        rc.and_then(|r| r.phone.as_ref()),
        cu.and_then(|c| c.phone.as_ref()),
    ])
    .chars()
    .filter(|c| c.is_ascii_digit())
    .collect();
    let phone = if phone.len() > 9 {
        phone[phone.len() - 9..].to_string()
    } else {
        phone
    };
    let units = src.units_milli / 1000;
    // Talla: la anotada en el envío; si no, por peso y medidas; si no, por la regla de unidades.
    let (size, size_source) = match e
        .and_then(|x| x.size.clone())
        .filter(|s| !s.trim().is_empty())
    {
        Some(s) => (s, "envio"),
        None => {
            let dims = e.and_then(|x| match (x.length_cm, x.width_cm, x.height_cm) {
                (Some(a), Some(b), Some(c)) => Some((a, b, c)),
                _ => None,
            });
            match suggest_size(e.and_then(|x| x.weight_g), dims) {
                Some(s) => (s.to_string(), "medidas"),
                None => match rule_size(rules, src.units_milli) {
                    Some(r) => (r.to_string(), "regla"),
                    None => (String::new(), ""),
                },
            }
        }
    };
    let content = {
        let own = pick(&[e.and_then(|x| x.content.as_ref())]);
        if !own.is_empty() {
            own
        } else if !rules.content.trim().is_empty() {
            rules.content.trim().to_string()
        } else {
            src.products.unwrap_or("").chars().take(60).collect()
        }
    };
    let value = e
        .and_then(|x| x.declared_value_minor)
        .unwrap_or(src.total_minor);
    let mut v: BTreeMap<String, String> = BTreeMap::new();
    let mut put = |k: &str, x: String| {
        v.insert(k.to_string(), x.trim().to_string());
    };
    put(
        "nombre",
        pick(&[e.and_then(|x| x.first_name.as_ref()), Some(&first)]),
    );
    put(
        "apellido",
        pick(&[e.and_then(|x| x.last_name.as_ref()), Some(&rest)]),
    );
    put("telefono", phone);
    put(
        "correo",
        pick(&[
            e.and_then(|x| x.email.as_ref()),
            rc.and_then(|r| r.email.as_ref()),
            cu.and_then(|c| c.email.as_ref()),
        ]),
    );
    put(
        "region",
        pick(&[
            e.and_then(|x| x.region.as_ref()),
            rc.and_then(|r| r.region.as_ref()),
            cu.and_then(|c| c.profile.region.as_ref()),
        ]),
    );
    put(
        "comuna",
        pick(&[
            e.and_then(|x| x.commune.as_ref()),
            rc.and_then(|r| r.commune.as_ref()),
            cu.and_then(|c| c.profile.commune.as_ref()),
        ]),
    );
    put(
        "ciudad",
        pick(&[
            e.and_then(|x| x.city.as_ref()),
            rc.and_then(|r| r.city.as_ref()),
            cu.and_then(|c| c.profile.city.as_ref()),
        ]),
    );
    put(
        "calle",
        pick(&[e.and_then(|x| x.street.as_ref()), Some(&street)]),
    );
    put(
        "numero",
        pick(&[e.and_then(|x| x.street_number.as_ref()), Some(&number)]),
    );
    put("depto", pick(&[e.and_then(|x| x.unit.as_ref())]));
    put(
        "referencia",
        if has_street {
            pick(&[e.and_then(|x| x.reference.as_ref())])
        } else {
            pick(&[e.and_then(|x| x.reference.as_ref()), Some(&extra)])
        },
    );
    put("contenido", content);
    put("valor", value.to_string());
    put("talla", size);
    put(
        "unidades",
        if units > 0 {
            units.to_string()
        } else {
            String::new()
        },
    );
    let missing = SHIP_FIELDS
        .iter()
        .filter(|(f, _)| rules.required.iter().any(|r| r == f))
        .filter(|(f, _)| {
            let x = v.get(*f).map(String::as_str).unwrap_or("");
            x.is_empty() || (*f == "telefono" && x.len() < 8)
        })
        .map(|(f, l)| ShipGap {
            field: f.to_string(),
            label: l.to_string(),
        })
        .collect();
    (v, missing, size_source.to_string())
}

pub const STATUSES: &[&str] = &["no_despachado", "en_camino", "entregado", "no_entregado"];
/// Al guardar también se acepta este: «ya lo dejé en el punto del courier». No es un estado guardado:
/// el envío sigue "no_despachado" y queda la fecha en `dropped_on` (D-ENVIO-03).
pub const AT_POINT: &str = "en_punto";

/// Cómo se llama el punto del courier: en Bluexpress es un «Punto Blue».
fn point_label(carrier: Option<&str>) -> &'static str {
    if carrier.is_some_and(|c| c.to_lowercase().contains("blue")) {
        "Punto Blue"
    } else {
        "En el punto del courier"
    }
}

/// Lo que la persona ve como estado, según los hechos anotados: los cuatro guardados más «Envío
/// creado» (ya tiene N° de seguimiento), el punto del courier (ya se dejó ahí) y «Retirado bodega».
pub fn view_label(
    status: &str,
    carrier: Option<&str>,
    tracking: Option<&str>,
    dropped_on: Option<&str>,
) -> &'static str {
    let pickup = carrier.is_some_and(crate::desk_ops::is_pickup_carrier);
    match status {
        "anulado" => "Anulado",
        // Un retiro tiene dos estados y nada más: por retirar o retirado.
        "entregado" if pickup => "Retirado bodega",
        _ if pickup => "Listo para retiro",
        "en_camino" => "En camino",
        "entregado" => "Entregado",
        "no_entregado" => "Con problemas",
        _ if dropped_on.is_some() => point_label(carrier),
        _ if tracking.is_some_and(|t| !t.trim().is_empty()) => "Envío creado",
        _ => "No despachado",
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct ShipmentInput {
    pub sale_uid: Option<String>,
    pub customer_uid: Option<String>,
    pub carrier: Option<String>,
    pub tracking: Option<String>,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub commune: Option<String>,
    pub city: Option<String>,
    pub region: Option<String>,
    pub shipped_on: Option<String>,
    pub delivered_on: Option<String>,
    /// Cuándo se dejó en el punto del courier. Con estado "en_punto" y sin fecha, es hoy.
    pub dropped_on: Option<String>,
    /// Uno de los cuatro estados, o "en_punto" (ver `AT_POINT`).
    pub status: String,
    pub notes: Option<String>,
    pub email: Option<String>,
    pub street: Option<String>,
    pub street_number: Option<String>,
    pub unit: Option<String>,
    pub reference: Option<String>,
    pub delivery_mode: Option<String>,
    pub origin_point: Option<String>,
    pub service: Option<String>,
    pub content: Option<String>,
    pub declared_value_minor: Option<i64>,
    pub size: Option<String>,
    pub weight_g: Option<i64>,
    pub length_cm: Option<i64>,
    pub width_cm: Option<i64>,
    pub height_cm: Option<i64>,
    pub no_dangerous: bool,
    pub cost_minor: Option<i64>,
    pub payment_ref: Option<String>,
    /// Es otro paquete de la misma venta (no reemplaza al que ya tiene). Sin decirlo, queda como estaba.
    pub extra: Option<bool>,
}

impl From<&ShipmentRow> for ShipmentInput {
    /// Los datos de un envío guardado, para cambiarle solo algunos.
    fn from(e: &ShipmentRow) -> Self {
        ShipmentInput {
            sale_uid: e.sale_uid.clone(),
            customer_uid: e.customer_uid.clone(),
            carrier: e.carrier.clone(),
            tracking: e.tracking.clone(),
            first_name: e.first_name.clone(),
            last_name: e.last_name.clone(),
            phone: e.phone.clone(),
            address: e.address.clone(),
            commune: e.commune.clone(),
            city: e.city.clone(),
            region: e.region.clone(),
            shipped_on: e.shipped_on.clone(),
            delivered_on: e.delivered_on.clone(),
            dropped_on: e.dropped_on.clone(),
            status: e.status.clone(),
            notes: e.notes.clone(),
            email: e.email.clone(),
            street: e.street.clone(),
            street_number: e.street_number.clone(),
            unit: e.unit.clone(),
            reference: e.reference.clone(),
            delivery_mode: e.delivery_mode.clone(),
            origin_point: e.origin_point.clone(),
            service: e.service.clone(),
            content: e.content.clone(),
            declared_value_minor: e.declared_value_minor,
            size: e.size.clone(),
            weight_g: e.weight_g,
            length_cm: e.length_cm,
            width_cm: e.width_cm,
            height_cm: e.height_cm,
            no_dangerous: e.no_dangerous,
            cost_minor: e.cost_minor,
            payment_ref: e.payment_ref.clone(),
            extra: Some(e.extra),
        }
    }
}

pub const SIZES: &[&str] = &["XS", "S", "M", "L"];

/// Talla sugerida con los límites de Bluexpress: XS hasta 0,5 kg; S hasta 3 kg o 20×20×30 cm; M hasta
/// 6 kg o 30×30×25 cm; L hasta 20 kg o 70×70×70 cm. `None` si no hay datos o supera L.
pub fn suggest_size(
    weight_g: Option<i64>,
    dims_cm: Option<(i64, i64, i64)>,
) -> Option<&'static str> {
    if weight_g.is_none() && dims_cm.is_none() {
        return None;
    }
    let fits = |max: (i64, i64, i64)| match dims_cm {
        None => true,
        Some((a, b, c)) => {
            let mut d = [a, b, c];
            d.sort_unstable();
            let mut m = [max.0, max.1, max.2];
            m.sort_unstable();
            d.iter().zip(m.iter()).all(|(x, y)| x <= y)
        }
    };
    let w = weight_g.unwrap_or(0);
    if w <= 500 && dims_cm.is_none_or(|(a, b, c)| a.max(b).max(c) <= 25 && a.min(b).min(c) <= 10) {
        return Some("XS");
    }
    for (name, kg, dims) in [
        ("S", 3_000, (20, 20, 30)),
        ("M", 6_000, (30, 30, 25)),
        ("L", 20_000, (70, 70, 70)),
    ] {
        if w <= kg && fits(dims) {
            return Some(name);
        }
    }
    None
}

impl CompanySession {
    /// Las reglas de despacho del negocio.
    pub fn ship_rules(&self) -> AppResult<ShipRules> {
        self.actor()?;
        Ok(dbcore::get_setting(self.db.conn(), RULES_SETTING)?
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default())
    }

    /// Guarda las reglas de despacho. Solo la persona: deciden qué se declara y con qué talla.
    pub fn save_ship_rules(&mut self, r: &ShipRules) -> AppResult<ShipRules> {
        let user = self.require("config.editar")?.username.clone();
        if self.via_agent() {
            return Err(AppError::Validation(
                "las reglas de despacho las define la persona en Configuración → Integraciones → Reglas de despacho".into(),
            ));
        }
        let content: String = r.content.trim().chars().take(60).collect();
        let mut sizes: Vec<SizeRule> = Vec::new();
        for s in &r.sizes {
            let size = s.size.trim().to_uppercase();
            if !matches!(size.as_str(), "XS" | "S" | "M" | "L") {
                return Err(AppError::Validation("la talla es XS, S, M o L".into()));
            }
            if !(1..=100_000).contains(&s.up_to_units) {
                return Err(AppError::Validation(
                    "«hasta cuántas unidades» es un número mayor que cero".into(),
                ));
            }
            if sizes.last().is_some_and(|p| p.up_to_units >= s.up_to_units) {
                return Err(AppError::Validation(
                    "las tallas van de menos a más unidades, sin repetir".into(),
                ));
            }
            sizes.push(SizeRule {
                up_to_units: s.up_to_units,
                size,
            });
        }
        if sizes.len() > 6 {
            return Err(AppError::Validation("hasta 6 tramos de talla".into()));
        }
        let mut required: Vec<String> = Vec::new();
        for f in &r.required {
            let f = f.trim().to_lowercase();
            if !SHIP_FIELDS.iter().any(|(k, _)| *k == f) {
                return Err(AppError::Validation(format!(
                    "«{f}» no es un dato de despacho. Datos: {}",
                    SHIP_FIELDS.map(|(k, _)| k).join(", ")
                )));
            }
            if !required.contains(&f) {
                required.push(f);
            }
        }
        let flow = r.flow.trim().to_lowercase();
        if !flow.is_empty()
            && !flow
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        {
            return Err(AppError::Validation(
                "el flujo se indica por su nombre, como bluexpress-envio".into(),
            ));
        }
        let clean = ShipRules {
            content,
            sizes,
            required,
            flow,
            carrier: r.carrier.trim().chars().take(40).collect(),
            ml_serials: r.ml_serials,
        };
        dbcore::set_setting(
            self.db.conn(),
            RULES_SETTING,
            &serde_json::to_value(&clean).map_err(|e| AppError::Validation(e.to_string()))?,
        )?;
        log(
            self.db.conn(),
            &self.audit_name(&user),
            "update",
            "envio",
            "reglas",
            "Cambió las reglas de despacho",
            None,
        )?;
        Ok(clean)
    }

    /// Lo que falta y lo que ya está para despachar una venta.
    pub fn ship_check(&self, sale_uid: &str) -> AppResult<ShipCheck> {
        self.require("ventas.ver")?;
        let conn = self.db.conn();
        let s = self.sale_row(sale_uid)?;
        let rules = self.ship_rules()?;
        let terms: Option<crate::sale_terms::SaleTerms> =
            nucleo_db::sales::sale_terms(conn, s.id)?.and_then(|j| serde_json::from_str(&j).ok());
        let receiver = terms.and_then(|t| t.receiver);
        let customer = match &s.customer_uid {
            Some(u) => nucleo_db::customers::by_uid(conn, u)?,
            None => None,
        };
        let shipments = db::live(conn, s.id)?;
        let shipment = shipments
            .iter()
            .find(|e| e.status == "no_despachado")
            .or(shipments.last());
        let units_milli = sale_units_milli(conn, s.id)?;
        let products = db::sale_products(conn, s.id)?;
        let (values, missing, size_source) = ship_values(
            &ShipSources {
                shipment,
                receiver: receiver.as_ref(),
                customer: customer.as_ref(),
                units_milli,
                total_minor: s.totals.total_minor,
                products: products.as_deref(),
            },
            &rules,
        );
        let mut values = values;
        values.insert("venta".into(), s.number.clone());
        values.insert(
            "cliente".into(),
            customer
                .as_ref()
                .map(|c| c.name.clone())
                .unwrap_or_default(),
        );
        let pickup = shipment.is_some_and(crate::desk_ops::is_pickup);
        let dispatched = shipment.is_some_and(|e| {
            e.status == "entregado" || e.tracking.as_deref().is_some_and(|t| !t.trim().is_empty())
        });
        Ok(ShipCheck {
            sale_uid: s.uid.clone(),
            sale_number: s.number.clone(),
            shipment_uid: shipment.map(|e| e.uid.clone()),
            values,
            missing: if pickup || dispatched || products.is_none() {
                Vec::new()
            } else {
                missing
            },
            size_source,
            size_warning: if pickup || dispatched {
                None
            } else {
                size_warning(
                    &rules,
                    units_milli,
                    shipment.and_then(|e| e.size.as_deref()),
                )
            },
            pickup,
            dispatched,
            rules,
        })
    }

    pub fn shipments(&self, sale_uid: Option<&str>) -> AppResult<Vec<ShipmentRow>> {
        self.require("ventas.ver")?;
        let conn = self.db.conn();
        let sale_id = match sale_uid {
            Some(u) => Some(
                nucleo_db::sales::sale_by_uid(conn, u)?
                    .ok_or_else(|| AppError::NotFound("la venta".into()))?
                    .id,
            ),
            None => None,
        };
        let mut out = db::list(conn, sale_id)?;
        // Cuál cuenta y cuál sobra en las ventas con más de un envío abierto.
        for id in db::sales_with_several(conn)? {
            if sale_id.is_some_and(|x| x != id) {
                continue;
            }
            let live = db::live(conn, id)?;
            let Some(cur) = crate::desk_ops::current_shipment(&live) else {
                continue;
            };
            let spare: Vec<String> = crate::desk_ops::spare_shipments(&live)
                .iter()
                .map(|e| e.uid.clone())
                .collect();
            for e in out.iter_mut().filter(|e| spare.contains(&e.uid)) {
                e.spare_of = Some(cur.number.clone());
            }
        }
        Ok(out)
    }

    /// Anula un envío registrado de más o mal hecho, con su motivo: deja de contar en la Mesa, en los
    /// avisos y en el despacho. No cambia el stock ni los montos de la venta, y no se borra.
    pub fn void_shipment(&mut self, uid: &str, reason: &str) -> AppResult<ShipmentRow> {
        self.require("ventas.crear")?;
        let reason = reason.trim();
        if reason.chars().count() < 3 || reason.chars().count() > 300 {
            return Err(AppError::Validation(
                "escribe por qué se anula el envío (queda en su historial)".into(),
            ));
        }
        let e = db::by_uid(self.db.conn(), uid)?
            .ok_or_else(|| AppError::NotFound("el envío".into()))?;
        if e.voided_at.is_some() {
            return Err(AppError::Validation(format!(
                "{} ya está anulado",
                e.number
            )));
        }
        if e.status == "entregado" {
            return Err(AppError::Validation(format!(
                "{} ya se {}: corrige su estado antes de anularlo",
                e.number,
                if crate::desk_ops::is_pickup(&e) {
                    "retiró"
                } else {
                    "entregó"
                }
            )));
        }
        let user = self.actor_name()?;
        let now = now_utc();
        let tx = self.db.conn_mut().transaction()?;
        void_shipment_in(&tx, &user, &e, reason, &now)?;
        tx.commit()?;
        db::by_uid(self.db.conn(), uid)?.ok_or_else(|| AppError::NotFound("el envío".into()))
    }

    /// Crea (sin `uid`) o cambia un envío.
    pub fn save_shipment(
        &mut self,
        uid: Option<&str>,
        input: &ShipmentInput,
    ) -> AppResult<ShipmentRow> {
        self.require("ventas.crear")?;
        let conn = self.db.conn();
        let status = if input.status.is_empty() {
            "no_despachado"
        } else {
            input.status.as_str()
        };
        let at_point = status == AT_POINT;
        let status = if at_point { "no_despachado" } else { status };
        if !STATUSES.contains(&status) {
            return Err(AppError::Validation("estado del envío no válido".into()));
        }
        let saved = uid.map(|u| db::by_uid(conn, u)).transpose()?.flatten();
        let extra = input
            .extra
            .unwrap_or_else(|| saved.as_ref().is_some_and(|e| e.extra));
        if let Some(e) = saved
            && e.voided_at.is_some()
        {
            return Err(AppError::Validation(format!(
                "{} está anulado ({}): registra otro envío",
                e.number,
                e.void_reason.unwrap_or_default()
            )));
        }
        let sale = match input.sale_uid.as_deref().filter(|u| !u.is_empty()) {
            Some(u) => Some(
                nucleo_db::sales::sale_by_uid(conn, u)?
                    .ok_or_else(|| AppError::NotFound("la venta".into()))?,
            ),
            None => None,
        };
        let customer_id = match input.customer_uid.as_deref().filter(|u| !u.is_empty()) {
            Some(u) => Some(
                nucleo_db::customers::by_uid(conn, u)?
                    .ok_or_else(|| AppError::NotFound("el cliente".into()))?
                    .id,
            ),
            None => sale.as_ref().and_then(|s| s.customer_id),
        };
        let today = local_today(conn)?;
        let date = |v: &Option<String>, l: &str| -> AppResult<Option<String>> {
            match v.as_deref().filter(|d| !d.is_empty()) {
                Some(d) => Ok(Some(parse_date(l, d)?)),
                None => Ok(None),
            }
        };
        let mut shipped = date(&input.shipped_on, "la fecha de envío")?;
        let mut delivered = date(&input.delivered_on, "la fecha de recepción")?;
        // Al marcar en camino o entregado sin fecha, se usa la de hoy.
        if matches!(status, "en_camino" | "entregado" | "no_entregado") && shipped.is_none() {
            shipped = Some(today.clone());
        }
        if status == "entregado" && delivered.is_none() {
            delivered = Some(today.clone());
        }
        if status != "entregado" {
            delivered = delivered.filter(|_| status == "no_entregado");
        }
        // «Ya lo dejé en el punto» sin fecha: hoy. La fecha se conserva cuando el envío avanza.
        let mut dropped = date(&input.dropped_on, "la fecha en que se dejó en el punto")?;
        if at_point && dropped.is_none() {
            dropped = Some(today.clone());
        }
        if let (Some(s), Some(d)) = (&shipped, &delivered)
            && d < s
        {
            return Err(AppError::Validation(
                "la fecha de recepción no puede ser anterior al envío".into(),
            ));
        }
        let carrier = opt_text(&input.carrier, 80, "la agencia")?;
        // Un retiro no lleva dirección de despacho ni paquete de courier, venga de donde venga.
        let pickup = carrier
            .as_deref()
            .is_some_and(crate::desk_ops::is_pickup_carrier);
        let cleaned;
        let input = if pickup {
            cleaned = ShipmentInput {
                tracking: None,
                address: None,
                commune: None,
                city: None,
                region: None,
                street: None,
                street_number: None,
                unit: None,
                reference: None,
                delivery_mode: None,
                origin_point: None,
                service: None,
                size: None,
                weight_g: None,
                length_cm: None,
                width_cm: None,
                height_cm: None,
                ..input.clone()
            };
            dropped = None;
            &cleaned
        } else {
            input
        };
        let tracking = opt_text(&input.tracking, 80, "el número de seguimiento")?;
        let first = opt_text(&input.first_name, 80, "el nombre")?;
        let last = opt_text(&input.last_name, 80, "el apellido")?;
        let phone = opt_text(&input.phone, 40, "el celular")?;
        let address = opt_text(&input.address, 200, "la dirección")?;
        let commune = opt_text(&input.commune, 80, "la comuna")?;
        let city = opt_text(&input.city, 80, "la ciudad")?;
        let region = opt_text(&input.region, 80, "la región")?;
        let notes = opt_text(&input.notes, 1000, "las notas")?;
        let email = opt_text(&input.email, 120, "el correo")?;
        if let Some(e) = &email
            && (!e.contains('@') || e.contains(' '))
        {
            return Err(AppError::Validation(
                "el correo del destinatario no es válido".into(),
            ));
        }
        let street = opt_text(&input.street, 120, "la calle")?;
        let street_number = opt_text(&input.street_number, 20, "el número")?;
        let unit = opt_text(&input.unit, 40, "el depto u oficina")?;
        let reference = opt_text(&input.reference, 200, "la referencia")?;
        let delivery_mode = opt_text(&input.delivery_mode, 20, "el tipo de entrega")?;
        if let Some(m) = &delivery_mode
            && m != "domicilio"
            && m != "punto"
        {
            return Err(AppError::Validation(
                "el tipo de entrega es «domicilio» o «punto»".into(),
            ));
        }
        let origin_point = opt_text(&input.origin_point, 120, "el punto de origen")?;
        let service = opt_text(&input.service, 60, "el servicio")?;
        let content = opt_text(&input.content, 200, "el contenido")?;
        let size = opt_text(&input.size, 4, "la talla")?.map(|x| x.to_uppercase());
        if let Some(z) = &size
            && !SIZES.contains(&z.as_str())
        {
            return Err(AppError::Validation("la talla es XS, S, M o L".into()));
        }
        // Sin talla ni medidas: la de la regla del negocio para las unidades de la venta.
        let size = match (&size, &sale) {
            (None, Some(s))
                if !pickup
                    && status == "no_despachado"
                    && input.weight_g.is_none()
                    && input.length_cm.is_none() =>
            {
                rule_size(&self.ship_rules()?, sale_units_milli(conn, s.id)?).map(String::from)
            }
            _ => size,
        };
        let payment_ref = opt_text(&input.payment_ref, 80, "el n.º de transacción")?;
        let pos = |v: Option<i64>, l: &str| -> AppResult<Option<i64>> {
            match v {
                Some(x) if x <= 0 => {
                    Err(AppError::Validation(format!("{l} debe ser mayor que cero")))
                }
                o => Ok(o),
            }
        };
        let weight_g = pos(input.weight_g, "el peso")?;
        let length_cm = pos(input.length_cm, "el largo")?;
        let width_cm = pos(input.width_cm, "el ancho")?;
        let height_cm = pos(input.height_cm, "el alto")?;
        for (v, l) in [
            (input.declared_value_minor, "el valor declarado"),
            (input.cost_minor, "el costo del envío"),
        ] {
            if v.is_some_and(|x| x < 0) {
                return Err(AppError::Validation(format!("{l} no puede ser negativo")));
            }
        }
        // Dirección completa a partir de las partes, si no se escribió.
        let address = address.or_else(|| {
            street.as_ref().map(|st| {
                let mut a = st.clone();
                if let Some(n) = &street_number {
                    a.push(' ');
                    a.push_str(n);
                }
                if let Some(u) = &unit {
                    a.push_str(", ");
                    a.push_str(u);
                }
                a
            })
        });
        let now = now_utc();
        let user = self.actor_name()?;
        let w = ShipmentWrite {
            sale_id: sale.as_ref().map(|s| s.id),
            customer_id,
            carrier: carrier.as_deref(),
            tracking: tracking.as_deref(),
            first_name: first.as_deref(),
            last_name: last.as_deref(),
            phone: phone.as_deref(),
            address: address.as_deref(),
            commune: commune.as_deref(),
            city: city.as_deref(),
            region: region.as_deref(),
            shipped_on: shipped.as_deref(),
            delivered_on: delivered.as_deref(),
            dropped_on: dropped.as_deref(),
            status,
            notes: notes.as_deref(),
            email: email.as_deref(),
            street: street.as_deref(),
            street_number: street_number.as_deref(),
            unit: unit.as_deref(),
            reference: reference.as_deref(),
            delivery_mode: delivery_mode.as_deref(),
            origin_point: origin_point.as_deref(),
            service: service.as_deref(),
            content: content.as_deref(),
            declared_value_minor: input.declared_value_minor,
            size: size.as_deref(),
            weight_g,
            length_cm,
            width_cm,
            height_cm,
            no_dangerous: input.no_dangerous,
            cost_minor: input.cost_minor,
            payment_ref: payment_ref.as_deref(),
            extra,
            now: &now,
        };
        let now_view = view_label(
            status,
            carrier.as_deref(),
            tracking.as_deref(),
            dropped.as_deref(),
        );
        let tx = self.db.conn_mut().transaction()?;
        let (uid, number, before) = match uid {
            Some(u) => {
                let r = db::by_uid(&tx, u)?.ok_or_else(|| AppError::NotFound("el envío".into()))?;
                db::update(&tx, r.id, &w)?;
                let was = view_label(
                    &r.status,
                    r.carrier.as_deref(),
                    r.tracking.as_deref(),
                    r.dropped_on.as_deref(),
                );
                (u.to_string(), r.number.clone(), Some(was))
            }
            None => {
                let u = uuid::Uuid::now_v7().to_string();
                let n = dbcore::take_number(&tx, "ENV")?;
                db::insert(&tx, &u, &n, &w)?;
                (u, n, None)
            }
        };
        let text = match before {
            None => format!("{number} creado · {now_view}"),
            Some(b) if b != now_view => format!("{number}: {b} → {now_view}"),
            Some(_) => format!("{number} actualizado"),
        };
        log(&tx, &user, "envio.guardar", "envio", &uid, &text, None)?;
        if let Some(s) = &sale {
            // También queda en el historial de la venta.
            log(&tx, &user, "envio.guardar", "venta", &s.uid, &text, None)?;
        }
        tx.commit()?;
        db::by_uid(self.db.conn(), &uid)?.ok_or_else(|| AppError::NotFound("el envío".into()))
    }
}

/// Anula un envío dentro de una transacción y lo anota en su historial y en el de su venta.
pub(crate) fn void_shipment_in(
    conn: &rusqlite::Connection,
    user: &str,
    e: &ShipmentRow,
    reason: &str,
    now: &str,
) -> AppResult<()> {
    db::void(conn, e.id, reason, now)?;
    let text = format!("{} anulado: {reason}", e.number);
    log(
        conn,
        user,
        "envio.anular",
        "envio",
        &e.uid,
        &text,
        Some(reason),
    )?;
    if let Some(s) = &e.sale_uid {
        log(conn, user, "envio.anular", "venta", s, &text, Some(reason))?;
    }
    Ok(())
}

/// Unidades de productos (no servicios, como el despacho) de una venta, en milésimas.
pub fn sale_units_milli(conn: &rusqlite::Connection, sale_id: i64) -> AppResult<i64> {
    Ok(conn.query_row(
        "SELECT coalesce(sum(i.qty_milli), 0) FROM sale_items i JOIN products p ON p.id = i.product_id
         WHERE i.sale_id = ?1 AND p.kind <> 'servicio'",
        [sale_id],
        |r| r.get(0),
    )?)
}

#[cfg(test)]
mod tests {
    use super::{split_address, suggest_size};

    #[test]
    fn direcciones() {
        let t = |a: &str| {
            let (s, n, r) = split_address(a);
            format!("{s}|{n}|{r}")
        };
        assert_eq!(t("Brown Sur 306, Casa 9"), "Brown Sur|306|Casa 9");
        assert_eq!(
            t("Av. José Manuel Infante 370"),
            "Av. José Manuel Infante|370|"
        );
        assert_eq!(t("Los Aromos N° 12B depto 4"), "Los Aromos|12B|depto 4");
        assert_eq!(t("Camino Los Aromos"), "Camino Los Aromos||");
        assert_eq!(t("12 de Octubre 455"), "12 de Octubre|455|");
        assert_eq!(t(""), "||");
    }

    #[test]
    fn tallas_bluexpress() {
        assert_eq!(suggest_size(Some(300), Some((15, 10, 5))), Some("XS"));
        assert_eq!(suggest_size(Some(1_200), Some((25, 18, 12))), Some("S"));
        assert_eq!(suggest_size(Some(4_000), None), Some("M"));
        assert_eq!(suggest_size(Some(2_000), Some((40, 30, 30))), Some("L"));
        assert_eq!(suggest_size(Some(25_000), None), None);
        assert_eq!(suggest_size(None, None), None);
    }
}
