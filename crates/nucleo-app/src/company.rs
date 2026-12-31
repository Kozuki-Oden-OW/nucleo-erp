//! Sesión abierta sobre la base de una empresa y sus casos de uso.

use crate::auth::Actor;
use crate::registry::{BusinessProfile, validate_name};
use crate::{APP_VERSION, AppError, AppResult};
use nucleo_db::customers::{self, CustomerRow, NewCustomerRow};
use nucleo_db::{DataKey, Db, audit, maintenance, migrations, now_utc};
use nucleo_domain::Rut;
use nucleo_io::erpbackup;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub struct CompanySession {
    pub(crate) uid: String,
    pub(crate) name: String,
    pub(crate) profile: BusinessProfile,
    pub(crate) dir: PathBuf,
    pub(crate) db: Db,
    pub(crate) key: DataKey,
    /// Quién opera. `None` = falta iniciar sesión (hay usuarios con contraseña).
    pub(crate) actor: Option<Actor>,
    /// La acción la pide Claude a través del acceso para agentes: la auditoría lo anota.
    pub(crate) via_agent: bool,
    /// Hasta cuándo se considera que el agente acaba de actuar (un clic suyo puede disparar una
    /// operación instantes después de cerrada la llamada): en ese margen lo irreversible sigue
    /// pidiendo la aprobación de la persona.
    pub(crate) agent_until: Option<std::time::Instant>,
    /// La llamada del agente en curso lee contenido escrito por terceros (una página, un chat).
    pub(crate) agent_reading_external: Option<String>,
    /// Última vez que el agente leyó contenido externo en esta sesión, y con qué herramienta.
    pub(crate) external_seen: Option<(std::time::Instant, String)>,
    /// Carpetas de este computador que el programa informa al abrir el negocio (descargas y
    /// documentos del SII por defecto).
    pub(crate) doc_roots: crate::doc_ops::DocRoots,
    /// Correos ya bajados en esta sesión.
    pub(crate) mail_cache: crate::inbox_ops::MailCache,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct NewCustomer {
    pub name: String,
    pub rut: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    /// Giro, dirección, comuna, contacto, plazo de pago… todo opcional.
    #[serde(flatten)]
    pub profile: nucleo_db::customers::CustomerProfile,
}

/// Limpia y valida los datos opcionales de la ficha del cliente.
pub(crate) fn validate_profile(
    p: &nucleo_db::customers::CustomerProfile,
) -> AppResult<nucleo_db::customers::CustomerProfile> {
    fn text(v: &Option<String>, max: usize, label: &str) -> AppResult<Option<String>> {
        match v.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            None => Ok(None),
            Some(s) if s.chars().count() > max => Err(AppError::Validation(format!(
                "{label} admite hasta {max} caracteres"
            ))),
            Some(s) => Ok(Some(s.to_string())),
        }
    }
    let invoice_email = text(&p.invoice_email, 254, "el correo para facturas")?;
    if invoice_email.as_ref().is_some_and(|e| !e.contains('@')) {
        return Err(AppError::Validation(
            "el correo para facturas no tiene un formato válido".into(),
        ));
    }
    // Puede ser más de una casilla: un servicio del Estado suele pedir la suya y la de su sistema.
    let dte_email = text(&p.dte_email, 400, "la casilla para el XML")?
        .map(|e| crate::mail_ops::split_addrs(&e.to_lowercase()));
    if let Some(bad) = dte_email
        .iter()
        .flatten()
        .find(|e| !crate::mail_ops::valid_email(e))
    {
        return Err(AppError::Validation(format!(
            "la casilla para el XML no es un correo válido: {bad}"
        )));
    }
    let dte_email = dte_email.filter(|v| !v.is_empty()).map(|v| v.join(", "));
    if !(0..=365).contains(&p.payment_terms_days) {
        return Err(AppError::Validation(
            "los días de crédito van de 0 a 365".into(),
        ));
    }
    if p.credit_limit_minor
        .is_some_and(|v| !(0..=10_000_000_000_000).contains(&v))
    {
        return Err(AppError::Validation(
            "el cupo de crédito no es válido".into(),
        ));
    }
    Ok(nucleo_db::customers::CustomerProfile {
        kind: if p.kind == "empresa" {
            "empresa".into()
        } else {
            "persona".into()
        },
        trade_name: text(&p.trade_name, 200, "el nombre de fantasía")?,
        business_activity: text(&p.business_activity, 200, "el giro")?,
        address: text(&p.address, 200, "la dirección")?,
        commune: text(&p.commune, 80, "la comuna")?,
        city: text(&p.city, 80, "la ciudad")?,
        region: text(&p.region, 80, "la región")?,
        contact_name: text(&p.contact_name, 120, "el contacto")?,
        invoice_email,
        dte_email,
        payment_terms_days: p.payment_terms_days,
        credit_limit_minor: p.credit_limit_minor,
        notes: text(&p.notes, 2000, "las notas")?,
        credit_enabled: p.credit_enabled,
        credit_conditions: text(&p.credit_conditions, 2000, "las condiciones del crédito")?,
        preferred: p.preferred,
        requires_po: p.requires_po,
    })
}

