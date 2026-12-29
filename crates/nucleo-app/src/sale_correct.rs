//! Corregir una venta confirmada que todavía no llega al SII: vuelve a borrador para editarla
//! (líneas, descripción, referencias, cliente, forma de pago) y confirmarla otra vez.
//!
//! Al volver a borrador se deshace lo que hizo la confirmación, sin borrar nada: el stock que salió
//! vuelve a bodega con un movimiento de ajuste, las reservas por despachar se liberan, el cobro
//! automático del contado y el vencimiento quedan anulados, y la factura que se alcanzó a timbrar
//! pero no a enviar queda descartada (su folio se vuelve a usar en la próxima). Las series y los
//! envíos siguen anotados en la venta. Cuando el documento ya se envió al SII, la corrección es una
//! nota de crédito: eso no cambia.

use crate::company::CompanySession;
use crate::sales_ops::{SaleDetail, local_today, log};
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use nucleo_db::sales as db;
use rusqlite::{OptionalExtension, params};

/// Glosa con que queda el documento timbrado que se descarta al corregir la venta. Con estado
/// «rechazado» su folio entra en la lista de folios que se vuelven a usar.
pub const GLOSA_DESCARTADO: &str =
    "Descartado en NÚCLEO antes de enviarlo al SII: la venta se corrigió";

