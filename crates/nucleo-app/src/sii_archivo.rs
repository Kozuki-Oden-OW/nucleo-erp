//! Archivo automático de los documentos del SII: apenas el SII acepta un documento emitido en
//! producción, NÚCLEO guarda su PDF (ejemplar tributario y, si lleva, el cedible) en la carpeta de
//! facturas de la empresa. Aquí se guarda esa carpeta y se responde qué documentos esperan la
//! respuesta del SII y cuáles están aceptados y aún sin PDF; el PDF lo arma la interfaz y lo guarda
//! `sii_save_pdf`, que los marca como guardados.

use crate::company::CompanySession;
use crate::sales_ops::log;
use crate::sii_ops::SiiDocument;
use crate::{AppError, AppResult};
use nucleo_db::core as dbcore;

const KEY: &str = "sii.carpeta_pdf";
/// Documentos enviados hace más de esto sin respuesta ya no se consultan solos.
const DIAS_CONSULTA: i64 = 7;

impl CompanySession {
    /// Carpeta donde se guardan solos los PDF de los documentos aceptados (vacía = la de siempre,
    /// «Documentos\NUCLEO ERP Documentos SII»).
    pub fn sii_pdf_folder(&self) -> AppResult<Option<String>> {
        self.require("ventas.ver")?;
        Ok(dbcore::get_setting(self.db.conn(), KEY)?
            .and_then(|v| v.as_str().map(str::to_string))
            .filter(|s| !s.trim().is_empty()))
    }

    pub fn sii_set_pdf_folder(&mut self, folder: Option<&str>) -> AppResult<Option<String>> {
        self.require("config.editar")?;
        let f = folder.map(str::trim).filter(|f| !f.is_empty());
        if let Some(f) = f {
            if f.chars().count() > 400 {
                return Err(AppError::Validation(
                    "la ruta de la carpeta es demasiado larga".into(),
                ));
            }
            if !std::path::Path::new(f).is_dir() {
                return Err(AppError::Validation(format!(
                    "no encuentro la carpeta «{f}»: tiene que existir en este computador"
                )));
            }
        }
        dbcore::set_setting(
            self.db.conn(),
            KEY,
            &serde_json::Value::String(f.unwrap_or_default().to_string()),
        )?;
        let user = self.actor_name()?;
        log(
            self.db.conn(),
            &user,
            "update",
            "config",
            KEY,
            &match f {
                Some(f) => format!("Los PDF del SII se guardan solos en {f}"),
                None => "Los PDF del SII vuelven a la carpeta de siempre".into(),
            },
            None,
        )?;
        self.sii_pdf_folder()
    }

    /// Documentos de producción que el SII ya aceptó (o aceptó con reparos) y cuyo PDF todavía no
    /// se guarda.
    pub fn sii_pdf_pending(&self) -> AppResult<Vec<SiiDocument>> {
        self.require("ventas.ver")?;
        self.sii_documents_where(
            "WHERE ambiente = 'produccion' AND estado IN ('aceptado', 'reparos') AND pdf_saved_at IS NULL",
            [],
            20,
        )
    }

    /// Un documento por cada envío al SII que todavía no tiene respuesta (de los últimos días):
    /// consultarlo actualiza a todos los de ese envío.
    pub fn sii_awaiting_status(&self) -> AppResult<Vec<SiiDocument>> {
        self.require("ventas.ver")?;
        let docs = self.sii_documents_where(
            &format!(
                "WHERE estado = 'enviado' AND track_id IS NOT NULL
                   AND julianday(updated_at) >= julianday('now') - {DIAS_CONSULTA}"
            ),
            [],
            100,
        )?;
        let mut vistos = std::collections::HashSet::new();
        Ok(docs
            .into_iter()
            .filter(|d| vistos.insert(d.track_id.clone()))
            .collect())
    }
}
