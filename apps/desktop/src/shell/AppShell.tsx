// Estructura de pantalla (Blueprint §4.1): menú lateral, barra superior y área de trabajo.
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Bell, MessageSquareText, ChevronsLeft, ChevronsRight, FlaskConical, KeyRound, LogOut, Monitor, Moon, PanelLeft, Plus, Search, Sun,
} from "lucide-react";
import { useBackend, type AlertItem, type AppInfo, type AutoDone, type CreatedCompany, type SessionInfo } from "../data";
import { useToast } from "../ui/overlay";
import { listen } from "@tauri-apps/api/event";
import { AlertList } from "./AlertList";
import { applyAccent } from "../lib/accent";
import { CompanySwitcher } from "./CompanySwitcher";
import { useSession } from "../lib/session";
import { folderOf, siiArchiveRound } from "../lib/siiArchive";
import { navigate, type Route } from "../lib/router";
import { usePrefs, type Theme } from "../lib/prefs";
import { PROFILE_LABEL } from "../lib/format";
import { Button, cx, IconButton, Kbd, Segmented } from "../ui/kit";
import { CommandPalette } from "./CommandPalette";
import { NAV_FOOTER, hiddenNav, visibleNav, type NavItem } from "./nav";
import simbolo from "../assets/simbolo.png";

function isActive(item: NavItem, route: Route): boolean {
  const first = route.path[0] ?? "inicio";
  const target = item.href.split(/[/?]/).filter(Boolean)[0];
  if (item.id === "vender") return first === "ventas" || first === "cotizaciones";
  if (item.id === "config") return first === "config" && route.path[1] !== "negocio";
  if (item.id === "negocio") return first === "config" && route.path[1] === "negocio";
  return first === target;
}