impl CompanySession {
    /// Vuelve a borrador una venta confirmada que aún no se envía al SII, para corregirla.
    pub fn reopen_sale(&mut self, uid: &str, reason: &str) -> AppResult<SaleDetail> {
        self.require("ventas.efectuar")?;
        self.require("ventas.crear")?;
        let reason = reason.trim();
        if reason.is_empty() || reason.chars().count() > 500 {
            return Err(AppError::Validation(
                "escribe qué vas a corregir (queda en la auditoría)".into(),
            ));
        }
        let s = self.sale_row(uid)?;
        match s.commercial_state.as_str() {
            "efectuada" | "cerrada" => {}
            "anulada" => return Err(AppError::Validation("la venta está anulada".into())),
            _ => {
                return Err(AppError::Validation(
                    "la venta todavía es borrador: edítala directamente".into(),
                ));
            }
        }
        if s.historical {
            return Err(AppError::Validation(
                "una venta histórica viene de un documento ya emitido: no se corrige aquí".into(),
            ));
        }
        let conn = self.db.conn();
        if let Some(n) = self.credit_notes(Some(uid))?.first() {
            return Err(AppError::Validation(format!(
                "la venta tiene la nota de crédito N° {}: ya no se edita",
                n.folio
            )));
        }
        // Documentos tributarios de la venta: lo que ya llegó al SII no se corrige así.
        let docs: Vec<(i64, i64, i64, String)> = {
            let mut st = conn.prepare(
                "SELECT id, tipo, folio, estado FROM sii_documents WHERE sale_id = ?1 ORDER BY id",
            )?;
            st.query_map([s.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
                .collect::<Result<_, _>>()?
        };
        if let Some((_, tipo, folio, _)) = docs
            .iter()
            .find(|d| matches!(d.3.as_str(), "enviado" | "aceptado" | "reparos"))
        {
            return Err(AppError::Validation(format!(
                "{} N° {folio} ya se envió al SII: la venta se corrige con una nota de crédito",
                crate::sii_ops::tipo_nombre(*tipo as u16)
            )));
        }
        let firmados: Vec<&(i64, i64, i64, String)> =
            docs.iter().filter(|d| d.3 == "firmado").collect();
        // Documentada a mano con un documento externo (emitido fuera de NÚCLEO): ese documento existe.
        let external: Option<(Option<String>, Option<String>)> = conn
            .query_row(
                "SELECT doc_kind, external_number FROM external_doc_refs WHERE sale_id = ?1",
                [s.id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if s.documentation_state == "documentada" {
            let del_sii = external.as_ref().is_some_and(|(_, n)| {
                n.as_deref()
                    .is_some_and(|n| firmados.iter().any(|d| d.2.to_string() == n.trim()))
            });
            if !del_sii {
                let (k, n) = external.clone().unwrap_or_default();
                return Err(AppError::Validation(format!(
                    "la venta está documentada con {} N° {}: si ese documento ya existe, corrígelo con una nota de crédito",
                    k.unwrap_or_else(|| "un documento".into()).to_lowercase(),
                    n.unwrap_or_else(|| "—".into())
                )));
            }
        }
        // Cobros: el del contado se vuelve a registrar al confirmar; uno conciliado con el banco o
        // los abonos de una venta a crédito no se tocan.
        let pays: Vec<(String, bool)> = {
            let mut st = conn.prepare(
                "SELECT DISTINCT p.number, EXISTS (SELECT 1 FROM bank_statement_lines b WHERE b.payment_id = p.id)
                 FROM payments p JOIN payment_allocations a ON a.payment_id = p.id
                 JOIN receivables r ON r.id = a.receivable_id
                 WHERE r.sale_id = ?1 AND p.status = 'vigente'",
            )?;
            st.query_map([s.id], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect::<Result<_, _>>()?
        };
        if let Some((n, _)) = pays.iter().find(|p| p.1) {
            return Err(AppError::Validation(format!(
                "el pago {n} ya está conciliado con el banco: desconcílialo antes de corregir la venta"
            )));
        }
        if let Some(n) = crate::customer_balance::payment_from_credit(conn, s.id)? {
            return Err(AppError::Validation(format!(
                "{n} viene del saldo de otra venta: quítalo primero de esta (anular el cobro lo devuelve al saldo del cliente)"
            )));
        }
        let credit = s.payment_method.as_deref() == Some("Crédito");
        if credit && !pays.is_empty() {
            let ns: Vec<&str> = pays.iter().map(|p| p.0.as_str()).collect();
            return Err(AppError::Validation(format!(
                "la venta tiene abonos registrados ({}): anúlalos antes de corregirla",
                ns.join(", ")
            )));
        }
        let lines = db::sale_lines(conn, s.id)?;
        let now = now_utc();
        let user_id = self.user_id();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        let mut texts = vec![format!("Vuelve a borrador para corregirla: {reason}")];
        let today = local_today(&tx)?;
        let note = format!("Corrección de {}", s.number);
        // Lo que no se alcanzó a despachar no salió de bodega: solo se libera la reserva.
        if !nucleo_db::dispatch::release_sale(&tx, &s.doc_type, s.id, &now)?.is_empty() {
            texts.push("Reservas por despachar liberadas".into());
        }
        // Vuelve a bodega exactamente lo que salió por cada línea (venta, guía o despacho).
        let moved = crate::sales_ops::return_moved_stock(
            &tx,
            &s.doc_type,
            s.id,
            &lines,
            &note,
            user_id,
            &now,
            &today,
        )?;
        if moved {
            texts.push("Stock devuelto a bodega: sale otra vez al confirmarla".into());
        }
        if db::void_payments_of_sale(&tx, s.id, &format!("Venta corregida: {reason}"))? > 0 {
            texts.push("Cobro del contado anulado: se registra otra vez al confirmarla".into());
        }
        db::void_receivables(&tx, s.id)?;
        for (id, tipo, folio, _) in &firmados {
            tx.execute(
                "UPDATE sii_documents SET estado = 'rechazado', glosa = ?2, updated_at = ?3 WHERE id = ?1",
                params![id, GLOSA_DESCARTADO, now],
            )?;
            texts.push(format!(
                "{} N° {folio} (timbrada, sin enviar al SII) descartada: su folio se usa en la próxima",
                crate::sii_ops::tipo_nombre(*tipo as u16)
            ));
        }
        tx.execute("DELETE FROM external_doc_refs WHERE sale_id = ?1", [s.id])?;
        tx.execute(
            "UPDATE sales SET commercial_state = 'borrador', issued_at = NULL, due_date = NULL,
                payment_method = NULL, documentation_state = 'no_aplica',
                paid_minor = 0, payment_state = 'sin_pago', updated_at = ?2
             WHERE id = ?1",
            params![s.id, now],
        )?;
        // Ya en borrador, el costo se vuelve a fijar al confirmarla.
        tx.execute("UPDATE sales SET cost_minor = 0 WHERE id = ?1", [s.id])?;
        log(
            &tx,
            &user,
            "venta.corregir",
            "venta",
            &s.uid,
            &texts[0],
            Some(reason),
        )?;
        for t in &texts[1..] {
            log(&tx, &user, "venta.corregir", "venta", &s.uid, t, None)?;
        }
        tx.commit()?;
        self.sale(uid)
    }
}
