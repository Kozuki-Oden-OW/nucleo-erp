//! Documento tributario de una venta de NÚCLEO: arma el borrador de la factura (afecta o exenta) con
//! el receptor, las líneas, la forma de pago y las referencias de la venta, para revisarlo antes de
//! timbrarlo. Al emitirlo en producción, la venta queda documentada con el folio.

use crate::company::CompanySession;
use crate::sales_ops::ExternalRefInput;
use crate::sii_ops::{SiiDocument, SiiIssueInput};
use crate::{AppError, AppResult};
use nucleo_db::customers;
use nucleo_dte::sii::Ambiente;
use nucleo_dte::{Detalle, Receptor, Referencia};
use rusqlite::{OptionalExtension, params};

fn limpio(v: &Option<String>) -> Option<String> {
    v.as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
}

/// Largo máximo de la descripción extendida de una línea del documento (`DscItem`).
const MAX_DESCRIPCION: usize = 1000;

/// Caracteres que se quitan de cada serie al abreviarla: lo que queda es su número correlativo.
const PREFIJO_SERIE: usize = 8;

/// Una serie lista para la descripción: el prefijo (sus primeros 8 caracteres) y el número que sigue,
/// sin ceros a la izquierda. Si después del prefijo no hay solo dígitos, la serie va completa.
fn partes_serie(s: &str) -> (String, Option<u128>) {
    let pre: String = s.chars().take(PREFIJO_SERIE).collect();
    let resto: String = s.chars().skip(PREFIJO_SERIE).collect();
    if !resto.is_empty() && resto.len() <= 30 && resto.chars().all(|c| c.is_ascii_digit()) {
        (pre, resto.parse().ok())
    } else {
        (s.to_string(), None)
    }
}

/// Series ordenadas como las escribe Data Logger en la factura: la primera completa y la continuidad
/// abreviada (se quitan los primeros 8 caracteres y los ceros a la izquierda), de menor a mayor.
/// «EFX26A100201, EFX26A100233, EFX26A100214» → «EFX26A100201, 214, 233». Si hay series de otra
/// partida (otros 8 primeros caracteres), esa partida parte otra vez con su primera serie completa.
fn series_abreviadas(series: &[String]) -> Vec<String> {
    let mut v: Vec<(String, Option<u128>, &str)> = series
        .iter()
        .map(|s| {
            let (p, n) = partes_serie(s.trim());
            (p, n, s.trim())
        })
        .collect();
    v.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)).then(a.2.cmp(b.2)));
    let mut out = Vec::with_capacity(v.len());
    let mut previo: Option<&str> = None;
    for (p, n, full) in &v {
        match n {
            Some(n) if previo == Some(p.as_str()) => out.push(n.to_string()),
            Some(_) => {
                out.push(full.to_string());
                previo = Some(p.as_str());
            }
            None => {
                out.push(full.to_string());
                previo = None;
            }
        }
    }
    out
}

/// «N° de serie: EFX26A100201, 214, 233.» para la descripción de la línea. Si no caben todas en
/// `max` caracteres, pone las que entran y cuántas faltan, sin cortar un número por la mitad.
fn texto_series(series: &[String], max: usize) -> String {
    let partes = series_abreviadas(series);
    let mut out = String::from("N° de serie: ");
    for (i, s) in partes.iter().enumerate() {
        let sep = if i == 0 { "" } else { ", " };
        let faltan = partes.len() - i;
        let cola = format!(" y {faltan} más.");
        let reserva = if faltan > 1 { cola.chars().count() } else { 1 };
        if out.chars().count() + sep.chars().count() + s.chars().count() + reserva > max {
            out.push_str(&cola);
            return out;
        }
        out.push_str(sep);
        out.push_str(s);
    }
    out.push('.');
    out
}

/// Descripción extendida de una línea: lo que escribió la persona y, debajo, las series anotadas en
/// la venta para ese producto. Si la descripción ya nombra alguna de esas series, no se repiten.
fn descripcion_con_series(base: Option<String>, series: &[String]) -> Option<String> {
    let base = base.filter(|x| !x.trim().is_empty());
    if series.is_empty() {
        return base;
    }
    let Some(b) = base else {
        return Some(texto_series(series, MAX_DESCRIPCION));
    };
    let llave = crate::serial_ops::serial_key(&b);
    if series
        .iter()
        .any(|s| llave.contains(&crate::serial_ops::serial_key(s)))
    {
        return Some(b);
    }
    let libre = MAX_DESCRIPCION.saturating_sub(b.chars().count() + 1);
    if libre < 40 {
        return Some(b);
    }
    Some(format!("{b}\n{}", texto_series(series, libre)))
}

