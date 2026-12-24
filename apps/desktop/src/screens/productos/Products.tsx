import { useEffect, useMemo, useState } from "react";
import { Boxes, Package, PackagePlus, Pencil, Search, Tags } from "lucide-react";
import { useBackend, errorMessage, type PriceHistoryRow, type Product, type ProductCategory, type StockPolicy } from "../../data";
import { EMPTY_COST_SHEET, gainOverCost, grossFromNet, marginOnSale, pctText, type CostSheet } from "../../data/costing";
import { CategoriesDrawer, CategoriesField, CostInput, PriceInput, StockPolicySelect, stockPolicyLabel, useTaxPpm } from "./parts";
import { useSession } from "../../lib/session";
import { formatDate, formatMoney, formatQty, parseQty } from "../../lib/format";
import { UNITS } from "../../data/catalogs";
import { navigate, type Route } from "../../lib/router";
import { Badge, Button, Checkbox, DefinitionList, EmptyState, Field, IconButton, Notice, PageHeader, Segmented, Select, Tabs } from "../../ui/kit";
import { Drawer, useToast } from "../../ui/overlay";
import { DataTable, type Column } from "../../ui/table";

type Filter = "todos" | "bajo" | "servicios";

export function Products({ route }: { route: Route }) {
  const backend = useBackend();
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Product[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const filter = (route.query.get("filtro") as Filter) || "todos";
  const viewing = route.query.get("ver");
  const creating = route.query.get("nuevo") === "1";
  const editing = route.query.get("editar") === "1";
  const catFilter = route.query.get("cat") ?? "";
  const managing = route.query.get("categorias") === "1";
  const { can } = useSession();
  const { taxPpm } = useTaxPpm();
  const [cats, setCats] = useState<ProductCategory[]>([]);
  useEffect(() => { backend.productCategories().then(setCats).catch(() => setCats([])); }, [backend, version]);
  const go = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(route.query);
    for (const [k, v] of Object.entries(patch)) { if (v) q.set(k, v); else q.delete(k); }
    const t = q.toString();
    navigate(t ? `/productos?${t}` : "/productos", { replace: true });
  };

  useEffect(() => {
    let alive = true;
    const tm = setTimeout(() => { backend.searchProducts(query).then((r) => alive && setRows(r)).catch((e) => setErr(errorMessage(e))); }, 90);
    return () => { alive = false; clearTimeout(tm); };
  }, [backend, query, version]);

  const shown = useMemo(() => rows.filter((p) => (filter === "todos" || (filter === "servicios" ? p.kind === "servicio" : p.kind === "producto" && p.on_hand_milli <= p.min_milli))
    && (!catFilter || (catFilter === "sin" ? !p.category_uid : p.category_uid === catFilter || p.extra_category_uids.includes(catFilter)))), [rows, filter, catFilter]);
  const low = rows.filter((p) => p.kind === "producto" && p.on_hand_milli <= p.min_milli).length;
  const product = viewing ? rows.find((p) => p.uid === viewing) : undefined;

  const cols: Column<Product>[] = [
    { key: "s", header: "Código", width: "7rem", render: (p) => <span className="font-mono text-[12.5px] text-muted">{p.sku}</span> },
    { key: "n", header: "Nombre", render: (p) => (
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate font-medium text-ink">{p.name}</span>
        {p.category && <span className="truncate text-[11.5px] text-muted">{[p.category, ...p.extra_categories].join(" · ")}</span>}
      </span>
    ) },
    { key: "k", header: "Stock", width: "9rem", align: "right", render: (p) => p.kind === "servicio" ? <Badge>Servicio</Badge> : (
      <span className={p.on_hand_milli <= p.min_milli ? "num font-medium text-danger" : "num"}>{formatQty(p.on_hand_milli)} {p.unit}</span>
    ) },
    { key: "p", header: taxPpm !== null ? "Precio neto" : "Precio", width: "8rem", align: "right", render: (p) => <span className="num">{formatMoney(p.price_minor)}</span> },
    ...(taxPpm !== null ? [{ key: "g", header: "Con IVA", width: "8rem", align: "right" as const, render: (p: Product) => (
      <span className="num text-muted">{p.taxable ? formatMoney(grossFromNet(p.price_minor, taxPpm)) : <span title="Exento de IVA">{formatMoney(p.price_minor)} ·&nbsp;ex.</span>}</span>
    ) }] : []),
    { key: "c", header: "Costo", width: "8rem", align: "right", render: (p) => <span className="num text-muted">{p.cost_e4 ? formatMoney(Math.round(p.cost_e4 / 10_000)) : "—"}</span> },
    { key: "m", header: <span title="Margen sobre la venta, sin IVA: (precio neto − costo) ÷ precio neto">Margen</span>, width: "5.5rem", align: "right", render: (p) => {
      const m = marginOnSale(p.price_minor, p.cost_e4 / 10_000);
      if (m === null) return <span className="text-faint">—</span>;
      return <span className={m < 0.15 ? "num text-warning" : "num text-success"}>{pctText(m, 0)}</span>;
    } },
    { key: "gc", header: <span title="Ganancia sobre el costo (lo invertido), sin IVA: (precio neto − costo) ÷ costo">Ganancia</span>, width: "6rem", align: "right", render: (p) => {
      const g = p.price_minor ? gainOverCost(p.price_minor, p.cost_e4 / 10_000) : null;
      if (g === null) return <span className="text-faint">—</span>;
      return <span className={g < 0.2 ? "num text-warning" : "num text-success"}>{pctText(g, 0)}</span>;
    } },
    ...(can("productos.editar") ? [{ key: "e", header: <span className="sr-only">Editar</span>, width: "3rem", align: "right" as const, render: (p: Product) => (
      <IconButton icon={Pencil} size={15} label={`Editar ${p.name}`} className="h-7 w-7 hover:text-accent"
        onClick={(e) => { e.stopPropagation(); go({ ver: p.uid, editar: "1", lista: "1" }); }} />
    ) }] : []),
  ];
  const fromList = route.query.get("lista") === "1";

  return (
    <div className="anim-in">
      <PageHeader
        title="Productos y servicios"
        subtitle="Precio, costo promedio, ganancia y stock en un solo lugar."
        actions={<>
          <Button variant="secondary" icon={Tags} onClick={() => go({ categorias: "1" })}>Categorías</Button>
          <Button icon={PackagePlus} onClick={() => navigate(`/productos?nuevo=1`)}>Nuevo producto</Button>
        </>}
      />
      <Tabs
        value={filter}
        onChange={(f) => go({ filtro: f === "todos" ? null : f, ver: null })}
        tabs={[{ value: "todos", label: "Todos", count: rows.length }, { value: "bajo", label: "Poco stock", count: low }, { value: "servicios", label: "Servicios" }]}
      />
      <div className="my-4 flex flex-wrap items-end gap-3">
        <Field aria-label="Buscar productos" leading={<Search size={15} />} placeholder="Nombre, código o categoría (ej. taladro 18v)" value={query} onChange={(e) => setQuery(e.target.value)} className="w-full max-w-md" />
        <Select aria-label="Filtrar por categoría" className="w-56" value={catFilter} onChange={(e) => go({ cat: e.target.value || null, ver: null })}
          options={[{ value: "", label: "Todas las categorías" }, ...cats.map((c) => ({ value: c.uid, label: `${c.name} (${c.product_count})` })), { value: "sin", label: "Sin categoría" }]} />
        <span className="pb-2 text-xs text-muted">Margen = ganancia ÷ precio neto · Ganancia = ganancia ÷ costo (sin IVA).</span>
      </div>
      {err && <Notice tone="danger">{err}</Notice>}
      <DataTable label="Productos" columns={cols} rows={shown} rowKey={(p) => p.uid} onOpen={(p) => go({ ver: p.uid })} empty={<EmptyState icon={Package} title="Sin productos en esta vista" />} />

      <NewProductDrawer open={creating} cats={cats} taxPpm={taxPpm} defaultCat={catFilter && catFilter !== "sin" ? catFilter : null}
        onManage={() => go({ categorias: "1" })} onClose={() => go({ nuevo: null })} onCreated={() => { setVersion((v) => v + 1); go({ nuevo: null }); }} />
      {product && editing && (
        <EditProductDrawer product={product} cats={cats} taxPpm={taxPpm} onClose={() => go({ editar: null, lista: null, ...(fromList ? { ver: null } : {}) })}
          onSaved={() => { setVersion((v) => v + 1); go({ editar: null, lista: null, ...(fromList ? { ver: null } : {}) }); }} />
      )}
      <CategoriesDrawer open={managing} onClose={() => go({ categorias: null })} categories={cats} products={rows}
        onChanged={(c) => { setCats(c); setVersion((v) => v + 1); }} />
      <Drawer open={!!product && !editing} onClose={() => go({ ver: null })} title={product?.name ?? ""} subtitle={product?.sku}>
        {product && (
          <div className="flex flex-col gap-6">
            <DefinitionList items={[
              { label: "Tipo", value: product.kind === "servicio" ? "Servicio" : "Producto" },
              { label: product.extra_categories.length ? "Categorías" : "Categoría", value: product.category
                ? <span className="flex flex-wrap gap-1.5">{[product.category, ...product.extra_categories].map((c, i) => <Badge key={c} tone={i === 0 ? "accent" : "neutral"}>{c}</Badge>)}</span>
                : <span className="text-muted">Sin categoría</span> },
              { label: "Unidad", value: product.unit },
              { label: taxPpm !== null ? "Precio de venta neto" : "Precio de venta", value: <span className="num">{formatMoney(product.price_minor)}</span> },
              ...(taxPpm !== null ? [{ label: "Precio con IVA", value: <span className="num">{product.taxable ? formatMoney(grossFromNet(product.price_minor, taxPpm)) : `${formatMoney(product.price_minor)} (exento)`}</span> }] : []),
              { label: "Costo promedio", value: <span className="num">{formatMoney(Math.round(product.cost_e4 / 10_000))}</span> },
              ...(product.cost_e4 > 0 && product.price_minor > 0 ? [{ label: "Margen sobre la venta", value: <span className="num">{pctText(marginOnSale(product.price_minor, product.cost_e4 / 10_000)!, 2)}</span> }] : []),
              ...(product.cost_e4 > 0 && product.price_minor > 0 ? [{ label: "Ganancia sobre el costo", value: <span className="num">{pctText(gainOverCost(product.price_minor, product.cost_e4 / 10_000)!, 2)} · {formatMoney(Math.round(product.price_minor - product.cost_e4 / 10_000))} por {product.unit}</span> }] : []),
              ...(product.kind === "producto" ? [
                { label: "Stock disponible", value: <span className="num">{formatQty(product.on_hand_milli)} {product.unit}</span> },
                { label: "Stock mínimo", value: <span className="num">{formatQty(product.min_milli)} {product.unit}</span> },
                { label: "Si no hay stock", value: stockPolicyLabel(product.stock_policy) },
              ] : []),
            ]} />
            {can("compras.ver") && <PriceHistory productUid={product.uid} />}
            {can("productos.editar") && <Button icon={Pencil} onClick={() => go({ editar: "1" })}>Editar producto</Button>}
            {product.kind === "producto" && backend.features.has("inventario") && can("inventario.ver") && (
              <Button variant="secondary" icon={Boxes} onClick={() => navigate(`/inventario/producto/${product.uid}`)}>Ver kárdex, bodegas y reposición</Button>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}

function marginNotice(price: number | null, cost: number | null) {
  if (!price || !cost) return null;
  const g = gainOverCost(price, cost)!;
  const m = marginOnSale(price, cost)!;
  return (
    <Notice tone={g < 0 ? "danger" : "info"}>
      <span className="block">Ganas <strong>{formatMoney(price - cost)}</strong> por unidad, sin IVA.</span>
      <span className="block">Margen sobre la venta: <strong>{pctText(m, 2)}</strong> · Ganancia sobre el costo: <strong>{pctText(g, 2)}</strong></span>
    </Notice>
  );
}

function NewProductDrawer({ open, onClose, onCreated, cats, taxPpm, defaultCat, onManage }: {
  open: boolean; onClose: () => void; onCreated: (p: Product) => void; cats: ProductCategory[]; taxPpm: number | null; defaultCat: string | null; onManage: () => void;
}) {
  const backend = useBackend();
  const toast = useToast();
  const [kind, setKind] = useState<"producto" | "servicio">("producto");
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [unit, setUnit] = useState("un");
  const [cat, setCat] = useState<string | null>(null);
  const [extraCats, setExtraCats] = useState<string[]>([]);
  const [price, setPrice] = useState<number | null>(null);
  const [taxable, setTaxable] = useState(true);
  const [cost, setCost] = useState<number | null>(null);
  const [sheet, setSheet] = useState<CostSheet | null>(null);
  const [stock, setStock] = useState("");
  const [policy, setPolicy] = useState<StockPolicy>("general");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setName(""); setSku(""); setPrice(null); setCost(null); setSheet(null); setStock(""); setPolicy("general"); setErr(null); setTaxable(true); setCat(defaultCat); setExtraCats([]); } }, [open, defaultCat]);
  useEffect(() => { setUnit(kind === "servicio" ? "sv" : "un"); }, [kind]);
  async function save() {
    const stockMilli = kind === "producto" && stock.trim() ? parseQty(stock) : 0;
    if (stockMilli === null) { setErr("Revisa el stock inicial: escribe solo números (ej. 12 o 2,5)."); return; }
    try {
      const p = await backend.addProduct({ name, sku: sku || undefined, unit, kind, price_minor: price ?? 0, cost_minor: cost ?? 0, taxable,
        initial_stock_milli: stockMilli || undefined, category_uid: cat, extra_category_uids: extraCats, cost_sheet: sheet, ...(kind === "producto" ? { stock_policy: policy } : {}) });
      toast("success", `${p.name} agregado.`);
      onCreated(p);
    } catch (e) { setErr(errorMessage(e)); }
  }
  return (
    <Drawer open={open} onClose={onClose} title="Nuevo producto o servicio" footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} disabled={!name.trim()}>Guardar</Button></>}>
      <div className="flex flex-col gap-4">
        <Segmented label="Tipo" value={kind} onChange={setKind} options={[{ value: "producto", label: "Producto (lleva stock)" }, { value: "servicio", label: "Servicio" }]} />
        <Field label="Nombre" value={name} onChange={(e) => setName(e.target.value)} data-autofocus />
        <div className="grid grid-cols-2 gap-4">
          <Field label="Código" optional value={sku} onChange={(e) => setSku(e.target.value)} placeholder="Se genera si lo dejas vacío" />
          <Select label="Unidad" value={unit} onChange={(e) => setUnit(e.target.value)} options={UNITS} />
        </div>
        <CategoriesField main={cat} extras={extraCats} onChange={(m, e) => { setCat(m); setExtraCats(e); }} categories={cats} onManage={onManage} />
        <PriceInput net={price} onNet={setPrice} taxPpm={taxPpm} taxable={taxable} />
        {taxPpm !== null && <Checkbox label="Afecto a IVA" hint="Desmárcalo si el producto o servicio está exento." checked={taxable} onChange={setTaxable} />}
        <CostInput cost={cost} onCost={setCost} sheet={sheet} onSheet={setSheet} taxPpm={taxPpm} unit={unit} />
        {kind === "producto" && (
          <Field label="Stock inicial" optional inputMode="decimal" value={stock} onChange={(e) => setStock(e.target.value)} suffix={unit}
            hint="Lo que tienes hoy en bodega. Después el stock se mueve solo con ventas y compras." className="max-w-[14rem]" inputClassName="text-right num" />
        )}
        {kind === "producto" && <StockPolicySelect value={policy} onChange={setPolicy} />}
        {marginNotice(price, cost)}
        {err && <Notice tone="danger">{err}</Notice>}
      </div>
    </Drawer>
  );
}

