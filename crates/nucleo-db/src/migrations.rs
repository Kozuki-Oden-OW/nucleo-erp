//! Migraciones versionadas con `PRAGMA user_version`, cada una en su propia transacción.

use crate::{DbError, DbResult};
use rusqlite::Connection;

pub struct Migration {
    pub version: i64,
    pub name: &'static str,
    pub sql: &'static str,
}

pub const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "nucleo_base",
        sql: include_str!("../migrations/0001_nucleo_base.sql"),
    },
    Migration {
        version: 2,
        name: "seguridad_configuracion",
        sql: include_str!("../migrations/0002_seguridad_configuracion.sql"),
    },
    Migration {
        version: 3,
        name: "maestros",
        sql: include_str!("../migrations/0003_maestros.sql"),
    },
    Migration {
        version: 4,
        name: "productos_inventario",
        sql: include_str!("../migrations/0004_productos_inventario.sql"),
    },
    Migration {
        version: 5,
        name: "ventas",
        sql: include_str!("../migrations/0005_ventas.sql"),
    },
    Migration {
        version: 6,
        name: "compras",
        sql: include_str!("../migrations/0006_compras.sql"),
    },
    Migration {
        version: 7,
        name: "dinero",
        sql: include_str!("../migrations/0007_dinero.sql"),
    },
    Migration {
        version: 8,
        name: "contabilidad_impuestos",
        sql: include_str!("../migrations/0008_contabilidad_impuestos.sql"),
    },
    Migration {
        version: 9,
        name: "comex",
        sql: include_str!("../migrations/0009_comex.sql"),
    },
    Migration {
        version: 10,
        name: "analitica",
        sql: include_str!("../migrations/0010_analitica.sql"),
    },
    Migration {
        version: 11,
        name: "core",
        sql: include_str!("../migrations/0011_core.sql"),
    },
    Migration {
        version: 12,
        name: "ventas",
        sql: include_str!("../migrations/0012_ventas.sql"),
    },
    Migration {
        version: 13,
        name: "compras",
        sql: include_str!("../migrations/0013_compras.sql"),
    },
    Migration {
        version: 14,
        name: "inventario",
        sql: include_str!("../migrations/0014_inventario.sql"),
    },
    Migration {
        version: 15,
        name: "finanzas",
        sql: include_str!("../migrations/0015_finanzas.sql"),
    },
    Migration {
        version: 16,
        name: "comex",
        sql: include_str!("../migrations/0016_comex.sql"),
    },
    Migration {
        version: 17,
        name: "comex_seguro_teorico",
        sql: include_str!("../migrations/0017_comex_seguro_teorico.sql"),
    },
    Migration {
        version: 18,
        name: "impuestos_f29",
        sql: include_str!("../migrations/0018_impuestos_f29.sql"),
    },
    Migration {
        version: 19,
        name: "comex_flete_documento",
        sql: include_str!("../migrations/0019_comex_flete_documento.sql"),
    },
    Migration {
        version: 20,
        name: "remuneraciones",
        sql: include_str!("../migrations/0020_remuneraciones.sql"),
    },
    Migration {
        version: 21,
        name: "renta_f22",
        sql: include_str!("../migrations/0021_renta_f22.sql"),
    },
    Migration {
        version: 22,
        name: "categorias_costo",
        sql: include_str!("../migrations/0022_categorias_costo.sql"),
    },
    Migration {
        version: 23,
        name: "ficha_cliente_condiciones_venta",
        sql: include_str!("../migrations/0023_ficha_cliente_condiciones_venta.sql"),
    },
    Migration {
        version: 24,
        name: "credito_clientes",
        sql: include_str!("../migrations/0024_credito_clientes.sql"),
    },
    Migration {
        version: 25,
        name: "stock_reservas_despachos",
        sql: include_str!("../migrations/0025_stock_reservas_despachos.sql"),
    },
    Migration {
        version: 26,
        name: "promociones_envios",
        sql: include_str!("../migrations/0026_promociones_envios.sql"),
    },
    Migration {
        version: 27,
        name: "gastos",
        sql: include_str!("../migrations/0027_gastos.sql"),
    },
    Migration {
        version: 28,
        name: "producto_varias_categorias",
        sql: include_str!("../migrations/0028_producto_varias_categorias.sql"),
    },
    Migration {
        version: 29,
        name: "tipos_referencia",
        sql: include_str!("../migrations/0029_tipos_referencia.sql"),
    },
    Migration {
        version: 30,
        name: "ingresos_stock",
        sql: include_str!("../migrations/0030_ingresos_stock.sql"),
    },
    Migration {
        version: 31,
        name: "plan_de_cuentas",
        sql: include_str!("../migrations/0031_plan_de_cuentas.sql"),
    },
    Migration {
        version: 32,
        name: "conciliacion_bancaria",
        sql: include_str!("../migrations/0032_conciliacion_bancaria.sql"),
    },
    Migration {
        version: 33,
        name: "sincronizacion",
        sql: include_str!("../migrations/0033_sincronizacion.sql"),
    },
    Migration {
        version: 34,
        name: "ventas_historicas",
        sql: include_str!("../migrations/0034_ventas_historicas.sql"),
    },
    Migration {
        version: 35,
        name: "historial_por_cobrar",
        sql: include_str!("../migrations/0035_historial_por_cobrar.sql"),
    },
    Migration {
        version: 36,
        name: "integraciones",
        sql: include_str!("../migrations/0036_integraciones.sql"),
    },
    Migration {
        version: 37,
        name: "sii_dte",
        sql: include_str!("../migrations/0037_sii_dte.sql"),
    },
    Migration {
        version: 38,
        name: "conexiones_correo",
        sql: include_str!("../migrations/0038_conexiones_correo.sql"),
    },
    Migration {
        version: 39,
        name: "envios_courier",
        sql: include_str!("../migrations/0039_envios_courier.sql"),
    },
    Migration {
        version: 40,
        name: "sii_libros",
        sql: include_str!("../migrations/0040_sii_libros.sql"),
    },
    Migration {
        version: 41,
        name: "sii_folios_reutilizados",
        sql: include_str!("../migrations/0041_sii_folios_reutilizados.sql"),
    },
    Migration {
        version: 42,
        name: "woocommerce",
        sql: include_str!("../migrations/0042_woocommerce.sql"),
    },
    Migration {
        version: 43,
        name: "accesos",
        sql: include_str!("../migrations/0043_accesos.sql"),
    },
    Migration {
        version: 44,
        name: "sync_transporte",
        sql: include_str!("../migrations/0044_sync_transporte.sql"),
    },
    Migration {
        version: 45,
        name: "cotizacion_documento",
        sql: include_str!("../migrations/0045_cotizacion_documento.sql"),
    },
    Migration {
        version: 46,
        name: "correo_informes",
        sql: include_str!("../migrations/0046_correo_informes.sql"),
    },
    Migration {
        version: 47,
        name: "cobros_recurrentes",
        sql: include_str!("../migrations/0047_cobros_recurrentes.sql"),
    },
    Migration {
        version: 48,
        name: "reglas_conciliacion",
        sql: include_str!("../migrations/0048_reglas_conciliacion.sql"),
    },
    Migration {
        version: 49,
        name: "series",
        sql: include_str!("../migrations/0049_series.sql"),
    },
    Migration {
        version: 50,
        name: "documento_venta",
        sql: include_str!("../migrations/0050_documento_venta.sql"),
    },
    Migration {
        version: 51,
        name: "woo_equivalencias",
        sql: include_str!("../migrations/0051_woo_equivalencias.sql"),
    },
    Migration {
        version: 52,
        name: "clave_firma",
        sql: include_str!("../migrations/0052_clave_firma.sql"),
    },
    Migration {
        version: 53,
        name: "asistente",
        sql: include_str!("../migrations/0053_asistente.sql"),
    },
    Migration {
        version: 54,
        name: "accesos_direcciones",
        sql: include_str!("../migrations/0054_accesos_direcciones.sql"),
    },
    Migration {
        version: 55,
        name: "libro_guias",
        sql: include_str!("../migrations/0055_libro_guias.sql"),
    },
    Migration {
        version: 56,
        name: "modo_oficina",
        sql: include_str!("../migrations/0056_modo_oficina.sql"),
    },
    Migration {
        version: 57,
        name: "correos_programados",
        sql: include_str!("../migrations/0057_correos_programados.sql"),
    },
    Migration {
        version: 58,
        name: "corregir_venta",
        sql: include_str!("../migrations/0058_corregir_venta.sql"),
    },
    Migration {
        version: 59,
        name: "pdf_sii_archivado",
        sql: include_str!("../migrations/0059_pdf_sii_archivado.sql"),
    },
    Migration {
        version: 60,
        name: "agentic_llamadas",
        sql: include_str!("../migrations/0060_agentic_llamadas.sql"),
    },
    Migration {
        version: 61,
        name: "agentic_aprobaciones",
        sql: include_str!("../migrations/0061_agentic_aprobaciones.sql"),
    },
    Migration {
        version: 62,
        name: "agentic_delegacion",
        sql: include_str!("../migrations/0062_agentic_delegacion.sql"),
    },
    Migration {
        version: 63,
        name: "agentic_contenido_externo",
        sql: include_str!("../migrations/0063_agentic_contenido_externo.sql"),
    },
    Migration {
        version: 64,
        name: "whatsapp_sin_puente",
        sql: include_str!("../migrations/0064_whatsapp_sin_puente.sql"),
    },
    Migration {
        version: 65,
        name: "correo_remitente",
        sql: include_str!("../migrations/0065_correo_remitente.sql"),
    },
    Migration {
        version: 66,
        name: "ia_bandeja",
        sql: include_str!("../migrations/0066_ia_bandeja.sql"),
    },
    Migration {
        version: 67,
        name: "envios_punto",
        sql: include_str!("../migrations/0067_envios_punto.sql"),
    },
    Migration {
        version: 68,
        name: "agentic_bandeja",
        sql: include_str!("../migrations/0068_agentic_bandeja.sql"),
    },
    Migration {
        version: 69,
        name: "agentic_misiones",
        sql: include_str!("../migrations/0069_agentic_misiones.sql"),
    },
    Migration {
        version: 70,
        name: "agentic_presupuesto",
        sql: include_str!("../migrations/0070_agentic_presupuesto.sql"),
    },
    Migration {
        version: 71,
        name: "agentic_eventos_objetivos",
        sql: include_str!("../migrations/0071_agentic_eventos_objetivos.sql"),
    },
    Migration {
        version: 72,
        name: "agentic_memoria",
        sql: include_str!("../migrations/0072_agentic_memoria.sql"),
    },
    Migration {
        version: 73,
        name: "agentic_agentes",
        sql: include_str!("../migrations/0073_agentic_agentes.sql"),
    },
    Migration {
        version: 74,
        name: "costo_de_lo_vendido",
        sql: include_str!("../migrations/0074_costo_de_lo_vendido.sql"),
    },
    Migration {
        version: 75,
        name: "reabrir_cobro",
        sql: include_str!("../migrations/0075_reabrir_cobro.sql"),
    },
    Migration {
        version: 76,
        name: "egresos_y_por_rendir",
        sql: include_str!("../migrations/0076_egresos_y_por_rendir.sql"),
    },
    Migration {
        version: 77,
        name: "canales_de_cobro",
        sql: include_str!("../migrations/0077_canales_de_cobro.sql"),
    },
    Migration {
        version: 78,
        name: "notas_de_credito",
        sql: include_str!("../migrations/0078_notas_de_credito.sql"),
    },
    Migration {
        version: 79,
        name: "envio_vigente_y_saldos",
        sql: include_str!("../migrations/0079_envio_vigente_y_saldos.sql"),
    },
    Migration {
        version: 80,
        name: "otro_bulto_y_redondeo",
        sql: include_str!("../migrations/0080_otro_bulto_y_redondeo.sql"),
    },
    Migration {
        version: 81,
        name: "memoria_del_asistente",
        sql: include_str!("../migrations/0081_memoria_del_asistente.sql"),
    },
    Migration {
        version: 82,
        name: "xml_al_cliente",
        sql: include_str!("../migrations/0082_xml_al_cliente.sql"),
    },
    Migration {
        version: 83,
        name: "equipo",
        sql: include_str!("../migrations/0083_equipo.sql"),
    },
    Migration {
        version: 84,
        name: "respuestas_solas",
        sql: include_str!("../migrations/0084_respuestas_solas.sql"),
    },
];

