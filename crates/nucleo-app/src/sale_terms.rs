//! Condiciones de una venta o factura interna: forma de pago con su detalle (tarjeta de débito o
//! crédito, banco y fecha de la transferencia, días de crédito), referencias como en el facturador
//! del SII (orden de compra, HES, nota de venta, guía de despacho…) y los datos del receptor tal
//! como quedan en el documento. Son datos del documento interno: no cambian montos ni estados.

use crate::sales_ops::parse_date;
use crate::{AppError, AppResult};
use serde::{Deserialize, Serialize};

/// Tipos de referencia (códigos del SII cuando existen).
pub const REFERENCE_KINDS: &[(&str, &str)] = &[
    ("801", "Orden de compra"),
    ("HES", "Hoja de entrada de servicio (HES)"),
    ("HEM", "Hoja de entrada de materiales (HEM)"),
    ("802", "Nota de pedido"),
    ("NV", "Nota de venta"),
    ("52", "Guía de despacho"),
    ("803", "Contrato"),
    ("805", "Proceso ChileCompra"),
    ("ML", "Mercado Libre"),
    ("WEB", "Pedido de internet"),
    ("WSP", "Pedido por WhatsApp"),
    ("RRSS", "Pedido por redes sociales"),
    ("OTRO", "Otro"),
];

/// Prefijo de los tipos de referencia propios del negocio: «C:Falabella».
pub const CUSTOM_KIND_PREFIX: &str = "C:";

/// Tipo de referencia que ofrece la interfaz.
#[derive(Debug, Clone, Serialize)]
pub struct ReferenceKind {
    /// Lo que se guarda en el documento ("801", "ML", "C:Falabella"…).
    pub code: String,
    pub label: String,
    /// Id del tipo propio (para archivarlo); vacío en los del sistema.
    pub custom_id: Option<i64>,
}

/// Normaliza un tipo: los del sistema tal cual; los propios como «C:<nombre>» (1 a 40 caracteres).
pub fn check_kind(kind: &str) -> AppResult<String> {
    if REFERENCE_KINDS.iter().any(|(k, _)| *k == kind) {
        return Ok(kind.to_string());
    }
    match kind.strip_prefix(CUSTOM_KIND_PREFIX).map(str::trim) {
        Some(l) if !l.is_empty() && l.chars().count() <= 40 => {
            Ok(format!("{CUSTOM_KIND_PREFIX}{l}"))
        }
        _ => Err(AppError::Validation("tipo de referencia no válido".into())),
    }
}

/// Documento tributario con que sale la venta (lo primero que se elige en «Nueva venta»).
pub const DOCUMENTS: &[(&str, &str)] = &[
    ("boleta", "Boleta"),
    ("factura", "Factura"),
    ("guia", "Guía de despacho"),
];

/// «Tipo de compra» del receptor, como en la factura del SII (código del campo TpoTranCompra).
pub const PURCHASE_KINDS: &[(u8, &str)] = &[
    (1, "Del Giro"),
    (2, "Supermercados"),
    (3, "Venta de Bienes inmuebles, 'BBRR'"),
    (4, "Activo Fijo"),
    (5, "IVA Uso Común"),
    (6, "IVA no Recuperable"),
    (7, "No Corresponde incluir"),
];

/// «Tipo Traslado» de la guía de despacho del SII (código del campo IndTraslado).
pub const TRANSFER_KINDS: &[(u8, &str)] = &[
    (1, "Operación constituye venta"),
    (2, "Ventas por efectuar"),
    (3, "Consignaciones"),
    (4, "Entrega Gratuita"),
    (5, "Traslados internos"),
    (6, "Otros traslados no venta"),
    (7, "Guía de devolución"),
    (8, "Traslado para exportación (no venta)"),
    (9, "Venta para exportación"),
];

pub fn document_label(code: &str) -> Option<&'static str> {
    DOCUMENTS.iter().find(|(c, _)| *c == code).map(|(_, l)| *l)
}

pub const PAYMENTS: &[&str] = &[
    "efectivo",
    "tarjeta",
    "transferencia",
    "credito",
    "cheque",
    "otro",
];

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct SaleReference {
    pub kind: String,
    pub folio: String,
    pub date: Option<String>,
    pub note: Option<String>,
}

/// Datos del receptor en el documento (se copian de la ficha del cliente y se pueden ajustar).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Receiver {
    pub rut: Option<String>,
    pub name: Option<String>,
    pub trade_name: Option<String>,
    pub activity: Option<String>,
    pub address: Option<String>,
    pub commune: Option<String>,
    pub city: Option<String>,
    pub region: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub contact: Option<String>,
    /// «Tipo de compra» del SII (1 = Del Giro … 7 = No corresponde incluir).
    pub purchase_kind: Option<u8>,
    /// «Rut solicita»: persona que pide la factura.
    pub requester_rut: Option<String>,
}