function EditProductDrawer({ product, onClose, onSaved, cats, taxPpm }: { product: Product; onClose: () => void; onSaved: () => void; cats: ProductCategory[]; taxPpm: number | null }) {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const [name, setName] = useState(product.name);
  const [sku, setSku] = useState(product.sku);
  const [unit, setUnit] = useState(product.unit);
  const [cat, setCat] = useState<string | null>(product.category_uid);
  const [extraCats, setExtraCats] = useState<string[]>(product.extra_category_uids);
  const [price, setPrice] = useState<number | null>(product.price_minor);
  const [taxable, setTaxable] = useState(product.taxable);
  const [min, setMin] = useState(product.min_milli ? formatQty(product.min_milli) : "");
  const [policy, setPolicy] = useState<StockPolicy>(product.stock_policy);
  const initialCost = Math.round(product.cost_e4 / 10_000);
  const [cost, setCost] = useState<number | null>(initialCost);
  const [sheet, setSheet] = useState<CostSheet | null>(product.cost_sheet);
  const [err, setErr] = useState<string | null>(null);
  const costs = can("costos.ver");
  // Con movimientos de stock el costo lo mueven las compras y los ajustes; si quedó en cero (nunca
  // se anotó), se puede completar una vez (D-COSTO-01).
  const locked = product.has_movements && product.cost_e4 > 0;
  async function save() {
    const minMilli = min.trim() ? parseQty(min) : 0;
    if (minMilli === null) { setErr("Revisa el stock mínimo: escribe solo números."); return; }
    try {
      await backend.updateProduct(product.uid, {
        name, sku, unit, price_minor: price ?? 0, taxable, min_milli: minMilli, category_uid: cat, extra_category_uids: extraCats, stock_policy: policy,
        ...(costs ? { cost_sheet: sheet ?? (product.cost_sheet ? EMPTY_COST_SHEET : null), cost_minor: !locked && !sheet && cost !== initialCost ? cost ?? 0 : null } : {}),
      });
      toast("success", "Producto actualizado.");
      onSaved();
    } catch (e) { setErr(errorMessage(e)); }
  }
  return (
    <Drawer open onClose={onClose} title="Editar producto" subtitle="El nuevo precio se usa en los documentos que crees desde ahora."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} disabled={!name.trim() || !sku.trim()}>Guardar cambios</Button></>}>
      <div className="flex flex-col gap-4">
        <Field label="Nombre" value={name} onChange={(e) => setName(e.target.value)} data-autofocus />
        <div className="grid grid-cols-2 gap-4">
          <Field label="Código" value={sku} onChange={(e) => setSku(e.target.value)} />
          <Select label="Unidad" value={unit} onChange={(e) => setUnit(e.target.value)} options={UNITS} />
        </div>
        <CategoriesField main={cat} extras={extraCats} onChange={(m, e) => { setCat(m); setExtraCats(e); }} categories={cats} />
        <PriceInput net={price} onNet={setPrice} taxPpm={taxPpm} taxable={taxable} />
        {taxPpm !== null && <Checkbox label="Afecto a IVA" hint="Desmárcalo si el producto o servicio está exento." checked={taxable} onChange={setTaxable} />}
        {costs && (locked ? (
          <div className="flex flex-col gap-2">
            <CostInput cost={initialCost} onCost={() => {}} sheet={null} onSheet={() => {}} taxPpm={taxPpm} unit={unit} disabled
              disabledText="Costo promedio actual. Ya tiene movimientos de stock: lo mueven las compras y los ajustes de inventario." />
            {product.cost_sheet && <p className="text-xs text-muted">Tiene una hoja de costo guardada como referencia.</p>}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <CostInput cost={cost} onCost={setCost} sheet={sheet} onSheet={setSheet} taxPpm={taxPpm} unit={unit} />
            {product.has_movements && <p className="text-xs text-warning">Este producto se vendió sin costo: anótalo y NÚCLEO completa el costo de esas ventas (la utilidad deja de estar inflada).</p>}
          </div>
        ))}
        {product.kind === "producto" && (
          <Field label="Stock mínimo" optional inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} suffix={unit}
            hint="Bajo este nivel el producto aparece en “Poco stock”." className="max-w-[14rem]" inputClassName="text-right num" />
        )}
        {product.kind === "producto" && <StockPolicySelect value={policy} onChange={setPolicy} />}
        {costs && marginNotice(price, locked ? initialCost : cost)}
        {err && <Notice tone="danger">{err}</Notice>}
      </div>
    </Drawer>
  );
}

function PriceHistory({ productUid }: { productUid: string }) {
  const backend = useBackend();
  const [rows, setRows] = useState<PriceHistoryRow[] | null>(null);
  useEffect(() => { backend.priceHistory(productUid).then(setRows).catch(() => setRows([])); }, [backend, productUid]);
  if (!rows) return null;
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-ink">Precios de compra</h3>
      {rows.length === 0 ? <p className="text-sm text-muted">Aún no hay compras de este producto.</p> : (
        <ul className="divide-y divide-line rounded-lg border border-line text-sm">
          {rows.slice(0, 8).map((r, i) => (
            <li key={i} className="flex items-center gap-3 px-3 py-2">
              <span className="num w-[5.5rem] shrink-0 text-muted">{formatDate(r.date)}</span>
              <span className="min-w-0 flex-1 truncate text-ink">{r.supplier_name}</span>
              <span className="font-mono text-[12px] text-muted">{r.document}</span>
              <span className="num w-20 text-right font-medium">{formatMoney(r.unit_price_minor)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
