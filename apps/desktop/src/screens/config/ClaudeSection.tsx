// Configuración → Claude: la persona decide si Claude puede usar NÚCLEO y con qué alcance.
import { useEffect, useState } from "react";
import { CheckCircle2, Copy, Eye, FilePlus2, MousePointerClick, PlugZap } from "lucide-react";
import { errorMessage, useBackend, type AgentCall } from "../../data";
import { isOfficeMode } from "../../data/tauri";
import { useSession } from "../../lib/session";
import { agentSettings, connectClaude, installExtension, restartClaude, updateAgent, waitForClaude, LABEL, type AgentView } from "../../agent/host";
import type { AgentLevel } from "../../agent/tools";
import { Badge, Button, Card, Checkbox, Notice, Spinner, cx } from "../../ui/kit";
import { Dialog, useToast } from "../../ui/overlay";
import { DelegationCard } from "./DelegationCard";

const LEVEL_INFO: { value: AgentLevel; title: string; icon: typeof Eye; text: string }[] = [
  { value: "ver", title: "Solo ver", icon: Eye, text: "Mira la pantalla, abre secciones y consulta ventas, clientes, productos, gastos y el resumen. No cambia nada." },
  { value: "borradores", title: "Crear borradores", icon: FilePlus2, text: "Además crea clientes, proveedores y productos, ventas en borrador y gastos por pagar. No confirma ventas ni mueve dinero." },
  { value: "completo", title: "Acceso completo", icon: MousePointerClick, text: "Usa NÚCLEO como tú: hace clic, escribe y elige en la pantalla, confirma ventas y registra cobros. Siempre dentro de los permisos de tu usuario y de lo que le prestas más abajo." },
];

const LEVEL_NAME: Record<string, string> = { ver: "Solo ver", borradores: "Crear borradores", completo: "Acceso completo" };

/**
 * En un computador conectado a la oficina (D-OFICINA-02) el negocio vive en el computador central:
 * ahí se decide si Claude puede usarlo, con qué nivel y qué se le presta. Aquí la persona enciende
 * la conexión de **su** computador con **su** app de Claude; lo que Claude pide viaja al central con
 * el usuario de ella, por el mismo canal de la oficina.
 */
function OfficeAccess({ v, busy, onToggle }: { v: AgentView; busy: boolean; onToggle: (on: boolean) => void }) {
  const allowed = v.central_enabled === true;
  return (
    <Card
      title={v.company ? `Claude en ${v.company}` : "Claude en NÚCLEO"}
      subtitle="Este computador trabaja conectado al computador central de la oficina. Tu app de Claude se conecta a este NÚCLEO y trabaja en el negocio con tu usuario y tus permisos."
      actions={v.enabled ? <Badge tone="success" icon={CheckCircle2}>Activado</Badge> : <Badge>Desactivado</Badge>}
    >
      <div className="flex flex-col gap-4">
        {allowed
          ? <Notice tone="success">El negocio permite a Claude con el nivel <b>{LEVEL_NAME[v.level] ?? v.level}</b>. El nivel y lo que se le presta al agente se cambian en el computador central.</Notice>
          : <Notice tone="warning" title="Falta el permiso del negocio">En el computador central: Configuración → Claude → «Permitir que Claude use este negocio». Mientras no esté activado allá, Claude no puede trabajar desde ningún computador.</Notice>}
        <Checkbox
          label={<span className="font-medium">Permitir que Claude use NÚCLEO en este computador</span>}
          hint="Enciende la conexión de este computador con tu app de Claude (con una llave nueva cada vez que abres NÚCLEO). Puedes detenerlo en cualquier momento desde el aviso que aparece arriba."
          checked={v.local_enabled === true}
          onChange={(on) => !busy && onToggle(on)}
        />
        <div className="grid gap-1 text-[13px] text-muted">
          <span>Todo lo que Claude cambia queda en la auditoría del negocio con tu usuario y la marca «(Claude)», igual que en el computador central.</span>
          <span>Desde este computador Claude no usa el Navegador de NÚCLEO (SII, banco, courier) ni WhatsApp: eso se queda en el computador central. Enviar documentos al SII lo haces tú, con tu propio clic.</span>
          <span>Lo que Claude lee para hacer su trabajo se envía a Claude (Anthropic).</span>
          {v.calls > 0 && <span>Actividad desde que abriste NÚCLEO: {v.calls} {v.calls === 1 ? "acción" : "acciones"}{v.last_call ? ` · última ${v.last_call}` : ""}.</span>}
        </div>
      </div>
    </Card>
  );
}

