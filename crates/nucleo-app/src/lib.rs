//! # nucleo-app
//!
//! Casos de uso de NÚCLEO ERP. Cada operación que modifica datos corre en **una sola
//! transacción** que incluye el cambio y su registro de auditoría (Blueprint §2.3).

pub mod access_ops;
pub mod accounting_ops;
pub mod agent_memory;
pub mod agent_policy;
pub mod agentic;
#[cfg(test)]
mod agentic_db_tests;
pub mod agents;
pub mod assistant_ops;
pub mod assistant_sim;
pub mod auth;
pub mod auto_ops;
pub mod auto_reply_ops;
pub mod bank_ops;
pub mod bank_rules;
pub mod browser_ops;
pub mod budget;
pub mod catalog_ops;
pub mod channel_ops;
pub mod collect_ops;
pub mod comex_ops;
pub mod company;
pub mod core_ops;
pub mod cost_ops;
pub mod credit_note_ops;
pub mod credit_ops;
pub mod customer_balance;
pub mod delegation;
pub mod desk_ops;
pub mod digest_ops;
pub mod director;
pub mod dispatch_ops;
pub mod doc_ops;
pub mod error;
pub mod f22_ops;
pub mod f29_ops;
pub mod finance_ops;
pub mod flows;
pub mod gastos_ops;
pub mod growth_ops;
pub mod guide_ops;
pub mod history_ops;
pub mod ia_box;
pub mod ia_ops;
pub mod ia_sim;
pub mod inbox_ops;
pub mod insight_ops;
pub mod inventory_ops;
pub mod keys;
pub mod kimi;
pub mod library_ops;
pub mod mail_ops;
pub mod mail_schedule;
pub mod mail_signature;
pub mod missions;
pub mod ml_ops;
pub mod notes_ops;
pub mod orders_watch;
pub mod payroll_ops;
pub mod promo_ops;
pub mod purchase_ops;
pub mod quote_doc_ops;
pub mod recall_ops;
pub mod recurring_ops;
pub mod registry;
pub mod report_ops;
pub mod sale_correct;
pub mod sale_terms;
pub mod sales_ops;
pub mod serial_ops;
pub mod shift_ops;
pub mod ship_ops;
pub mod signing_ops;
pub mod sii_archivo;
pub mod sii_exchange;
pub mod sii_intercambio;
pub mod sii_ops;
pub mod sii_print;
pub mod sii_start_ops;
pub mod sii_venta;
pub mod style_ops;
pub mod sync_net;
pub mod sync_ops;
pub mod team_ops;
pub mod woo_ops;
pub mod wsp_ops;

pub use company::{CompanySession, NewCustomer};
pub use error::{AppError, AppResult};
pub use keys::{KeyStore, MemoryKeyStore};
/// Reexportado para la capa de escritorio (tipos de filas e informes).
pub use nucleo_db;
pub use registry::{AppService, BusinessProfile, CompanyInfo, CreatedCompany};

/// Versión de la aplicación (se guarda en cada respaldo).
pub use nucleo_db::now_utc;

pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