/// Bloque «Transporte» del documento, como en el SII.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Transport {
    pub rut: Option<String>,
    pub plate: Option<String>,
    pub driver_rut: Option<String>,
    pub driver_name: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct SaleTerms {
    /// "", "efectivo", "tarjeta", "transferencia", "credito", "cheque" u "otro".
    pub payment: String,
    /// Tarjeta: "debito" o "credito".
    pub card: Option<String>,
    /// Crédito: días de plazo.
    pub credit_days: Option<i64>,
    /// Crédito: vencimiento (si no viene, fecha del documento + días).
    pub due_date: Option<String>,
    /// Transferencia o cheque: banco.
    pub bank: Option<String>,
    /// Transferencia: fecha en que se hizo.
    pub transfer_date: Option<String>,
    /// N.º de operación, voucher o cheque.
    pub operation: Option<String>,
    pub references: Vec<SaleReference>,
    pub receiver: Option<Receiver>,
    /// Documento tributario: "", "boleta", "factura" o "guia".
    pub document: String,
    /// Guía de despacho: tipo de traslado del SII (1 a 9).
    pub transfer_kind: Option<u8>,
    pub transport: Option<Transport>,
    /// Factura de una guía de despacho: la guía (su `uid`). El stock ya salió con la guía, así
    /// que la factura no lo vuelve a descontar.
    pub from_guide: Option<String>,
    /// Total con IVA que se cobró de verdad (un pedido de Mercado Libre o de la tienda). El neto se
    /// despeja de aquí, para que la venta sume exactamente lo cobrado (ver
    /// [`crate::sales_ops::agree_total`]).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agreed_total: Option<i64>,
}

/// Tipos de traslado de la guía en que la mercadería sale del negocio y se descuenta del stock:
/// venta, venta por efectuar, consignación, entrega gratuita y exportación. Los traslados
/// internos, otros traslados que no son venta y la guía de devolución no lo mueven.
pub fn guide_moves_stock(kind: Option<u8>) -> bool {
    matches!(kind.unwrap_or(1), 1 | 2 | 3 | 4 | 8 | 9)
}

fn rut_opt(v: &Option<String>, label: &str) -> AppResult<Option<String>> {
    match v.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(r) => Ok(Some(
            nucleo_domain::Rut::parse(r)
                .map_err(|e| AppError::Validation(format!("{label}: {e}")))?
                .compact(),
        )),
        None => Ok(None),
    }
}

fn text(v: &Option<String>, max: usize, label: &str) -> AppResult<Option<String>> {
    match v.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(s) if s.chars().count() > max => Err(AppError::Validation(format!(
            "{label} admite hasta {max} caracteres"
        ))),
        Some(s) => Ok(Some(s.to_string())),
    }
}

fn add_days(date: &str, days: i64) -> String {
    let d = crate::inventory_ops::date_ord(date).unwrap_or(0);
    crate::inventory_ops::date_str(d + days)
}