export function AppShell({
  info,
  session,
  route,
  onSwitch,
  onCreated,
  onOffice,
  children,
}: {
  info: AppInfo;
  session: SessionInfo;
  route: Route;
  onSwitch: (uid: string) => void;
  onCreated?: (c: CreatedCompany) => void;
  /** Modo oficina: pasar a trabajar conectado al NÚCLEO del computador central. */
  onOffice?: () => void;
  children: ReactNode;
}) {
  const backend = useBackend();
  const { prefs, set } = usePrefs();
  const [palette, setPalette] = useState(false);
  const [alerts, setAlerts] = useState<AlertItem[] | null>(null);
  const [bell, setBell] = useState(false);
  // En pantallas angostas (notebooks de 1024–1280 px) el menú se contrae solo para dar espacio a las tablas.
  const [narrow, setNarrow] = useState(() => window.innerWidth < 1200);
  const [override, setOverride] = useState<boolean | null>(null);
  useEffect(() => {
    const on = () => { setNarrow(window.innerWidth < 1200); setOverride(null); };
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const collapsed = override ?? (prefs.sidebarCollapsed || narrow);
  const toggleSidebar = () => (narrow ? setOverride(!collapsed) : set({ sidebarCollapsed: !collapsed }));
  const profile = session.company.profile;
  const { can, setSession } = useSession();
  const items = visibleNav(profile, prefs.extraModules, can);
  const hidden = hiddenNav(profile, prefs.extraModules, can);
  const footer = NAV_FOOTER.filter((n) => !n.perm || can(n.perm));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "k") { e.preventDefault(); setPalette(true); }
      else if ((e.ctrlKey || e.metaKey) && k === "b") { e.preventDefault(); toggleSidebar(); }
      else if (e.altKey && k === "n" && backend.features.has("ventas")) { e.preventDefault(); navigate("/ventas/nueva"); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (!backend.features.has("dashboard")) return;
    backend.alerts().then(setAlerts).catch(() => setAlerts(null));
  }, [backend, route.raw]);

  // Lo que NÚCLEO hace solo (ronda de cobranza, informe por correo, cobros recurrentes): mientras el
  // programa está abierto pregunta cada pocos minutos «¿toca algo?». Lo que haga queda avisado aquí
  // y en la campana hasta que se cierre el programa.
  const toast = useToast();
  const [autoDone, setAutoDone] = useState<AutoDone[]>([]);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const done = await backend.autoRun();
        if (!alive || done.length === 0) return;
        setAutoDone((prev) => [...done, ...prev].slice(0, 12));
        for (const d of done) toast(d.tone, `${d.title}. ${d.detail}`);
        window.dispatchEvent(new Event("nucleo:datos"));
      } catch { /* se reintenta en la próxima vuelta */ }
    };
    const first = window.setTimeout(tick, 20_000);
    const every = window.setInterval(tick, 5 * 60_000);
    return () => { alive = false; window.clearTimeout(first); window.clearInterval(every); };
  }, [backend, session.company.uid, toast]);

  // Correos programados: los envía NÚCLEO solo (también con la pantalla bloqueada) y avisa aquí.
  useEffect(() => {
    if (backend.kind !== "tauri") return;
    let alive = true;
    let off: (() => void) | undefined;
    void listen<[number, number]>("nucleo://correos-programados", (e) => {
      const [sent, failed] = e.payload;
      toast(failed ? "warning" : "success", `${sent} correo${sent === 1 ? "" : "s"} programado${sent === 1 ? "" : "s"} enviado${sent === 1 ? "" : "s"}${failed ? `; ${failed} no salieron (revisa «Programados» en la Mesa de pedidos)` : ""}.`);
      window.dispatchEvent(new Event("nucleo:datos"));
    }).then((u) => { if (alive) off = u; else u(); });
    return () => { alive = false; off?.(); };
  }, [backend, toast]);

  // Agentes: el Director trabaja solo cada pocos minutos; cuando deja algo esperando a la persona
  // (o una misión avanzó), avisa aquí y las pantallas se refrescan.
  useEffect(() => {
    if (backend.kind !== "tauri") return;
    let alive = true;
    let off: (() => void) | undefined;
    let last = 0;
    void listen<number>("nucleo://agentes", (e) => {
      const pending = Number(e.payload) || 0;
      if (pending > last) toast("info", pending === 1 ? "Un agente espera tu aprobación (Agentes → Por aprobar)." : `${pending} cosas esperan tu aprobación (Agentes → Por aprobar).`);
      if (pending > last) void backend.windowAttention().catch(() => {});
      last = pending;
      window.dispatchEvent(new Event("nucleo:datos"));
    }).then((u) => { if (alive) off = u; else u(); });
    return () => { alive = false; off?.(); };
  }, [backend, toast]);

  // Documentos del SII: NÚCLEO consulta solo el estado de lo enviado y, apenas el SII acepta un
  // documento, guarda su PDF en la carpeta de facturas (Configuración → Facturación SII).
  const canSii = backend.features.has("ventas") && can("ventas.ver");
  useEffect(() => {
    if (backend.kind !== "tauri" || !canSii) return;
    let alive = true;
    let busy = false;
    const tick = async () => {
      if (busy || !alive) return;
      busy = true;
      try {
        const r = await siiArchiveRound(backend);
        if (!alive) return;
        for (const a of r.saved) toast("success", `El SII aceptó ${a.doc.tipo_nombre.toLowerCase()} N° ${a.doc.folio}: PDF guardado en ${folderOf(a.paths[0] ?? "")}.`);
        if (r.failed.length) toast("warning", `No se pudo guardar el PDF de ${r.failed.join("; ")}.`);
        for (const d of r.claimed) toast("danger", `${d.receptor} reclamó en el SII la factura N° ${d.folio}: ${(d.claim_text ?? "sin detalle").toLowerCase()}.`);
        if (r.checked || r.saved.length || r.claimed.length) window.dispatchEvent(new Event("nucleo:datos"));
      } catch { /* sin SII configurado o sin conexión: otra vuelta */ } finally { busy = false; }
    };
    const first = window.setTimeout(() => void tick(), 15_000);
    const every = window.setInterval(() => void tick(), 2 * 60_000);
    // Recién enviado al SII: se consulta antes, sin esperar la vuelta.
    const soon = () => window.setTimeout(() => void tick(), 45_000);
    window.addEventListener("nucleo:sii-enviado", soon);
    return () => { alive = false; window.clearTimeout(first); window.clearInterval(every); window.removeEventListener("nucleo:sii-enviado", soon); };
  }, [backend, canSii, session.company.uid, toast]);

  // Logo del negocio en el menú (se refresca al navegar, por ejemplo después de cambiarlo).
  const [logo, setLogo] = useState<string | null>(null);
  useEffect(() => {
    const load = () => {
      backend.business().then((b) => {
        setLogo(b.logo ?? null);
        applyAccent(b.accent);
        if ((prefs.companyAccents[session.company.uid] ?? null) !== (b.accent ?? null)) {
          const map = { ...prefs.companyAccents };
          if (b.accent) map[session.company.uid] = b.accent; else delete map[session.company.uid];
          set({ companyAccents: map });
        }
      }).catch(() => setLogo(null));
    };
    void backend.setWindowTitle(`NÚCLEO ERP — ${session.company.name}`).catch(() => {});
    load();
    window.addEventListener("nucleo:logo", load);
    return () => window.removeEventListener("nucleo:logo", load);
  }, [backend, session.company.uid]);

  // Recados sin leer: se miran al navegar, cada dos minutos y al leerlos.
  const [notes, setNotes] = useState(0);
  useEffect(() => {
    const load = () => { backend.teamBoard(true, 100).then((b) => setNotes((was) => { if (b.unread > was) void backend.windowAttention().catch(() => {}); return b.unread; })).catch(() => setNotes(0)); };
    load();
    const t = window.setInterval(load, 2 * 60_000);
    window.addEventListener("nucleo:recados", load);
    window.addEventListener("nucleo:datos", load);
    return () => { window.clearInterval(t); window.removeEventListener("nucleo:recados", load); window.removeEventListener("nucleo:datos", load); };
  }, [backend, session.company.uid, route.raw]);

  // La campana cuenta lo urgente e importante; lo informativo se ve al abrirla.
  const alertCount = (alerts ?? []).filter((a) => a.severity !== "info").length;

  const navButton = (n: NavItem) => {
    const ready = !n.feature || backend.features.has(n.feature);
    const active = isActive(n, route);
    return (
      <button
        key={n.id}
        onClick={() => navigate(ready ? n.href : `/proximamente/${n.id}`)}
        title={collapsed ? n.label : undefined}
        aria-current={active ? "page" : undefined}
        className={cx(
          "group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors",
          active ? "bg-accent-soft font-medium text-accent" : ready ? "text-ink hover:bg-surface-2" : "text-faint hover:bg-surface-2",
          collapsed && "justify-center px-0",
        )}
      >
        <n.icon size={18} className="shrink-0" aria-hidden />
        {!collapsed && <span className="min-w-0 flex-1 truncate">{n.label}</span>}
        {!collapsed && !ready && <span className="text-[10px] font-medium uppercase tracking-wide text-faint">Fase {n.phase}</span>}
      </button>
    );
  };

  return (
    <div className="flex h-full flex-col">
      {backend.kind === "demo" && (
        <div className="no-print flex items-center justify-center gap-2 bg-[#001a3c] px-4 py-1.5 text-center text-xs text-white">
          <FlaskConical size={14} aria-hidden />
          <span>Demostración con datos ficticios · nada de lo que hagas aquí se guarda</span>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <aside className={cx("no-print flex shrink-0 flex-col border-r border-line bg-surface transition-[width]", collapsed ? "w-[68px]" : "w-64")}>
          <div className={cx("border-b border-line", collapsed ? "p-3" : "p-4")}>
            <div className={cx("flex items-center gap-2", collapsed && "justify-center")}>
              <img src={simbolo} alt="NÚCLEO ERP" width={30} height={30} />
              {!collapsed && <span className="text-sm font-bold tracking-wide text-brand">NÚCLEO <span className="text-accent">ERP</span></span>}
            </div>
            {!collapsed && (
              <>
                {logo && <img src={logo} alt={`Logo de ${session.company.name}`} className="mt-3 max-h-12 max-w-full object-contain" />}
                <CompanySwitcher info={info} current={session.company.uid} onSwitch={onSwitch} onCreated={onCreated} onOffice={onOffice} />
                <div className="mt-1.5 px-0.5 text-xs text-muted">Perfil {PROFILE_LABEL[profile]}</div>
              </>
            )}
          </div>
          <nav className="flex-1 space-y-0.5 overflow-y-auto p-2" aria-label="Módulos">
            {items.map(navButton)}
            {!collapsed && hidden.length > 0 && (
              <details className="mt-3 px-3 text-xs text-muted">
                <summary className="cursor-pointer select-none py-1 hover:text-ink">Más módulos ({hidden.length})</summary>
                <p className="mt-1">Ocultos por el perfil {PROFILE_LABEL[profile]}. Puedes mostrarlos igual:</p>
                <div className="mt-2 flex flex-col gap-1">
                  {hidden.map((h) => (
                    <button key={h.id} className="flex items-center gap-2 rounded px-1 py-1 text-left text-ink hover:bg-surface-2" onClick={() => set({ extraModules: [...prefs.extraModules, h.id] })}>
                      <Plus size={13} aria-hidden /> {h.label}
                    </button>
                  ))}
                </div>
              </details>
            )}
          </nav>
          <div className="space-y-0.5 border-t border-line p-2">
            {footer.map(navButton)}
            <button
              onClick={toggleSidebar}
              className={cx("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-muted hover:bg-surface-2 hover:text-ink", collapsed && "justify-center px-0")}
              title="Contraer o expandir el menú (Ctrl+B)"
            >
              {collapsed ? <ChevronsRight size={18} aria-hidden /> : <ChevronsLeft size={18} aria-hidden />}
              {!collapsed && <span>Contraer menú</span>}
            </button>
          </div>
          {!collapsed && <div className="px-4 pb-3 text-[11px] text-faint">Versión {info.version} · Gratis y local</div>}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <header className="no-print flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface/80 px-4 backdrop-blur lg:px-6">
            <IconButton icon={PanelLeft} label="Menú (Ctrl+B)" className="lg:hidden" onClick={toggleSidebar} />
            <button
              onClick={() => setPalette(true)}
              className="flex h-9 w-full max-w-md items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-3 text-left text-sm text-faint transition-colors hover:border-line-strong"
            >
              <Search size={16} aria-hidden />
              <span className="flex-1 truncate">Buscar o hacer cualquier cosa…</span>
              <Kbd>Ctrl K</Kbd>
            </button>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {backend.features.has("ventas") && can("ventas.crear") && (
                <Button size="sm" icon={Plus} onClick={() => navigate("/ventas/nueva")} title="Nueva venta (Alt+N)">
                  <span className="hidden sm:inline">Nueva venta</span>
                </Button>
              )}
              <div className="hidden md:block">
                <Segmented
                  label="Vista"
                  value={prefs.view}
                  onChange={(v) => set({ view: v })}
                  options={[{ value: "simple", label: "Simple" }, { value: "contador", label: "Contador" }]}
                />
              </div>
              <ThemeMenu theme={prefs.theme} onChange={(t) => set({ theme: t })} />
              <div className="relative">
                <IconButton icon={MessageSquareText} label={notes ? `Recados (${notes} sin leer)` : "Recados"} onClick={() => navigate("/recados")} />
                {notes > 0 && <span className="num pointer-events-none absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-contrast">{notes}</span>}
              </div>
              <div className="relative">
                <IconButton icon={Bell} label={`Alertas (${alertCount})`} onClick={() => setBell((b) => !b)} />
                {alertCount > 0 && (
                  <span className="num pointer-events-none absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">{alertCount}</span>
                )}
                {bell && <AlertsPopover data={alerts} auto={autoDone} onClose={() => setBell(false)} />}
              </div>
              <UserMenu session={session} onLogout={async () => setSession(await backend.logout())} />
            </div>
          </header>
          <main className="app-main min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-[1280px] px-4 py-6 lg:px-8">{children}</div>
          </main>
        </div>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}

function UserMenu({ session, onLogout }: { session: SessionInfo; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("mousedown", h);
    return () => window.removeEventListener("mousedown", h);
  }, [open]);
  const u = session.user;
  if (!u) return null;
  const initials = u.display_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const passwords = session.login_users.length > 0;
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} title={u.display_name} aria-label={`Usuario: ${u.display_name}`}
        className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent hover:brightness-95">
        {initials || "?"}
      </button>
      {open && (
        <div className="anim-in absolute right-0 top-11 z-30 w-64 rounded-xl border border-line bg-surface p-2 shadow-pop">
          <div className="px-3 py-2">
            <div className="font-medium text-ink">{u.display_name}</div>
            <div className="text-xs text-muted">{u.username} · {u.roles.join(", ")}</div>
          </div>
          <button onClick={() => { navigate("/config/usuarios"); setOpen(false); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2"><KeyRound size={15} aria-hidden /> {passwords ? "Cambiar mi contraseña" : "Usuarios y contraseñas"}</button>
          {passwords && <button onClick={() => { setOpen(false); onLogout(); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2"><LogOut size={15} aria-hidden /> Cerrar sesión</button>}
        </div>
      )}
    </div>
  );
}

function ThemeMenu({ theme, onChange }: { theme: Theme; onChange: (t: Theme) => void }) {
  const order: Theme[] = ["sistema", "claro", "oscuro"];
  const icon = theme === "claro" ? Sun : theme === "oscuro" ? Moon : Monitor;
  const label = { sistema: "Tema: igual que Windows", claro: "Tema: claro", oscuro: "Tema: oscuro" }[theme];
  return <IconButton icon={icon} label={`${label} (clic para cambiar)`} onClick={() => onChange(order[(order.indexOf(theme) + 1) % 3]!)} />;
}

function AlertsPopover({ data, auto, onClose }: { data: AlertItem[] | null; auto: AutoDone[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    setTimeout(() => window.addEventListener("mousedown", h), 0);
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("mousedown", h); window.removeEventListener("keydown", k); };
  }, [onClose]);
  return (
    <div ref={ref} className="anim-in absolute right-0 top-11 z-30 w-96 rounded-xl border border-line bg-surface p-2 shadow-pop">
      <div className="flex items-center px-2 pb-1 pt-1">
        <span className="flex-1 text-xs font-semibold uppercase tracking-wide text-muted">Requiere tu atención</span>
        <button className="text-xs font-medium text-accent hover:underline" onClick={() => { navigate("/"); onClose(); }}>Ver en el Inicio</button>
      </div>
      {!data || data.length === 0
        ? <div className="px-2 py-6 text-center text-sm text-muted">Todo en orden.</div>
        : <div className="max-h-[420px] overflow-auto"><AlertList alerts={data} compact onNavigate={onClose} /></div>}
      {auto.length > 0 && (
        <div className="mt-1 border-t border-line pt-1">
          <div className="px-2 py-1 text-xs font-semibold uppercase tracking-wide text-muted">NÚCLEO hizo solo, hoy</div>
          <ul className="max-h-48 overflow-auto">
            {auto.map((a, i) => (
              <li key={i}>
                <button onClick={() => { navigate(a.href); onClose(); }} className="flex w-full flex-col rounded-md px-2 py-1.5 text-left hover:bg-surface-2">
                  <span className={cx("text-sm", a.tone === "warning" ? "text-warning" : "text-ink")}>{a.title}</span>
                  <span className="text-xs text-muted">{a.detail}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