#[derive(Debug, Clone, Serialize)]
pub struct BackupDone {
    pub path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub manifest: erpbackup::Manifest,
    /// El respaldo se reabrió y validó inmediatamente después de crearlo.
    pub verified: bool,
}

fn none_if_blank(s: &Option<String>) -> Option<String> {
    s.as_ref()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

/// Valida y normaliza los datos de un cliente: (nombre, RUT compacto, correo, teléfono).
type CustomerFields = (String, Option<String>, Option<String>, Option<String>);
pub(crate) fn validate_customer(input: &NewCustomer) -> AppResult<CustomerFields> {
    let name = validate_name(&input.name)?;
    let rut = match none_if_blank(&input.rut) {
        Some(r) => Some(
            Rut::parse(&r)
                .map_err(|e| AppError::Validation(format!("RUT: {e}")))?
                .compact(),
        ),
        None => None,
    };
    let email = none_if_blank(&input.email);
    if let Some(e) = &email
        && (!e.contains('@') || e.len() > 254)
    {
        return Err(AppError::Validation(
            "el correo no tiene un formato válido".into(),
        ));
    }
    let phone = none_if_blank(&input.phone);
    if phone.as_ref().is_some_and(|p| p.chars().count() > 40) {
        return Err(AppError::Validation(
            "el teléfono es demasiado largo".into(),
        ));
    }
    Ok((name, rut, email, phone))
}

/// "Ferretería Los Andes" → "ferreteria-los-andes".
pub fn slug(name: &str) -> String {
    let mut out = String::new();
    for c in name.trim().to_lowercase().chars() {
        let mapped = match c {
            'á' | 'à' | 'ä' | 'â' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ñ' => 'n',
            c if c.is_ascii_alphanumeric() => c,
            _ => '-',
        };
        if mapped == '-' && (out.is_empty() || out.ends_with('-')) {
            continue;
        }
        out.push(mapped);
    }
    let out = out.trim_end_matches('-').to_string();
    if out.is_empty() {
        "empresa".into()
    } else {
        out.chars().take(40).collect()
    }
}

/// `empresa_YYYY-MM-DD.erpbackup`; si ya existe, agrega la hora para no sobrescribir.
pub fn backup_file_name(dir: &Path, company: &str, now: time::OffsetDateTime) -> PathBuf {
    let base = format!(
        "{}_{:04}-{:02}-{:02}",
        slug(company),
        now.year(),
        now.month() as u8,
        now.day()
    );
    let first = dir.join(format!("{base}.erpbackup"));
    if !first.exists() {
        return first;
    }
    let with_time = dir.join(format!(
        "{base}_{:02}{:02}.erpbackup",
        now.hour(),
        now.minute()
    ));
    if !with_time.exists() {
        return with_time;
    }
    dir.join(format!(
        "{base}_{:02}{:02}{:02}.erpbackup",
        now.hour(),
        now.minute(),
        now.second()
    ))
}

impl CompanySession {
    pub(crate) fn open(uid: &str, dir: &Path, key: DataKey) -> AppResult<Self> {
        let mut db = Db::open(&dir.join("company.db"), &key)?;
        migrations::migrate(db.conn_mut())?;
        let name = db.get_meta("company_name")?.unwrap_or_default();
        let profile = db
            .get_meta("profile")?
            .map(|p| BusinessProfile::parse(&p))
            .transpose()?
            .unwrap_or(BusinessProfile::Emprendedor);
        let mut s = Self {
            uid: uid.into(),
            name,
            profile,
            dir: dir.into(),
            db,
            key,
            actor: None,
            via_agent: false,
            agent_until: None,
            agent_reading_external: None,
            external_seen: None,
            doc_roots: Default::default(),
            mail_cache: Default::default(),
        };
        s.auto_login()?;
        // Facturas de guía hechas como venta suelta: se unen a su guía (D-GUIA-02). Una falla
        // aquí no impide abrir la empresa; se reintenta la próxima vez.
        let _ = s.link_guide_invoices();
        // Ventas anotadas con guía cuya factura se anuló: vuelven a cobrar (D-GUIA-03).
        let _ = s.restore_guide_debts();
        // Ventas confirmadas con líneas sin costo: se completa con el costo conocido (D-COSTO-01).
        let _ = s.complete_sale_costs();
        // Movimientos del banco guardados dos veces (glosa recortada y completa): fuera el repetido.
        let _ = s.dedupe_bank_lines();
        // Notas de crédito aceptadas cuya venta ya estaba anulada: quedan enlazadas (D-NC-01).
        let _ = s.link_voided_credit_notes();
        // Envíos sin despachar que quedaron de más (retiros repetidos, ventas anuladas): se anulan.
        let _ = s.void_spare_shipments();
        // Conversaciones y pasadas del asistente que pasaron su plazo de guarda (D-ASIST-11).
        let _ = s.assistant_forget_old();
        Ok(s)
    }

    pub fn uid(&self) -> &str {
        &self.uid
    }
    pub fn name(&self) -> &str {
        &self.name
    }
    pub fn profile(&self) -> BusinessProfile {
        self.profile
    }
    pub fn cipher_version(&self) -> AppResult<String> {
        Ok(self.db.cipher_version()?)
    }

    /// Agrega un cliente. Valida el RUT (opcional) y audita en la misma transacción.
    pub fn add_customer(&mut self, input: &NewCustomer) -> AppResult<CustomerRow> {
        let user = {
            self.require("clientes.editar")?;
            self.actor_name()?
        };
        let user = user.as_str();
        let (name, rut, email, phone) = validate_customer(input)?;
        let profile = validate_profile(&input.profile)?;
        self.reject_own_email(email.as_deref(), None)?;
        self.reject_own_email(profile.invoice_email.as_deref(), None)?;
        self.reject_own_email(profile.dte_email.as_deref(), None)?;
        let uid = uuid::Uuid::now_v7().to_string();
        let created_at = now_utc();
        let tx = self.db.conn_mut().transaction()?;
        let row = customers::insert(
            &tx,
            &NewCustomerRow {
                uid: &uid,
                rut: rut.as_deref(),
                name: &name,
                email: email.as_deref(),
                phone: phone.as_deref(),
                created_at: &created_at,
            },
        )?;
        customers::set_profile(&tx, row.id, &profile)?;
        let row = customers::by_uid(&tx, &uid)?.unwrap_or(row);
        audit::append(
            &tx,
            &audit::AuditEntry {
                user_name: user,
                action: "cliente.crear",
                entity: "cliente",
                entity_id: Some(&row.uid),
                after_json: Some(serde_json::to_string(&row).unwrap_or_default()),
                ..Default::default()
            },
        )?;
        tx.commit()?;
        Ok(row)
    }

    pub fn search_customers(&self, query: &str, limit: u32) -> AppResult<Vec<CustomerRow>> {
        self.require("clientes.ver")?;
        Ok(customers::search(
            self.db.conn(),
            query,
            limit.clamp(1, 200),
        )?)
    }

    pub fn count_customers(&self) -> AppResult<i64> {
        Ok(customers::count(self.db.conn())?)
    }

    pub fn verify_audit(&self) -> AppResult<audit::ChainReport> {
        Ok(audit::verify_chain(self.db.conn())?)
    }

    /// Crea un respaldo `.erpbackup` en `dest_dir`, lo **verifica** reabriéndolo y lo audita.
    pub fn create_backup(&mut self, dest_dir: &Path, password: &str) -> AppResult<BackupDone> {
        let user = {
            self.require("respaldos.crear")?;
            self.actor_name()?
        };
        let user = user.as_str();
        std::fs::create_dir_all(dest_dir)?;
        let tmp = tempfile::tempdir()?;
        let snapshot = tmp.path().join("company.db");
        maintenance::snapshot_to(&self.db, &snapshot, &self.key)?;
        let snap_db = Db::open(&snapshot, &self.key)?;
        let counts = maintenance::table_counts(snap_db.conn())?;
        let schema_version = migrations::current_version(snap_db.conn())?;
        drop(snap_db);

        let now = time::OffsetDateTime::now_utc();
        let out = backup_file_name(dest_dir, &self.name, now);
        let manifest = erpbackup::create(
            &erpbackup::BackupInput {
                db_snapshot: &snapshot,
                data_key: self.key.expose_bytes(),
                documents_dir: Some(&self.dir.join("documents")),
                settings_json: None,
                app_version: APP_VERSION,
                schema_version,
                company_uid: &self.uid,
                company_name: &self.name,
                created_at: &now_utc(),
                counts,
            },
            password,
            &out,
        )?;

        // Verificación inmediata (Blueprint §9.2 paso 3).
        let opened = erpbackup::open(&out, password)?;
        let check = Db::open(&opened.db_path(), &self.key)?;
        maintenance::ensure_ok(check.conn())?;
        let verified = opened.manifest == manifest
            && maintenance::table_counts(check.conn())? == manifest.counts;
        if !verified {
            return Err(AppError::Validation(
                "el respaldo se creó pero no pasó la verificación".into(),
            ));
        }

        let size_bytes = std::fs::metadata(&out)?.len();
        let file_name = out
            .file_name()
            .map(|f| f.to_string_lossy().to_string())
            .unwrap_or_default();
        let tx = self.db.conn_mut().transaction()?;
        audit::append(
            &tx,
            &audit::AuditEntry {
                user_name: user,
                action: "respaldo.crear",
                entity: "respaldo",
                entity_id: Some(&file_name),
                after_json: Some(
                    serde_json::json!({ "bytes": size_bytes, "verificado": true }).to_string(),
                ),
                ..Default::default()
            },
        )?;
        tx.commit()?;
        Ok(BackupDone {
            path: out.to_string_lossy().to_string(),
            file_name,
            size_bytes,
            manifest,
            verified,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slug_de_nombres() {
        assert_eq!(slug("Ferretería Los Andes"), "ferreteria-los-andes");
        assert_eq!(slug("  Ñuñoa & Cía. "), "nunoa-cia");
        assert_eq!(slug("***"), "empresa");
    }

    #[test]
    fn nombre_de_respaldo_no_sobrescribe() {
        let dir = tempfile::tempdir().unwrap();
        let now = time::macros::datetime!(2026-10-05 14:30:15 UTC);
        let a = backup_file_name(dir.path(), "Mi Negocio", now);
        assert_eq!(a.file_name().unwrap(), "mi-negocio_2026-10-05.erpbackup");
        std::fs::write(&a, b"x").unwrap();
        let b = backup_file_name(dir.path(), "Mi Negocio", now);
        assert_eq!(
            b.file_name().unwrap(),
            "mi-negocio_2026-10-05_1430.erpbackup"
        );
    }
}
