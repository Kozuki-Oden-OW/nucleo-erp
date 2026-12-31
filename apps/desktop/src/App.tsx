import { useCallback, useEffect, useRef, useState } from "react";
import {
  BackendProvider, createDemoBackend, defaultBackend, errorMessage, useBackend, type AppInfo, type Backend, type CreatedCompany,
  type PurchaseOrderDetail, type QuoteDetail, type SaleDetail, type SessionInfo,
} from "./data";
import { PrefsProvider } from "./lib/prefs";
import { agentWork, veil, watchIdle } from "./lib/activity";
import { rememberWorkMode, workModeBeforeReload } from "./lib/reload";
import { SessionProvider, useSession } from "./lib/session";
import { FilePlus2, PackagePlus, ShoppingBag, UserPlus } from "lucide-react";
import { formatMoney } from "./lib/format";
import { Login } from "./screens/Login";
import { OfficeConnect } from "./screens/Office";
import { OfficeUpdate } from "./screens/OfficeUpdate";
import { isOfficeMode, office, setOfficeMode } from "./data/tauri";
import type { OfficeView } from "./data";
import { Documents } from "./screens/documentos/Documents";
import { Agentes } from "./screens/agentes/Agentes";
import { navigate, useRoute, type Route } from "./lib/router";
import { AppShell } from "./shell/AppShell";
import { Dashboard } from "./screens/Dashboard";
import { Onboarding } from "./screens/Onboarding";
import { Proximamente } from "./screens/Proximamente";
import { RecoveryKey } from "./screens/RecoveryKey";
import { Customers } from "./screens/clientes/Customers";
import { Crecer } from "./screens/clientes/Crecer";
import { Recados } from "./screens/Recados";
import { Comex } from "./screens/comex/Comex";
import { Impuestos } from "./screens/impuestos/Impuestos";
import { Remuneraciones } from "./screens/remuneraciones/Remuneraciones";
import { LiquidacionRoute } from "./screens/remuneraciones/Liquidacion";
import { FiniquitoRoute } from "./screens/remuneraciones/Finiquito";
import { Analisis } from "./screens/analisis/Analisis";
import { Promotions } from "./screens/promociones/Promotions";
import { Shipments } from "./screens/envios/Shipments";
import { IaBox } from "./screens/asistente/IaBox";
import { OrderDesk } from "./screens/pedidos/OrderDesk";
import { ImportEditLoader, ImportEditor } from "./screens/comex/ImportEditor";
import { ImportView } from "./screens/comex/ImportView";
import { Purchases } from "./screens/compras/Purchases";
import { BuyEditor } from "./screens/compras/BuyEditor";
import { PoView } from "./screens/compras/PoView";
import { PurchaseView } from "./screens/compras/PurchaseView";
import { Inventory } from "./screens/inventario/Inventory";
import { ProductStock } from "./screens/inventario/ProductStock";
import { StockDocEditor } from "./screens/inventario/StockDocEditor";
import { StockEntryEditor } from "./screens/inventario/StockEntryEditor";
import { CountEditor } from "./screens/inventario/CountEditor";
import { Config } from "./screens/config/Config";
import { SiiStart } from "./screens/impuestos/SiiStart";
import { Money } from "./screens/dinero/Money";
import { ExpenseView } from "./screens/dinero/Expenses";
import { Gastos } from "./screens/gastos/Gastos";
import { Products } from "./screens/productos/Products";
import { DocEditor } from "./screens/ventas/DocEditor";
import { DocChooser } from "./screens/ventas/DocChooser";
import { QuoteView } from "./screens/ventas/QuoteView";
import { SaleView } from "./screens/ventas/SaleView";
import { SalesList } from "./screens/ventas/SalesList";
import { Button, EmptyState, Notice, Spinner } from "./ui/kit";
import { ToastProvider } from "./ui/overlay";
import { AgentHost } from "./agent/host";
import { AssistantClock } from "./assistant/Clock";
import { AssistantDock } from "./assistant/Dock";
import { Asistente } from "./screens/asistente/Asistente";
import { Memoria } from "./screens/asistente/Memoria";
import { Respuestas } from "./screens/asistente/Respuestas";

