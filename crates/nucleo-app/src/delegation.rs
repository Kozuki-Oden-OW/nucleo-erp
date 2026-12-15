//! Identidad del agente y delegación (capa agéntica, Fase 1, tarea 1.2).
//!
//! El agente (Claude por la extensión o el asistente de NÚCLEO) no es un usuario con contraseña:
//! actúa **en nombre de** la persona que tiene la sesión abierta, y solo dentro de lo que el
//! negocio le delegó. Lo que puede hacer en cada momento es la intersección de cuatro cosas:
//!
//! ```text
//! permiso efectivo = permisos del usuario ∩ delegación ∩ nivel de acceso ∩ herramienta
//! ```
//!
//! - **Usuario:** los roles de quien tiene la sesión. El agente nunca puede más que esa persona.
//! - **Delegación (este módulo):** qué permisos se le prestan, hasta qué monto por operación y
//!   hasta qué día. La fija una persona con permiso de gestionar usuarios; el agente no la toca.
//! - **Nivel y herramienta:** la compuerta de [`crate::agentic`].
//!
//! La delegación se comprueba en [`CompanySession::require`], el mismo punto por donde pasan todos
//! los casos de uso: no hay una lista aparte que se pueda quedar atrás.

use crate::company::CompanySession;
use crate::insight_ops::money;
use crate::{AppError, AppResult, auth};
use nucleo_db::{now_utc, users};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

/// Permisos que no se delegan nunca: cambian quién puede hacer qué, o reemplazan todos los datos.
pub const NEVER_DELEGATED: [&str; 2] = ["usuarios.gestionar", "respaldos.restaurar"];
/// Tope máximo que se puede anotar (el mismo orden de magnitud que el mayor precio admitido).
const MAX_CAP_MINOR: i64 = 10_000_000_000_000;

/// Operaciones con monto que admiten un tope cuando las pide el agente.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cap {
    /// Confirmar una venta o timbrar un documento tributario.
    Sale,
    /// Registrar un cobro.
    Collect,
    /// Registrar un gasto o el pago de un gasto, una compra o un costo de importación.
    Spend,
}

impl Cap {
    fn what(self) -> &'static str {
        match self {
            Self::Sale => "ventas y documentos tributarios",
            Self::Collect => "cobros",
            Self::Spend => "gastos y pagos",
        }
    }
}

/// Lo que el negocio le presta al agente.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Delegation {
    /// Permisos delegados. `None` = todos los del usuario (menos los que nunca se delegan).
    pub permissions: Option<Vec<String>>,
    /// Tope por venta o documento tributario, en pesos. `None` = sin tope.
    pub max_sale_minor: Option<i64>,
    /// Tope por cobro registrado. `None` = sin tope.
    pub max_collect_minor: Option<i64>,
    /// Tope por gasto o pago registrado. `None` = sin tope.
    pub max_spend_minor: Option<i64>,
    /// Último día en que vale (AAAA-MM-DD). `None` = sin vencimiento.
    pub expires_on: Option<String>,
}

impl Delegation {
    fn allows(&self, perm: &str) -> bool {
        if NEVER_DELEGATED.contains(&perm) {
            return false;
        }
        match &self.permissions {
            None => true,
            Some(list) => list.iter().any(|p| p == perm),
        }
    }

    fn cap(&self, cap: Cap) -> Option<i64> {
        match cap {
            Cap::Sale => self.max_sale_minor,
            Cap::Collect => self.max_collect_minor,
            Cap::Spend => self.max_spend_minor,
        }
    }
}

/// Un permiso del negocio, visto desde la delegación.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DelegationPermission {
    pub code: String,
    pub description: String,
    /// `false`: no se delega nunca (lo hace solo la persona).
    pub delegable: bool,
    /// El agente lo tiene prestado hoy.
    pub delegated: bool,
}

