//! Mesa de pedidos: cada venta reciente con el paso en que va, de punta a punta —confirmada, pagada,
//! enviada (o retira en bodega), con sus series, facturada y con el cliente avisado— y la siguiente
//! acción. Junta lo que ya existe (ventas, envíos, series, documentos del SII, correos) en una sola
//! vista; no guarda nada propio salvo el aviso hecho fuera de NÚCLEO (WhatsApp), que queda en la
//! auditoría de la venta.
//!
//! El aviso al cliente sale con el N° de orden de transporte, el enlace de seguimiento y la factura
//! adjunta. Lo que no se puede deshacer (emitir, pagar el envío, enviar el aviso) lo aprueba la
//! persona desde la Mesa.

use crate::company::CompanySession;
use crate::mail_ops::{MailDraft, render};
use crate::sale_terms::SaleTerms;
use crate::sales_ops::{SaleSummary, local_today, sale_summary};
use crate::{AppError, AppResult};
use nucleo_db::customers;
use nucleo_db::now_utc;
use nucleo_db::sales::{self as db, SaleRow, SaleView};
use nucleo_db::shipments::{self as ship_db, ShipmentRow};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

/// Agencia de un pedido que el cliente retira en bodega (no va por courier).
pub const PICKUP: &str = "Retiro en bodega";

pub(crate) fn is_pickup(e: &ShipmentRow) -> bool {
    e.carrier.as_deref().is_some_and(is_pickup_carrier)
}

/// La «agencia» dice que no hay courier: el cliente pasa a buscar el pedido. Vale el nombre que anota
/// la Mesa («Retiro en bodega») y el de la lista de agencias de Envíos («Retiro en tienda»).
pub(crate) fn is_pickup_carrier(carrier: &str) -> bool {
    let c = carrier.trim();
    c.eq_ignore_ascii_case(PICKUP) || c.eq_ignore_ascii_case("Retiro en tienda")
}

/// El envío lo lleva Mercado Libre (Full o Mercado Envíos).
fn is_ml_carrier(e: &ShipmentRow) -> bool {
    e.carrier.as_deref().is_some_and(|c| {
        let c = c.trim().to_lowercase();
        c.starts_with("mercado libre") || c.starts_with("mercado env")
    })
}

/// Sin despachar y sin nada que lo respalde: ni N° de seguimiento ni fecha en el punto del courier.
pub(crate) fn is_open(e: &ShipmentRow) -> bool {
    e.status == "no_despachado"
        && e.dropped_on.is_none()
        && e.tracking.as_deref().is_none_or(|t| t.trim().is_empty())
}

/// El envío que cuenta de una venta: el entregado; si no, el que ya salió o tiene N° de OT; después el
/// retiro, y al final uno a medio registrar. Otro paquete de la misma venta (`extra`) no reemplaza al
/// principal. `live`: sus envíos sin anular, los más nuevos primero.
pub(crate) fn current_shipment(live: &[ShipmentRow]) -> Option<&ShipmentRow> {
    let main: Vec<&ShipmentRow> = live.iter().filter(|e| !e.extra).collect();
    main.iter()
        .find(|e| e.status == "entregado")
        .or_else(|| main.iter().find(|e| !is_open(e)))
        .or_else(|| main.iter().find(|e| is_pickup(e)))
        .or(main.first())
        .copied()
        .or(live.first())
}

/// Los que sobran: siguen abiertos, la venta ya tiene otro que cuenta y nadie dijo que fueran otro
/// paquete.
pub(crate) fn spare_shipments(live: &[ShipmentRow]) -> Vec<&ShipmentRow> {
    let Some(cur) = current_shipment(live) else {
        return Vec::new();
    };
    live.iter()
        .filter(|e| e.uid != cur.uid && is_open(e) && !e.extra)
        .collect()
}

/// La venta viene de un pedido de Mercado Libre.
fn from_ml(conn: &rusqlite::Connection, sale_id: i64) -> AppResult<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM ml_orders WHERE sale_id = ?1)",
        [sale_id],
        |r| r.get(0),
    )?)
}

/// Días hacia atrás que muestra la Mesa si no se indica otro plazo.
pub const DEFAULT_DAYS: i64 = 30;

/// Un paso del pedido: "hecho", "pendiente" o "no_aplica", con un texto corto para la tabla.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct DeskStep {
    pub state: String,
    pub label: String,
}

