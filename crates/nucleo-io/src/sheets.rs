//! Lectura de planillas (.xlsx, .xlsm, .xls, .ods) como texto: cada hoja con su nombre y sus filas
//! separadas por punto y coma, como las muestra la planilla. Solo lee valores: no ejecuta fórmulas
//! ni macros. De una fórmula entrega el último resultado guardado en el archivo; si el archivo no lo
//! trae (planilla armada por un programa y nunca abierta en Excel), muestra la fórmula.

use calamine::{Data, Reader, open_workbook_auto_from_rs};
use std::io::Cursor;

/// Filas que se leen de cada hoja.
const MAX_ROWS: usize = 5_000;
/// Columnas que se leen de cada fila.
const MAX_COLS: usize = 100;

/// Una planilla vuelta texto.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SheetText {
    pub text: String,
    /// Había más de lo que se entrega.
    pub truncated: bool,
}

fn number(v: f64) -> String {
    if v.fract() == 0.0 && v.abs() < 1e15 {
        return format!("{}", v as i64);
    }
    // Hasta 6 decimales, con coma y sin ceros de relleno: 1,5 y no 1,500000.
    format!("{v:.6}")
        .trim_end_matches('0')
        .trim_end_matches('.')
        .replace('.', ",")
}

fn cell(d: &Data) -> String {
    let t = match d {
        Data::Empty => String::new(),
        Data::String(s) => s.trim().replace(['\r', '\n'], " "),
        Data::Int(i) => i.to_string(),
        Data::Float(f) => number(*f),
        Data::Bool(b) => if *b { "VERDADERO" } else { "FALSO" }.into(),
        Data::DateTime(t) if t.is_datetime() => {
            let (y, m, d, h, mi, _, _) = t.to_ymd_hms_milli();
            if h == 0 && mi == 0 {
                format!("{y:04}-{m:02}-{d:02}")
            } else {
                format!("{y:04}-{m:02}-{d:02} {h:02}:{mi:02}")
            }
        }
        Data::DateTime(t) => number(t.as_f64()),
        Data::DateTimeIso(s) | Data::DurationIso(s) => s.clone(),
        Data::Error(e) => format!("{e}"),
        #[allow(unreachable_patterns)]
        other => other.to_string(),
    };
    // Como en un CSV: solo se encierra entre comillas lo que lo necesita.
    if t.contains([';', '"']) {
        format!("\"{}\"", t.replace('"', "\"\""))
    } else {
        t
    }
}

/// Lee todas las hojas con contenido, hasta `max` caracteres.
pub fn to_text(bytes: &[u8], max: usize) -> Result<SheetText, String> {
    let mut book = open_workbook_auto_from_rs(Cursor::new(bytes))
        .map_err(|e| format!("no se pudo abrir la planilla ({e})"))?;
    let mut out = SheetText {
        text: String::new(),
        truncated: false,
    };
    let names = book.sheet_names();
    for name in &names {
        let Ok(range) = book.worksheet_range(name) else {
            continue;
        };
        let formulas = book.worksheet_formula(name).ok();
        let origin = range.start().unwrap_or((0, 0));
        let mut rows: Vec<String> = Vec::new();
        let mut blank = 0usize;
        for (i, row) in range.rows().enumerate() {
            if i >= MAX_ROWS {
                out.truncated = true;
                break;
            }
            let cells: Vec<String> = row
                .iter()
                .take(MAX_COLS)
                .enumerate()
                .map(|(j, c)| match (c, &formulas) {
                    (Data::Empty, Some(f)) => f
                        .get_value((origin.0 + i as u32, origin.1 + j as u32))
                        .filter(|t| !t.trim().is_empty())
                        .map(|t| cell(&Data::String(format!("={}", t.trim_start_matches('=')))))
                        .unwrap_or_default(),
                    _ => cell(c),
                })
                .collect();
            let used = cells
                .iter()
                .rposition(|c| !c.is_empty())
                .map_or(0, |p| p + 1);
            if used == 0 {
                blank += 1;
                continue;
            }
            // Un tramo vacío entre dos tablas se conserva como una línea en blanco.
            if blank > 0 && !rows.is_empty() {
                rows.push(String::new());
            }
            blank = 0;
            rows.push(cells[..used].join(";"));
        }
        if rows.is_empty() {
            continue;
        }
        if !out.text.is_empty() {
            out.text.push_str("\n\n");
        }
        out.text
            .push_str(&format!("[Hoja «{name}»]\n{}", rows.join("\n")));
        if out.text.len() > max {
            let mut end = max;
            while !out.text.is_char_boundary(end) {
                end -= 1;
            }
            out.text.truncate(end);
            out.truncated = true;
            break;
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numeros_y_celdas() {
        assert_eq!(number(41_933.0), "41933");
        assert_eq!(number(1.5), "1,5");
        assert_eq!(number(-0.25), "-0,25");
        assert_eq!(cell(&Data::String(" a;b \n".into())), "\"a;b\"");
        assert_eq!(cell(&Data::Bool(true)), "VERDADERO");
        assert_eq!(cell(&Data::Empty), "");
    }

    #[test]
    fn lo_que_no_es_planilla_se_dice() {
        assert!(to_text(b"hola", 100).unwrap_err().contains("planilla"));
    }
}