export function ClaudeSection() {
  return <ClaudeSettings />;
}

function ClaudeSettings() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  // Conectado a la oficina, lo de esta pantalla es del propio computador (su conexión con Claude):
  // el acceso del negocio se decide en el central.
  const office = isOfficeMode();
  const editable = office || can("config.editar");
  const [v, setV] = useState<AgentView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // NÚCLEO ya quedó anotado en Claude, pero Claude está abierto: hay que reiniciarlo para que lo lea.
  const [askRestart, setAskRestart] = useState(false);
  // Se espera a que Claude abra con NÚCLEO: si no llega, se pasa sola a la extensión.
  const [waiting, setWaiting] = useState(false);
  const demo = backend.kind !== "tauri";

  useEffect(() => { agentSettings(backend).then(setV).catch((e) => setErr(errorMessage(e))); }, [backend]);
  // Refresca el contador de actividad mientras la pantalla está abierta.
  useEffect(() => {
    const t = window.setInterval(() => { agentSettings(backend).then(setV).catch(() => {}); }, 5000);
    return () => window.clearInterval(t);
  }, [backend]);

  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!v) return <Spinner />;

  const save = async (enabled: boolean, level: AgentLevel) => {
    setBusy(true);
    try { setV(await updateAgent(backend, enabled, level)); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  /** Lo que devuelven los comandos de la conexión habla de este computador; conectado a la oficina, el acceso del negocio se le vuelve a preguntar al central. */
  const withAccess = async (r: AgentView): Promise<AgentView> =>
    office ? { ...(await agentSettings(backend).catch(() => r)), opened: r.opened } : r;
  const connect = async () => {
    setBusy(true);
    try {
      const r = await withAccess(await connectClaude(backend));
      setV(r);
      // Si Windows no sabe abrir el archivo con Claude, se muestra el archivo en su carpeta en vez
      // del cuadro «Seleccione una aplicación», que no dice qué hacer.
      if (r.opened === "reiniciar") setAskRestart(true);
      else if (r.opened === "conectado") void confirmConnection(r.enabled);
      else if (r.opened === "carpeta") toast("info", "No encontré la app de Claude para abrir la extensión. Te mostré el archivo «NucleoERP.mcpb» en su carpeta: abre Claude → Configuración → Extensiones y arrástralo ahí.");
      else toast("success", "Se abrió la app de Claude: en la ventana «NÚCLEO ERP» presiona Instalar.");
    } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  /** Claude se está abriendo con la conexión directa: se comprueba que de verdad la tomó. */
  const confirmConnection = async (enabled: boolean) => {
    if (!enabled) {
      // Sin el acceso activado NÚCLEO no escucha a Claude y no hay cómo comprobarlo.
      toast("success", office
        ? "NÚCLEO quedó anotado en Claude. Para que pueda trabajar, activa «Permitir que Claude use NÚCLEO en este computador» y que el negocio lo permita en el computador central."
        : "NÚCLEO quedó anotado en Claude. Activa «Permitir que Claude use este negocio» para que pueda trabajar.");
      return;
    }
    setWaiting(true);
    try {
      const seen = await waitForClaude(() => agentSettings(backend));
      if (seen) {
        setV(seen);
        toast("success", "Listo: Claude ya ve a NÚCLEO. Pídele algo, por ejemplo: «muéstrame el resumen de mi negocio».");
        return;
      }
      const r = await withAccess(await installExtension());
      setV(r);
      toast("info", r.opened === "carpeta"
        ? "Claude no tomó la conexión directa y no encontré su programa para abrir la extensión. Te mostré el archivo «NucleoERP.mcpb» en su carpeta: abre Claude → Configuración → Extensiones y arrástralo ahí."
        : "Claude no tomó la conexión directa en este computador, así que abrí la extensión «NÚCLEO ERP» en Claude: ahí presiona Instalar.");
    } catch (e) { toast("danger", errorMessage(e)); } finally { setWaiting(false); }
  };
  const restart = async () => {
    setBusy(true);
    try {
      await restartClaude();
      setAskRestart(false);
      void confirmConnection(v?.enabled ?? false);
    } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  const snippet = JSON.stringify({ mcpServers: { "nucleo-erp": { command: v.exe_path || "C:\\…\\nucleo-erp.exe", args: ["--mcp"] } } }, null, 2);
  const copy = async () => {
    try { await navigator.clipboard.writeText(snippet); toast("success", "Configuración copiada."); } catch { toast("info", "Selecciona el texto y cópialo con Ctrl+C."); }
  };

  return (
    <div className="flex flex-col gap-5">
      <Dialog open={waiting} onClose={() => undefined} size="md" title="Conectando con Claude">
        <div className="flex flex-col gap-3">
          <Spinner label="Esperando que Claude abra con NÚCLEO…" />
          <p className="text-[13px] text-muted">Puede tardar hasta un minuto. Si Claude no toma la conexión, NÚCLEO abre la extensión por ti.</p>
        </div>
      </Dialog>
      <Dialog open={askRestart} onClose={() => setAskRestart(false)} size="md" title="Falta reiniciar Claude">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink">NÚCLEO ya quedó conectado con Claude. Claude está abierto y lee sus conexiones solo al partir: hay que cerrarlo y abrirlo de nuevo.</p>
          <p className="text-[13px] text-muted">Si estás escribiendo algo en Claude, envíalo antes: al reiniciarlo se pierde lo que no se haya enviado.</p>
          <div data-agent-human className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => setAskRestart(false)}>Lo hago yo después</Button>
            <Button onClick={() => void restart()} disabled={busy}>{busy ? "Reiniciando…" : "Reiniciar Claude ahora"}</Button>
          </div>
        </div>
      </Dialog>
      {office ? <OfficeAccess v={v} busy={busy} onToggle={(on) => void save(on, v.level as AgentLevel)} /> : <Card
        title={v.company ? `Claude en ${v.company}` : "Claude en NÚCLEO"}
        subtitle="Permite que Claude, el asistente de Anthropic, use este negocio por ti: ve la pantalla, la recorre con su propio cursor y registra datos. Tu mouse queda libre. El permiso y el nivel son de este negocio: cada negocio decide lo suyo."
        actions={v.enabled ? <Badge tone="success" icon={CheckCircle2}>Activado</Badge> : <Badge>Desactivado</Badge>}
      >
        <div className="flex flex-col gap-5">
          {demo && <Notice tone="info">En la demostración puedes probar las herramientas; la conexión con la app de Claude funciona en NÚCLEO instalado.</Notice>}
          <Checkbox
            label={<span className="font-medium">Permitir que Claude use este negocio</span>}
            hint="Mientras esté activado, solo la app de Claude de este computador puede conectarse (con una llave nueva cada vez que abres NÚCLEO), y solo a este negocio. Otro negocio abierto en este computador necesita su propio permiso. Puedes detenerlo en cualquier momento desde el aviso que aparece arriba."
            checked={v.enabled}
            onChange={(on) => editable && !busy && void save(on, v.level)}
          />
          <fieldset className="flex flex-col gap-2" disabled={!editable || busy}>
            <legend className="mb-1 text-[13px] font-medium">Qué puede hacer</legend>
            <div role="radiogroup" aria-label="Qué puede hacer Claude" className="grid gap-2 md:grid-cols-3">
              {LEVEL_INFO.map((l) => {
                const on = v.level === l.value;
                return (
                  <button key={l.value} type="button" role="radio" aria-checked={on} onClick={() => void save(v.enabled, l.value)}
                    className={cx("flex flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors", on ? "border-accent bg-accent-soft" : "border-line hover:bg-surface-2")}>
                    <span className={cx("flex items-center gap-2 text-sm font-semibold", on ? "text-accent" : "text-ink")}><l.icon size={16} aria-hidden />{l.title}</span>
                    <span className="text-xs leading-relaxed text-muted">{l.text}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="grid gap-1 text-[13px] text-muted">
            <span>Todo lo que Claude cambia queda en la auditoría con tu usuario y la marca «(Claude)».</span>
            <span>Lo que Claude lee para hacer su trabajo se envía a Claude (Anthropic). Tus datos siguen guardados solo en este computador.</span>
            {v.calls > 0 && <span>Actividad desde que abriste NÚCLEO: {v.calls} {v.calls === 1 ? "acción" : "acciones"}{v.last_call ? ` · última ${v.last_call}` : ""}.</span>}
          </div>
          {!editable && <Notice tone="warning">Solo un usuario con permiso para editar la configuración puede cambiar esto.</Notice>}
        </div>
      </Card>}

      {!office && <DelegationCard />}

      {!office && <ActivityCard />}

      <Card
        title="Conectar con la app de Claude"
        subtitle="NÚCLEO se conecta solo con la app de Claude de este computador. Se hace una sola vez."
        actions={v.claude_configured ? <Badge tone="success" icon={CheckCircle2}>Conectado</Badge> : undefined}
      >
        <div className="flex flex-col gap-4">
          <ol className="grid list-decimal gap-1.5 pl-5 text-sm">
            <li>{office ? "Activa «Permitir que Claude use NÚCLEO en este computador» arriba." : "Activa «Permitir que Claude use este negocio» arriba."}</li>
            <li>Presiona «Instalar en Claude»: NÚCLEO se conecta solo y abre la app de Claude. Si Claude ya estaba abierto, te ofrece reiniciarlo.</li>
            <li>Pídele a Claude, por ejemplo: «En NÚCLEO, registra un gasto de $25.000 en combustible».</li>
          </ol>
          <div className="flex flex-wrap items-center gap-2">
            <Button icon={PlugZap} onClick={() => void connect()} disabled={demo || busy || !editable}>{v.claude_configured ? "Volver a instalar" : "Instalar en Claude"}</Button>
          </div>
          {v.claude_twice && <Notice tone="warning" title="NÚCLEO está dos veces en Claude">Quita la extensión: en Claude abre Configuración → Extensiones → «NÚCLEO ERP» → Desinstalar, y reinicia Claude. La conexión directa queda y se actualiza sola con NÚCLEO; la extensión se queda en la versión en que la instalaste.</Notice>}
          <p className="text-xs text-muted">Cuando actualices NÚCLEO no hace falta instalar nada en Claude: basta con cerrarlo y abrirlo de nuevo.</p>
          <details className="rounded-lg border border-line p-3">
            <summary className="cursor-pointer text-sm font-medium">Configurarlo a mano</summary>
            <p className="mt-2 text-xs text-muted">Si usas otro programa compatible con MCP, agrega esto a su configuración:</p>
            <pre className="mt-2 overflow-x-auto rounded-md bg-surface-2 p-3 text-xs">{snippet}</pre>
            <Button variant="secondary" icon={Copy} className="mt-2" onClick={() => void copy()}>Copiar</Button>
          </details>
        </div>
      </Card>
    </div>
  );
}

const RISK: Record<string, { label: string; tone: "neutral" | "info" | "warning" | "danger" }> = {
  R0: { label: "Consulta", tone: "neutral" }, R1: { label: "Análisis", tone: "neutral" }, R2: { label: "Borrador", tone: "info" },
  R3: { label: "Cambia datos", tone: "warning" }, R4: { label: "Sale del negocio", tone: "warning" }, R5: { label: "Irreversible", tone: "danger" },
};
const OUTCOME: Record<AgentCall["outcome"], { label: string; tone: "neutral" | "success" | "danger" | "warning" }> = {
  en_curso: { label: "En curso", tone: "neutral" }, ok: { label: "Hecho", tone: "success" }, error: { label: "Con error", tone: "warning" }, denegada: { label: "Denegada", tone: "danger" },
};

/** Lo que hizo el agente (Claude y el asistente), tal como lo anota la compuerta del backend. */
function ActivityCard() {
  const backend = useBackend();
  const { can } = useSession();
  const [calls, setCalls] = useState<AgentCall[] | null>(null);
  const [only, setOnly] = useState(false);
  const allowed = can("auditoria.ver");
  useEffect(() => {
    if (!allowed) return;
    let alive = true;
    const load = () => { backend.agentCalls(200).then((c) => { if (alive) setCalls(c); }).catch(() => { if (alive) setCalls([]); }); };
    load();
    const t = window.setInterval(load, 10_000);
    return () => { alive = false; window.clearInterval(t); };
  }, [backend, allowed]);
  if (!allowed) return null;
  const shown = (calls ?? []).filter((c) => !only || c.outcome === "denegada" || c.outcome === "error" || c.risk >= "R3");
  const when = (at: string) => { const d = new Date(at); return Number.isNaN(d.getTime()) ? at : d.toLocaleString("es-CL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }); };
  return (
    <Card
      title="Actividad del agente"
      subtitle="Cada herramienta que pidió Claude o el asistente de NÚCLEO: NÚCLEO revisa el nivel de acceso antes de ejecutarla y la deja anotada aquí, también cuando la rechaza. Lo que cambia datos o sale del negocio poco después de leer una página, un chat o un pedido queda marcado."
      actions={<Checkbox label="Solo lo que cambia datos o falló" checked={only} onChange={setOnly} />}
    >
      {!calls ? <Spinner /> : shown.length === 0 ? <p className="text-sm text-muted">{calls.length === 0 ? "Aún no hay llamadas anotadas." : "Nada que mostrar con este filtro."}</p> : (
        <div className="max-h-96 overflow-y-auto rounded-lg border border-line">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-surface-2 text-xs text-muted">
              <tr><th className="px-3 py-2 font-medium">Cuándo</th><th className="px-3 py-2 font-medium">Quién</th><th className="px-3 py-2 font-medium">Qué pidió</th><th className="px-3 py-2 font-medium">Riesgo</th><th className="px-3 py-2 font-medium">Resultado</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((c) => (
                <tr key={c.id} title={c.args_json}>
                  <td className="num whitespace-nowrap px-3 py-2 text-muted">{when(c.at)}</td>
                  <td className="whitespace-nowrap px-3 py-2">{c.origin === "claude" ? "Claude" : "Asistente"} <span className="text-muted">· {c.username}</span></td>
                  <td className="px-3 py-2"><span className="font-mono text-[13px]">{c.tool}</span>{LABEL[c.tool] ? <span className="text-muted"> · {LABEL[c.tool]}</span> : null}{c.detail ? <span className="block text-xs text-muted">{c.detail}</span> : null}{c.after_external ? <span className="block text-xs text-warning">Después de leer contenido externo ({c.after_external})</span> : null}</td>
                  <td className="px-3 py-2">{RISK[c.risk] ? <Badge tone={RISK[c.risk]!.tone}>{c.risk} · {RISK[c.risk]!.label}</Badge> : <span className="text-muted">—</span>}</td>
                  <td className="whitespace-nowrap px-3 py-2"><Badge tone={OUTCOME[c.outcome].tone}>{OUTCOME[c.outcome].label}</Badge>{c.ms != null && c.outcome !== "denegada" ? <span className="num text-xs text-muted"> {c.ms < 1000 ? `${c.ms} ms` : `${(c.ms / 1000).toFixed(1).replace(".", ",")} s`}</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