fn step(state: &str, label: impl Into<String>) -> DeskStep {
    DeskStep {
        state: state.into(),
        label: label.into(),
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct DeskOrder {
    #[serde(flatten)]
    pub sale: SaleSummary,
    /// Cómo lo conoce el cliente: «pedido web N° 1272», «OC 129-1226»…
    pub reference: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    /// «10 x RC-51H · 2 x RC-5+ Con sonda».
    pub products: Option<String>,
    pub confirm: DeskStep,
    pub payment: DeskStep,
    pub shipping: DeskStep,
    pub serials: DeskStep,
    pub invoice: DeskStep,
    pub notice: DeskStep,
    pub shipment_uid: Option<String>,
    /// Número del envío que cuenta (ENV-…).
    pub shipment_number: Option<String>,
    /// Otros envíos abiertos de la misma venta: sobran y se anulan.
    pub spare_shipments: Vec<String>,
    /// La talla anotada no es la que dice la regla del negocio.
    pub size_warning: Option<String>,
    /// Datos que el courier exige y todavía faltan («comuna», «teléfono»): el pedido queda
    /// detenido en «enviar» hasta completarlos.
    pub ship_missing: Vec<String>,
    pub carrier: Option<String>,
    pub tracking: Option<String>,
    pub tracking_url: Option<String>,
    /// Retira en bodega (no va por courier).
    pub pickup: bool,
    /// Documento del SII de la venta (para adjuntar su PDF al aviso).
    pub sii_doc_id: Option<i64>,
    /// «Factura 567».
    pub invoice_label: Option<String>,
    /// "confirmar", "cobrar", "enviar", "series", "emitir", "avisar" o "listo".
    pub next: String,
    pub next_label: String,
}

/// El aviso al cliente listo para revisar: el correo (con la factura que se adjunta) y el texto de
/// WhatsApp.
#[derive(Debug, Clone, Serialize)]
pub struct NoticeDraft {
    pub mail: MailDraft,
    pub whatsapp: String,
    pub phone: Option<String>,
    pub sii_doc_id: Option<i64>,
    /// Nombre del adjunto («Factura 567.pdf»).
    pub attachment: Option<String>,
}

/// Enlace público de seguimiento del courier, si se conoce.
pub fn tracking_url(carrier: Option<&str>, tracking: Option<&str>) -> Option<String> {
    let t = tracking.map(str::trim).filter(|t| !t.is_empty())?;
    let c = carrier.unwrap_or("").to_lowercase();
    if c.contains("blue") {
        Some(format!(
            "https://www.blue.cl/seguimiento/?n_seguimiento={t}"
        ))
    } else if c.contains("starken") {
        Some(format!("https://www.starken.cl/seguimiento?codigo={t}"))
    } else if c.contains("chilexpress") {
        Some(format!(
            "https://centrodeayuda.chilexpress.cl/seguimiento/{t}"
        ))
    } else {
        None
    }
}

struct OwnContact {
    emails: std::collections::BTreeSet<String>,
    phone: String,
}

/// Últimos ocho dígitos de un teléfono, para comparar sin prefijos ni espacios.
fn phone_tail(phone: &str) -> String {
    let digits: Vec<char> = phone.chars().filter(char::is_ascii_digit).collect();
    if digits.len() < 8 {
        return String::new();
    }
    digits[digits.len() - 8..].iter().collect()
}

/// Nombre corto del documento tributario para la tabla y el adjunto.
pub fn doc_short_name(tipo: i64) -> &'static str {
    match tipo {
        33 => "Factura",
        34 => "Factura exenta",
        39 => "Boleta",
        41 => "Boleta exenta",
        52 => "Guía de despacho",
        56 => "Nota de débito",
        61 => "Nota de crédito",
        _ => "Documento",
    }
}

fn dmy(iso: &str) -> String {
    if iso.len() >= 10 {
        format!("{}-{}", &iso[8..10], &iso[5..7])
    } else {
        iso.to_string()
    }
}

/// Último documento tributario de la venta que la respalda (no notas de crédito ni débito).
fn sale_doc(conn: &Connection, sale_id: i64) -> AppResult<Option<(i64, i64, i64, String)>> {
    Ok(conn
        .query_row(
            "SELECT id, tipo, folio, estado FROM sii_documents
             WHERE sale_id = ?1 AND tipo NOT IN (56, 61) ORDER BY id DESC LIMIT 1",
            [sale_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?)
}

/// Unidades que llevan serie (productos que alguna vez se registraron con serie) y series anotadas.
fn serial_counts(conn: &Connection, sale_id: i64) -> AppResult<(i64, i64)> {
    let needed: i64 = conn.query_row(
        "SELECT coalesce(sum(i.qty_milli), 0) / 1000 FROM sale_items i
         WHERE i.sale_id = ?1 AND i.product_id IN (SELECT DISTINCT product_id FROM product_serials)",
        [sale_id],
        |r| r.get(0),
    )?;
    let have: i64 = conn.query_row(
        "SELECT count(*) FROM product_serials WHERE sale_id = ?1",
        [sale_id],
        |r| r.get(0),
    )?;
    Ok((needed, have))
}

/// Cuándo y cómo se avisó al cliente: un correo de despacho enviado (con el número de la venta o de
/// su envío) o un aviso anotado a mano (WhatsApp).
fn notified(
    conn: &Connection,
    sale: &SaleRow,
    shipments: &[ShipmentRow],
) -> AppResult<Option<(String, String)>> {
    let mut refs = vec![sale.number.clone()];
    refs.extend(shipments.iter().map(|s| s.number.clone()));
    let marks = refs.iter().map(|_| "?").collect::<Vec<_>>().join(", ");
    let mail: Option<String> = conn
        .query_row(
            &format!(
                "SELECT sent_at FROM email_log WHERE kind = 'envio' AND status = 'enviado'
                 AND ref IN ({marks}) ORDER BY id DESC LIMIT 1"
            ),
            rusqlite::params_from_iter(refs.iter()),
            |r| r.get(0),
        )
        .optional()?;
    if let Some(at) = mail {
        return Ok(Some((at, "correo".into())));
    }
    // Un aviso ya programado cuenta como hecho: sale solo a su hora.
    let scheduled: Option<String> = conn
        .query_row(
            &format!(
                "SELECT send_at FROM scheduled_mails WHERE kind = 'envio' AND status = 'programado'
                 AND ref IN ({marks}) ORDER BY send_at LIMIT 1"
            ),
            rusqlite::params_from_iter(refs.iter()),
            |r| r.get(0),
        )
        .optional()?;
    if let Some(at) = scheduled {
        return Ok(Some((at, "programado".into())));
    }
    let manual: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT ts_utc, json_extract(after_json, '$.via') FROM audit_log
             WHERE entity = 'venta' AND entity_id = ?1 AND action = 'venta.avisar' ORDER BY id DESC LIMIT 1",
            [&sale.uid],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    Ok(manual.map(|(at, via)| (at, via.unwrap_or_else(|| "otro".into()))))
}

/// Factura (no anulada) que cobra una guía: su número.
fn guide_invoice_of(conn: &Connection, guide_uid: &str) -> AppResult<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT number FROM sales WHERE commercial_state <> 'anulada'
              AND json_extract(terms_json, '$.from_guide') = ?1 ORDER BY id DESC LIMIT 1",
            [guide_uid],
            |r| r.get(0),
        )
        .optional()?)
}