impl SaleTerms {
    /// Valida y limpia las condiciones. `issue_date` es la fecha del documento (AAAA-MM-DD).
    pub fn validated(&self, issue_date: &str) -> AppResult<SaleTerms> {
        let payment = self.payment.trim().to_lowercase();
        if !payment.is_empty() && !PAYMENTS.contains(&payment.as_str()) {
            return Err(AppError::Validation("forma de pago no válida".into()));
        }
        let card = match (payment.as_str(), self.card.as_deref()) {
            ("tarjeta", Some("credito")) => Some("credito".to_string()),
            ("tarjeta", _) => Some("debito".to_string()),
            _ => None,
        };
        let (credit_days, due_date) = if payment == "credito" {
            let days = self.credit_days.unwrap_or(30);
            if !(1..=365).contains(&days) {
                return Err(AppError::Validation(
                    "los días de crédito van de 1 a 365".into(),
                ));
            }
            let due = match self.due_date.as_deref().filter(|d| !d.is_empty()) {
                Some(d) => parse_date("el vencimiento", d)?,
                None => add_days(issue_date, days),
            };
            if due.as_str() < issue_date {
                return Err(AppError::Validation(
                    "el vencimiento no puede ser anterior al documento".into(),
                ));
            }
            (Some(days), Some(due))
        } else {
            (None, None)
        };
        let transfer_date = match (payment.as_str(), self.transfer_date.as_deref()) {
            ("transferencia", Some(d)) if !d.is_empty() => {
                Some(parse_date("la fecha de la transferencia", d)?)
            }
            _ => None,
        };
        let bank = if matches!(payment.as_str(), "transferencia" | "cheque") {
            text(&self.bank, 80, "el banco")?
        } else {
            None
        };
        let operation = if matches!(
            payment.as_str(),
            "tarjeta" | "transferencia" | "cheque" | "otro"
        ) {
            text(&self.operation, 60, "el número de operación")?
        } else {
            None
        };
        if self.references.len() > 20 {
            return Err(AppError::Validation(
                "un documento admite hasta 20 referencias".into(),
            ));
        }
        let mut references = Vec::new();
        for r in &self.references {
            let folio = r.folio.trim();
            if folio.is_empty() && r.date.as_deref().unwrap_or("").is_empty() {
                continue;
            }
            let kind = check_kind(&r.kind)?;
            if folio.is_empty() || folio.chars().count() > 40 {
                return Err(AppError::Validation(
                    "cada referencia necesita su número o folio (hasta 40 caracteres)".into(),
                ));
            }
            references.push(SaleReference {
                kind,
                folio: folio.to_string(),
                date: match r.date.as_deref().filter(|d| !d.is_empty()) {
                    Some(d) => Some(parse_date("la fecha de la referencia", d)?),
                    None => None,
                },
                note: text(&r.note, 120, "el detalle de la referencia")?,
            });
        }
        let receiver = match &self.receiver {
            None => None,
            Some(v) => {
                let rut = rut_opt(&v.rut, "RUT del receptor")?;
                let r = Receiver {
                    rut,
                    name: text(&v.name, 200, "la razón social")?,
                    trade_name: text(&v.trade_name, 200, "el nombre de fantasía")?,
                    activity: text(&v.activity, 200, "el giro")?,
                    address: text(&v.address, 200, "la dirección")?,
                    commune: text(&v.commune, 80, "la comuna")?,
                    city: text(&v.city, 80, "la ciudad")?,
                    region: text(&v.region, 80, "la región")?,
                    email: text(&v.email, 254, "el correo")?,
                    phone: text(&v.phone, 40, "el teléfono")?,
                    contact: text(&v.contact, 120, "el contacto")?,
                    purchase_kind: match v.purchase_kind {
                        None => None,
                        Some(k) if PURCHASE_KINDS.iter().any(|(c, _)| *c == k) => Some(k),
                        Some(_) => {
                            return Err(AppError::Validation("tipo de compra no válido".into()));
                        }
                    },
                    requester_rut: rut_opt(&v.requester_rut, "RUT de quien solicita")?,
                };
                (r != Receiver::default()).then_some(r)
            }
        };
        let document = self.document.trim().to_lowercase();
        if !document.is_empty() && document_label(&document).is_none() {
            return Err(AppError::Validation(
                "tipo de documento no válido (boleta, factura o guía de despacho)".into(),
            ));
        }
        let transfer_kind = match (document.as_str(), self.transfer_kind) {
            ("guia", None) => Some(1),
            ("guia", Some(k)) if TRANSFER_KINDS.iter().any(|(c, _)| *c == k) => Some(k),
            ("guia", Some(_)) => {
                return Err(AppError::Validation("tipo de traslado no válido".into()));
            }
            _ => None,
        };
        let transport = match &self.transport {
            None => None,
            Some(t) => {
                let t = Transport {
                    rut: rut_opt(&t.rut, "RUT del transporte")?,
                    plate: text(&t.plate, 8, "la patente")?.map(|p| p.to_uppercase()),
                    driver_rut: rut_opt(&t.driver_rut, "RUT del chofer")?,
                    driver_name: text(&t.driver_name, 30, "el nombre del chofer")?,
                };
                (t != Transport::default()).then_some(t)
            }
        };
        let from_guide = self
            .from_guide
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty() && document == "factura")
            .map(String::from);
        Ok(SaleTerms {
            document,
            transfer_kind,
            transport,
            from_guide,
            agreed_total: self.agreed_total.filter(|t| *t > 0),
            payment,
            card,
            credit_days,
            due_date,
            bank,
            transfer_date,
            operation,
            references,
            receiver,
        })
    }

    /// Medio de pago en palabras para un cobro al contado ("Tarjeta de débito"…).
    pub fn method_label(&self) -> Option<&'static str> {
        match (self.payment.as_str(), self.card.as_deref()) {
            ("efectivo", _) => Some("Efectivo"),
            ("tarjeta", Some("credito")) => Some("Tarjeta de crédito"),
            ("tarjeta", _) => Some("Tarjeta de débito"),
            ("transferencia", _) => Some("Transferencia"),
            ("cheque", _) => Some("Cheque"),
            ("otro", _) => Some("Otro"),
            _ => None,
        }
    }

    /// Referencia para el cobro: banco y número de operación.
    pub fn payment_reference(&self) -> Option<String> {
        let parts: Vec<&str> = [self.bank.as_deref(), self.operation.as_deref()]
            .into_iter()
            .flatten()
            .collect();
        (!parts.is_empty()).then(|| parts.join(" · "))
    }

    pub fn is_empty(&self) -> bool {
        *self == SaleTerms::default()
    }
}

