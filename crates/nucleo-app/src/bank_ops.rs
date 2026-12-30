//! Conciliación bancaria con cartola (Fase 8, pendiente D-F8-09): se sube la cartola del banco ya
//! leída por la interfaz (CSV o Excel → filas normalizadas) y cada movimiento se concilia con lo
//! registrado en NÚCLEO o se registra en el momento: un abono puede ser el cobro de una venta, un
//! cargo puede ser el pago de una compra o de un gasto, o un gasto nuevo con su categoría sugerida
//! por la descripción (COPEC → Combustible, ENTEL → Internet y telefonía…), o un traspaso entre
//! cuentas propias. Lo que no corresponde se ignora con una nota.

use crate::bank_rules::{self, Facts, KnownParty, Outcome, Rule};
use crate::company::CompanySession;
use crate::finance_ops::{ExpenseInput, MoneyTransferInput};
use crate::inventory_ops::{date_ord, date_str};
use crate::sales_ops::{local_today, log, parse_date};
use crate::{AppError, AppResult};
use nucleo_db::finance::{self as fdb, AccountRow};
use nucleo_db::{core as dbcore, now_utc};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

/// Días de diferencia aceptados entre la fecha del banco y la registrada en NÚCLEO.
const DATE_WINDOW: i64 = 7;
const MAX_LINES: usize = 5_000;

/* ───────────────────────────── Tipos ───────────────────────────── */