/// La delegación como la ve la persona en Configuración → Claude.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DelegationView {
    /// `true`: se delega todo lo que puede el usuario (no hay una lista elegida).
    pub all_permissions: bool,
    pub permissions: Vec<DelegationPermission>,
    pub max_sale_minor: Option<i64>,
    pub max_collect_minor: Option<i64>,
    pub max_spend_minor: Option<i64>,
    pub expires_on: Option<String>,
    /// La delegación venció: el agente no puede hacer nada hasta que una persona la renueve.
    pub expired: bool,
    pub updated_by: Option<String>,
    pub updated_at: Option<String>,
}

fn cap_error(cap: Cap, limit: i64, amount: i64) -> AppError {
    AppError::Validation(format!(
        "supera el tope delegado al agente para {} ({} por operación; esta es de {}): la hace la persona, o sube el tope en Configuración → Claude",
        cap.what(),
        money(limit),
        money(amount)
    ))
}

/// ¿El monto pasa el tope? Un tope en cero significa «el agente no hace esto».
pub(crate) fn check_cap(cap: Cap, limit: Option<i64>, amount_minor: i64) -> AppResult<()> {
    match limit {
        Some(l) if amount_minor.abs() > l => Err(cap_error(cap, l, amount_minor.abs())),
        _ => Ok(()),
    }
}

type Stored = (Delegation, Option<String>, Option<String>);

impl CompanySession {
    /// El pedido en curso lo hace el agente. En el computador central rige la llamada abierta en
    /// la sesión. Un pedido de otro computador de la oficina lo dice él mismo: es del agente solo si
    /// lo pidió el Claude de ese computador (D-OFICINA-02); si no, es de una persona, aunque llegue
    /// mientras el agente trabaja en el central.
    pub(crate) fn via_agent(&self) -> bool {
        auth::acting_agent().unwrap_or(self.via_agent)
    }

    /// Lo mismo que [`Self::via_agent`]; se conserva el nombre con que lo usa la delegación.
    pub(crate) fn agent_in_effect(&self) -> bool {
        self.via_agent()
    }

    /// Ejecuta `f` como la persona aunque haya una llamada del agente en curso: lo que llega de
    /// otro dispositivo (el celular, por la sincronización) no lo pidió el agente.
    pub(crate) fn as_person<T>(&mut self, f: impl FnOnce(&mut Self) -> T) -> T {
        let was = std::mem::replace(&mut self.via_agent, false);
        let out = f(self);
        self.via_agent = was;
        out
    }

    fn today_local(&self) -> AppResult<String> {
        Ok(self.db.conn().query_row(
            "SELECT strftime('%Y-%m-%d', 'now', 'localtime')",
            [],
            |r| r.get(0),
        )?)
    }

    fn delegation_stored(&self) -> AppResult<Stored> {
        let row: Option<Stored> = self
            .db
            .conn()
            .query_row(
                "SELECT permissions_json, max_sale_minor, max_collect_minor, max_spend_minor, expires_on, updated_by, updated_at
                 FROM agent_delegation WHERE id = 1",
                [],
                |r| {
                    let perms: Option<String> = r.get(0)?;
                    Ok((
                        Delegation {
                            // Una lista ilegible no abre la puerta: se lee como «nada delegado».
                            permissions: perms.map(|j| {
                                serde_json::from_str::<Vec<String>>(&j).unwrap_or_default()
                            }),
                            max_sale_minor: r.get(1)?,
                            max_collect_minor: r.get(2)?,
                            max_spend_minor: r.get(3)?,
                            expires_on: r.get(4)?,
                        },
                        Some(r.get::<_, String>(5)?),
                        Some(r.get::<_, String>(6)?),
                    ))
                },
            )
            .optional()?;
        Ok(row.unwrap_or_else(|| (Delegation::default(), None, None)))
    }

    fn delegation_expired(&self, d: &Delegation) -> AppResult<bool> {
        Ok(match &d.expires_on {
            Some(day) => self.today_local()?.as_str() > day.as_str(),
            None => false,
        })
    }

