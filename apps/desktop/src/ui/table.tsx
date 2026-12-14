// Tabla de datos con teclado (↑ ↓ Enter) y virtualización para listas grandes (100.000 filas).
// La barra para deslizarse hacia el lado va arriba de la tabla (a la vista sin bajar hasta el final).
// Las filas crecen con su contenido: una celda con tres líneas no se monta sobre la fila de abajo. En las
// listas virtualizadas el alto no se puede medir, así que lo entrega «rowHeight» (sin él, ROW_PX y se recorta).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cx } from "./kit";

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  align?: "left" | "right" | "center";
  width?: string; // ej. "8rem" o "1fr"
  className?: string;
}

const ROW_PX = 40;
const VIRTUAL_FROM = 150;

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onOpen,
  empty,
  maxHeight = "calc(100vh - 260px)",
  label,
  rowHeight,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onOpen?: (row: T) => void;
  empty?: ReactNode;
  maxHeight?: string;
  label: string;
  /** Alto en píxeles de una fila más alta que lo normal (varias líneas). Solo hace falta en listas largas. */
  rowHeight?: (row: T) => number;
}) {
  const [active, setActive] = useState(-1);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(600);
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const topBar = useRef<HTMLDivElement>(null);
  // Ancho del contenido y si sobrepasa la caja: entonces se muestra la barra lateral arriba.
  const [wide, setWide] = useState<{ content: number; overflow: boolean }>({ content: 0, overflow: false });
  const grid = useMemo(() => columns.map((c) => c.width ?? "minmax(10rem,1fr)").join(" "), [columns]);
  const virtual = rows.length > VIRTUAL_FROM;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      setViewH(el.clientHeight);
      const w = inner.current?.scrollWidth ?? 0;
      setWide((p) => (p.content === w && p.overflow === w > el.clientWidth + 1 ? p : { content: w, overflow: w > el.clientWidth + 1 }));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (inner.current) ro.observe(inner.current);
    measure();
    return () => ro.disconnect();
  }, []);

  // La barra de arriba mueve la tabla; la rueda con Shift (o el gesto lateral) mueve la barra.
  const onTopScroll = () => { if (box.current && topBar.current) box.current.scrollLeft = topBar.current.scrollLeft; };
  const onWheel = (e: React.WheelEvent) => {
    const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
    if (!dx || !topBar.current || !wide.overflow) return;
    topBar.current.scrollLeft += dx;
  };

  useEffect(() => { if (active >= rows.length) setActive(rows.length - 1); }, [rows.length, active]);

  // Lista virtualizada: dónde parte cada fila (tops[i]) y el alto total (tops[n]).
  const tops = useMemo(() => {
    if (!virtual) return null;
    const t = new Array<number>(rows.length + 1);
    t[0] = 0;
    for (let i = 0; i < rows.length; i++) t[i + 1] = t[i]! + (rowHeight ? Math.max(ROW_PX, Math.round(rowHeight(rows[i]!))) : ROW_PX);
    return t;
  }, [virtual, rows, rowHeight]);
  /** Primera fila cuyo final queda más abajo que «y». */
  const rowAt = (y: number) => {
    if (!tops) return 0;
    let lo = 0, hi = rows.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (tops[mid + 1]! <= y) lo = mid + 1; else hi = mid; }
    return lo;
  };
  const first = tops ? Math.max(0, rowAt(scrollTop) - 10) : 0;
  const last = tops ? Math.min(rows.length, rowAt(scrollTop + viewH) + 11) : rows.length;

  /** Posición y alto de una fila dentro de la lista (sin contar el encabezado). */
  function rowBox(n: number): { top: number; height: number } | null {
    if (tops) return { top: tops[n]!, height: tops[n + 1]! - tops[n]! };
    const el = box.current?.querySelector<HTMLElement>(`[role="row"][aria-rowindex="${n + 2}"]`);
    const head = box.current?.querySelector<HTMLElement>('[role="row"]');
    return el && head ? { top: el.offsetTop - head.offsetHeight, height: el.offsetHeight } : null;
  }

  function onKey(e: React.KeyboardEvent) {
    if (rows.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = e.key === "ArrowDown" ? Math.min(rows.length - 1, active + 1) : Math.max(0, active - 1);
      setActive(n);
      const el = box.current;
      const at = rowBox(n);
      if (el && at) {
        const top = at.top, bottom = top + at.height + 40;
        if (top < el.scrollTop) el.scrollTop = top;
        else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight;
      }
    } else if (e.key === "Enter" && active >= 0 && onOpen) {
      e.preventDefault();
      onOpen(rows[active]!);
    }
  }

  const alignCls = (a?: string) => (a === "right" ? "justify-end text-right" : a === "center" ? "justify-center text-center" : "");

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
    {wide.overflow && (
      <div ref={topBar} onScroll={onTopScroll} aria-hidden="true" className="overflow-x-auto overflow-y-hidden border-b border-line">
        <div style={{ width: wide.content, height: 1 }} />
      </div>
    )}
    <div
      ref={box}
      tabIndex={0}
      role="grid"
      aria-label={label}
      aria-rowcount={rows.length}
      onKeyDown={onKey}
      onWheel={onWheel}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      className="relative overflow-y-auto overflow-x-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
      style={{ maxHeight }}
    >
      <div ref={inner} className="min-w-max">
      <div
        role="row"
        className="sticky top-0 z-[1] grid border-b border-line bg-surface-2/95 px-4 text-xs font-semibold uppercase tracking-wide text-muted backdrop-blur"
        style={{ gridTemplateColumns: grid }}
      >
        {columns.map((c) => (
          <div key={c.key} role="columnheader" className={cx("flex items-center py-2.5 pr-3", alignCls(c.align))}>{c.header}</div>
        ))}
      </div>
      {rows.length === 0 ? (
        <div className="px-4 py-10 text-center text-sm text-muted">{empty ?? "Sin resultados."}</div>
      ) : (
        <div style={tops ? { height: tops[rows.length], position: "relative" } : undefined}>
          {rows.slice(first, last).map((r, i) => {
            const idx = first + i;
            return (
              <div
                key={rowKey(r)}
                role="row"
                aria-rowindex={idx + 2}
                aria-selected={idx === active}
                onClick={() => { setActive(idx); onOpen?.(r); }}
                className={cx(
                  "grid items-center border-b border-line px-4 text-sm last:border-b-0",
                  tops && "overflow-hidden",
                  onOpen && "cursor-pointer",
                  idx === active ? "bg-accent-soft/70" : "hover:bg-surface-2/70",
                )}
                style={{
                  gridTemplateColumns: grid,
                  ...(tops
                    ? { height: tops[idx + 1]! - tops[idx]!, position: "absolute", top: tops[idx], left: 0, right: 0 }
                    : { minHeight: ROW_PX }),
                }}
              >
                {columns.map((c) => (
                  <div key={c.key} role="gridcell" className={cx("flex min-w-0 items-center py-0.5 pr-3", alignCls(c.align), c.className)}>
                    <span className="truncate">{c.render(r)}</span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
      </div>
    </div>
    </div>
  );
}