impl crate::company::CompanySession {
    /// Tipos de referencia: los del SII, los canales comunes y los propios del negocio.
    pub fn reference_kinds(&self) -> AppResult<Vec<ReferenceKind>> {
        self.require("ventas.ver")?;
        let mut out: Vec<ReferenceKind> = REFERENCE_KINDS
            .iter()
            .filter(|(k, _)| *k != "OTRO")
            .map(|(k, l)| ReferenceKind {
                code: (*k).into(),
                label: (*l).into(),
                custom_id: None,
            })
            .collect();
        out.extend(
            nucleo_db::reference_kinds::list(self.db.conn())?
                .into_iter()
                .map(|(id, l)| ReferenceKind {
                    code: format!("{CUSTOM_KIND_PREFIX}{l}"),
                    label: l,
                    custom_id: Some(id),
                }),
        );
        out.push(ReferenceKind {
            code: "OTRO".into(),
            label: "Otro".into(),
            custom_id: None,
        });
        Ok(out)
    }

    /// Crea un tipo de referencia propio (ej. «Falabella»).
    pub fn add_reference_kind(&mut self, label: &str) -> AppResult<Vec<ReferenceKind>> {
        self.require("ventas.crear")?;
        let label = label.trim();
        if label.is_empty() || label.chars().count() > 40 {
            return Err(AppError::Validation(
                "escribe el nombre del tipo (hasta 40 caracteres)".into(),
            ));
        }
        if REFERENCE_KINDS
            .iter()
            .any(|(_, l)| l.eq_ignore_ascii_case(label))
        {
            return Err(AppError::Validation("ese tipo ya existe".into()));
        }
        let now = nucleo_db::now_utc();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        let id = nucleo_db::reference_kinds::insert(&tx, label, &now)?;
        crate::sales_ops::log(
            &tx,
            &user,
            "referencia.tipo",
            "tipo_referencia",
            &id.to_string(),
            &format!("Tipo de referencia «{label}» creado"),
            None,
        )?;
        tx.commit()?;
        self.reference_kinds()
    }

    /// Archiva un tipo propio: deja de ofrecerse; los documentos lo conservan.
    pub fn archive_reference_kind(&mut self, id: i64) -> AppResult<Vec<ReferenceKind>> {
        self.require("ventas.crear")?;
        let now = nucleo_db::now_utc();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        if nucleo_db::reference_kinds::archive(&tx, id, &now)? == 0 {
            return Err(AppError::NotFound("ese tipo de referencia".into()));
        }
        crate::sales_ops::log(
            &tx,
            &user,
            "referencia.tipo",
            "tipo_referencia",
            &id.to_string(),
            "Tipo de referencia archivado",
            None,
        )?;
        tx.commit()?;
        self.reference_kinds()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tipos_propios() {
        assert_eq!(check_kind("ML").unwrap(), "ML");
        assert_eq!(check_kind("C: Falabella ").unwrap(), "C:Falabella");
        assert!(check_kind("C:").is_err());
        assert!(check_kind("XYZ").is_err());
    }

    #[test]
    fn credito_calcula_vencimiento_y_limpia() {
        let t = SaleTerms {
            payment: "credito".into(),
            credit_days: Some(30),
            bank: Some("No aplica".into()),
            references: vec![
                SaleReference {
                    kind: "801".into(),
                    folio: " 4500123 ".into(),
                    date: Some("2026-10-01".into()),
                    note: None,
                },
                SaleReference {
                    kind: "HES".into(),
                    folio: "".into(),
                    date: None,
                    note: None,
                },
            ],
            ..Default::default()
        }
        .validated("2026-10-10")
        .unwrap();
        assert_eq!(t.due_date.as_deref(), Some("2026-11-09"));
        assert_eq!(t.bank, None);
        assert_eq!(t.references.len(), 1);
        assert_eq!(t.references[0].folio, "4500123");
    }

    #[test]
    fn tarjeta_y_transferencia() {
        let t = SaleTerms {
            payment: "tarjeta".into(),
            card: Some("credito".into()),
            operation: Some("A1".into()),
            ..Default::default()
        }
        .validated("2026-10-10")
        .unwrap();
        assert_eq!(t.method_label(), Some("Tarjeta de crédito"));
        let t = SaleTerms {
            payment: "transferencia".into(),
            bank: Some("Banco Estado".into()),
            transfer_date: Some("2026-10-09".into()),
            operation: Some("998".into()),
            ..Default::default()
        }
        .validated("2026-10-10")
        .unwrap();
        assert_eq!(t.payment_reference().as_deref(), Some("Banco Estado · 998"));
        assert!(
            SaleTerms {
                payment: "trueque".into(),
                ..Default::default()
            }
            .validated("2026-10-10")
            .is_err()
        );
    }
}