    /// La delegación vigente, con cada permiso del negocio y si el agente lo tiene prestado.
    pub fn agent_delegation(&self) -> AppResult<DelegationView> {
        self.actor()?;
        let (d, updated_by, updated_at) = self.delegation_stored()?;
        let permissions = users::permissions(self.db.conn())?
            .into_iter()
            .map(|p| DelegationPermission {
                delegable: !NEVER_DELEGATED.contains(&p.code.as_str()),
                delegated: d.allows(&p.code),
                code: p.code,
                description: p.description,
            })
            .collect();
        Ok(DelegationView {
            all_permissions: d.permissions.is_none(),
            permissions,
            max_sale_minor: d.max_sale_minor,
            max_collect_minor: d.max_collect_minor,
            max_spend_minor: d.max_spend_minor,
            expired: self.delegation_expired(&d)?,
            expires_on: d.expires_on,
            updated_by,
            updated_at,
        })
    }

    /// Cambia lo que se le presta al agente. Lo hace una persona con permiso de gestionar
    /// usuarios; el agente no puede ampliar (ni tocar) su propia delegación.
    pub fn set_agent_delegation(&mut self, input: &Delegation) -> AppResult<DelegationView> {
        self.person_only("cambiar lo que el agente puede hacer")?;
        let user = self.require("usuarios.gestionar")?.username.clone();
        let known: BTreeSet<String> = users::permissions(self.db.conn())?
            .into_iter()
            .map(|p| p.code)
            .collect();
        let permissions = match &input.permissions {
            None => None,
            Some(list) => {
                let mut clean = BTreeSet::new();
                for p in list {
                    let p = p.trim();
                    if NEVER_DELEGATED.contains(&p) {
                        return Err(AppError::Validation(format!(
                            "«{}» no se delega al agente: lo hace solo la persona",
                            auth::permission_label(p)
                        )));
                    }
                    if !known.contains(p) {
                        return Err(AppError::Validation(format!("permiso desconocido: {p}")));
                    }
                    clean.insert(p.to_string());
                }
                Some(clean.into_iter().collect::<Vec<_>>())
            }
        };
        for (cap, label) in [
            (input.max_sale_minor, "el tope de ventas"),
            (input.max_collect_minor, "el tope de cobros"),
            (input.max_spend_minor, "el tope de gastos y pagos"),
        ] {
            if cap.is_some_and(|v| !(0..=MAX_CAP_MINOR).contains(&v)) {
                return Err(AppError::Validation(format!(
                    "{label} no es un monto válido"
                )));
            }
        }
        let expires_on = match input
            .expires_on
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            None => None,
            Some(day) => Some(crate::sales_ops::parse_date(
                "la fecha de vencimiento",
                day,
            )?),
        };
        let next = Delegation {
            permissions,
            max_sale_minor: input.max_sale_minor,
            max_collect_minor: input.max_collect_minor,
            max_spend_minor: input.max_spend_minor,
            expires_on,
        };
        let (before, _, _) = self.delegation_stored()?;
        if next != before {
            let perms_json = next
                .permissions
                .as_ref()
                .map(|l| serde_json::to_string(l).unwrap_or_else(|_| "[]".into()));
            let tx = self.db.conn_mut().transaction()?;
            tx.execute(
                "INSERT INTO agent_delegation (id, permissions_json, max_sale_minor, max_collect_minor, max_spend_minor, expires_on, updated_by, updated_at)
                 VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT (id) DO UPDATE SET permissions_json = excluded.permissions_json,
                    max_sale_minor = excluded.max_sale_minor, max_collect_minor = excluded.max_collect_minor,
                    max_spend_minor = excluded.max_spend_minor, expires_on = excluded.expires_on,
                    updated_by = excluded.updated_by, updated_at = excluded.updated_at",
                params![
                    perms_json,
                    next.max_sale_minor,
                    next.max_collect_minor,
                    next.max_spend_minor,
                    next.expires_on,
                    user,
                    now_utc()
                ],
            )?;
            nucleo_db::audit::append(
                &tx,
                &nucleo_db::audit::AuditEntry {
                    user_name: &user,
                    action: "agente.delegacion",
                    entity: "agente",
                    entity_id: Some("delegacion"),
                    before_json: Some(serde_json::to_string(&before).unwrap_or_default()),
                    after_json: Some(serde_json::to_string(&next).unwrap_or_default()),
                    ..Default::default()
                },
            )?;
            tx.commit()?;
        }
        self.agent_delegation()
    }

    /// Si el pedido es del agente, exige que el permiso esté delegado. Para la persona no cambia
    /// nada.
    pub(crate) fn agent_delegated(&self, perm: &str) -> AppResult<()> {
        if !self.agent_in_effect() {
            return Ok(());
        }
        let (d, _, _) = self.delegation_stored()?;
        if d.allows(perm) {
            return Ok(());
        }
        let label = auth::permission_label(perm);
        Err(AppError::Validation(if NEVER_DELEGATED.contains(&perm) {
            format!("{label} no se delega al agente: lo hace la persona en NÚCLEO")
        } else {
            format!(
                "el agente no tiene delegado {label}: lo hace la persona, o se le delega en Configuración → Claude"
            )
        }))
    }

    /// Tope vigente para el agente en esa clase de operación. `None` si pide la persona o no hay
    /// tope.
    pub(crate) fn agent_cap(&self, cap: Cap) -> AppResult<Option<i64>> {
        if !self.agent_in_effect() {
            return Ok(None);
        }
        Ok(self.delegation_stored()?.0.cap(cap))
    }

    /// Rechaza la operación si la pide el agente y supera el tope delegado.
    pub(crate) fn agent_limit(&self, cap: Cap, amount_minor: i64) -> AppResult<()> {
        check_cap(cap, self.agent_cap(cap)?, amount_minor)
    }

    /// Día en que venció la delegación, si ya venció.
    pub(crate) fn agent_delegation_lapsed(&self) -> AppResult<Option<String>> {
        let (d, _, _) = self.delegation_stored()?;
        Ok(if self.delegation_expired(&d)? {
            d.expires_on
        } else {
            None
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lo_que_nunca_se_delega_no_entra_ni_con_la_lista_completa() {
        let todo = Delegation::default();
        assert!(todo.allows("ventas.crear"));
        assert!(!todo.allows("usuarios.gestionar"));
        assert!(!todo.allows("respaldos.restaurar"));
        let lista = Delegation {
            permissions: Some(vec!["ventas.ver".into(), "usuarios.gestionar".into()]),
            ..Default::default()
        };
        assert!(lista.allows("ventas.ver"));
        assert!(!lista.allows("ventas.crear"));
        assert!(!lista.allows("usuarios.gestionar"));
        // Lista vacía: nada delegado.
        let nada = Delegation {
            permissions: Some(vec![]),
            ..Default::default()
        };
        assert!(!nada.allows("ventas.ver"));
    }

    #[test]
    fn el_tope_cuenta_el_monto_exacto() {
        assert!(check_cap(Cap::Sale, None, i64::MAX).is_ok());
        assert!(check_cap(Cap::Sale, Some(1_000_000), 1_000_000).is_ok());
        let e = check_cap(Cap::Sale, Some(1_000_000), 1_000_001)
            .unwrap_err()
            .to_string();
        assert!(e.contains("$1.000.000") && e.contains("$1.000.001"), "{e}");
        // Tope en cero: el agente no hace esa operación.
        assert!(check_cap(Cap::Collect, Some(0), 1).is_err());
        // Un monto negativo (devolución) cuenta por su valor.
        assert!(check_cap(Cap::Spend, Some(100), -101).is_err());
    }
}