export function App() {
  const [backend, setBackend] = useState<Backend>(defaultBackend);
  return (
    <PrefsProvider>
      <BackendProvider backend={backend}>
        <ToastProvider>
          <AgentHost key={`agent-${backend.kind}`} />
          <Root key={backend.kind} onDemo={backend.kind === "tauri" ? () => setBackend(createDemoBackend()) : undefined} />
        </ToastProvider>
      </BackendProvider>
    </PrefsProvider>
  );
}

function Root({ onDemo }: { onDemo?: () => void }) {
  const backend = useBackend();
  const route = useRoute();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [pendingKey, setPendingKey] = useState<CreatedCompany | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  // Bloqueada por inactividad con las respuestas automáticas encendidas: la sesión sigue, la pantalla no.
  const [veiled, setVeiled] = useState(() => veil.on());
  const cover = (v: boolean) => { veil.set(v); setVeiled(v); if (!v && veiled) void backend.browserCover(false, false).catch(() => undefined); };
  // Una marca que quedó de antes no puede dejar a Claude fuera de una sesión sin claves o ya cerrada.
  const stale = !!session && veiled && (session.login_required || session.login_users.length === 0);
  useEffect(() => { if (stale) { veil.set(false); setVeiled(false); void backend.browserCover(false, false).catch(() => undefined); } }, [stale, backend]);
  // Modo oficina: estado de la conexión con el computador central, mientras se muestra la entrada.
  const [officeView, setOfficeView] = useState<OfficeView | null>(null);
  const skipOffice = useRef(false);
  // Cuando Claude crea o cambia datos, las listas se recargan (un formulario a medio llenar no se toca).
  const [dataVersion, setDataVersion] = useState(0);
  useEffect(() => {
    const on = () => { if (!/\/(nueva|editar|ajuste|ingreso|transferencia)\b/.test(window.location.hash)) setDataVersion((v) => v + 1); };
    window.addEventListener("nucleo:datos", on);
    return () => window.removeEventListener("nucleo:datos", on);
  }, []);

  const load = useCallback(async (openUid?: string) => {
    try {
      if (isOfficeMode()) {
        // Conectado a la oficina: el negocio es el del central; solo se refresca la sesión.
        setSession(await backend.sessionInfo());
        return;
      }
      const i = await backend.appInfo();
      setInfo(i);
      // F5: la sesión sigue abierta en NÚCLEO (en este computador o en la oficina); se retoma tal cual,
      // sin volver a pedir la contraseña. Si la pantalla estaba bloqueada, sigue bloqueada.
      if (backend.kind === "tauri" && !openUid && !session) {
        const mode = workModeBeforeReload();
        if (mode === "oficina") {
          const st = await office.status().catch(() => null);
          if (st?.linked && st.username) {
            setOfficeMode(true);
            try {
              const s = await backend.sessionInfo();
              setInfo({ ...i, companies: [s.company] });
              setSession(s);
              return;
            } catch {
              setOfficeMode(false);
            }
          }
        } else if (mode === "local") {
          const s = await backend.sessionInfo().catch(() => null);
          const known = s ? i.companies.find((c) => c.uid === s.company.uid) : undefined;
          if (s && known) {
            setSession({ ...s, company: { ...s.company, created_at: known.created_at } });
            return;
          }
        }
      }
      if (backend.kind === "tauri" && !openUid && !session && !skipOffice.current) {
        const st = await office.status().catch(() => null);
        if (st?.linked) { setOfficeView(st); return; }
      }
      const launched = !openUid && !session ? await backend.launchCompany().catch(() => null) : null;
      const uid = openUid ?? session?.company.uid ?? (launched && i.companies.some((c) => c.uid === launched) ? launched : i.companies[0]?.uid);
      if (uid) setSession(await backend.openCompany(uid));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [backend, session?.company.uid]);

  // Para retomar la sesión si la persona aprieta F5.
  useEffect(() => { if (session) rememberWorkMode(isOfficeMode() ? "oficina" : "local"); }, [session]);

  // Carga inicial una sola vez al abrir la aplicación.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, []);

  if (error) return <div className="p-8"><Notice tone="danger">{error}</Notice></div>;
  if (!info) return <div className="p-8"><Spinner label="Abriendo NÚCLEO…" /></div>;
  if (officeView && !session) {
    return (
      <OfficeConnect
        status={officeView}
        onLogged={async () => {
          setOfficeMode(true);
          try {
            const s = await backend.sessionInfo();
            setInfo({ ...info, companies: [s.company] });
            setOfficeView(null);
            navigate("/inicio", { replace: true });
            setSession(s);
          } catch (e) {
            setOfficeMode(false);
            throw e;
          }
        }}
        onLocal={() => { skipOffice.current = true; setOfficeView(null); void load(); }}
      />
    );
  }
  if (pendingKey) {
    return <RecoveryKey recoveryKey={pendingKey.recovery_key} onDone={() => { const uid = pendingKey.company.uid; setPendingKey(null); navigate("/inicio", { replace: true }); void load(uid); }} />;
  }
  // Pasar a la oficina desde cualquier pantalla: se deja el negocio de este computador y se muestra la entrada.
  const onOffice = backend.kind === "tauri" && !isOfficeMode()
    ? () => { void office.status().then((st) => { setOfficeView(st); setSession(null); }).catch((e) => setError(errorMessage(e))); }
    : undefined;
  if (info.companies.length === 0 || !session) {
    return <Onboarding onCreated={setPendingKey} onDemo={onDemo} onOffice={onOffice} />;
  }
  const clock = !isOfficeMode() && <AssistantClock key="reloj" companyName={session.company.name} userName={session.user?.display_name || session.user?.username || "el dueño"} />;
  if (veiled && !session.login_required && session.login_users.length > 0) {
    return <>
      <Login info={info} session={session} locked onLogged={(s) => { cover(false); setSession(s); }} onSwitch={(uid) => { void backend.logout().catch(() => undefined).then(() => { cover(false); void load(uid); }); }} />
      {clock}
    </>;
  }
  if (session.login_required) {
    return <Login info={info} session={session} locked={locked} onLogged={(s) => { cover(false); setLocked(false); setSession(s); }} onSwitch={(uid) => void load(uid)} onOffice={onOffice} />;
  }

  return (
    <SessionProvider session={session} setSession={setSession}>
      <InactivityLock session={session} onLocked={(s) => { setLocked(true); setSession(s); }} onVeil={() => cover(true)} />
      {clock}
      <AppShell info={info} session={session} route={route} onSwitch={(uid) => { navigate("/inicio", { replace: true }); void load(uid); }} onCreated={setPendingKey} onOffice={onOffice}>
        {/* La clave incluye el negocio: al cambiar de empresa la pantalla se arma de nuevo con sus datos. */}
        <Screen key={`${session.company.uid}:${dataVersion}`} route={route} info={info} session={session} reload={() => void load()} />
      </AppShell>
      {!isOfficeMode() && <AssistantDock company={session.company.uid} onAssistantScreen={route.path[0] === "asistente"} path={route.path} />}
      {/* Conectado a la oficina: si el central tiene otra versión de NÚCLEO, se ofrece copiarla. */}
      {isOfficeMode() && backend.kind === "tauri" && <OfficeUpdate floating />}
    </SessionProvider>
  );
}

/**
 * Bloquea la pantalla tras N minutos sin uso, solo si el negocio usa contraseñas. Cuenta como uso el
 * mouse y el teclado en esta ventana, cada llamada de Claude y el Navegador de NÚCLEO (lib/activity.ts);
 * mientras Claude tiene una llamada en curso no se bloquea.
 */
function InactivityLock({ session, onLocked, onVeil }: { session: SessionInfo; onLocked: (s: SessionInfo) => void; onVeil: () => void }) {
  const backend = useBackend();
  const active = session.login_users.length > 0 && session.lock_minutes > 0;
  const cb = useRef({ onLocked, onVeil });
  cb.current = { onLocked, onVeil };
  useEffect(() => {
    if (!active) return;
    const lock = async () => {
      const auto = isOfficeMode() ? null : await backend.autoReplySettings().catch(() => null);
      if (auto && (auto.mail || auto.whatsapp) && auto.while_locked) {
        // El Navegador puede tener abierto el banco o el SII: con la pantalla bloqueada no queda a la vista.
        // Si no se puede tapar, se cierra la sesión como siempre: primero está la privacidad.
        if (await backend.browserCover(true, auto.whatsapp).then(() => true, () => false)) { cb.current.onVeil(); return; }
      }
      cb.current.onLocked(await backend.logout());
    };
    return watchIdle(session.lock_minutes * 60_000, () => { void lock().catch(() => {}); }, agentWork.busy);
  }, [active, session.lock_minutes, backend]);
  return null;
}

function Screen({ route, info, session, reload }: { route: Route; info: AppInfo; session: SessionInfo; reload: () => void }) {
  const backend = useBackend();
  const [section = "inicio", a, b] = route.path;
  const has = backend.features;

  switch (section) {
    case "asistente":
      // Trabaja con la llave, el navegador y los permisos del central: desde otro computador no se abre.
      if (isOfficeMode() && a !== "bandeja") return <EmptyState title="El asistente trabaja en el computador central">Ahí están la llave del modelo, el Navegador de NÚCLEO y los accesos autorizados. Desde este computador puedes usar Claude (Configuración → Claude).</EmptyState>;
      return a === "bandeja" ? <IaBox /> : a === "memoria" ? <Memoria tab={b} /> : a === "respuestas" ? <Respuestas route={route} /> : <Asistente />;
    case "agentes":
      return <Agentes route={route} />;
    case "inicio":
      return has.has("dashboard") ? <Dashboard session={session} /> : <DesktopHome session={session} />;
    case "ventas":
      if (!has.has("ventas")) return <Proximamente id="vender" />;
      if (a === "nueva") {
        // Lo primero es el documento (boleta, factura, guía o nota de crédito); después, su formulario.
        const doc = route.query.get("doc");
        if (route.query.get("tipo") === "FV") return <DocEditor key={route.raw} kind="FV" initialCustomerUid={route.query.get("cliente")} />;
        if (!doc) return <DocChooser customerUid={route.query.get("cliente")} />;
        return <DocEditor key={route.raw} kind="VEN" doc={doc === "boleta" || doc === "factura" || doc === "guia" ? doc : ""} initialCustomerUid={route.query.get("cliente")} />;
      }
      if (a && b === "editar") return <EditLoader kind="sale" uid={a} />;
      if (a) return <SaleView key={a} uid={a} creditNote={route.query.get("nc") === "1"} />;
      return <SalesList route={route} />;
    case "cotizaciones":
      if (!has.has("ventas")) return <Proximamente id="vender" />;
      if (a === "nueva") return <DocEditor key={route.raw} kind="COT" initialCustomerUid={route.query.get("cliente")} />;
      if (a && b === "editar") return <EditLoader kind="quote" uid={a} />;
      if (a) return <QuoteView key={a} uid={a} />;
      navigate("/ventas?tab=cotizaciones", { replace: true });
      return null;
    case "clientes":
      if (a === "nuevos") return <Crecer route={route} />;
      return <Customers route={route} />;
    case "recados":
      return <Recados />;
    case "productos":
      return has.has("productos") ? <Products route={route} /> : <Proximamente id="productos" />;
    case "compras":
      if (!has.has("compras")) return <Proximamente id="comprar" />;
      if (a === "oc" && b === "nueva") return <BuyEditor key={route.raw} mode="oc" supplierUid={route.query.get("proveedor")} />;
      if (a === "oc" && b && route.path[3] === "editar") return <PoEditLoader uid={b} />;
      if (a === "oc" && b) return <PoView key={b} uid={b} />;
      if (a === "doc" && b === "nueva") return <BuyEditor key={route.raw} mode="doc" supplierUid={route.query.get("proveedor")} orderUid={route.query.get("oc")} />;
      if (a === "doc" && b) return <PurchaseView key={b} uid={b} />;
      return <Purchases route={route} />;
    case "proveedores":
      navigate(a ? `/compras?tab=proveedores&ver=${a}` : "/compras?tab=proveedores", { replace: true });
      return null;
    case "inventario":
      if (!has.has("inventario")) return <Proximamente id="inventario" />;
      if (a === "producto" && b) return <ProductStock key={b} uid={b} />;
      if (a === "ajuste") return <CountEditor key="aju" />;
      if (a === "ingreso") return <StockEntryEditor key={route.raw} />;
      if (a === "transferencia") return <StockDocEditor key="tra" mode="transferencia" />;
      return <Inventory route={route} />;
    case "dinero":
      if (!has.has("dinero")) return <Proximamente id="dinero" />;
      if (a === "gasto" && b) { navigate(`/gastos/gasto/${b}`, { replace: true }); return null; }
      return <Money route={route} />;
    case "gastos":
      if (!has.has("gastos") || !has.has("dinero")) return <Proximamente id="gastos" />;
      if (a === "gasto" && b) return <ExpenseView key={b} uid={b} />;
      return <Gastos route={route} />;
    case "comex":
      if (!has.has("comex")) return <Proximamente id="comex" />;
      if (a === "importacion" && b === "nueva") return <ImportEditor key={route.raw} />;
      if (a === "importacion" && b && route.path[3] === "editar") return <ImportEditLoader key={b} uid={b} />;
      if (a === "importacion" && b) return <ImportView key={b} uid={b} />;
      return <Comex route={route} />;
    case "contabilidad":
      if (has.has("impuestos") && a === "inicio-sii") return <SiiStart />;
      return has.has("impuestos") ? <Impuestos route={route} /> : <Proximamente id="contabilidad" />;
    case "remuneraciones":
      if (!has.has("remuneraciones")) return <Proximamente id="remuneraciones" />;
      if (a === "finiquito" && b) return <FiniquitoRoute key={b} id={b} />;
      if (a === "liquidacion" && b) return <LiquidacionRoute key={route.raw} id={b} period={route.query.get("periodo")} />;
      return <Remuneraciones route={route} />;
    case "promociones":
      return has.has("promociones") ? <Promotions route={route} /> : <Proximamente id="promociones" />;
    case "pedidos":
      return has.has("ventas") ? <OrderDesk route={route} /> : <Proximamente id="pedidos" />;
    case "envios":
      return has.has("envios") ? <Shipments route={route} /> : <Proximamente id="envios" />;
    case "analisis":
      return has.has("reportes") ? <Analisis route={route} /> : <Proximamente id="analisis" />;
    case "config":
      return <Config route={route} info={info} session={session} onChanged={reload} />;
    case "documentos":
      return has.has("documentos") ? <Documents route={route} /> : <Proximamente id="documentos" />;
    case "proximamente":
      return <Proximamente id={a ?? ""} />;
    default:
      return <Proximamente id={section} />;
  }
}

function PoEditLoader({ uid }: { uid: string }) {
  const backend = useBackend();
  const [o, setO] = useState<PurchaseOrderDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { backend.purchaseOrder(uid).then(setO).catch((e) => setErr(errorMessage(e))); }, [backend, uid]);
  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!o) return <Spinner />;
  return <BuyEditor mode="oc" existing={o} />;
}