fn reference_of(terms: &Option<SaleTerms>) -> Option<String> {
    let t = terms.as_ref()?;
    let find = |k: &str| {
        t.references
            .iter()
            .find(|r| r.kind.eq_ignore_ascii_case(k) && !r.folio.trim().is_empty())
    };
    if let Some(r) = find("WEB") {
        return Some(format!("pedido web N° {}", r.folio.trim()));
    }
    if let Some(r) = find("801") {
        return Some(format!("OC {}", r.folio.trim()));
    }
    None
}

impl CompanySession {
    /// La Mesa de pedidos: ventas de los últimos `days` días (por defecto [`DEFAULT_DAYS`]) con el
    /// estado de cada paso y la siguiente acción.
    pub fn order_desk(&self, days: Option<i64>) -> AppResult<Vec<DeskOrder>> {
        self.require("ventas.ver")?;
        let conn = self.db.conn();
        let days = days.unwrap_or(DEFAULT_DAYS).clamp(1, 366);
        let since: String = conn.query_row(
            "SELECT date(?1, ?2)",
            params![local_today(conn)?, format!("-{days} day")],
            |r| r.get(0),
        )?;
        let own = self.own_contact()?;
        let rules = self.ship_rules()?;
        let mut out = Vec::new();
        for s in db::list_sales(conn, "", SaleView::Todas, 2000)? {
            if s.historical || s.issue_date.as_str() < since.as_str() {
                continue;
            }
            // Una guía ya facturada sigue como un solo pedido: el de su factura.
            if guide_invoice_of(conn, &s.uid)?.is_some() {
                continue;
            }
            out.push(self.desk_order(conn, &s, &own, &rules)?);
        }
        Ok(out)
    }