#[derive(Debug, Clone, Default, Deserialize)]
pub struct StatementLineInput {
    pub date: String,
    pub description: String,
    pub reference: Option<String>,
    /// Positivo: abono (entra dinero). Negativo: cargo (sale dinero).
    pub amount_minor: i64,
    pub balance_minor: Option<i64>,
    /// Quién transfirió o a quién se le pagó, si el banco lo entrega.
    #[serde(default)]
    pub counterparty_rut: Option<String>,
    #[serde(default)]
    pub counterparty_name: Option<String>,
    /// Comentario o mensaje de la transferencia.
    #[serde(default)]
    pub comment: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ImportStatementInput {
    pub account_uid: String,
    pub file_name: Option<String>,
    pub lines: Vec<StatementLineInput>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImportStatementResult {
    pub statement_uid: String,
    pub added: i64,
    pub duplicates: i64,
    pub auto_matched: i64,
    /// Cada conciliación hecha en esta importación.
    pub matches: Vec<AutoMatch>,
}

/// Un movimiento del banco que NÚCLEO concilió solo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AutoMatch {
    pub line_uid: String,
    pub date: String,
    pub description: String,
    pub amount_minor: i64,
    /// "vincular" (un cobro o un pago) o "vincular_traspaso".
    pub action: String,
    pub target_uid: String,
    /// El cobro, pago o traspaso con que calzó.
    pub label: String,
    /// El movimiento llegó en esta importación. Si no, ya estaba pendiente de antes.
    pub new: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Suggestion {
    /// "vincular", "vincular_traspaso", "cobrar", "pagar_compra", "pagar_gasto", "gasto" o "traspaso".
    pub action: String,
    pub target_uid: Option<String>,
    pub label: String,
    pub detail: String,
    /// 0 a 100: qué tan probable es.
    pub score: i64,
    pub category_id: Option<i64>,
    pub category: Option<String>,
    /// Regla de conciliación que la propone o la refuerza.
    pub rule: Option<String>,
    /// Para «gasto» por regla: si el monto incluye IVA.
    pub tax_included: Option<bool>,
    /// Para «ignorar» por regla: la nota que queda en el movimiento.
    pub note: Option<String>,
    /// Para el abono de Transbank: la comisión que descontó, según los cobros por Webpay que cubre.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fee_minor: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MatchedRef {
    /// "pago" (cobro o pago) o "traspaso".
    pub kind: String,
    pub label: String,
    pub link: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StatementLineView {
    pub uid: String,
    pub date: String,
    pub description: String,
    pub reference: Option<String>,
    pub amount_minor: i64,
    pub balance_minor: Option<i64>,
    /// "pendiente", "conciliado" o "ignorado".
    pub status: String,
    pub matched: Option<MatchedRef>,
    pub note: Option<String>,
    pub counterparty_rut: Option<String>,
    pub counterparty_name: Option<String>,
    pub comment: Option<String>,
    /// Quién es según las fichas: el cliente o proveedor de ese RUT o nombre.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub party: Option<KnownParty>,
    /// Lo que conviene saber de un pendiente que ninguna sugerencia dice (borradores de ese cliente,
    /// un monto que difiere en unos pesos, la cuenta de un canal que falta crear).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub hints: Vec<String>,
    pub suggestions: Vec<Suggestion>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StatementSummary {
    pub uid: String,
    pub file_name: Option<String>,
    pub period_from: Option<String>,
    pub period_to: Option<String>,
    pub lines: i64,
    pub imported_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct UnmatchedMove {
    pub date: String,
    pub document: String,
    pub detail: String,
    pub amount_minor: i64,
    pub link: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ReconciliationView {
    pub account: AccountRow,
    pub statements: Vec<StatementSummary>,
    pub lines: Vec<StatementLineView>,
    /// Último saldo informado por la cartola y su fecha.
    pub statement_balance_minor: Option<i64>,
    pub statement_date: Option<String>,
    /// Saldo de la cuenta en NÚCLEO a esa misma fecha.
    pub nucleo_balance_minor: Option<i64>,
    pub pending: i64,
    pub reconciled: i64,
    pub ignored: i64,
    /// Cobros, pagos y traspasos de la cuenta, dentro del período de las cartolas, que no aparecen en ellas.
    pub unmatched: Vec<UnmatchedMove>,
}

/// Por qué el saldo de NÚCLEO no es el del banco, sumando cada causa. Siempre se cumple
/// `banco − NÚCLEO = saldo inicial + sin registrar + ignorados − sin aparecer + fechas cruzadas`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BankSquare {
    pub account: String,
    /// Fecha del último saldo que informó el banco.
    pub date: String,
    pub first_date: String,
    pub bank_minor: i64,
    pub books_minor: i64,
    pub diff_minor: i64,
    /// Lo que el banco tenía de más (o de menos) que NÚCLEO antes del primer movimiento cargado:
    /// saldo inicial mal puesto o movimientos que faltan en la cartola.
    pub opening_minor: i64,
    /// Está en el banco y no en NÚCLEO: abonos y cargos por conciliar.
    pub in_pending: SquareSum,
    pub out_pending: SquareSum,
    pub ignored: SquareSum,
    /// Está en NÚCLEO y no en el banco: cobros y pagos que no aparecen en la cartola.
    pub in_missing: SquareSum,
    pub out_missing: SquareSum,
    /// Conciliados con fecha o monto distinto a cada lado del corte.
    pub crossed_minor: i64,
}
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct SquareSum {
    pub count: i64,
    pub amount_minor: i64,
}

/// Una parte de un abono que paga varias ventas: qué venta y cuánto de ese abono.
#[derive(Debug, Clone, Deserialize)]
pub struct ReconcilePart {
    pub sale_uid: String,
    pub amount_minor: i64,
}

/// Cuántas ventas puede pagar un mismo abono.
pub const MAX_SPLIT_PARTS: usize = 20;

#[derive(Debug, Clone, Default, Deserialize)]
pub struct ReconcileAction {
    /// "vincular", "vincular_traspaso", "cobrar", "cobrar_varias", "pagar_compra", "pagar_gasto",
    /// "gasto", "traspaso", "ignorar" o "deshacer".
    pub kind: String,
    /// Solo para "cobrar_varias": las ventas que paga el abono, con el monto de cada una.
    #[serde(default)]
    pub parts: Vec<ReconcilePart>,
    pub target_uid: Option<String>,
    pub category_id: Option<i64>,
    pub description: Option<String>,
    pub tax_included: Option<bool>,
    pub supplier_uid: Option<String>,
    pub note: Option<String>,
    /// Para «traspaso»: la persona confirma que lo es aunque la contraparte sea cliente o proveedor.
    #[serde(default)]
    pub explicit: bool,
    /// Para el «traspaso» de un canal de cobro (Transbank): la comisión que descontó del abono. Queda
    /// como gasto pagado desde la cuenta del canal, y así esa cuenta cuadra.
    #[serde(default)]
    pub fee_minor: Option<i64>,
}

/* ───────────────────────────── Utilidades ───────────────────────────── */

/// Texto en minúsculas, sin tildes ni signos, para comparar descripciones.
/// Nombre de una empresa para compararlo: sin tildes, sin la sociedad (SpA, Ltda.…) ni signos.
pub(crate) fn own_name_key(s: &str) -> String {
    let f = fold(s);
    let words: Vec<&str> = f
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| {
            !w.is_empty() && !matches!(*w, "spa" | "ltda" | "limitada" | "sa" | "eirl" | "s")
        })
        .collect();
    words.join(" ")
}

/// El texto nombra a la propia empresa: completa, o recortada al final como la anota el banco
/// («TRANSFER DE DATA LOGGER S»).
fn mentions_own(text: &str, own: &str) -> bool {
    if text.contains(own) {
        return true;
    }
    let words: Vec<&str> = text.split(' ').collect();
    (0..words.len()).any(|i| {
        let tail = words[i..].join(" ");
        tail.len() >= 10 && own.starts_with(&tail)
    })
}

pub(crate) fn fold(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'ä' | 'â' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ñ' => 'n',
            c if c.is_alphanumeric() => c,
            _ => ' ',
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Categoría de gasto probable según palabras de la descripción del banco (nombre de la categoría).
pub fn guess_category(description: &str) -> Option<&'static str> {
    const RULES: &[(&[&str], &str)] = &[
        (
            &[
                "copec",
                "shell",
                "petrobras",
                "enex",
                "aramco",
                "terpel",
                "bencin",
                "combustible",
            ],
            "Combustible",
        ),
        (
            &[
                "autopista",
                "peaje",
                "costanera",
                "vespucio",
                "tag ",
                "estacionam",
                "parking",
                "ruta 5",
                "ruta 68",
            ],
            "Peajes y estacionamientos",
        ),
        (
            &[
                "entel",
                "movistar",
                "claro",
                "wom ",
                "vtr",
                "gtd",
                "mundo pacifico",
                "telefonica",
                "internet",
            ],
            "Internet y telefonía",
        ),
        (
            &["enel", "cge", "chilquinta", "saesa", "frontel", "luz "],
            "Electricidad",
        ),
        (
            &[
                "aguas andinas",
                "essbio",
                "esval",
                "nuevosur",
                "aguas del",
                "agua potable",
                "smapa",
            ],
            "Agua",
        ),
        (&["metrogas", "abastible", "lipigas", "gasco"], "Gas"),
        (&["arriendo"], "Arriendo"),
        (&["remuneracion", "sueldo", "liquidacion"], "Remuneraciones"),
        (&["honorario"], "Honorarios"),
        (&["seguro"], "Seguros"),
        (&["interes"], "Intereses de créditos"),
        // Las contribuciones (de bienes raíces) son gasto; el pago del F29 no (D-BANCO-05).
        (&["contribucion"], "Impuestos y contribuciones"),
        (
            &[
                "tesoreria",
                "tgr ",
                "servicio de impuestos",
                "impuesto",
                "f29",
                "formulario 29",
                "pago sii",
                "sii pago",
            ],
            "Pago de impuestos (F29)",
        ),
        (
            &[
                "cuota credito",
                "pago credito",
                "pago cuota",
                "cuota prestamo",
                "credito comercial",
                "credito consumo",
                "fogape",
            ],
            "Cuota de crédito: capital",
        ),
        (
            &[
                "comision",
                "mantencion cuenta",
                "cargo mantencion",
                "costo mantencion",
                "timbre",
            ],
            "Comisiones bancarias",
        ),
        (
            &[
                "google ads",
                "facebook",
                "meta platforms",
                "fb.me",
                "instagram",
                "mercado ads",
                "publicidad",
            ],
            "Publicidad y marketing",
        ),
        (
            &[
                "google",
                "microsoft",
                "adobe",
                "amazon web",
                "aws",
                "apple com",
                "dropbox",
                "zoom",
                "shopify",
                "wix",
                "hostgator",
                "canva",
                "openai",
                "anthropic",
                "software",
            ],
            "Software",
        ),
        (
            &[
                "mercado pago",
                "mercadopago",
                "transbank",
                "getnet",
                "flow ",
                "khipu",
                "sumup",
            ],
            "Comisiones de venta y plataformas",
        ),
        (
            &[
                "uber", "cabify", "didi", "metro ", "bip ", "turbus", "pullman", "taxi",
            ],
            "Transporte",
        ),
        (
            &["latam", "sky airline", "jetsmart", "pasaje"],
            "Viajes y pasajes",
        ),
        (&["hotel", "airbnb", "booking", "hostal"], "Alojamiento"),
        (
            &[
                "restaurant",
                "rest ",
                "cafe",
                "starbucks",
                "mcdonald",
                "burger",
                "pedidosya",
                "rappi",
                "uber eats",
                "sushi",
                "pizza",
            ],
            "Alimentación y comidas",
        ),
        (&["libreria", "office", "papeleria"], "Útiles de oficina"),
        (
            &[
                "chilexpress",
                "starken",
                "correos de chile",
                "bluexpress",
                "blue express",
            ],
            "Logística",
        ),
        (
            &["sodimac", "easy ", "construmart", "imperial"],
            "Materiales",
        ),
        (
            &["contador", "contabilidad", "asesoria"],
            "Contabilidad y asesorías",
        ),
    ];
    let d = format!(" {} ", fold(description));
    RULES
        .iter()
        // Cada clave debe empezar una palabra («claro» no calza con «declaro»).
        .find(|(keys, _)| keys.iter().any(|k| d.contains(&format!(" {k}"))))
        .map(|(_, c)| *c)
}

/// Huella de un movimiento: fecha, monto, descripción y referencia normalizadas, y su repetición.
fn fingerprint(l: &StatementLineInput, n: usize) -> String {
    format!(
        "{}|{}|{}|{}|{n}",
        l.date,
        l.amount_minor,
        fold(&l.description),
        fold(l.reference.as_deref().unwrap_or(""))
    )
}

/// Dos glosas del mismo movimiento leído dos veces: una recortada y la otra completa (la lista del
/// banco corta el nombre; el detalle lo trae entero). Iguales no cuentan: dos movimientos del mismo
/// día, monto y glosa pueden ser de verdad dos.
pub(crate) fn same_gloss(a: &str, b: &str) -> bool {
    let (a, b) = (fold(a), fold(b));
    if a == b {
        return false;
    }
    let (short, long) = if a.len() <= b.len() { (a, b) } else { (b, a) };
    short.len() >= 12 && long.starts_with(&short)
}

/// Movimiento ya guardado en la cuenta que es el mismo que `l` leído otra vez: mismo día y monto, y
/// la misma glosa recortada o completa, o el mismo saldo o la misma referencia del banco.
fn already_saved(
    conn: &Connection,
    account_id: i64,
    statement_id: i64,
    l: &StatementLineInput,
) -> AppResult<Option<i64>> {
    let mut st = conn.prepare(
        "SELECT id, description, balance_minor, reference FROM bank_statement_lines
          WHERE money_account_id = ?1 AND line_date = ?2 AND amount_minor = ?3 AND statement_id <> ?4",
    )?;
    let rows: Vec<(i64, String, Option<i64>, Option<String>)> = st
        .query_map(
            rusqlite::params![account_id, l.date, l.amount_minor, statement_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )?
        .collect::<Result<_, _>>()?;
    for (id, desc, balance, reference) in rows {
        let same_balance = balance.is_some() && balance == l.balance_minor;
        let same_ref = reference.is_some() && reference == l.reference;
        if same_gloss(&desc, &l.description) || same_balance || same_ref {
            return Ok(Some(id));
        }
    }
    Ok(None)
}

fn short(v: &Option<String>, max: usize) -> Option<String> {
    v.as_deref()
        .map(str::trim)
        .filter(|x| !x.is_empty())
        .map(|x| x.chars().take(max).collect())
}

/// Palabras que llevan muchos nombres y no dicen quién es: por ellas, un pago de «Servicios de
/// Ingeniería X» se proponía como abono de cualquier Servicio de Salud.
const GENERIC: &[&str] = &[
    "agencia",
    "asesorias",
    "centro",
    "chile",
    "chilena",
    "clinica",
    "comercial",
    "comercializadora",
    "compania",
    "corporacion",
    "desarrollo",
    "distribuidora",
    "educacion",
    "emprendimiento",
    "empresa",
    "empresas",
    "enviada",
    "estado",
    "exportadora",
    "fundacion",
    "grupo",
    "hospital",
    "ilustre",
    "importadora",
    "industrial",
    "ingenieria",
    "instituto",
    "insumos",
    "inversiones",
    "laboratorio",
    "laboratorios",
    "limitada",
    "ltda",
    "medicos",
    "municipal",
    "municipalidad",
    "nacional",
    "pago",
    "para",
    "productos",
    "publico",
    "recibida",
    "recibido",
    "region",
    "regional",
    "salud",
    "servicio",
    "servicios",
    "social",
    "sociedad",
    "soluciones",
    "tecnologia",
    "transferencia",
    "transportes",
    "universidad",
];

/// ¿La palabra del nombre está en la glosa? Entera, o recortada al final (el banco corta el nombre:
/// «Servicio Agricol»).
fn has_word(description: &str, w: &str) -> bool {
    let mut words = description.split(' ').peekable();
    while let Some(d) = words.next() {
        if d == w || (words.peek().is_none() && d.len() >= 4 && w.starts_with(d)) {
            return true;
        }
    }
    false
}

/// ¿La glosa del banco nombra a este cliente o proveedor? Vale una palabra propia de su nombre
/// (4+ letras, no una genérica). Si su nombre es solo de palabras genéricas, tienen que estar todas.
fn name_hit(description: &str, name: &str) -> bool {
    let (d, n) = (fold(description), fold(name));
    let words: Vec<&str> = n
        .split(' ')
        .filter(|w| w.len() >= 4 && !["ltda", "limitada", "sociedad"].contains(w))
        .collect();
    let own: Vec<&str> = words
        .iter()
        .copied()
        .filter(|w| !GENERIC.contains(w))
        .collect();
    if own.is_empty() {
        return words.len() >= 2 && words.iter().all(|w| has_word(&d, w));
    }
    own.iter().any(|w| has_word(&d, w))
}

/// La glosa y el nombre comparten el tipo de entidad («Ilustre Municipa…», «Servicio…»): no dice
/// quién es, pero con el monto exacto la hace más probable.
fn same_kind(description: &str, name: &str) -> bool {
    const KIND: &[&str] = &[
        "agencia",
        "clinica",
        "corporacion",
        "hospital",
        "instituto",
        "municipalidad",
        "servicio",
        "universidad",
    ];
    let (d, n) = (fold(description), fold(name));
    KIND.iter()
        .any(|k| n.split(' ').any(|w| w.starts_with(k)) && has_word(&d, k))
}

/* ───────────────────────────── Casos de uso ───────────────────────────── */

impl CompanySession {
    fn bank_account(&self, uid: &str) -> AppResult<AccountRow> {
        fdb::account_by_uid(self.db.conn(), uid)?
            .ok_or_else(|| AppError::NotFound("la cuenta".into()))
    }

    /// Deja fuera los movimientos del banco que quedaron guardados dos veces (el mismo leído con la
    /// glosa recortada y con la completa, o con el mismo saldo o referencia): el repetido pendiente
    /// queda «ignorado» con la razón, y se conserva el conciliado o, si ninguno lo está, el de glosa
    /// completa. Nunca toca uno conciliado. Corre sola al abrir la empresa. Devuelve cuántos.
    pub fn dedupe_bank_lines(&mut self) -> AppResult<usize> {
        type Line = (
            i64,
            i64,
            String,
            i64,
            String,
            Option<i64>,
            Option<String>,
            String,
        );
        let lines: Vec<Line> = {
            let conn = self.db.conn();
            let mut st = conn.prepare(
                "SELECT id, money_account_id, line_date, amount_minor, description, balance_minor, reference, status
                   FROM bank_statement_lines WHERE status IN ('pendiente', 'conciliado')
                  ORDER BY money_account_id, line_date, amount_minor, id",
            )?;
            st.query_map([], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                ))
            })?
            .collect::<Result<_, _>>()?
        };
        let mut drop: Vec<(i64, String)> = Vec::new();
        let mut gone: HashSet<i64> = HashSet::new();
        for (i, a) in lines.iter().enumerate() {
            for b in lines[i + 1..].iter() {
                if (b.1, &b.2, b.3) != (a.1, &a.2, a.3) {
                    break;
                }
                if gone.contains(&a.0) || gone.contains(&b.0) {
                    continue;
                }
                let same = same_gloss(&a.4, &b.4)
                    || (a.5.is_some() && a.5 == b.5)
                    || (a.6.is_some() && a.6 == b.6);
                if !same {
                    continue;
                }
                // Cuál se deja fuera: nunca el conciliado; entre dos pendientes, el de glosa recortada.
                let (out, keep) = match (a.7.as_str(), b.7.as_str()) {
                    ("conciliado", "conciliado") => continue,
                    ("conciliado", _) => (b, a),
                    (_, "conciliado") => (a, b),
                    _ if fold(&a.4).len() < fold(&b.4).len() => (a, b),
                    _ => (b, a),
                };
                gone.insert(out.0);
                drop.push((
                    out.0,
                    format!(
                        "Repetido: es el mismo movimiento que «{}» (leído dos veces)",
                        keep.4
                    )
                    .chars()
                    .take(300)
                    .collect(),
                ));
            }
        }
        if drop.is_empty() {
            return Ok(0);
        }
        let now = now_utc();
        let tx = self.db.conn_mut().transaction()?;
        for (id, note) in &drop {
            tx.execute(
                "UPDATE bank_statement_lines SET status = 'ignorado', note = ?2, reconciled_at = ?3
                  WHERE id = ?1 AND status = 'pendiente'",
                rusqlite::params![id, note, now],
            )?;
        }
        log(
            &tx,
            "NÚCLEO (reparación)",
            "banco.repetidos",
            "cuenta",
            "",
            &format!(
                "{} movimiento(s) del banco guardados dos veces quedaron ignorados",
                drop.len()
            ),
            None,
        )?;
        tx.commit()?;
        Ok(drop.len())
    }

    /// Guarda los movimientos de una cartola (sin duplicar los ya subidos) y concilia los evidentes.
    pub fn import_bank_statement(
        &mut self,
        input: &ImportStatementInput,
    ) -> AppResult<ImportStatementResult> {
        self.require("dinero.registrar")?;
        let account = self.bank_account(&input.account_uid)?;
        if input.lines.is_empty() {
            return Err(AppError::Validation(
                "la cartola no trae movimientos".into(),
            ));
        }
        if input.lines.len() > MAX_LINES {
            return Err(AppError::Validation(format!(
                "hasta {MAX_LINES} movimientos por cartola"
            )));
        }
        let mut clean = Vec::with_capacity(input.lines.len());
        for (i, l) in input.lines.iter().enumerate() {
            let date = parse_date(&format!("la fecha de la fila {}", i + 1), &l.date)?;
            if l.amount_minor == 0 || l.amount_minor.abs() > 10_000_000_000_000 {
                return Err(AppError::Validation(format!(
                    "revisa el monto de la fila {}",
                    i + 1
                )));
            }
            let desc: String = l.description.trim().chars().take(300).collect();
            clean.push(StatementLineInput {
                date,
                description: if desc.is_empty() {
                    "Movimiento".into()
                } else {
                    desc
                },
                reference: l
                    .reference
                    .as_deref()
                    .map(str::trim)
                    .filter(|r| !r.is_empty())
                    .map(|r| r.chars().take(80).collect()),
                amount_minor: l.amount_minor,
                balance_minor: l.balance_minor,
                counterparty_rut: l
                    .counterparty_rut
                    .as_deref()
                    .and_then(crate::bank_rules::rut_key),
                counterparty_name: short(&l.counterparty_name, 120),
                comment: short(&l.comment, 200),
            });
        }
        let from = clean.iter().map(|l| l.date.clone()).min();
        let to = clean.iter().map(|l| l.date.clone()).max();
        let by = self.user_id();
        let user = self.actor_name()?;
        let now = now_utc();
        let suid = uuid::Uuid::now_v7().to_string();
        let tx = self.db.conn_mut().transaction()?;
        tx.execute(
            "INSERT INTO bank_statements (uid, money_account_id, file_name, period_from, period_to, imported_by, imported_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            rusqlite::params![suid, account.id, input.file_name.as_deref().map(|f| f.chars().take(200).collect::<String>()), from, to, by, now],
        )?;
        let sid = tx.last_insert_rowid();
        let mut seen: HashMap<String, usize> = HashMap::new();
        let (mut added, mut dup) = (0i64, 0i64);
        for l in &clean {
            let base = fingerprint(l, 0);
            let n = seen.entry(base).or_insert(0);
            let fp = fingerprint(l, *n);
            *n += 1;
            // El mismo movimiento ya subido con otra glosa (recortada o completa): no se duplica.
            if let Some(id) = already_saved(&tx, account.id, sid, l)? {
                dup += 1;
                tx.execute(
                    "UPDATE bank_statement_lines SET counterparty_rut = coalesce(counterparty_rut, ?2),
                        counterparty_name = coalesce(counterparty_name, ?3), comment = coalesce(comment, ?4)
                     WHERE id = ?1",
                    rusqlite::params![id, l.counterparty_rut, l.counterparty_name, l.comment],
                )?;
                continue;
            }
            let ok = tx.execute(
                "INSERT OR IGNORE INTO bank_statement_lines (uid, statement_id, money_account_id, line_date, description, reference, amount_minor, balance_minor, fingerprint, counterparty_rut, counterparty_name, comment)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                rusqlite::params![uuid::Uuid::now_v7().to_string(), sid, account.id, l.date, l.description, l.reference, l.amount_minor, l.balance_minor, fp, l.counterparty_rut, l.counterparty_name, l.comment],
            )?;
            if ok == 1 {
                added += 1;
            } else {
                dup += 1;
                // El mismo movimiento leído otra vez con más datos (quién transfirió) completa el guardado.
                tx.execute(
                    "UPDATE bank_statement_lines SET counterparty_rut = coalesce(counterparty_rut, ?3),
                        counterparty_name = coalesce(counterparty_name, ?4), comment = coalesce(comment, ?5)
                     WHERE money_account_id = ?1 AND fingerprint = ?2",
                    rusqlite::params![account.id, fp, l.counterparty_rut, l.counterparty_name, l.comment],
                )?;
            }
        }
        tx.execute(
            "UPDATE bank_statements SET lines_count = ?2 WHERE id = ?1",
            [sid, added],
        )?;
        let matches = auto_match(&tx, account.id, by, &now, Some(sid))?;
        log(
            &tx,
            &user,
            "banco.cartola",
            "cuenta",
            &account.uid,
            &format!(
                "Cartola de {}: {added} movimientos nuevos, {dup} repetidos, {} conciliados solos",
                account.name,
                matches.len()
            ),
            None,
        )?;
        tx.commit()?;
        Ok(ImportStatementResult {
            statement_uid: suid,
            added,
            duplicates: dup,
            auto_matched: matches.len() as i64,
            matches,
        })
    }

    /// Un abono que paga varias ventas (un cliente que transfiere tres facturas juntas).
    ///
    /// El modelo de cobros no cambia: cada venta recibe su propio cobro. Lo que se divide es el
    /// movimiento de la cartola, en una parte por venta («parte 1 de 3»), y cada parte se concilia
    /// como cualquier abono. La suma de las partes es el abono original, así que el total de la
    /// cartola no cambia; la primera parte conserva la huella del movimiento, y si se vuelve a
    /// importar la misma cartola no se duplica. Todo se revisa antes de dividir: si algo no calza,
    /// no se toca nada.
    fn reconcile_bank_line_split(
        &mut self,
        line_uid: &str,
        parts: &[ReconcilePart],
    ) -> AppResult<ReconciliationView> {
        self.require("cobros.registrar")?;
        type Row = (
            i64,
            i64,
            i64,
            String,
            String,
            Option<String>,
            i64,
            Option<i64>,
            String,
            String,
        );
        let (id, statement, acc_id, date, desc, reference, amount, balance, fp, status): Row = self
            .db
            .conn()
            .query_row(
                "SELECT id, statement_id, money_account_id, line_date, description, reference, amount_minor, balance_minor, fingerprint, status
                 FROM bank_statement_lines WHERE uid = ?1",
                [line_uid],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                        r.get(7)?,
                        r.get(8)?,
                        r.get(9)?,
                    ))
                },
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("el movimiento".into()))?;
        let bad = |m: String| Err(AppError::Validation(m));
        if status != "pendiente" {
            return bad("ese movimiento ya está conciliado o ignorado: deshazlo primero".into());
        }
        if amount <= 0 {
            return bad("solo un abono puede ser el cobro de ventas".into());
        }
        if parts.len() < 2 {
            return bad(
                "para un abono que paga varias ventas indica al menos dos, cada una con su monto; si paga una sola, usa «cobrar»".into(),
            );
        }
        if parts.len() > MAX_SPLIT_PARTS {
            return bad(format!(
                "un abono se divide en hasta {MAX_SPLIT_PARTS} ventas"
            ));
        }
        let total: i64 = parts.iter().map(|p| p.amount_minor).sum();
        if parts.iter().any(|p| p.amount_minor <= 0) {
            return bad("cada venta lleva un monto mayor que cero".into());
        }
        if total != amount {
            return bad(format!(
                "los montos suman {} y el abono es de {}: tienen que calzar exacto",
                crate::insight_ops::money(total),
                crate::insight_ops::money(amount)
            ));
        }
        let mut seen: Vec<&str> = Vec::new();
        for p in parts {
            let uid = p.sale_uid.trim();
            if seen.contains(&uid) {
                return bad("una venta está dos veces: junta sus montos en una sola parte".into());
            }
            seen.push(uid);
            let s = self.sale_row(uid)?;
            if s.commercial_state != "efectuada" {
                return bad(format!(
                    "la venta {} no está por cobrar: solo se cobran ventas confirmadas con saldo pendiente",
                    s.number
                ));
            }
            let due = s.totals.total_minor - s.paid_minor;
            if p.amount_minor > due {
                return bad(format!(
                    "a la venta {} le quedan {} por cobrar y se le asignaron {}",
                    s.number,
                    crate::insight_ops::money(due),
                    crate::insight_ops::money(p.amount_minor)
                ));
            }
            self.agent_limit(crate::delegation::Cap::Collect, p.amount_minor)?;
        }
        // Dividir: la primera parte es el mismo movimiento con menos monto; las demás son nuevas.
        // Si la cartola traía saldo, cada parte lleva el saldo que corresponde tras ella.
        let n = parts.len();
        let label = |i: usize| -> String {
            let base: String = desc.chars().take(270).collect();
            format!("{base} (parte {} de {n})", i + 1)
        };
        let mut uids: Vec<String> = vec![line_uid.to_string()];
        let user = self.actor_name()?;
        {
            let tx = self.db.conn_mut().transaction()?;
            let mut running = balance.map(|b| b - amount);
            for (i, p) in parts.iter().enumerate() {
                running = running.map(|b| b + p.amount_minor);
                if i == 0 {
                    tx.execute(
                        "UPDATE bank_statement_lines SET amount_minor = ?2, description = ?3, balance_minor = ?4 WHERE id = ?1",
                        rusqlite::params![id, p.amount_minor, label(0), running],
                    )?;
                    continue;
                }
                let uid = uuid::Uuid::now_v7().to_string();
                tx.execute(
                    "INSERT INTO bank_statement_lines (uid, statement_id, money_account_id, line_date, description, reference, amount_minor, balance_minor, fingerprint, counterparty_rut, counterparty_name, comment)
                     SELECT ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, counterparty_rut, counterparty_name, comment FROM bank_statement_lines WHERE id = ?1",
                    rusqlite::params![id, uid, statement, acc_id, date, label(i), reference, p.amount_minor, running, format!("{fp}|parte{}", i + 1)],
                )?;
                uids.push(uid);
            }
            let account_uid: String = tx.query_row(
                "SELECT uid FROM money_accounts WHERE id = ?1",
                [acc_id],
                |r| r.get(0),
            )?;
            log(
                &tx,
                &user,
                "banco.dividir",
                "cuenta",
                &account_uid,
                &format!(
                    "Abono {date} {} dividido en {n} partes para cobrar {n} ventas",
                    crate::insight_ops::money(amount)
                ),
                None,
            )?;
            tx.commit()?;
        }
        let mut view = None;
        for (uid, p) in uids.iter().zip(parts) {
            view = Some(self.reconcile_bank_line(
                uid,
                &ReconcileAction {
                    kind: "cobrar".into(),
                    parts: Vec::new(),
                    target_uid: Some(p.sale_uid.trim().to_string()),
                    category_id: None,
                    description: None,
                    tax_included: None,
                    supplier_uid: None,
                    note: None,
                    ..Default::default()
                },
            )?);
        }
        view.ok_or_else(|| AppError::Validation("no había partes que conciliar".into()))
    }

    /// Movimientos de la cartola de una cuenta con su estado y sugerencias, y el cuadre de saldos.
    pub fn bank_reconciliation(&self, account_uid: &str) -> AppResult<ReconciliationView> {
        self.require("dinero.ver")?;
        let account = self.bank_account(account_uid)?;
        let conn = self.db.conn();
        let today = local_today(conn)?;
        let since = date_str(date_ord(&today).unwrap_or(0) - 400);
        let statements = {
            let mut stmt = conn.prepare(
                "SELECT uid, file_name, period_from, period_to, lines_count, imported_at FROM bank_statements
                 WHERE money_account_id = ?1 ORDER BY id DESC LIMIT 50",
            )?;
            stmt.query_map([account.id], |r| {
                Ok(StatementSummary {
                    uid: r.get(0)?,
                    file_name: r.get(1)?,
                    period_from: r.get(2)?,
                    period_to: r.get(3)?,
                    lines: r.get(4)?,
                    imported_at: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?
        };
        type Raw = (
            i64,
            String,
            String,
            String,
            Option<String>,
            i64,
            Option<i64>,
            String,
            Option<i64>,
            Option<i64>,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
        );
        let raw: Vec<Raw> = {
            let mut stmt = conn.prepare(
                "SELECT id, uid, line_date, description, reference, amount_minor, balance_minor, status, payment_id, transfer_id, note,
                    counterparty_rut, counterparty_name, comment
                 FROM bank_statement_lines WHERE money_account_id = ?1 AND line_date >= ?2 ORDER BY line_date DESC, id DESC",
            )?;
            stmt.query_map(rusqlite::params![account.id, since], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                    r.get(8)?,
                    r.get(9)?,
                    r.get(10)?,
                    r.get(11)?,
                    r.get(12)?,
                    r.get(13)?,
                ))
            })?
            .collect::<Result<_, _>>()?
        };
        let ctx = SuggestCtx::load(conn, account.id)?;
        let mut lines = Vec::with_capacity(raw.len());
        let (mut pending, mut reconciled, mut ignored) = (0, 0, 0);
        for (
            _,
            uid,
            date,
            desc,
            reference,
            amount,
            balance,
            status,
            pid,
            tid,
            note,
            c_rut,
            c_name,
            comment,
        ) in raw
        {
            match status.as_str() {
                "pendiente" => pending += 1,
                "conciliado" => reconciled += 1,
                _ => ignored += 1,
            }
            let matched = match (pid, tid) {
                (Some(p), _) => matched_payment(conn, p)?,
                (_, Some(t)) => matched_transfer(conn, t, account.id)?,
                _ => None,
            };
            let facts = Facts {
                description: &desc,
                name: c_name.as_deref(),
                comment: comment.as_deref(),
                rut: c_rut.as_deref(),
                amount,
            };
            let party = ctx.party_of(&facts);
            let (suggestions, hints) = if status == "pendiente" {
                let s = ctx.suggest(&date, reference.as_deref(), &facts, party.as_ref());
                let h = ctx.hints(&facts, party.as_ref(), &s);
                (s, h)
            } else {
                (Vec::new(), Vec::new())
            };
            lines.push(StatementLineView {
                uid,
                date,
                description: desc,
                reference,
                amount_minor: amount,
                balance_minor: balance,
                status,
                matched,
                note,
                counterparty_rut: c_rut,
                counterparty_name: c_name,
                comment,
                party,
                hints,
                suggestions,
            });
        }
        // Cuadre: último saldo informado por el banco contra el saldo de NÚCLEO a esa fecha.
        let last = last_statement_balance(conn, account.id)?;
        let nucleo_at = match &last {
            Some((d, _)) => Some(balance_at(conn, account.id, d)?),
            None => None,
        };
        // Movimientos de NÚCLEO en el período de las cartolas que no aparecen en ellas.
        let range: Option<(String, String)> = conn
            .query_row(
                "SELECT min(line_date), max(line_date) FROM bank_statement_lines WHERE money_account_id = ?1",
                [account.id],
                |r| Ok((r.get::<_, Option<String>>(0)?, r.get::<_, Option<String>>(1)?)),
            )
            .map(|(a, b)| a.zip(b))?;
        let mut unmatched = Vec::new();
        if let Some((a, b)) = range {
            let mut stmt = conn.prepare(
                "SELECT p.payment_date, p.number, CASE p.direction WHEN 'entrada' THEN p.amount_minor ELSE -p.amount_minor END,
                    coalesce(p.reference, ''), p.direction
                 FROM payments p WHERE p.money_account_id = ?1 AND p.status = 'vigente' AND p.payment_date BETWEEN ?2 AND ?3
                   AND NOT EXISTS (SELECT 1 FROM bank_statement_lines l WHERE l.payment_id = p.id)
                 UNION ALL
                 SELECT t.transfer_date, 'Traspaso', CASE WHEN t.to_account_id = ?1 THEN t.amount_minor ELSE -t.amount_minor END,
                    coalesce(t.notes, ''), 'traspaso'
                 FROM money_transfers t WHERE (t.to_account_id = ?1 OR t.from_account_id = ?1) AND t.transfer_date BETWEEN ?2 AND ?3
                   AND NOT EXISTS (SELECT 1 FROM bank_statement_lines l WHERE l.transfer_id = t.id AND l.money_account_id = ?1)
                 ORDER BY 1 DESC LIMIT 200",
            )?;
            unmatched = stmt
                .query_map(rusqlite::params![account.id, a, b], |r| {
                    let dir: String = r.get(4)?;
                    let refr: String = r.get(3)?;
                    Ok(UnmatchedMove {
                        date: r.get(0)?,
                        document: r.get(1)?,
                        detail: match dir.as_str() {
                            "entrada" => "Cobro registrado".to_string(),
                            "salida" => "Pago registrado".to_string(),
                            _ => "Traspaso entre cuentas".to_string(),
                        } + &if refr.is_empty() {
                            String::new()
                        } else {
                            format!(" · {refr}")
                        },
                        amount_minor: r.get(2)?,
                        link: None,
                    })
                })?
                .collect::<Result<_, _>>()?;
        }
        Ok(ReconciliationView {
            account,
            statements,
            lines,
            statement_balance_minor: last.as_ref().map(|l| l.1),
            statement_date: last.map(|l| l.0),
            nucleo_balance_minor: nucleo_at,
            pending,
            reconciled,
            ignored,
            unmatched,
        })
    }

    /// Concilia un movimiento: lo vincula, registra el documento que corresponde, lo ignora o lo deshace.
    pub fn reconcile_bank_line(
        &mut self,
        line_uid: &str,
        action: &ReconcileAction,
    ) -> AppResult<ReconciliationView> {
        self.require("dinero.registrar")?;
        if action.kind == "cobrar_varias" {
            return self.reconcile_bank_line_split(line_uid, &action.parts);
        }
        let (id, acc_id, date, desc, amount, status): (i64, i64, String, String, i64, String) = self
            .db
            .conn()
            .query_row(
                "SELECT id, money_account_id, line_date, description, amount_minor, status FROM bank_statement_lines WHERE uid = ?1",
                [line_uid],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("el movimiento".into()))?;
        let (c_rut, c_name, c_comment): (Option<String>, Option<String>, Option<String>) =
            self.db.conn().query_row(
                "SELECT counterparty_rut, counterparty_name, comment FROM bank_statement_lines WHERE id = ?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )?;
        // Lo que esta conciliación enseña para la próxima vez (si enseña algo).
        let mut learned: Option<Outcome> = None;
        let account = fdb::accounts(self.db.conn())?
            .into_iter()
            .find(|a| a.id == acc_id)
            .ok_or_else(|| AppError::NotFound("la cuenta".into()))?;
        if action.kind != "deshacer" && status != "pendiente" {
            return Err(AppError::Validation(
                "ese movimiento ya está conciliado o ignorado: deshazlo primero".into(),
            ));
        }
        let target = || {
            action
                .target_uid
                .as_deref()
                .map(str::trim)
                .filter(|t| !t.is_empty())
                .ok_or_else(|| AppError::Validation("elige con qué conciliar".into()))
        };
        let abs = amount.abs();
        // Pesos de diferencia entre el cobro anotado y el abono (redondeo del IVA o del cliente).
        let mut rounding: Option<i64> = None;
        let last_payment = |conn: &Connection| -> AppResult<i64> {
            Ok(
                conn.query_row("SELECT coalesce(max(id), 0) FROM payments", [], |r| {
                    r.get(0)
                })?,
            )
        };
        let new_payment = |conn: &Connection, after: i64| -> AppResult<i64> {
            conn.query_row(
                "SELECT id FROM payments WHERE id > ?1 AND money_account_id = ?2 AND amount_minor = ?3 ORDER BY id DESC LIMIT 1",
                rusqlite::params![after, acc_id, abs],
                |r| r.get(0),
            )
            .optional()?
            .ok_or_else(|| AppError::Validation("no se encontró el pago recién registrado".into()))
        };
        let (payment, transfer, note): (Option<i64>, Option<i64>, Option<String>) = match action
            .kind
            .as_str()
        {
            "vincular" => {
                let t = target()?;
                let (pid, dir, pamount, pacc, pstatus): (i64, String, i64, i64, String) = self
                    .db
                    .conn()
                    .query_row("SELECT id, direction, amount_minor, money_account_id, status FROM payments WHERE uid = ?1", [t], |r| {
                        Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
                    })
                    .optional()?
                    .ok_or_else(|| AppError::NotFound("el cobro o pago".into()))?;
                if pacc != acc_id
                    || pstatus != "vigente"
                    || (dir == "entrada") != (amount > 0)
                    || (pamount - abs).abs() > if dir == "entrada" { ROUNDING } else { 0 }
                {
                    return Err(AppError::Validation(
                        "ese cobro o pago no coincide en cuenta, monto o sentido con el movimiento"
                            .into(),
                    ));
                }
                if pamount != abs {
                    rounding = Some(abs - pamount);
                }
                // El cobro ya decía de quién era: la próxima transferencia de ese RUT llega reconocida.
                if dir == "entrada" {
                    learned = self
                        .db
                        .conn()
                        .query_row(
                            "SELECT party_id FROM payments WHERE id = ?1 AND party_type = 'cliente'",
                            [pid],
                            |r| r.get::<_, Option<i64>>(0),
                        )
                        .optional()?
                        .flatten()
                        .map(Outcome::Customer);
                }
                (Some(pid), None, None)
            }
            "vincular_traspaso" => {
                let t = target()?;
                let (tid, from, to, tamount): (i64, i64, i64, i64) = self
                    .db
                    .conn()
                    .query_row("SELECT id, from_account_id, to_account_id, amount_minor FROM money_transfers WHERE uid = ?1", [t], |r| {
                        Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
                    })
                    .optional()?
                    .ok_or_else(|| AppError::NotFound("el traspaso".into()))?;
                let ok = tamount == abs
                    && ((amount > 0 && to == acc_id) || (amount < 0 && from == acc_id));
                if !ok {
                    return Err(AppError::Validation(
                        "ese traspaso no coincide con el movimiento".into(),
                    ));
                }
                (None, Some(tid), None)
            }
            "cobrar" => {
                if amount <= 0 {
                    return Err(AppError::Validation(
                        "solo un abono puede ser el cobro de una venta".into(),
                    ));
                }
                let t = target()?.to_string();
                let before = last_payment(self.db.conn())?;
                self.register_payment(&t, abs, "Transferencia", &date, Some(&account.uid))?;
                learned = self
                    .db
                    .conn()
                    .query_row("SELECT customer_id FROM sales WHERE uid = ?1", [&t], |r| {
                        r.get::<_, Option<i64>>(0)
                    })
                    .optional()?
                    .flatten()
                    .map(Outcome::Customer);
                (Some(new_payment(self.db.conn(), before)?), None, None)
            }
            "pagar_compra" | "pagar_gasto" => {
                if amount >= 0 {
                    return Err(AppError::Validation(
                        "solo un cargo puede ser un pago".into(),
                    ));
                }
                let t = target()?.to_string();
                let before = last_payment(self.db.conn())?;
                if action.kind == "pagar_compra" {
                    self.pay_purchase(&t, abs, "Transferencia", &date, Some(&account.uid))?;
                } else {
                    self.pay_expense(&t, abs, "Transferencia", &date, Some(&account.uid))?;
                }
                learned = self
                    .db
                    .conn()
                    .query_row(
                        if action.kind == "pagar_compra" {
                            "SELECT supplier_id FROM purchases WHERE uid = ?1"
                        } else {
                            "SELECT supplier_id FROM expenses WHERE uid = ?1"
                        },
                        [&t],
                        |r| r.get::<_, Option<i64>>(0),
                    )
                    .optional()?
                    .flatten()
                    .map(Outcome::Supplier);
                (Some(new_payment(self.db.conn(), before)?), None, None)
            }
            "gasto" => {
                if amount >= 0 {
                    return Err(AppError::Validation(
                        "solo un cargo puede registrarse como gasto".into(),
                    ));
                }
                let category_id = action
                    .category_id
                    .ok_or_else(|| AppError::Validation("elige la categoría del gasto".into()))?;
                let before = last_payment(self.db.conn())?;
                let description = action
                    .description
                    .as_deref()
                    .map(str::trim)
                    .filter(|d| !d.is_empty())
                    .map(String::from)
                    .unwrap_or_else(|| desc.chars().take(120).collect());
                self.register_expense(&ExpenseInput {
                    category_id,
                    supplier_uid: action.supplier_uid.clone(),
                    date: date.clone(),
                    description,
                    total_minor: abs,
                    tax_included: action.tax_included.unwrap_or(false),
                    due_date: None,
                    paid_method: Some("Transferencia".into()),
                    paid_account_uid: Some(account.uid.clone()),
                    notes: Some(format!("Desde la cartola: {desc}")),
                    recurring_id: None,
                    quantity_milli: None,
                    unit_minor: None,
                })?;
                learned = Some(Outcome::Expense {
                    category_id,
                    tax_included: action.tax_included.unwrap_or(false),
                });
                (Some(new_payment(self.db.conn(), before)?), None, None)
            }
            "traspaso" => {
                let other = self.bank_account(target()?)?;
                if other.id == acc_id {
                    return Err(AppError::Validation(
                        "elige otra cuenta para el traspaso".into(),
                    ));
                }
                let facts = Facts {
                    description: &desc,
                    name: c_name.as_deref(),
                    comment: c_comment.as_deref(),
                    rut: c_rut.as_deref(),
                    amount,
                };
                let channel_deposit = amount > 0 && channel_named(&facts).is_some();
                if !action.explicit
                    && !channel_deposit
                    && let Some(p) = bank_rules::Parties::load(self.db.conn())?.find(
                        facts.rut,
                        facts.name,
                        amount > 0,
                    )
                {
                    return Err(AppError::Validation(format!(
                        "{} es tu {}: esto parece un {}, no un traspaso entre tus cuentas. Si de verdad es un traspaso, confírmalo",
                        p.name,
                        p.kind,
                        if p.kind == "cliente" { "cobro" } else { "pago" }
                    )));
                }
                let fee = action.fee_minor.filter(|f| *f > 0);
                if let Some(f) = fee
                    && (other.channel.is_none() || amount <= 0 || f > abs)
                {
                    return Err(AppError::Validation(
                        "la comisión solo aplica al abono de un canal de cobro (Transbank, Mercado Pago) y no puede ser mayor que el abono".into(),
                    ));
                }
                let (from, to) = if amount > 0 {
                    (other.uid.clone(), account.uid.clone())
                } else {
                    (account.uid.clone(), other.uid.clone())
                };
                let before: i64 = self.db.conn().query_row(
                    "SELECT coalesce(max(id), 0) FROM money_transfers",
                    [],
                    |r| r.get(0),
                )?;
                self.transfer_money(&MoneyTransferInput {
                    from_uid: from,
                    to_uid: to,
                    date: date.clone(),
                    amount_minor: abs,
                    notes: Some(desc.chars().take(200).collect()),
                })?;
                let tid: i64 = self.db.conn().query_row(
                    "SELECT max(id) FROM money_transfers WHERE id > ?1",
                    [before],
                    |r| r.get(0),
                )?;
                if let (Some(f), Some(c)) = (fee, other.channel.as_deref()) {
                    self.register_channel_fee(&other.uid, c, f, abs, &date)?;
                }
                if !action.explicit {
                    learned = Some(Outcome::Transfer(other.id));
                }
                (None, Some(tid), None)
            }
            "ignorar" => {
                let n = action.note.as_deref().map(str::trim).filter(|n| !n.is_empty()).ok_or_else(|| {
                    AppError::Validation("escribe por qué se ignora (ej. aporte del dueño, préstamo, movimiento de otra empresa)".into())
                })?;
                (None, None, Some(n.chars().take(300).collect()))
            }
            "deshacer" => (None, None, None),
            _ => {
                return Err(AppError::Validation(
                    "acción de conciliación no válida".into(),
                ));
            }
        };
        let by = self.user_id();
        let user = self.actor_name()?;
        let now = now_utc();
        let tx = self.db.conn_mut().transaction()?;
        let (new_status, text) = match action.kind.as_str() {
            "deshacer" => (
                "pendiente",
                format!(
                    "Movimiento {date} {} vuelve a pendiente",
                    crate::insight_ops::money(amount)
                ),
            ),
            "ignorar" => (
                "ignorado",
                format!(
                    "Movimiento {date} {} ignorado",
                    crate::insight_ops::money(amount)
                ),
            ),
            k => (
                "conciliado",
                format!(
                    "Movimiento {date} {} conciliado ({k})",
                    crate::insight_ops::money(amount)
                ),
            ),
        };
        tx.execute(
            "UPDATE bank_statement_lines SET status = ?2, payment_id = ?3, transfer_id = ?4, note = ?5,
                reconciled_by = CASE WHEN ?2 = 'pendiente' THEN NULL ELSE ?6 END, reconciled_at = CASE WHEN ?2 = 'pendiente' THEN NULL ELSE ?7 END
             WHERE id = ?1",
            rusqlite::params![id, new_status, payment, transfer, note, by, now],
        )?;
        if new_status == "pendiente" {
            fdb::drop_line_adjustment(&tx, id)?;
        }
        if let Some(diff) = rounding {
            let adj = uuid::Uuid::now_v7().to_string();
            fdb::insert_adjustment(
                &tx,
                &adj,
                acc_id,
                &date,
                diff,
                "Redondeo entre el cobro anotado y el abono del banco",
                by,
                &now,
            )?;
            fdb::link_adjustment_to_line(&tx, &adj, id)?;
        }
        log(
            &tx,
            &user,
            "banco.conciliar",
            "cuenta",
            &account.uid,
            &text,
            action.note.as_deref(),
        )?;
        if let Some(outcome) = learned {
            bank_rules::learn(
                &tx,
                &Facts {
                    description: &desc,
                    name: c_name.as_deref(),
                    comment: c_comment.as_deref(),
                    rut: c_rut.as_deref(),
                    amount,
                },
                outcome,
            )?;
        }
        tx.commit()?;
        self.bank_reconciliation(&account.uid)
    }

    /// Concilia de una vez los movimientos con un solo cobro, pago o traspaso posible.
    pub fn auto_reconcile_bank(&mut self, account_uid: &str) -> AppResult<ReconciliationView> {
        self.require("dinero.registrar")?;
        let account = self.bank_account(account_uid)?;
        let by = self.user_id();
        let user = self.actor_name()?;
        let now = now_utc();
        let tx = self.db.conn_mut().transaction()?;
        let n = auto_match(&tx, account.id, by, &now, None)?.len();
        if n > 0 {
            log(
                &tx,
                &user,
                "banco.conciliar",
                "cuenta",
                &account.uid,
                &format!("{n} movimientos conciliados automáticamente"),
                None,
            )?;
        }
        tx.commit()?;
        self.bank_reconciliation(account_uid)
    }

    /// El cuadre explicado de una cuenta de banco. `None` si el banco todavía no informa un saldo.
    pub fn bank_square(&self, account_uid: &str) -> AppResult<Option<BankSquare>> {
        self.require("dinero.ver")?;
        let account = self.bank_account(account_uid)?;
        let conn = self.db.conn();
        let Some((date, bank)) = last_statement_balance(conn, account.id)? else {
            return Ok(None);
        };
        let first: String = conn.query_row(
            "SELECT min(line_date) FROM bank_statement_lines WHERE money_account_id = ?1",
            [account.id],
            |r| r.get(0),
        )?;
        let before = date_str(date_ord(&first).unwrap_or(0) - 1);
        let sum = |filter: &str| -> AppResult<SquareSum> {
            Ok(conn.query_row(
                &format!(
                    "SELECT count(*), coalesce(sum(amount_minor), 0) FROM bank_statement_lines
                     WHERE money_account_id = ?1 AND line_date <= ?2 AND {filter}"
                ),
                rusqlite::params![account.id, date],
                |r| {
                    Ok(SquareSum {
                        count: r.get(0)?,
                        amount_minor: r.get(1)?,
                    })
                },
            )?)
        };
        // Cobros, pagos y traspasos del período que no están en la cartola.
        let missing = |dir: &str| -> AppResult<SquareSum> {
            Ok(conn.query_row(
                &format!(
                    "SELECT count(*), coalesce(sum(m), 0) FROM (
                        SELECT CASE p.direction WHEN 'entrada' THEN p.amount_minor ELSE -p.amount_minor END AS m FROM payments p
                         WHERE p.money_account_id = ?1 AND p.status = 'vigente' AND p.payment_date BETWEEN ?2 AND ?3
                           AND NOT EXISTS (SELECT 1 FROM bank_statement_lines l WHERE l.payment_id = p.id)
                        UNION ALL
                        SELECT CASE WHEN t.to_account_id = ?1 THEN t.amount_minor ELSE -t.amount_minor END FROM money_transfers t
                         WHERE (t.to_account_id = ?1 OR t.from_account_id = ?1) AND t.transfer_date BETWEEN ?2 AND ?3
                           AND NOT EXISTS (SELECT 1 FROM bank_statement_lines l WHERE l.transfer_id = t.id AND l.money_account_id = ?1)
                     ) WHERE {dir}"
                ),
                rusqlite::params![account.id, first, date],
                |r| {
                    Ok(SquareSum {
                        count: r.get(0)?,
                        amount_minor: r.get(1)?,
                    })
                },
            )?)
        };
        let books = balance_at(conn, account.id, &date)?;
        let all = sum("1 = 1")?;
        let (in_pending, out_pending) = (
            sum("status = 'pendiente' AND amount_minor > 0")?,
            sum("status = 'pendiente' AND amount_minor <= 0")?,
        );
        let ignored = sum("status = 'ignorado'")?;
        let (in_missing, out_missing) = (missing("m > 0")?, missing("m <= 0")?);
        let diff = bank - books;
        let opening = (bank - all.amount_minor) - balance_at(conn, account.id, &before)?;
        let explained =
            opening + in_pending.amount_minor + out_pending.amount_minor + ignored.amount_minor
                - in_missing.amount_minor
                - out_missing.amount_minor;
        Ok(Some(BankSquare {
            account: account.name,
            first_date: first,
            date,
            bank_minor: bank,
            books_minor: books,
            diff_minor: diff,
            opening_minor: opening,
            in_pending,
            out_pending,
            ignored,
            in_missing,
            out_missing,
            crossed_minor: diff - explained,
        }))
    }

    /// Elimina una cartola subida (sus movimientos); lo registrado desde ella se mantiene.
    pub fn delete_bank_statement(&mut self, statement_uid: &str) -> AppResult<()> {
        self.require("dinero.registrar")?;
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        let (sid, name): (i64, Option<String>) = tx
            .query_row(
                "SELECT id, file_name FROM bank_statements WHERE uid = ?1",
                [statement_uid],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("la cartola".into()))?;
        tx.execute(
            "DELETE FROM money_adjustments WHERE bank_line_id IN
                (SELECT id FROM bank_statement_lines WHERE statement_id = ?1)",
            [sid],
        )?;
        tx.execute(
            "DELETE FROM bank_statement_lines WHERE statement_id = ?1",
            [sid],
        )?;
        tx.execute("DELETE FROM bank_statements WHERE id = ?1", [sid])?;
        log(
            &tx,
            &user,
            "banco.cartola_eliminar",
            "cartola",
            statement_uid,
            &format!("Cartola eliminada: {}", name.unwrap_or_default()),
            None,
        )?;
        tx.commit()?;
        Ok(())
    }
}