function EditLoader({ kind, uid }: { kind: "sale" | "quote"; uid: string }) {
  const backend = useBackend();
  const [doc, setDoc] = useState<SaleDetail | QuoteDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    (kind === "sale" ? backend.sale(uid) : backend.quote(uid)).then(setDoc).catch((e) => setErr(errorMessage(e)));
  }, [backend, kind, uid]);
  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!doc) return <Spinner />;
  const docKind = kind === "quote" ? "COT" : (doc as SaleDetail).doc_type;
  return <DocEditor kind={docKind} existing={doc} />;
}

/** Inicio del escritorio mientras el dashboard completo (Fase 12) no existe. */
function DesktopHome({ session }: { session: SessionInfo }) {
  const backend = useBackend();
  const { can } = useSession();
  const [stats, setStats] = useState<{ receivable: number; receivableCount: number; pendingDoc: number } | null>(null);
  const [payable, setPayable] = useState<{ total: number; count: number } | null>(null);
  const canSee = can("ventas.ver");
  const canBuy = can("compras.ver");
  useEffect(() => {
    if (!canSee) return;
    Promise.all([backend.listSales({ view: "por_cobrar" }), backend.listSales({ view: "pendientes_doc" })])
      .then(([r, d]) => setStats({ receivable: r.reduce((a, x) => a + x.total_minor - x.paid_minor, 0), receivableCount: r.length, pendingDoc: d.length }))
      .catch(() => setStats(null));
  }, [backend, canSee]);
  useEffect(() => {
    if (!canBuy || !backend.features.has("compras")) return;
    backend.listPurchases({ view: "por_pagar" }).then((r) => setPayable({ total: r.reduce((a, x) => a + x.total_minor - x.paid_minor, 0), count: r.length })).catch(() => setPayable(null));
  }, [backend, canBuy]);
  const card = "rounded-xl border border-line bg-surface p-4 text-left shadow-card";
  const label = "text-xs font-semibold uppercase tracking-wide text-muted";
  return (
    <div className="anim-in flex flex-col gap-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">{session.company.name}</h1>
        <p className="mt-1 text-sm text-muted">Tus datos están cifrados en este computador. El panel completo del dueño llega con la Fase 12.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {can("ventas.crear") && <Button icon={ShoppingBag} onClick={() => navigate("/ventas/nueva")}>Nueva venta</Button>}
        {can("ventas.crear") && <Button variant="secondary" icon={FilePlus2} onClick={() => navigate("/cotizaciones/nueva")}>Nueva cotización</Button>}
        {can("clientes.editar") && <Button variant="secondary" icon={UserPlus} onClick={() => navigate("/clientes?nuevo=1")}>Nuevo cliente</Button>}
        {can("productos.editar") && <Button variant="secondary" icon={PackagePlus} onClick={() => navigate("/productos?nuevo=1")}>Nuevo producto</Button>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <button className={card} onClick={() => navigate("/clientes")}><div className={label}>Clientes</div><div className="num mt-2 text-[22px] font-semibold">{session.customers}</div></button>
        {stats && (
          <button className={card} onClick={() => navigate("/ventas?tab=por_cobrar")}>
            <div className={label}>Dinero que te deben</div>
            <div className="num mt-2 text-[22px] font-semibold">{formatMoney(stats.receivable)}</div>
            <div className="mt-1 text-xs text-muted">{stats.receivableCount} ventas por cobrar</div>
          </button>
        )}
        {payable && (
          <button className={card} onClick={() => navigate("/compras?tab=por_pagar")}>
            <div className={label}>Dinero que debes</div>
            <div className="num mt-2 text-[22px] font-semibold">{formatMoney(payable.total)}</div>
            <div className="mt-1 text-xs text-muted">{payable.count} documentos de proveedores por pagar</div>
          </button>
        )}
        {stats && (
          <button className={card} onClick={() => navigate("/ventas?tab=pendientes_doc")}>
            <div className={label}>Pendientes de documentar</div>
            <div className={`num mt-2 text-[22px] font-semibold ${stats.pendingDoc > 0 ? "text-warning" : ""}`}>{stats.pendingDoc}</div>
            <div className="mt-1 text-xs text-muted">Ventas sin factura o boleta anotada</div>
          </button>
        )}
        <div className={card}><div className={label}>Auditoría</div><div className={`mt-2 text-[17px] font-semibold ${session.audit.ok ? "text-success" : "text-danger"}`}>{session.audit.ok ? `Íntegra (${session.audit.entries})` : "Alterada"}</div><div className="mt-1 text-xs text-muted">SQLCipher {session.cipher_version.split(" ")[0]}</div></div>
      </div>
      <Notice tone="info" title="Tus datos están en este computador">
        NÚCLEO no envía información a ningún servidor, no pide credenciales tributarias y funciona sin Internet. Crea respaldos periódicos
        desde Configuración → Respaldos.
      </Notice>
    </div>
  );
}