    /// Lo que identifica al propio negocio y no sirve como contacto del cliente: sus correos y los
    /// últimos ocho dígitos de su teléfono.
    fn own_contact(&self) -> AppResult<OwnContact> {
        let stored = nucleo_db::core::get_setting(self.db.conn(), "negocio")?.unwrap_or_default();
        Ok(OwnContact {
            emails: self.own_addresses()?,
            phone: phone_tail(stored["phone"].as_str().unwrap_or("")),
        })
    }

    fn desk_order(
        &self,
        conn: &Connection,
        s: &SaleRow,
        own: &OwnContact,
        rules: &crate::ship_ops::ShipRules,
    ) -> AppResult<DeskOrder> {
        let terms: Option<SaleTerms> =
            db::sale_terms(conn, s.id)?.and_then(|j| serde_json::from_str(&j).ok());
        let customer = match &s.customer_uid {
            Some(u) => customers::by_uid(conn, u)?,
            None => None,
        };
        let receiver = terms.as_ref().and_then(|t| t.receiver.clone());
        // Un correo o teléfono del propio negocio no es el contacto del cliente: en el envío se
        // suele anotar el propio para recibir los avisos del courier.
        let theirs = |x: &String| {
            let v = x.trim();
            !v.is_empty()
                && !own.emails.contains(&v.to_lowercase())
                && (v.contains('@') || own.phone.is_empty() || phone_tail(v) != own.phone)
        };
        let pick = |a: Option<String>, b: Option<String>| a.filter(theirs).or(b.filter(theirs));
        // Guía de despacho: no se cobra (la cobra su factura) y espera su factura. Factura de una
        // guía: el envío, las series y el aviso pueden haberse hecho en la guía (D-GUIA-02).
        let is_guide = crate::guide_ops::is_guide_sale(conn, s.id)?;
        let guide = match terms.as_ref().and_then(|t| t.from_guide.clone()) {
            Some(u) if !is_guide => db::sale_by_uid(conn, &u)?,
            _ => None,
        };
        let mut shipments = ship_db::live(conn, s.id)?;
        let guide_shipments = match &guide {
            Some(g) => ship_db::live(conn, g.id)?,
            None => Vec::new(),
        };
        if shipments.is_empty() {
            shipments = guide_shipments.clone();
        }
        let shipment = current_shipment(&shipments);
        let spare: Vec<String> = spare_shipments(&shipments)
            .iter()
            .map(|e| e.number.clone())
            .collect();
        let products = ship_db::sale_products(conn, s.id)?;

        let draft = matches!(
            s.commercial_state.as_str(),
            "borrador" | "cotizada" | "aceptada"
        );
        let confirm = if draft {
            step("pendiente", "Borrador")
        } else {
            step("hecho", "Confirmada")
        };

        let on_credit = terms.as_ref().is_some_and(|t| t.payment == "credito")
            || s.payment_method
                .as_deref()
                .is_some_and(|m| m.to_lowercase().contains("rédito"));
        let payment = match s.payment_state.as_str() {
            _ if is_guide && !draft => step("no_aplica", "Se cobra con su factura"),
            "pagada" => step("hecho", "Pagada"),
            _ if draft => step("pendiente", "—"),
            _ if on_credit => step(
                "no_aplica",
                match &s.due_date {
                    Some(d) => format!("A crédito · vence {}", dmy(d)),
                    None => "A crédito".into(),
                },
            ),
            _ if s.paid_minor > 0 => step("pendiente", "Abonada en parte"),
            _ => step("pendiente", "Sin pago"),
        };

        let pickup = shipment.is_some_and(is_pickup);
        let tracking = shipment
            .and_then(|e| e.tracking.clone())
            .filter(|t| !t.trim().is_empty());
        let carrier = shipment.and_then(|e| e.carrier.clone());
        // Lo que el courier exige y falta: se sabe aquí, no al momento de despachar.
        let waiting = products.is_some()
            && !pickup
            && tracking.is_none()
            && shipment.is_none_or(|e| {
                e.status != "entregado" && !(e.status == "en_camino" && is_ml_carrier(e))
            });
        // Una venta de Mercado Libre se despacha con la etiqueta del portal: no se le piden al cliente
        // los datos que exige un courier propio.
        let by_ml = waiting && from_ml(conn, s.id)?;
        let size_warning = match shipment {
            Some(e) if waiting && !by_ml => crate::ship_ops::size_warning(
                rules,
                crate::ship_ops::sale_units_milli(conn, s.id)?,
                e.size.as_deref(),
            ),
            _ => None,
        };
        let ship_missing: Vec<String> = if waiting && !by_ml {
            let open = shipments
                .iter()
                .find(|e| e.status == "no_despachado")
                .or(shipments.last());
            crate::ship_ops::ship_values(
                &crate::ship_ops::ShipSources {
                    shipment: open,
                    receiver: receiver.as_ref(),
                    customer: customer.as_ref(),
                    units_milli: crate::ship_ops::sale_units_milli(conn, s.id)?,
                    total_minor: s.totals.total_minor,
                    products: products.as_deref(),
                },
                rules,
            )
            .1
            .into_iter()
            .map(|g| g.label)
            .collect()
        } else {
            Vec::new()
        };
        let shipping = match shipment {
            _ if products.is_none() => step("no_aplica", "—"),
            _ if !ship_missing.is_empty() => {
                step("pendiente", format!("Falta {}", ship_missing.join(", ")))
            }
            // Un retiro ya entregado se muestra como «Retirado» (D-ENVIO-02).
            // El mismo nombre que en la lista de envíos (D-ENVIO-04).
            Some(e) if e.status == "entregado" || pickup => step(
                "hecho",
                crate::ship_ops::view_label(&e.status, e.carrier.as_deref(), None, None),
            ),
            Some(e) if tracking.is_some() => step(
                "hecho",
                format!(
                    "{} {}",
                    e.carrier.clone().unwrap_or_else(|| "Envío".into()),
                    tracking.clone().unwrap_or_default()
                ),
            ),
            // Lo despacha o ya lo despachó Mercado Libre: no hay OT propia que anotar.
            Some(e) if e.status == "en_camino" && is_ml_carrier(e) => {
                step("hecho", e.carrier.clone().unwrap_or_default())
            }
            _ if by_ml => step("pendiente", "Con la etiqueta de Mercado Libre"),
            Some(_) => step("pendiente", "Sin N° de OT"),
            None => step("pendiente", "Sin envío"),
        };

        let (needed, mut have) = serial_counts(conn, s.id)?;
        if let Some(g) = &guide {
            have += serial_counts(conn, g.id)?.1;
        }
        let serials = if needed == 0 {
            step("no_aplica", "—")
        } else if have < needed && !rules.ml_serials && from_ml(conn, s.id)? {
            step("no_aplica", "Mercado Libre: sin series")
        } else if have >= needed {
            step("hecho", format!("{have}/{needed}"))
        } else {
            step("pendiente", format!("{have}/{needed}"))
        };

        let doc = sale_doc(conn, s.id)?;
        let invoice_label = doc
            .as_ref()
            .map(|(_, tipo, folio, _)| format!("{} {folio}", doc_short_name(*tipo)));
        let invoice = match &doc {
            Some((_, _, _, estado)) if estado == "rechazado" => step(
                "pendiente",
                format!("{} rechazada", invoice_label.clone().unwrap_or_default()),
            ),
            Some((_, _, _, estado)) if estado == "firmado" => step(
                "pendiente",
                format!(
                    "{} sin enviar al SII",
                    invoice_label.clone().unwrap_or_default()
                ),
            ),
            Some(_) => step("hecho", invoice_label.clone().unwrap_or_default()),
            None if s.documentation_state == "no_aplica" => step("no_aplica", "No aplica"),
            None if s.documentation_state == "pendiente" && s.ml_full => {
                step("no_aplica", "La emite Mercado Libre")
            }
            None if s.documentation_state == "documentada" => step(
                "hecho",
                db::external_ref(conn, s.id)?
                    .and_then(|r| r.external_number)
                    .map(|n| format!("Documento {n}"))
                    .unwrap_or_else(|| "Documentada".into()),
            ),
            None => step("pendiente", "Por emitir"),
        };
        // La guía ya emitida espera su factura (salvo un traslado que no se factura).
        let invoiceable = !terms.as_ref().is_some_and(|t| t.document == "guia")
            || crate::guide_ops::guide_invoiceable(terms.as_ref().and_then(|t| t.transfer_kind));
        let waits_invoice = is_guide && invoice.state == "hecho";
        let invoice = match guide_invoice_of(conn, &s.uid)? {
            Some(n) if is_guide => step("hecho", format!("{} · factura en {n}", invoice.label)),
            _ if waits_invoice && invoiceable => {
                step("pendiente", format!("{} · falta factura", invoice.label))
            }
            _ if waits_invoice => step("no_aplica", format!("{} · traslado", invoice.label)),
            _ => invoice,
        };

        let seen = match notified(conn, s, &shipments)? {
            Some(n) => Some(n),
            None => match &guide {
                Some(g) => notified(conn, g, &guide_shipments)?,
                None => None,
            },
        };
        let notice = match seen {
            Some((at, via)) => step(
                "hecho",
                format!(
                    "{} {}",
                    match via.as_str() {
                        "correo" => "Correo",
                        "whatsapp" => "WhatsApp",
                        "programado" => "Programado",
                        _ => "Avisado",
                    },
                    dmy(&at)
                ),
            ),
            None if shipment.is_some_and(|e| e.status == "entregado") => {
                step("hecho", "Ya recibió")
            }
            None => step("pendiente", "Por avisar"),
        };

        let order = [
            (&confirm, "confirmar", "Confirmar la venta"),
            (&payment, "cobrar", "Registrar el pago"),
            (&shipping, "enviar", "Crear el envío"),
            (&serials, "series", "Anotar las series"),
            (&invoice, "emitir", "Emitir en el SII"),
            (&notice, "avisar", "Avisar al cliente"),
        ];
        let (next, next_label) = order
            .iter()
            .find(|(st, _, _)| st.state == "pendiente")
            .map(|(_, code, label)| {
                let label =
                    if is_guide && *code == "emitir" && invoice.label.ends_with("falta factura") {
                        "Facturar la guía"
                    } else if by_ml && *code == "enviar" {
                        "Despachar por Mercado Libre"
                    } else {
                        label
                    };
                (code.to_string(), label.to_string())
            })
            .unwrap_or_else(|| ("listo".into(), "Listo".into()));

        Ok(DeskOrder {
            sale: sale_summary(s),
            reference: reference_of(&terms),
            // Primero los datos del cliente; los del envío solo si faltan (a veces el móvil del
            // envío es el del propio negocio, puesto para completar el formulario del courier).
            email: pick(
                pick(
                    customer.as_ref().and_then(|c| c.email.clone()),
                    receiver.as_ref().and_then(|r| r.email.clone()),
                ),
                shipment.and_then(|e| e.email.clone()),
            ),
            phone: pick(
                pick(
                    customer.as_ref().and_then(|c| c.phone.clone()),
                    receiver.as_ref().and_then(|r| r.phone.clone()),
                ),
                shipment.and_then(|e| e.phone.clone()),
            ),
            products,
            confirm,
            payment,
            shipping,
            serials,
            invoice,
            notice,
            shipment_uid: shipment.map(|e| e.uid.clone()),
            shipment_number: shipment.map(|e| e.number.clone()),
            spare_shipments: spare,
            size_warning,
            ship_missing,
            tracking_url: tracking_url(carrier.as_deref(), tracking.as_deref()),
            carrier,
            tracking,
            pickup,
            sii_doc_id: doc.as_ref().map(|d| d.0),
            invoice_label,
            next,
            next_label,
        })
    }