pub fn latest_version() -> i64 {
    MIGRATIONS.last().map(|m| m.version).unwrap_or(0)
}

pub fn current_version(conn: &Connection) -> DbResult<i64> {
    Ok(conn.query_row("PRAGMA user_version", [], |r| r.get(0))?)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MigrationReport {
    pub from: i64,
    pub to: i64,
}

/// Aplica las migraciones pendientes. Rechaza bases de una versión más nueva.
pub fn migrate(conn: &mut Connection) -> DbResult<MigrationReport> {
    let from = current_version(conn)?;
    let latest = latest_version();
    if from > latest {
        return Err(DbError::NewerSchema {
            db: from,
            app: latest,
        });
    }
    for m in MIGRATIONS.iter().filter(|m| m.version > from) {
        let tx = conn.transaction()?;
        tx.execute_batch(m.sql)?;
        tx.pragma_update(None, "user_version", m.version)?;
        tx.commit()?;
    }
    Ok(MigrationReport { from, to: latest })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::*;

    #[test]
    fn versiones_correlativas() {
        for (i, m) in MIGRATIONS.iter().enumerate() {
            assert_eq!(
                m.version,
                i as i64 + 1,
                "migración {} fuera de orden",
                m.name
            );
        }
    }

    #[test]
    fn aplica_y_es_idempotente() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = fresh_db(&dir);
        assert_eq!(current_version(db.conn()).unwrap(), latest_version());
        let again = migrate(db.conn_mut()).unwrap();
        assert_eq!(again.from, again.to);
    }

    #[test]
    fn rechaza_esquema_mas_nuevo() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = fresh_db(&dir);
        db.conn().pragma_update(None, "user_version", 999).unwrap();
        assert!(matches!(
            migrate(db.conn_mut()),
            Err(DbError::NewerSchema { db: 999, .. })
        ));
    }

    #[test]
    fn migracion_fallida_no_deja_cambios_a_medias() {
        let dir = tempfile::tempdir().unwrap();
        let db = fresh_db(&dir);
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        // Una migración rota dentro de una transacción no deja tablas creadas.
        let tx = conn.transaction().unwrap();
        let r = tx.execute_batch("CREATE TABLE a (x INTEGER); CREATE TABLE a (x INTEGER);");
        assert!(r.is_err());
        drop(tx);
        let n: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE name = 'a'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 0);
        drop(db);
    }
}