impl CompanySession {
    /// Borrador del documento tributario de una venta efectuada (no timbra ni guarda nada).
    pub fn sii_sale_draft(&self, sale_uid: &str) -> AppResult<SiiIssueInput> {
        self.require("ventas.documentar")?;
        let s = self.sale(sale_uid)?;
        if !matches!(s.summary.commercial_state.as_str(), "efectuada" | "cerrada") {
            return Err(AppError::Validation(
                "solo se emite el documento de una venta efectuada".into(),
            ));
        }
        if s.summary.historical {
            return Err(AppError::Validation(
                "una venta histórica ya tiene su documento: no se emite de nuevo".into(),
            ));
        }
        // Full: la despacha y la documenta Mercado Libre; otro documento duplicaría el IVA. Si de verdad
        // falta, lo decide y lo emite la persona desde la venta.
        if s.summary.ml_full && self.via_agent() {
            return Err(AppError::Validation(format!(
                "{} es una venta Full: su boleta o factura la emite Mercado Libre, y emitir otra duplicaría el IVA. Si Mercado Libre no la emitió, la persona puede hacerlo desde la venta",
                s.summary.number
            )));
        }
        let c = self.sii_row()?;
        let terms = s.terms.clone().unwrap_or_default();
        // Una venta hecha como guía de despacho se emite como guía (52); las demás, como factura.
        // Una venta hecha como boleta se emite como boleta (39 o 41).
        let es_guia = terms.document == "guia";
        let es_boleta = terms.document == "boleta";
        let clase: i64 = if es_guia {
            1
        } else if es_boleta {
            2
        } else {
            0
        };
        let ya: Option<(u16, i64)> = self
            .db
            .conn()
            .query_row(
                "SELECT d.tipo, d.folio FROM sii_documents d JOIN sales s ON s.id = d.sale_id
                 WHERE s.uid = ?1 AND d.ambiente = ?2 AND d.estado <> 'rechazado'
                   AND ((?3 = 1 AND d.tipo = 52) OR (?3 = 2 AND d.tipo IN (39, 41))
                        OR (?3 = 0 AND d.tipo IN (33, 34)))
                 ORDER BY d.id DESC LIMIT 1",
                params![sale_uid, c.ambiente.as_str(), clase],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((tipo, folio)) = ya {
            return Err(AppError::Validation(format!(
                "esta venta ya tiene {} N° {folio}",
                crate::sii_ops::tipo_nombre(tipo).to_lowercase()
            )));
        }
        // Receptor: lo que quedó en el documento; lo que falte, de la ficha del cliente.
        let ficha = match s.customer_uid.as_deref() {
            Some(u) => customers::by_uid(self.db.conn(), u)?,
            None => None,
        };
        let r = terms.receiver.clone().unwrap_or_default();
        let de = |a: &Option<String>, b: Option<&Option<String>>| {
            limpio(a).or_else(|| b.and_then(limpio))
        };
        let p = ficha.as_ref().map(|f| &f.profile);
        // Pedido de la tienda: la dirección que trae es la de entrega o la del comprador. Si la ficha
        // del cliente ya tiene su domicilio (dirección y comuna), ese es el que va en la factura.
        let de_tienda = terms.references.iter().any(|x| x.kind == "WEB");
        let r = match p {
            Some(f)
                if de_tienda && limpio(&f.address).is_some() && limpio(&f.commune).is_some() =>
            {
                crate::sale_terms::Receiver {
                    address: f.address.clone(),
                    commune: f.commune.clone(),
                    city: f.city.clone(),
                    ..r
                }
            }
            _ => r,
        };
        let receptor = Receptor {
            rut: de(&r.rut, ficha.as_ref().map(|f| &f.rut)).unwrap_or_default(),
            razon_social: limpio(&r.name)
                .or_else(|| ficha.as_ref().map(|f| f.name.clone()))
                .unwrap_or_else(|| s.summary.customer_name.clone()),
            giro: de(&r.activity, p.map(|x| &x.business_activity)),
            direccion: de(&r.address, p.map(|x| &x.address)),
            comuna: de(&r.commune, p.map(|x| &x.commune)),
            ciudad: de(&r.city, p.map(|x| &x.city)),
            contacto: de(&r.contact, p.map(|x| &x.contact_name)),
            correo: de(&r.email, p.map(|x| &x.invoice_email))
                .or_else(|| ficha.as_ref().and_then(|f| limpio(&f.email))),
        };
        let afecta = s.totals.tax_minor > 0 && s.lines.iter().any(|l| l.taxable);
        // Series anotadas en la venta, por producto: salen impresas en la primera línea de ese producto.
        let mut series: std::collections::HashMap<String, Vec<String>> = Default::default();
        {
            let conn = self.db.conn();
            let mut q = conn.prepare(
                "SELECT p.uid, ps.serial FROM product_serials ps
                   JOIN products p ON p.id = ps.product_id
                   JOIN sales s ON s.id = ps.sale_id
                  WHERE (s.uid = ?1 OR s.uid = ?2) AND ps.status = 'vendido' ORDER BY ps.id",
            )?;
            // La factura de una guía lleva las series anotadas en la guía.
            let guia = terms.from_guide.clone().unwrap_or_default();
            let filas = q.query_map(params![sale_uid, guia], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            for f in filas {
                let (producto, serie) = f?;
                series.entry(producto).or_default().push(serie);
            }
        }
        let detalle: Vec<Detalle> = s
            .lines
            .iter()
            .map(|l| {
                let nombre: String = l.description.chars().take(80).collect();
                let resto: String = l.description.chars().skip(80).collect();
                let de_la_linea = l
                    .product_uid
                    .as_deref()
                    .and_then(|u| series.remove(u))
                    .unwrap_or_default();
                Detalle {
                    codigo: None,
                    nombre,
                    descripcion: descripcion_con_series(
                        l.detail.clone().or(Some(resto)),
                        &de_la_linea,
                    ),
                    cantidad_milli: Some(l.qty_milli),
                    unidad: None,
                    precio: Some(l.unit_price_minor),
                    precio_dec: None,
                    descuento_pct: (l.discount_ppm > 0).then(|| l.discount_ppm as f64 / 10_000.0),
                    descuento_monto: (l.discount_minor > 0).then_some(l.discount_minor),
                    monto: l.net_minor,
                    exento: !afecta || !l.taxable,
                }
                .con_monto(l.net_minor)
            })
            .collect();
        let credito = terms.payment == "credito";
        let refs: Vec<Referencia> = terms
            .references
            .iter()
            .filter(|x| !x.folio.trim().is_empty())
            .map(|x| Referencia {
                tipo: x.kind.chars().take(3).collect(),
                folio: x.folio.trim().chars().take(18).collect(),
                fecha: limpio(&x.date).unwrap_or_else(|| s.summary.issue_date.clone()),
                codigo: None,
                razon: limpio(&x.note),
            })
            .collect();
        if es_boleta {
            // La boleta lleva los precios con IVA incluido: se calculan con la tasa del negocio.
            let tasa = self.tax_ppm()?.unwrap_or(0) as i128;
            let bruto = |neto: i64| -> i64 {
                ((neto as i128 * (1_000_000 + tasa) * 2 + 1_000_000) / 2_000_000) as i64
            };
            let mut detalle: Vec<Detalle> = detalle
                .into_iter()
                .zip(s.lines.iter())
                .map(|(d, l)| {
                    if d.exento {
                        return d;
                    }
                    let unit = bruto(l.unit_price_minor);
                    let base = ((unit as i128 * l.qty_milli as i128 * 2 + 1000) / 2000) as i64;
                    let desc = ((base as i128 * l.discount_ppm as i128 * 2 + 1_000_000) / 2_000_000)
                        as i64;
                    Detalle {
                        precio: Some(unit),
                        precio_dec: None,
                        descuento_monto: (desc > 0).then_some(desc),
                        monto: base - desc,
                        ..d
                    }
                })
                .collect();
            // La boleta suma lo que se cobró: unos pesos de redondeo van a la línea mayor.
            if let Some(agreed) = terms.agreed_total.filter(|t| *t == s.totals.total_minor) {
                let diff = agreed - detalle.iter().map(|d| d.monto).sum::<i64>();
                if diff != 0
                    && diff.abs() <= detalle.len() as i64 + 1
                    && let Some(big) = detalle.iter_mut().max_by_key(|d| d.monto)
                {
                    *big = big.clone().con_monto(big.monto + diff);
                }
            }
            let generico = s.customer_uid.is_none() || receptor.rut.trim().is_empty();
            return Ok(SiiIssueInput {
                tipo: if afecta { 39 } else { 41 },
                fecha: None,
                receptor: if generico {
                    Receptor::default()
                } else {
                    receptor
                },
                detalle,
                referencias: vec![],
                descuentos_globales: vec![],
                forma_pago: None,
                vencimiento: None,
                ind_traslado: None,
                tipo_despacho: None,
                sale_uid: Some(sale_uid.to_string()),
            });
        }
        if es_guia {
            return Ok(SiiIssueInput {
                tipo: 52,
                fecha: None,
                receptor,
                detalle,
                referencias: refs,
                descuentos_globales: vec![],
                forma_pago: None,
                vencimiento: None,
                ind_traslado: Some(terms.transfer_kind.unwrap_or(1)),
                tipo_despacho: None,
                sale_uid: Some(sale_uid.to_string()),
            });
        }
        Ok(SiiIssueInput {
            tipo: if afecta { 33 } else { 34 },
            fecha: None,
            receptor,
            detalle,
            referencias: refs,
            descuentos_globales: vec![],
            forma_pago: Some(if credito { 2 } else { 1 }),
            vencimiento: if credito {
                limpio(&terms.due_date).or_else(|| s.summary.due_date.clone())
            } else {
                None
            },
            ind_traslado: None,
            tipo_despacho: None,
            sale_uid: Some(sale_uid.to_string()),
        })
    }

    /// Después de timbrar el documento de una venta: en producción la venta queda documentada con el
    /// folio (en certificación es una prueba y la venta no cambia).
    pub(crate) fn sii_document_sale(&mut self, sale_uid: &str, d: &SiiDocument) -> AppResult<()> {
        if d.ambiente != Ambiente::Produccion || !matches!(d.tipo, 33 | 34) {
            return Ok(());
        }
        self.mark_documented(
            sale_uid,
            &ExternalRefInput {
                doc_kind: Some(d.tipo_nombre.clone()),
                external_number: Some(d.folio.to_string()),
                issue_date: Some(d.fecha.clone()),
                observation: Some("Emitida con NÚCLEO".into()),
            },
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn series(n: usize) -> Vec<String> {
        (0..n).map(|i| format!("EFX26A1{i:05}")).collect()
    }

    #[test]
    fn series_en_la_descripcion() {
        assert_eq!(descripcion_con_series(None, &[]), None);
        assert_eq!(
            descripcion_con_series(None, &series(2)).as_deref(),
            Some("N° de serie: EFX26A100000, 1.")
        );
        // Debajo de lo que escribió la persona.
        assert_eq!(
            descripcion_con_series(Some("Certificado válido hasta 2028".into()), &series(1))
                .as_deref(),
            Some("Certificado válido hasta 2028\nN° de serie: EFX26A100000.")
        );
        // Si la descripción ya nombra una de las series (aunque con guiones), no se repiten.
        let ya = "N° de certificado efx-26a-100001";
        assert_eq!(
            descripcion_con_series(Some(ya.into()), &series(3)).as_deref(),
            Some(ya)
        );
    }

    #[test]
    fn la_primera_completa_y_la_continuidad() {
        let v = |xs: &[&str]| xs.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        // El ejemplo de Data Logger: desordenadas, con ceros y partes intermedias distintas.
        assert_eq!(
            texto_series(
                &v(&[
                    "EFX26A100033",
                    "EFX26A102793",
                    "EFX26A102774",
                    "EFX26A100276"
                ]),
                1000
            ),
            "N° de serie: EFX26A100033, 276, 2774, 2793."
        );
        assert_eq!(
            texto_series(&v(&["EL2605005263", "EL2605005255", "EL2605005275"]), 1000),
            "N° de serie: EL2605005255, 5263, 5275."
        );
        // Otra partida parte con su primera serie completa; lo que no es número va completo.
        assert_eq!(
            series_abreviadas(&v(&[
                "EFI269100370",
                "EFX267100341",
                "EFI269100108",
                "ABC-1",
                "EFX267100322"
            ])),
            v(&["ABC-1", "EFI269100108", "370", "EFX267100322", "341"])
        );
        // Una serie repetida se repite; ninguna se pierde.
        assert_eq!(
            series_abreviadas(&v(&["EFX26A100201", "EFX26A100201"])),
            v(&["EFX26A100201", "201"])
        );
    }

    #[test]
    fn series_que_no_caben_no_se_cortan() {
        let s = series(400);
        let t = descripcion_con_series(None, &s).unwrap();
        assert!(t.chars().count() <= MAX_DESCRIPCION);
        assert!(t.starts_with("N° de serie: EFX26A100000, 1, 2, "));
        let (lista, cola) = t.rsplit_once(" y ").unwrap();
        let puestas = lista
            .trim_start_matches("N° de serie: ")
            .split(", ")
            .count();
        assert_eq!(cola, format!("{} más.", 400 - puestas));
        assert!(lista.ends_with(&(puestas - 1).to_string()));
    }
}