    /// Un pedido de la Mesa, sin importar su fecha.
    pub fn desk_order_by_uid(&self, sale_uid: &str) -> AppResult<DeskOrder> {
        self.require("ventas.ver")?;
        let conn = self.db.conn();
        let s = db::sale_by_uid(conn, sale_uid)?
            .ok_or_else(|| AppError::NotFound("esa venta".into()))?;
        self.desk_order(conn, &s, &self.own_contact()?, &self.ship_rules()?)
    }

    /// El aviso al cliente de una venta: correo con el N° de OT, el enlace de seguimiento y la
    /// factura (que adjunta la interfaz), y el texto para WhatsApp. No envía nada.
    pub fn desk_notice(&self, sale_uid: &str) -> AppResult<NoticeDraft> {
        self.require("ventas.ver")?;
        let o = self.desk_order_by_uid(sale_uid)?;
        let conn = self.db.conn();
        let shipment = match &o.shipment_uid {
            Some(u) => ship_db::by_uid(conn, u)?,
            None => None,
        };
        let (empresa, firma) = self.mail_firma()?;
        let contacto = shipment
            .as_ref()
            .map(|e| {
                [e.first_name.clone(), e.last_name.clone()]
                    .into_iter()
                    .flatten()
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .filter(|n| !n.trim().is_empty());
        // El saludo va al cliente; el nombre de quien recibe solo si no hay cliente.
        let cliente = Some(o.sale.customer_name.clone())
            .filter(|n| !n.trim().is_empty() && n != "Cliente ocasional")
            .or(contacto)
            .unwrap_or_else(|| "cliente".into());
        // «Tu pedido web N° 1272», «Tu pedido de la OC 22.159», «Tu pedido».
        let pedido = match o.reference.as_deref() {
            Some(r) if r.starts_with("OC ") => format!("pedido de la {r}"),
            Some(r) => r.to_string(),
            None => "pedido".into(),
        };
        let destino = shipment
            .as_ref()
            .map(|e| {
                [e.address.clone(), e.commune.clone()]
                    .into_iter()
                    .flatten()
                    .filter(|x| !x.trim().is_empty())
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .filter(|d| !d.is_empty())
            .unwrap_or_else(|| "—".into());
        let factura = match &o.invoice_label {
            Some(l) if o.sii_doc_id.is_some() => format!("Te adjuntamos la {}.", l.to_lowercase()),
            _ => String::new(),
        };
        let enlace = o
            .tracking_url
            .clone()
            .unwrap_or_else(|| "en el sitio del courier, con el número de arriba".into());
        let vars = [
            ("cliente", cliente.clone()),
            ("empresa", empresa),
            ("venta", pedido.clone()),
            ("pedido", pedido.clone()),
            (
                "courier",
                o.carrier.clone().unwrap_or_else(|| "el courier".into()),
            ),
            (
                "seguimiento",
                o.tracking
                    .clone()
                    .unwrap_or_else(|| "(por informar)".into()),
            ),
            ("enlace", enlace),
            (
                "productos",
                o.products.clone().unwrap_or_else(|| "—".into()),
            ),
            ("destino", destino),
            ("factura", factura.clone()),
            ("firma", firma),
        ];
        let templates = self.mail_templates()?;
        let t = if o.pickup {
            templates.retiro
        } else {
            templates.envio
        };
        let attachment = o
            .sii_doc_id
            .and(o.invoice_label.as_ref())
            .map(|l| format!("{l}.pdf"));
        let whatsapp = if o.pickup {
            format!(
                "Hola {cliente}, tu {pedido} está listo para retirar.{}",
                if factura.is_empty() {
                    String::new()
                } else {
                    format!(
                        " Te enviamos la {} a tu correo.",
                        o.invoice_label.clone().unwrap_or_default().to_lowercase()
                    )
                }
            )
        } else {
            let mut w = format!(
                "Hola {cliente}, tu {pedido} ya va en camino por {}.",
                o.carrier.clone().unwrap_or_else(|| "courier".into())
            );
            if let Some(n) = &o.tracking {
                w.push_str(&format!(" N° de orden de transporte: {n}."));
            }
            if let Some(u) = &o.tracking_url {
                w.push_str(&format!(" Seguimiento: {u}"));
            }
            if !factura.is_empty() {
                w.push_str(&format!(
                    " Te enviamos la {} a tu correo.",
                    o.invoice_label.clone().unwrap_or_default().to_lowercase()
                ));
            }
            w.push_str(" ¡Gracias por tu compra!");
            w
        };
        Ok(NoticeDraft {
            mail: MailDraft {
                kind: "envio".into(),
                to: o.email.clone().unwrap_or_default(),
                subject: render(&t.subject, &vars),
                body: render(&t.body, &vars),
                customer_uid: db::sale_by_uid(conn, sale_uid)?.and_then(|s| s.customer_uid),
                reference: Some(o.sale.number.clone()),
                ..Default::default()
            },
            whatsapp,
            phone: o.phone.clone(),
            sii_doc_id: o.sii_doc_id,
            attachment,
        })
    }

    /// Anota que el cliente ya fue avisado por fuera del correo de NÚCLEO (WhatsApp, teléfono).
    pub fn desk_mark_notified(&mut self, sale_uid: &str, via: &str) -> AppResult<DeskOrder> {
        let user = self.require("ventas.crear")?.username.clone();
        let user_audit = self.audit_name(&user);
        let via = match via {
            "whatsapp" | "telefono" | "otro" => via,
            _ => {
                return Err(AppError::Validation(
                    "el aviso es por «whatsapp», «telefono» u «otro»".into(),
                ));
            }
        };
        let s = db::sale_by_uid(self.db.conn(), sale_uid)?
            .ok_or_else(|| AppError::NotFound("esa venta".into()))?;
        let text = match via {
            "whatsapp" => "Cliente avisado por WhatsApp",
            "telefono" => "Cliente avisado por teléfono",
            _ => "Cliente avisado",
        };
        nucleo_db::audit::append(
            self.db.conn(),
            &nucleo_db::audit::AuditEntry {
                user_name: &user_audit,
                action: "venta.avisar",
                entity: "venta",
                entity_id: Some(&s.uid),
                after_json: Some(serde_json::json!({ "texto": text, "via": via }).to_string()),
                ..Default::default()
            },
        )?;
        self.desk_order_by_uid(sale_uid)
    }

    /// El cliente retira en bodega (D-ENVIO-04). La venta queda con un solo envío, «Retiro en bodega»
    /// y sin dirección de despacho: el que ya tenía abierto se convierte en el retiro (no se crea
    /// otro) y los demás abiertos se anulan. Si ya se despachó por courier, primero se anula ese envío.
    pub fn desk_pickup(&mut self, sale_uid: &str) -> AppResult<DeskOrder> {
        self.require("ventas.crear")?;
        let s = db::sale_by_uid(self.db.conn(), sale_uid)?
            .ok_or_else(|| AppError::NotFound("esa venta".into()))?;
        if s.commercial_state == "anulada" {
            return Err(AppError::Validation(format!(
                "{} está anulada: no hay nada que retirar",
                s.number
            )));
        }
        let live = ship_db::live(self.db.conn(), s.id)?;
        if let Some(e) = live.iter().find(|e| !is_open(e) && !is_pickup(e)) {
            return Err(AppError::Validation(format!(
                "{} ya tiene el envío {} ({}{}): si al final retira en bodega, anula antes ese envío con su motivo",
                s.number,
                e.number,
                crate::ship_ops::view_label(
                    &e.status,
                    e.carrier.as_deref(),
                    e.tracking.as_deref(),
                    e.dropped_on.as_deref()
                )
                .to_lowercase(),
                e.tracking
                    .as_deref()
                    .map(|t| format!(", OT {t}"))
                    .unwrap_or_default()
            )));
        }
        let keep = live
            .iter()
            .find(|e| is_pickup(e) && !is_open(e))
            .or_else(|| live.iter().find(|e| is_pickup(e)))
            .or(live.first());
        let kept = match keep {
            Some(e) if is_pickup(e) => e.clone(),
            Some(e) => {
                // Quién retira se conserva; la dirección y el paquete del courier ya no aplican.
                let mut input = crate::ship_ops::ShipmentInput::from(e);
                input.carrier = Some(PICKUP.into());
                self.save_shipment(Some(&e.uid), &input)?
            }
            None => self.save_shipment(
                None,
                &crate::ship_ops::ShipmentInput {
                    sale_uid: Some(s.uid.clone()),
                    carrier: Some(PICKUP.into()),
                    status: "no_despachado".into(),
                    ..Default::default()
                },
            )?,
        };
        for e in live.iter().filter(|e| e.uid != kept.uid && is_open(e)) {
            self.void_shipment(
                &e.uid,
                &format!("Reemplazado por {}: retira en bodega", kept.number),
            )?;
        }
        self.desk_order_by_uid(sale_uid)
    }

    /// Envíos que quedaron de más (así los anotaban las versiones anteriores) y no llevan nada: el
    /// que sobra junto a un retiro en bodega, el retiro que sobra cuando el pedido ya salió por
    /// courier, y los que nunca salieron de una venta anulada. Se anulan con su motivo. No toca stock
    /// ni montos, ni un envío ya despachado. Uno que sobra por otra causa queda para la persona.
    pub(crate) fn void_spare_shipments(&mut self) -> AppResult<usize> {
        let mut todo: Vec<(ShipmentRow, String)> = Vec::new();
        for sale_id in ship_db::sales_with_several(self.db.conn())? {
            let live = ship_db::live(self.db.conn(), sale_id)?;
            let Some(cur) = current_shipment(&live) else {
                continue;
            };
            for e in spare_shipments(&live) {
                let why = if is_pickup(cur) {
                    format!("Duplicado de {}: retira en bodega", cur.number)
                } else if is_pickup(e) && !is_open(cur) {
                    format!(
                        "El pedido ya salió por {} ({})",
                        cur.carrier.as_deref().unwrap_or("courier"),
                        cur.number
                    )
                } else {
                    continue;
                };
                todo.push((e.clone(), why));
            }
        }
        for e in ship_db::open_of_voided_sales(self.db.conn())? {
            if is_open(&e) && !todo.iter().any(|(t, _)| t.uid == e.uid) {
                todo.push((e, "La venta se anuló antes de despacharse".into()));
            }
        }
        let now = now_utc();
        let tx = self.db.conn_mut().transaction()?;
        for (e, why) in &todo {
            crate::ship_ops::void_shipment_in(&tx, "NÚCLEO", e, why, &now)?;
        }
        tx.commit()?;
        Ok(todo.len())
    }
}