/* ───────────────────────────── Búsqueda de coincidencias ───────────────────────────── */

/// Último saldo informado por el banco: el del último movimiento del día más reciente.
///
/// Los movimientos de un mismo día no traen hora, y el banco los muestra del más nuevo al más
/// antiguo: quien los carga en ese orden deja el más nuevo con el identificador más bajo. Por eso
/// el orden de carga no sirve para saber cuál fue el último. Lo dice la cadena de saldos: el saldo
/// de un movimiento menos su monto es el saldo del anterior, así que el último del día es el único
/// cuyo saldo no es el «saldo anterior» de otro. Si la cadena no decide (falta un saldo, hay dos
/// candidatos), se usa el último cargado, como antes.
fn last_statement_balance(conn: &Connection, account_id: i64) -> AppResult<Option<(String, i64)>> {
    let Some(date): Option<String> = conn
        .query_row(
            "SELECT max(line_date) FROM bank_statement_lines WHERE money_account_id = ?1 AND balance_minor IS NOT NULL",
            [account_id],
            |r| r.get(0),
        )
        .optional()?
        .flatten()
    else {
        return Ok(None);
    };
    let mut stmt = conn.prepare(
        "SELECT amount_minor, balance_minor FROM bank_statement_lines
         WHERE money_account_id = ?1 AND line_date = ?2 AND balance_minor IS NOT NULL ORDER BY id",
    )?;
    let day: Vec<(i64, i64)> = stmt
        .query_map(rusqlite::params![account_id, date], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?
        .collect::<Result<_, _>>()?;
    let Some(fallback) = day.last().map(|l| l.1) else {
        return Ok(None);
    };
    // Saldos que son el «antes» de algún movimiento del día.
    let before: Vec<i64> = day.iter().map(|(amount, bal)| bal - amount).collect();
    let mut ends: Vec<i64> = day
        .iter()
        .enumerate()
        .filter(|(i, (_, bal))| !before.iter().enumerate().any(|(j, b)| j != *i && b == bal))
        .map(|(_, (_, bal))| *bal)
        .collect();
    ends.dedup();
    let balance = if ends.len() == 1 { ends[0] } else { fallback };
    Ok(Some((date, balance)))
}

/// Saldo de una cuenta al cierre de un día.
fn balance_at(conn: &Connection, account_id: i64, date: &str) -> AppResult<i64> {
    Ok(conn.query_row(
        "SELECT a.opening_minor
            + coalesce((SELECT sum(CASE p.direction WHEN 'entrada' THEN p.amount_minor ELSE -p.amount_minor END)
                        FROM payments p WHERE p.money_account_id = a.id AND p.status = 'vigente' AND p.payment_date <= ?2), 0)
            + coalesce((SELECT sum(t.amount_minor) FROM money_transfers t WHERE t.to_account_id = a.id AND t.transfer_date <= ?2), 0)
            - coalesce((SELECT sum(t.amount_minor) FROM money_transfers t WHERE t.from_account_id = a.id AND t.transfer_date <= ?2), 0)
         FROM money_accounts a WHERE a.id = ?1",
        rusqlite::params![account_id, date],
        |r| r.get(0),
    )?)
}

/// Cobros, pagos y traspasos de la cuenta aún no vinculados a un movimiento: (tipo, id, uid, fecha, monto con signo, etiqueta, referencia).
type Candidate = (&'static str, i64, String, String, i64, String, String);

fn open_candidates(conn: &Connection, account_id: i64) -> AppResult<Vec<Candidate>> {
    let mut stmt = conn.prepare(
        "SELECT 'pago', p.id, p.uid, p.payment_date, CASE p.direction WHEN 'entrada' THEN p.amount_minor ELSE -p.amount_minor END,
            p.number || CASE p.party_type WHEN 'cliente' THEN coalesce(' · ' || (SELECT name FROM customers WHERE id = p.party_id), '')
                                          WHEN 'proveedor' THEN coalesce(' · ' || (SELECT name FROM suppliers WHERE id = p.party_id), '') ELSE '' END,
            coalesce(p.reference, '')
         FROM payments p WHERE p.money_account_id = ?1 AND p.status = 'vigente'
           AND NOT EXISTS (SELECT 1 FROM bank_statement_lines l WHERE l.payment_id = p.id)
         UNION ALL
         SELECT 'traspaso', t.id, t.uid, t.transfer_date, CASE WHEN t.to_account_id = ?1 THEN t.amount_minor ELSE -t.amount_minor END,
            'Traspaso ' || CASE WHEN t.to_account_id = ?1 THEN 'desde ' || f.name ELSE 'a ' || d.name END, coalesce(t.notes, '')
         FROM money_transfers t JOIN money_accounts f ON f.id = t.from_account_id JOIN money_accounts d ON d.id = t.to_account_id
         WHERE (t.to_account_id = ?1 OR t.from_account_id = ?1)
           AND NOT EXISTS (SELECT 1 FROM bank_statement_lines l WHERE l.transfer_id = t.id AND l.money_account_id = ?1)",
    )?;
    let rows = stmt
        .query_map([account_id], |r| {
            let k: String = r.get(0)?;
            Ok((
                if k == "pago" { "pago" } else { "traspaso" },
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Vincula los movimientos pendientes que tienen exactamente un cobro, pago o traspaso posible
/// (mismo monto y sentido, a no más de `DATE_WINDOW` días) y que ese candidato no sirva a otro.
/// `statement`: la cartola que se está importando, para distinguir lo nuevo de lo que ya esperaba.
fn auto_match(
    conn: &Connection,
    account_id: i64,
    by: Option<i64>,
    now: &str,
    statement: Option<i64>,
) -> AppResult<Vec<AutoMatch>> {
    let cands = open_candidates(conn, account_id)?;
    type Line = (i64, String, i64, String, String, i64);
    let lines: Vec<Line> = {
        let mut stmt = conn.prepare(
            "SELECT id, line_date, amount_minor, uid, description, statement_id FROM bank_statement_lines
              WHERE money_account_id = ?1 AND status = 'pendiente' ORDER BY line_date, id",
        )?;
        stmt.query_map([account_id], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
            ))
        })?
        .collect::<Result<_, _>>()?
    };
    let near = |a: &str, b: &str| match (date_ord(a), date_ord(b)) {
        (Some(x), Some(y)) => (x - y).abs() <= DATE_WINDOW,
        _ => false,
    };
    // Cuántos movimientos podrían usar cada candidato (para no adivinar entre iguales).
    let mut demand: HashMap<usize, usize> = HashMap::new();
    let options: Vec<Vec<usize>> = lines
        .iter()
        .map(|(_, d, a, ..)| {
            let v: Vec<usize> = cands
                .iter()
                .enumerate()
                .filter(|(_, c)| c.4 == *a && near(&c.3, d))
                .map(|(i, _)| i)
                .collect();
            for i in &v {
                *demand.entry(*i).or_default() += 1;
            }
            v
        })
        .collect();
    let mut used: HashSet<usize> = HashSet::new();
    let mut done = Vec::new();
    for ((lid, date, amount, uid, desc, from), opts) in lines.iter().zip(options) {
        if opts.len() != 1
            || demand.get(&opts[0]).copied().unwrap_or(0) != 1
            || used.contains(&opts[0])
        {
            continue;
        }
        let c = &cands[opts[0]];
        used.insert(opts[0]);
        let (pid, tid) = if c.0 == "pago" {
            (Some(c.1), None)
        } else {
            (None, Some(c.1))
        };
        conn.execute(
            "UPDATE bank_statement_lines SET status = 'conciliado', payment_id = ?2, transfer_id = ?3, reconciled_by = ?4, reconciled_at = ?5, note = 'Conciliado automáticamente'
             WHERE id = ?1",
            rusqlite::params![lid, pid, tid, by, now],
        )?;
        done.push(AutoMatch {
            line_uid: uid.clone(),
            date: date.clone(),
            description: desc.clone(),
            amount_minor: *amount,
            action: if c.0 == "pago" {
                "vincular"
            } else {
                "vincular_traspaso"
            }
            .into(),
            target_uid: c.2.clone(),
            label: c.5.clone(),
            new: statement == Some(*from),
        });
    }
    Ok(done)
}

fn matched_payment(conn: &Connection, id: i64) -> AppResult<Option<MatchedRef>> {
    Ok(conn
        .query_row(
            "SELECT p.number, p.direction,
                coalesce((SELECT '/ventas/' || s.uid FROM payment_allocations pa JOIN receivables r ON r.id = pa.receivable_id JOIN sales s ON s.id = r.sale_id WHERE pa.payment_id = p.id LIMIT 1),
                         (SELECT CASE b.source_type WHEN 'COM' THEN '/compras/doc/' || (SELECT uid FROM purchases WHERE id = b.source_id)
                                                     WHEN 'GAS' THEN '/gastos/gasto/' || (SELECT uid FROM expenses WHERE id = b.source_id) END
                          FROM payment_allocations pa JOIN payables b ON b.id = pa.payable_id WHERE pa.payment_id = p.id LIMIT 1)),
                coalesce((SELECT s.number FROM payment_allocations pa JOIN receivables r ON r.id = pa.receivable_id JOIN sales s ON s.id = r.sale_id WHERE pa.payment_id = p.id LIMIT 1),
                         (SELECT CASE b.source_type WHEN 'COM' THEN (SELECT coalesce(supplier_doc_kind || ' ' || supplier_doc_number, number) FROM purchases WHERE id = b.source_id)
                                                     WHEN 'GAS' THEN (SELECT number || ' · ' || description FROM expenses WHERE id = b.source_id) END
                          FROM payment_allocations pa JOIN payables b ON b.id = pa.payable_id WHERE pa.payment_id = p.id LIMIT 1))
             FROM payments p WHERE p.id = ?1",
            [id],
            |r| {
                let number: String = r.get(0)?;
                let dir: String = r.get(1)?;
                let doc: Option<String> = r.get(3)?;
                Ok(MatchedRef {
                    kind: "pago".into(),
                    label: format!("{} {number}{}", if dir == "entrada" { "Cobro" } else { "Pago" }, doc.map(|d| format!(" · {d}")).unwrap_or_default()),
                    link: r.get(2)?,
                })
            },
        )
        .optional()?)
}

fn matched_transfer(conn: &Connection, id: i64, account_id: i64) -> AppResult<Option<MatchedRef>> {
    Ok(conn
        .query_row(
            "SELECT CASE WHEN t.to_account_id = ?2 THEN 'Traspaso desde ' || f.name ELSE 'Traspaso a ' || d.name END
             FROM money_transfers t JOIN money_accounts f ON f.id = t.from_account_id JOIN money_accounts d ON d.id = t.to_account_id WHERE t.id = ?1",
            [id, account_id],
            |r| Ok(MatchedRef { kind: "traspaso".into(), label: r.get(0)?, link: Some("/dinero?tab=cuentas".into()) }),
        )
        .optional()?)
}

/// Documento por pagar candidato: (acción, uid, documento, proveedor, vencimiento, saldo, id del proveedor).
type PayableCand = (
    &'static str,
    String,
    String,
    String,
    String,
    i64,
    Option<i64>,
);

/// Diferencia que se explica por redondeo al calcular el IVA (en pesos).
const ROUNDING: i64 = 5;

/// « (el abono trae $1 más: redondeo)» si difiere en unos pesos; vacío si es otra cosa.
fn gap(diff: i64) -> String {
    match diff {
        0 => " (el monto es exacto)".into(),
        d if d.abs() <= ROUNDING => format!(
            " (el abono trae {} {}: es redondeo, se arregla con el total acordado)",
            crate::insight_ops::money(d.abs()),
            if d > 0 { "más" } else { "menos" }
        ),
        _ => String::new(),
    }
}

/// Canal de cobro nombrado en la glosa, el nombre o el comentario.
pub(crate) fn channel_named(facts: &Facts<'_>) -> Option<&'static str> {
    channel_named_in(&format!(
        "{} {} {}",
        facts.description,
        facts.name.unwrap_or(""),
        facts.comment.unwrap_or("")
    ))
}

/// Canal de cobro nombrado en un texto.
pub(crate) fn channel_named_in(text: &str) -> Option<&'static str> {
    let seen = fold(text);
    if seen.contains("transbank") || seen.contains("webpay") {
        Some("transbank")
    } else if seen.contains("mercado pago") || seen.contains("mercadopago") {
        Some("mercadopago")
    } else {
        None
    }
}

/// Los cobros con tarjeta que cubre un abono de Transbank y lo que descontó.
#[derive(Debug, Clone, PartialEq, Eq)]
struct CardBatch {
    total: i64,
    fee: i64,
    /// «PAG-000012 y PAG-000013» o «5 cobros del 01-12 al 03-12».
    what: String,
}

/// Lo más que se acepta como comisión al reconocer un abono (6 %): sobre eso, no es ese grupo de
/// cobros. Es una cota para proponer, no una tarifa.
const MAX_FEE_PPM: i64 = 60_000;
/// Días que puede tardar Transbank en abonar.
const CARD_DAYS: i64 = 20;

/// Cobros por Webpay que están en la cuenta de Transbank y que ningún abono cubre todavía: se
/// descuentan, del más antiguo al más nuevo, los traspasos y comisiones que ya salieron de ella.
fn unsettled_card_payments(conn: &Connection) -> AppResult<Vec<(String, String, i64)>> {
    let Some(acc) = fdb::channel_account(conn, "transbank")? else {
        return Ok(Vec::new());
    };
    let mut out_total: i64 = conn.query_row(
        "SELECT coalesce((SELECT sum(amount_minor) FROM money_transfers WHERE from_account_id = ?1), 0)
              + coalesce((SELECT sum(amount_minor) FROM payments WHERE money_account_id = ?1 AND status = 'vigente' AND direction = 'salida'), 0)",
        [acc],
        |r| r.get(0),
    )?;
    let mut st = conn.prepare(
        "SELECT payment_date, number, amount_minor FROM payments
          WHERE money_account_id = ?1 AND status = 'vigente' AND direction = 'entrada' ORDER BY payment_date, id",
    )?;
    let all: Vec<(String, String, i64)> = st
        .query_map([acc], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<Result<_, _>>()?;
    Ok(all
        .into_iter()
        .skip_while(|(_, _, n)| {
            let covered = out_total >= *n;
            out_total -= if covered { *n } else { 0 };
            covered
        })
        .collect())
}

/// El grupo de cobros seguidos, el más antiguo primero, que explica un abono de Transbank: su suma es
/// el abono más una comisión razonable.
fn card_batch(card: &[(String, String, i64)], date: &str, amount: i64) -> Option<CardBatch> {
    let day = date_ord(date)?;
    let fits = |d: &str| date_ord(d).is_some_and(|x| x <= day && day - x <= CARD_DAYS);
    for i in 0..card.len() {
        let mut total = 0;
        for (k, (d, _, n)) in card[i..].iter().enumerate() {
            if !fits(d) {
                break;
            }
            total += n;
            let fee = total - amount;
            if fee < 0 {
                continue;
            }
            if fee as i128 * 1_000_000 > total as i128 * MAX_FEE_PPM as i128 {
                break;
            }
            let set = &card[i..=i + k];
            return Some(CardBatch {
                total,
                fee,
                what: match set {
                    [a] => a.1.clone(),
                    [a, b] => format!("{} y {}", a.1, b.1),
                    _ => format!(
                        "{} cobros del {} al {}",
                        set.len(),
                        fecha(&set[0].0),
                        fecha(&set[set.len() - 1].0)
                    ),
                },
            });
        }
    }
    None
}

/// Datos para sugerir con qué conciliar cada movimiento pendiente.
struct SuggestCtx {
    cands: Vec<Candidate>,
    /// (uid de la venta, número, cliente, vencimiento, saldo, id del cliente)
    receivables: Vec<(String, String, String, String, i64, Option<i64>)>,
    /// (acción, uid, documento, proveedor, vencimiento, saldo, id del proveedor)
    payables: Vec<PayableCand>,
    categories: HashMap<String, (i64, String)>,
    /// Categorías por id (para las reglas de gasto).
    category_names: HashMap<i64, String>,
    /// (uid, nombre, id, canal) de las otras cuentas propias.
    others: Vec<(String, String, i64, Option<String>)>,
    /// Razón social y RUT del negocio (en minúsculas y sin tildes; RUT solo dígitos): un abono
    /// «de» la propia empresa es un retiro de Mercado Pago (D-BANCO-06).
    own_name: Option<String>,
    own_rut: Option<String>,
    rules: Vec<Rule>,
    parties: bank_rules::Parties,
    /// Ventas en borrador con cliente: (número, id del cliente, total).
    drafts: Vec<(String, i64, i64)>,
    /// Cobros por Webpay que Transbank todavía no abona: (fecha, número, monto), en orden.
    card: Vec<(String, String, i64)>,
}

impl SuggestCtx {
    fn load(conn: &Connection, account_id: i64) -> AppResult<Self> {
        let cands = open_candidates(conn, account_id)?;
        let receivables = {
            let mut stmt = conn.prepare(
                "SELECT s.uid, s.number, coalesce(c.name, 'Cliente ocasional'), r.due_date, sum(r.amount_minor - r.paid_minor), s.customer_id
                 FROM receivables r JOIN sales s ON s.id = r.sale_id LEFT JOIN customers c ON c.id = s.customer_id
                 WHERE r.status = 'abierta' AND s.commercial_state = 'efectuada' GROUP BY s.id",
            )?;
            stmt.query_map([], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?
        };
        let payables = {
            let mut stmt = conn.prepare(
                "SELECT b.source_type,
                    CASE b.source_type WHEN 'COM' THEN (SELECT uid FROM purchases WHERE id = b.source_id) ELSE (SELECT uid FROM expenses WHERE id = b.source_id) END,
                    CASE b.source_type WHEN 'COM' THEN (SELECT coalesce(supplier_doc_kind || ' ' || supplier_doc_number, number) FROM purchases WHERE id = b.source_id)
                                        ELSE (SELECT number || ' · ' || description FROM expenses WHERE id = b.source_id) END,
                    coalesce(v.name, ''), b.due_date, sum(b.amount_minor - b.paid_minor), b.supplier_id
                 FROM payables b LEFT JOIN suppliers v ON v.id = b.supplier_id
                 WHERE b.status = 'abierta' AND b.source_type IN ('COM', 'GAS') GROUP BY b.source_type, b.source_id",
            )?;
            stmt.query_map([], |r| {
                let st: String = r.get(0)?;
                Ok((
                    if st == "COM" {
                        "pagar_compra"
                    } else {
                        "pagar_gasto"
                    },
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?
        };
        let categories = {
            let mut stmt =
                conn.prepare("SELECT id, name FROM expense_categories WHERE archived_at IS NULL")?;
            stmt.query_map([], |r| {
                let name: String = r.get(1)?;
                Ok((fold(&name), (r.get::<_, i64>(0)?, name)))
            })?
            .collect::<Result<HashMap<_, _>, _>>()?
        };
        let others = {
            let mut stmt = conn.prepare("SELECT uid, name, id, channel FROM money_accounts WHERE id <> ?1 AND archived_at IS NULL ORDER BY name")?;
            stmt.query_map([account_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })?
            .collect::<Result<Vec<_>, _>>()?
        };
        let business = dbcore::get_setting(conn, "negocio")?.unwrap_or_default();
        let own_name = business
            .get("legal_name")
            .and_then(|v| v.as_str())
            .map(own_name_key)
            .filter(|n| n.len() >= 4);
        let own_rut = business
            .get("rut")
            .and_then(|v| v.as_str())
            .map(|r| {
                r.chars()
                    .filter(|c| c.is_ascii_alphanumeric())
                    .collect::<String>()
                    .to_lowercase()
            })
            .filter(|r| r.len() >= 7);
        let category_names = categories.values().cloned().collect();
        let drafts = {
            let mut st = conn.prepare(
                "SELECT number, customer_id, total_minor FROM sales
                  WHERE commercial_state IN ('borrador', 'aceptada') AND customer_id IS NOT NULL ORDER BY id DESC LIMIT 500",
            )?;
            st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
                .collect::<Result<Vec<_>, _>>()?
        };
        Ok(SuggestCtx {
            parties: bank_rules::Parties::load(conn)?,
            drafts,
            card: unsettled_card_payments(conn)?,
            cands,
            receivables,
            payables,
            categories,
            category_names,
            others,
            own_name,
            own_rut,
            rules: bank_rules::load(conn, true)?,
        })
    }

    /// El cliente o proveedor de la contraparte, por su RUT o su nombre completo.
    fn party_of(&self, facts: &Facts<'_>) -> Option<KnownParty> {
        // Transbank puede tener ficha de proveedor (por sus facturas), pero lo que abona son tus cobros.
        if facts.amount > 0 && channel_named(facts).is_some() {
            return None;
        }
        self.parties.find(facts.rut, facts.name, facts.amount > 0)
    }

    /// Lo que conviene saber de un pendiente y que ninguna sugerencia dice.
    fn hints(
        &self,
        facts: &Facts<'_>,
        party: Option<&KnownParty>,
        suggestions: &[Suggestion],
    ) -> Vec<String> {
        let money = crate::insight_ops::money;
        let mut out = Vec::new();
        if facts.amount > 0
            && self.channel_of_deposit(facts) == Some("transbank")
            && !self
                .others
                .iter()
                .any(|o| o.3.as_deref() == Some("transbank"))
        {
            out.push("Es un abono de Transbank por tus ventas con Webpay. Falta la cuenta «Transbank»: al pasar esos cobros a su canal se crea, y el abono es un traspaso desde ella, menos la comisión".into());
        }
        let Some(p) = party.filter(|p| p.kind == "cliente" && facts.amount > 0) else {
            return out;
        };
        let sure = suggestions
            .iter()
            .any(|s| s.score >= 85 && matches!(s.action.as_str(), "cobrar" | "vincular"));
        if sure {
            return out;
        }
        let owes: Vec<String> = self
            .receivables
            .iter()
            .filter(|r| r.5 == Some(p.id))
            .map(|r| format!("{} debe {}{}", r.1, money(r.4), gap(facts.amount - r.4)))
            .take(5)
            .collect();
        let drafts: Vec<String> = self
            .drafts
            .iter()
            .filter(|d| d.1 == p.id)
            .map(|d| {
                format!(
                    "{} (borrador) por {}{}",
                    d.0,
                    money(d.2),
                    gap(facts.amount - d.2)
                )
            })
            .take(5)
            .collect();
        let how = if p.by_rut {
            "el RUT es de"
        } else {
            "el nombre es de"
        };
        out.push(if owes.is_empty() && drafts.is_empty() {
            format!(
                "{how} tu cliente {}, que no tiene ventas por cobrar ni borradores en NÚCLEO",
                p.name
            )
        } else {
            format!(
                "{how} tu cliente {}: {}",
                p.name,
                owes.into_iter()
                    .chain(drafts)
                    .collect::<Vec<_>>()
                    .join("; ")
            )
        });
        out
    }

    fn suggest(
        &self,
        date: &str,
        reference: Option<&str>,
        facts: &Facts<'_>,
        party: Option<&KnownParty>,
    ) -> Vec<Suggestion> {
        let amount = facts.amount;
        let is_customer =
            |id: &Option<i64>| party.is_some_and(|p| p.kind == "cliente" && Some(p.id) == *id);
        let is_supplier =
            |id: &Option<i64>| party.is_some_and(|p| p.kind == "proveedor" && Some(p.id) == *id);
        // Para reconocer nombres se mira la glosa junto con quién transfirió y su comentario.
        let seen = format!(
            "{} {} {}",
            facts.description,
            facts.name.unwrap_or(""),
            facts.comment.unwrap_or("")
        );
        let desc = seen.as_str();
        let d = date_ord(date).unwrap_or(0);
        let mut out = Vec::new();
        for c in &self.cands {
            // Un cobro ya anotado que difiere en unos pesos es el mismo si además calza quién pagó.
            let off = amount - c.4;
            let rounded = off != 0
                && off.abs() <= ROUNDING
                && amount > 0
                && c.0 == "pago"
                && (party.is_some_and(|p| c.5.ends_with(&format!(" · {}", p.name)))
                    || name_hit(desc, c.5.split_once(" · ").map_or("", |x| x.1)));
            if off != 0 && !rounded {
                continue;
            }
            let diff = (date_ord(&c.3).unwrap_or(d) - d).abs();
            if diff > 30 {
                continue;
            }
            let mut score = 95 - diff * 4 - if rounded { 3 } else { 0 };
            if reference
                .is_some_and(|r| !r.is_empty() && !c.6.is_empty() && fold(&c.6).contains(&fold(r)))
            {
                score += 10;
            }
            out.push(Suggestion {
                action: if c.0 == "pago" {
                    "vincular"
                } else {
                    "vincular_traspaso"
                }
                .into(),
                target_uid: Some(c.2.clone()),
                label: c.5.clone(),
                detail: format!(
                    "Registrado el {} · ya está en NÚCLEO{}",
                    fecha(&c.3),
                    if rounded {
                        format!(
                            " por {}: la diferencia de {} es redondeo y queda como corrección de la cuenta",
                            crate::insight_ops::money(c.4),
                            crate::insight_ops::money(off.abs())
                        )
                    } else {
                        String::new()
                    }
                ),
                score: score.clamp(30, 100),
                category_id: None,
                category: None,
                rule: None,
                tax_included: None,
                note: None,
                fee_minor: None,
            });
        }
        if amount > 0 {
            for (uid, number, party, due, pending, cid) in
                self.receivables.iter().filter(|r| r.4 == amount)
            {
                let payer = is_customer(cid);
                let hit = payer || name_hit(desc, party);
                let kind = !hit && same_kind(desc, party);
                out.push(Suggestion {
                    action: "cobrar".into(),
                    target_uid: Some(uid.clone()),
                    label: format!("Cobro de {number} · {party}"),
                    detail: format!(
                        "Por cobrar {} · vence el {}{}",
                        crate::insight_ops::money(*pending),
                        fecha(due),
                        if payer {
                            " · el monto es exacto y quien transfiere es el cliente"
                        } else if hit {
                            " · el monto es exacto y el nombre aparece en el banco"
                        } else {
                            " · el monto es exacto; el banco no muestra su nombre"
                        }
                    ),
                    score: if payer {
                        94
                    } else if hit {
                        85
                    } else if kind {
                        74
                    } else {
                        60
                    },
                    category_id: None,
                    category: None,
                    rule: None,
                    tax_included: None,
                    note: None,
                    fee_minor: None,
                });
            }
            // Un abono menor que lo adeudado (primera transferencia con tope, pago en cuotas): se
            // propone solo si quien transfiere es el cliente de la venta.
            for (uid, number, party, due, pending, cid) in self
                .receivables
                .iter()
                .filter(|r| r.4 > amount && (is_customer(&r.5) || name_hit(desc, &r.2)))
            {
                let payer = is_customer(cid);
                let left = *pending - amount;
                out.push(Suggestion {
                    action: "cobrar".into(),
                    target_uid: Some(uid.clone()),
                    label: format!("Abono a {number} · {party}"),
                    detail: format!(
                        "Por cobrar {} · vence el {} · {} · {} (quedarían {})",
                        crate::insight_ops::money(*pending),
                        fecha(due),
                        if payer {
                            "quien transfiere es el cliente"
                        } else {
                            "el nombre aparece en el banco"
                        },
                        if left <= ROUNDING {
                            "difiere en unos pesos: parece redondeo"
                        } else {
                            "sería un abono parcial"
                        },
                        crate::insight_ops::money(left)
                    ),
                    score: match (payer, left <= ROUNDING) {
                        (_, true) => 84,
                        (true, false) => 76,
                        (false, false) => 70,
                    },
                    category_id: None,
                    category: None,
                    rule: None,
                    tax_included: None,
                    note: None,
                    fee_minor: None,
                });
            }
        } else {
            for (kind, uid, doc, party, due, pending, sid) in
                self.payables.iter().filter(|p| p.5 == -amount)
            {
                let hit = is_supplier(sid) || (!party.is_empty() && name_hit(desc, party));
                out.push(Suggestion {
                    action: (*kind).into(),
                    target_uid: Some(uid.clone()),
                    label: format!(
                        "Pago de {doc}{}",
                        if party.is_empty() {
                            String::new()
                        } else {
                            format!(" · {party}")
                        }
                    ),
                    detail: format!(
                        "Por pagar {} · vence el {}{}",
                        crate::insight_ops::money(*pending),
                        fecha(due),
                        if hit {
                            " · el nombre aparece en el banco"
                        } else {
                            ""
                        }
                    ),
                    score: if hit { 85 } else { 60 },
                    category_id: None,
                    category: None,
                    rule: None,
                    tax_included: None,
                    note: None,
                    fee_minor: None,
                });
            }
            let guess = guess_category(desc).and_then(|g| self.categories.get(&fold(g)).cloned());
            out.push(Suggestion {
                action: "gasto".into(),
                target_uid: None,
                label: match &guess {
                    Some((_, n)) => format!("Registrar gasto: {n}"),
                    None => "Registrar como gasto".into(),
                },
                detail: if guess.is_some() {
                    "Categoría sugerida por la descripción del banco".into()
                } else {
                    "Elige la categoría".into()
                },
                score: if guess.is_some() { 55 } else { 25 },
                category_id: guess.as_ref().map(|g| g.0),
                category: guess.map(|g| g.1),
                rule: None,
                tax_included: None,
                note: None,
                fee_minor: None,
            });
        }
        let lower = fold(desc);
        let transfer_like = [
            "traspaso",
            "transferencia entre",
            "tef propia",
            "cuenta propia",
            "giro cajero",
            "deposito efectivo",
            "retiro",
        ]
        .iter()
        .any(|k| lower.contains(k));
        let channel_in = if amount > 0 {
            self.channel_of_deposit(facts)
        } else {
            None
        };
        for (uid, name, _, channel) in &self.others {
            let from_channel = channel_in.is_some() && channel.as_deref() == channel_in;
            let card = (from_channel && channel_in == Some("transbank"))
                .then(|| card_batch(&self.card, date, amount))
                .flatten();
            out.push(Suggestion {
                action: "traspaso".into(),
                target_uid: Some(uid.clone()),
                label: format!("Traspaso {} {name}", if amount > 0 { "desde" } else { "a" }),
                detail: if let Some(b) = &card {
                    format!(
                        "Transbank abona {} ({}) menos {} de comisión: no es una venta nueva",
                        crate::insight_ops::money(b.total),
                        b.what,
                        crate::insight_ops::money(b.fee)
                    )
                } else if let Some(p) = party.filter(|_| !from_channel) {
                    format!(
                        "Ojo: {} es tu {}, no una cuenta tuya: sería un {}",
                        p.name,
                        p.kind,
                        if p.kind == "cliente" { "cobro" } else { "pago" }
                    )
                } else if from_channel {
                    format!(
                        "Lo que {} te abona de tus cobros: no es una venta nueva",
                        crate::channel_ops::channel_label(channel_in.unwrap_or_default())
                    )
                } else {
                    "Movimiento entre tus propias cuentas".into()
                },
                score: if from_channel {
                    92
                } else if party.is_some() {
                    5
                } else if transfer_like {
                    70
                } else {
                    15
                },
                category_id: None,
                category: None,
                rule: None,
                tax_included: None,
                note: None,
                fee_minor: card.map(|b| b.fee).filter(|f| *f > 0),
            });
        }
        self.apply_rules(facts, party, channel_in, &mut out);
        out.sort_by_key(|x| std::cmp::Reverse(x.score));
        out.truncate(6);
        out
    }
}

impl SuggestCtx {
    /// Canal que abona este movimiento: Transbank (abonos de Webpay) o Mercado Pago (retiros, que
    /// el banco muestra como transferencia de la propia empresa) (D-BANCO-06).
    fn channel_of_deposit(&self, facts: &Facts<'_>) -> Option<&'static str> {
        if let Some(c) = channel_named(facts) {
            return Some(c);
        }
        let rut = facts.rut.map(|r| {
            r.chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .collect::<String>()
                .to_lowercase()
        });
        let own_rut = matches!((&rut, &self.own_rut), (Some(a), Some(b)) if a == b);
        let own_name = self.own_name.as_ref().is_some_and(|n| {
            [facts.name, Some(facts.description)]
                .into_iter()
                .flatten()
                .any(|x| mentions_own(&own_name_key(x), n))
        });
        (own_rut || own_name).then_some("mercadopago")
    }

    /// Las reglas (manuales y aprendidas) suben la sugerencia que corresponde o agregan la que falta.
    /// Una aprendida que propone un traspaso con un cliente o proveedor no se usa (D-BANCO-08).
    fn apply_rules(
        &self,
        facts: &Facts<'_>,
        party: Option<&KnownParty>,
        channel_in: Option<&'static str>,
        out: &mut Vec<Suggestion>,
    ) {
        let amount = facts.amount;
        // Solo la mejor regla de cada tipo: dos reglas de cliente distintas no se suman.
        let mut done: HashSet<&str> = HashSet::new();
        // La cuenta del canal que abona, si existe: manda sobre cualquier regla de traspaso anterior.
        let channel_account = self
            .others
            .iter()
            .find(|o| channel_in.is_some() && o.3.as_deref() == channel_in)
            .map(|o| o.2);
        for r in bank_rules::matching(&self.rules, facts) {
            if r.action == "traspaso" {
                let learned = r.origin == "aprendida";
                let wrong_party = learned && (party.is_some() || self.parties.of_rule(r).is_some());
                let wrong_account = match channel_account {
                    Some(id) => r.account_id != Some(id),
                    None => channel_in.is_some() && learned,
                };
                if wrong_party || wrong_account {
                    continue;
                }
            }
            if !done.insert(r.action.as_str()) {
                continue;
            }
            let base = if r.origin == "manual" { 92 } else { 88 };
            let tag = Some(r.name.clone());
            match r.action.as_str() {
                "cliente" if amount > 0 => {
                    for (uid, number, party, due, pending, cid) in &self.receivables {
                        if *cid != r.customer_id || *pending < amount {
                            continue;
                        }
                        let exact = *pending == amount;
                        match out
                            .iter_mut()
                            .find(|s| s.action == "cobrar" && s.target_uid.as_deref() == Some(uid))
                        {
                            Some(s) => {
                                s.score = 96;
                                s.rule = tag.clone();
                            }
                            None => out.push(Suggestion {
                                action: "cobrar".into(),
                                target_uid: Some(uid.clone()),
                                label: format!("Cobro de {number} · {party}"),
                                detail: format!(
                                    "Por cobrar {} · vence el {}{}",
                                    crate::insight_ops::money(*pending),
                                    fecha(due),
                                    if exact {
                                        ""
                                    } else {
                                        " · sería un abono parcial"
                                    }
                                ),
                                score: if exact { 96 } else { 72 },
                                category_id: None,
                                category: None,
                                rule: tag.clone(),
                                tax_included: None,
                                note: None,
                                fee_minor: None,
                            }),
                        }
                    }
                }
                "proveedor" if amount < 0 => {
                    for (kind, uid, doc, party, due, pending, sid) in &self.payables {
                        if *sid != r.supplier_id || *pending < -amount {
                            continue;
                        }
                        let exact = *pending == -amount;
                        match out
                            .iter_mut()
                            .find(|s| s.action == *kind && s.target_uid.as_deref() == Some(uid))
                        {
                            Some(s) => {
                                s.score = 96;
                                s.rule = tag.clone();
                            }
                            None => out.push(Suggestion {
                                action: (*kind).into(),
                                target_uid: Some(uid.clone()),
                                label: format!("Pago de {doc} · {party}"),
                                detail: format!(
                                    "Por pagar {} · vence el {}{}",
                                    crate::insight_ops::money(*pending),
                                    fecha(due),
                                    if exact {
                                        ""
                                    } else {
                                        " · sería un pago parcial"
                                    }
                                ),
                                score: if exact { 96 } else { 72 },
                                category_id: None,
                                category: None,
                                rule: tag.clone(),
                                tax_included: None,
                                note: None,
                                fee_minor: None,
                            }),
                        }
                    }
                }
                "gasto" if amount < 0 => {
                    let Some(cat) = r.category_id else { continue };
                    let Some(name) = self.category_names.get(&cat) else {
                        continue;
                    };
                    out.retain(|s| s.action != "gasto");
                    out.push(Suggestion {
                        action: "gasto".into(),
                        target_uid: None,
                        label: format!("Registrar gasto: {name}"),
                        detail: "Así lo indica una regla de conciliación".into(),
                        score: base,
                        category_id: Some(cat),
                        category: Some(name.clone()),
                        rule: tag,
                        tax_included: r.tax_included,
                        note: None,
                        fee_minor: None,
                    });
                }
                "traspaso" => {
                    let Some((uid, _, _, _)) =
                        self.others.iter().find(|o| Some(o.2) == r.account_id)
                    else {
                        continue;
                    };
                    if let Some(s) = out
                        .iter_mut()
                        .find(|s| s.action == "traspaso" && s.target_uid.as_deref() == Some(uid))
                    {
                        s.score = base;
                        s.rule = tag;
                    }
                }
                "ignorar" => out.push(Suggestion {
                    action: "ignorar".into(),
                    target_uid: None,
                    label: "Ignorar este movimiento".into(),
                    detail: r.note.clone().unwrap_or_default(),
                    score: base,
                    category_id: None,
                    category: None,
                    rule: tag,
                    tax_included: None,
                    note: r.note.clone(),
                    fee_minor: None,
                }),
                _ => {}
            }
        }
    }
}

fn fecha(d: &str) -> String {
    if d.len() == 10 {
        format!("{}-{}-{}", &d[8..10], &d[5..7], &d[..4])
    } else {
        d.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn categoria_por_descripcion() {
        assert_eq!(
            guess_category("COMPRA COPEC LOS LAGOS 1234"),
            Some("Combustible")
        );
        assert_eq!(
            guess_category("PAC ENTEL PCS"),
            Some("Internet y telefonía")
        );
        assert_eq!(
            guess_category("Comisión mantención cuenta"),
            Some("Comisiones bancarias")
        );
        assert_eq!(
            guess_category("PAGO TESORERIA GENERAL"),
            Some("Pago de impuestos (F29)")
        );
        assert_eq!(
            guess_category("PAGO CONTRIBUCIONES TESORERIA"),
            Some("Impuestos y contribuciones")
        );
        assert_eq!(
            guess_category("PAGO CUOTA CREDITO 004"),
            Some("Cuota de crédito: capital")
        );
        assert_eq!(guess_category("Transferencia a Juan Pérez"), None);
    }

    #[test]
    fn nombres_y_huella() {
        assert!(name_hit(
            "TRANSF DE CLINICA LOS LAGOS SPA",
            "Clínica Los Lagos SpA"
        ));
        assert!(!name_hit("TRANSF DE PEDRO", "Comercial Ltda"));
        // El banco corta el nombre.
        assert!(name_hit(
            "Pago recibido de servicio agricol",
            "SERVICIO AGRICOLA Y GANADERO"
        ));
        // Las palabras genéricas no dicen quién pagó.
        for (d, n) in [
            (
                "Transferencia recibida de Servicios De Ingenieria Norte",
                "SERVICIO DE SALUD DEL VALLE",
            ),
            (
                "Transferencia recibida de Corporacion De Artes",
                "CORPORACION MUNICIPAL DE EDUCACION",
            ),
            (
                "Transferencia recibida de Empresa Ejemplo Chile Spa",
                "UNIVERSIDAD DEL SUR DE CHILE",
            ),
            (
                "Pago recibido de ilustre municipa",
                "ILUSTRE MUNICIPALIDAD DE SAN JUAN",
            ),
        ] {
            assert!(!name_hit(d, n), "{d} no nombra a {n}");
        }
        assert!(same_kind(
            "Pago recibido de ilustre municipa",
            "I MUNICIPALIDAD DE SAN JUAN"
        ));
        assert!(name_hit(
            "Transferencia de Comercial Chile Limitada",
            "Comercial Chile Ltda"
        ));
        let l = StatementLineInput {
            date: "2026-10-01".into(),
            description: "Pago  ENTEL".into(),
            reference: None,
            amount_minor: -9990,
            balance_minor: None,
            ..Default::default()
        };
        assert_eq!(fingerprint(&l, 0), "2026-10-01|-9990|pago entel||0");
    }
}
