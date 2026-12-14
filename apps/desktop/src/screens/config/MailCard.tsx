// Configuración → Integraciones → Correo: la casilla de la empresa (SMTP con usuario y clave de
// aplicación), correo de prueba, plantillas de despacho, cobro y promoción, y los últimos enviados.
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Mail, Save, Send, Unplug } from "lucide-react";
import { errorMessage, useBackend, type MailLogRow, type MailPreset, type MailSetup, type MailStatus, type MailTemplates } from "../../data";
import { useSession } from "../../lib/session";
import { Badge, Button, Card, Checkbox, Field, Notice, Select, Spinner, Tabs, TextArea } from "../../ui/kit";
import { DataTable, type Column } from "../../ui/table";
import { useToast } from "../../ui/overlay";
import { MailSignatures } from "./MailSignatures";

const KIND_LABEL: Record<string, string> = { prueba: "Prueba", envio: "Despacho", cobro: "Cobro", promocion: "Promoción", otro: "Otro" };
const FIELDS = {
  envio: "{cliente} {empresa} {venta} {courier} {seguimiento} {enlace} {productos} {destino} {factura} {firma}",
  retiro: "{cliente} {empresa} {pedido} {productos} {factura} {firma}",
  cobro: "{cliente} {empresa} {detalle} {total} {vencido} {pago} {firma}",
  promocion: "{cliente} {empresa} {firma}",
} as const;

export function MailCard() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const editable = can("config.editar");
  const [st, setSt] = useState<MailStatus | null>(null);
  const [presets, setPresets] = useState<MailPreset[]>([]);
  const [form, setForm] = useState<MailSetup | null>(null);
  const [tpl, setTpl] = useState<MailTemplates | null>(null);
  const [tab, setTab] = useState<keyof MailTemplates>("envio");
  const [log, setLog] = useState<MailLogRow[]>([]);
  const [testTo, setTestTo] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const apply = useCallback((s: MailStatus) => {
    setSt(s);
    setForm({ host: s.host, port: s.port || null, security: s.security || "tls", username: s.username, password: "", from_name: s.from_name, from_email: s.from_email, reply_to: s.reply_to, bcc_self: s.bcc_self, agent_send: s.agent_send, imap_host: s.imap_host, imap_port: s.imap_port || null, inbox_read: s.inbox_read });
  }, []);
  const load = useCallback(async () => {
    try {
      apply(await backend.mailStatus());
      setPresets(await backend.mailPresets());
      setTpl(await backend.mailTemplates());
      setLog(await backend.mailLog(null, 20));
    } catch (e) { setErr(errorMessage(e)); }
  }, [apply, backend]);
  useEffect(() => { void load(); }, [load]);

  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!st || !form || !tpl) return <Spinner />;

  const run = async (key: string, f: () => Promise<void>) => {
    setBusy(key);
    try { await f(); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(null); }
  };
  const set = (p: Partial<MailSetup>) => setForm({ ...form, ...p });
  const usePreset = (name: string) => {
    const p = presets.find((x) => x.name === name);
    if (p) set({ host: p.host, port: p.port, security: p.security });
  };
  const preset = presets.find((p) => p.host === form.host);
  const save = () => run("save", async () => { apply(await backend.mailSave(form)); toast("success", "Correo de la empresa guardado."); });
  const test = () => run("test", async () => {
    const r = await backend.mailTest(testTo || null);
    toast("success", `Correo de prueba enviado a ${r.to_addr}. Revisa la bandeja (y spam).`);
    apply(await backend.mailStatus());
    setLog(await backend.mailLog(null, 20));
  });
  const disconnect = () => run("disc", async () => { apply(await backend.mailDisconnect()); });
  const saveTpl = () => run("tpl", async () => { setTpl(await backend.mailSaveTemplates(tpl)); toast("success", "Plantillas guardadas."); });

  const cols: Column<MailLogRow>[] = [
    { key: "d", header: "Fecha", width: "8.5rem", render: (r) => new Date(r.sent_at).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" }) },
    { key: "k", header: "Tipo", width: "6.5rem", render: (r) => KIND_LABEL[r.kind] ?? r.kind },
    { key: "t", header: "Para", width: "minmax(8rem,1fr)", render: (r) => <span className="truncate" title={r.to_addr}>{r.customer_name ?? r.to_addr}</span> },
    { key: "s", header: "Asunto", width: "minmax(10rem,1.4fr)", render: (r) => <span className="truncate" title={r.subject}>{r.subject}</span> },
    { key: "e", header: "Estado", width: "6.5rem", render: (r) => <span title={r.error ?? undefined}><Badge tone={r.status === "enviado" ? "success" : "danger"}>{r.status === "enviado" ? "Enviado" : "Falló"}</Badge></span> },
  ];

  return (
    <Card title="Correo de la empresa"
      subtitle="NÚCLEO envía avisos de despacho, recordatorios de cobro y promociones desde tu casilla. Cada correo lo revisas y lo envías tú."
      actions={st.configured ? <Badge tone="success" icon={CheckCircle2}>{st.from_email}</Badge> : <Badge icon={Mail}>Sin conectar</Badge>}>
      <div className="flex flex-col gap-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Proveedor" value={preset?.name ?? ""} onChange={(e) => usePreset(e.target.value)} disabled={!editable}
            options={[{ value: "", label: "Otro (escribe el servidor)" }, ...presets.map((p) => ({ value: p.name, label: p.name }))]}
            hint={preset?.note} />
          <Field label="Servidor SMTP" value={form.host} onChange={(e) => set({ host: e.target.value })} placeholder="smtp.titan.email" disabled={!editable} />
          <Select label="Seguridad" value={form.security} onChange={(e) => set({ security: e.target.value, port: e.target.value === "starttls" ? 587 : 465 })} disabled={!editable}
            options={[{ value: "tls", label: "SSL/TLS (465)" }, { value: "starttls", label: "STARTTLS (587)" }, { value: "ninguna", label: "Sin cifrar (solo red local)" }]} />
          <Field label="Puerto" inputMode="numeric" value={form.port ?? ""} onChange={(e) => set({ port: e.target.value ? Number(e.target.value.replace(/\D/g, "")) : null })} disabled={!editable} />
          <Field label="Correo remitente" type="email" value={form.from_email} onChange={(e) => set({ from_email: e.target.value })} placeholder="ventas@tuempresa.cl" disabled={!editable} />
          <Field label="Nombre del remitente" value={form.from_name} onChange={(e) => set({ from_name: e.target.value })} placeholder="Data Logger Chile" disabled={!editable} />
          <Field label="Usuario" value={form.username} onChange={(e) => set({ username: e.target.value })} placeholder="Vacío: el correo remitente" optional disabled={!editable} />
          <Field label="Clave o contraseña de aplicación" type="password" autoComplete="off" value={form.password} onChange={(e) => set({ password: e.target.value })}
            placeholder={st.has_password ? "Guardada (escribe para cambiarla)" : ""} disabled={!editable} hint="Se guarda cifrada en la base de esta empresa." />
          <Field label="Responder a" type="email" value={form.reply_to} onChange={(e) => set({ reply_to: e.target.value })} optional disabled={!editable} />
          <div className="flex items-end pb-2"><Checkbox label="Guardar copia en mi casilla (CCO)" checked={form.bcc_self} onChange={(v) => set({ bcc_self: v })} /></div>
        </div>
        <div data-agent-human className="rounded-lg border border-line p-3">
          <Checkbox label="Permitir que Claude envíe los correos que le pidas" checked={form.agent_send} onChange={(v) => { if (editable) set({ agent_send: v }); }}
            hint="Apagado, Claude solo prepara el texto y tú lo envías. Encendido, puede enviarlo desde esta casilla cuando se lo pidas (por ejemplo, una cotización con su PDF). Cada correo queda en el registro con «(Claude)». Solo tú puedes cambiar esta casilla." />
        </div>
        <div data-agent-human className="space-y-3 rounded-lg border border-line p-3">
          <Checkbox label="Permitir que el asistente lea la bandeja de entrada" checked={!!form.inbox_read} onChange={(v) => { if (editable) set({ inbox_read: v }); }}
            hint="Solo lectura: NÚCLEO no marca, mueve ni borra correos. Los avisos de banco y de courier, las copias propias y los boletines los ordena NÚCLEO con reglas, sin IA; el asistente solo ve los correos de clientes, sin los mensajes citados. Solo tú puedes cambiar esta casilla." />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Servidor de lectura (IMAP)" value={form.imap_host ?? ""} onChange={(e) => set({ imap_host: e.target.value })} placeholder="imap.titan.email" optional disabled={!editable} hint="Vacío: el que corresponde al servidor de salida." />
            <Field label="Puerto de lectura" inputMode="numeric" value={form.imap_port ?? ""} onChange={(e) => set({ imap_port: e.target.value ? Number(e.target.value.replace(/\D/g, "")) : null })} placeholder="993" optional disabled={!editable} />
          </div>
        </div>
        {st.configured && <ExtraInboxes st={st} editable={editable} onChange={apply} />}
        <div className="flex flex-wrap items-end gap-2">
          <Button icon={Save} onClick={save} disabled={!editable || !!busy}>{busy === "save" ? "Guardando…" : "Guardar"}</Button>
          {st.configured && (
            <>
              <Field className="min-w-[14rem]" label="Probar enviando a" type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder={st.from_email} />
              <Button variant="secondary" icon={Send} onClick={test} disabled={!!busy}>{busy === "test" ? "Enviando…" : "Enviar prueba"}</Button>
              {editable && <Button variant="ghost" icon={Unplug} onClick={disconnect} disabled={!!busy}>Quitar</Button>}
            </>
          )}
          {st.last_test_at && <span className="text-xs text-muted">Última prueba correcta: {new Date(st.last_test_at).toLocaleString("es-CL")}</span>}
        </div>

        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-ink">Plantillas</h3>
          <Tabs value={tab} onChange={setTab} tabs={[{ value: "envio", label: "Despacho" }, { value: "cobro", label: "Cobro" }, { value: "promocion", label: "Promoción" }, { value: "retiro", label: "Retiro en bodega" }]} />
          <Field label="Asunto" value={tpl[tab].subject} onChange={(e) => setTpl({ ...tpl, [tab]: { ...tpl[tab], subject: e.target.value } })} disabled={!editable} />
          <TextArea label="Texto" rows={9} style={{ height: "13rem" }} value={tpl[tab].body} onChange={(e) => setTpl({ ...tpl, [tab]: { ...tpl[tab], body: e.target.value } })} disabled={!editable}
            hint={`Campos disponibles: ${FIELDS[tab]}`} />
          <div><Button variant="secondary" icon={Save} onClick={saveTpl} disabled={!editable || !!busy}>Guardar plantillas</Button></div>
        </div>

        <MailSignatures fromEmail={st.from_email} />

        {log.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-ink">Últimos correos</h3>
            <DataTable label="Últimos correos enviados" rows={log} columns={cols} rowKey={(r) => String(r.id)} maxHeight="20rem" />
          </div>
        )}
      </div>
    </Card>
  );
}

/** Otras casillas del negocio que NÚCLEO solo lee (la clave la escribe la persona). */
function ExtraInboxes({ st, editable, onChange }: { st: MailStatus; editable: boolean; onChange: (s: MailStatus) => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [host, setHost] = useState("");
  const [fromName, setFromName] = useState("");
  const run = async (f: () => Promise<MailStatus>, ok: string) => {
    try { onChange(await f()); toast("success", ok); } catch (e) { toast("danger", errorMessage(e)); }
  };
  const add = () => run(async () => {
    const r = await backend.mailInboxAccountSave({ email, host, port: 993, username: "", password, from_name: fromName });
    setEmail(""); setPassword(""); setHost(""); setFromName("");
    return r;
  }, st.inbox_read ? "Casilla agregada: NÚCLEO la lee y responde desde ella." : "Casilla agregada. Falta un paso: marca «Permitir que el asistente lea la bandeja de entrada» y guarda.");
  return (
    <div data-agent-human className="flex flex-col gap-2 rounded-lg border border-line p-3">
      <h4 className="text-sm font-semibold text-ink">Otras casillas del negocio ({st.extra_inboxes.length})</h4>
      <p className="text-[13px] text-muted">Si el negocio trabaja con más de una casilla, agrégalas aquí. NÚCLEO las lee todas (sin marcar, mover ni borrar nada) y cada respuesta sale desde la casilla que recibió el correo, con su propio nombre. Los avisos de pedido y la cobranza siguen saliendo de la principal. Usan el mismo servidor de la casilla principal ({st.host}) salvo que indiques otro para leer.</p>
      {st.extra_inboxes.length > 0 && !st.inbox_read && (
        <Notice tone="warning" title="El asistente todavía no puede leer estas casillas">
          La lectura de la bandeja está apagada. Marca arriba «Permitir que el asistente lea la bandeja de entrada» y guarda: sin eso, ni el asistente ni Claude ven lo que llega a ninguna casilla.
        </Notice>
      )}
      {st.extra_inboxes.length > 0 && (
        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
          {st.extra_inboxes.map((x) => (
            <li key={x.email} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]">
              <span><strong className="text-ink">{x.email}</strong>{x.from_name ? <span className="text-muted"> · {x.from_name}</span> : null}{x.host ? <span className="text-muted"> · {x.host}</span> : null}</span>
              {editable && <Button size="sm" variant="ghost" onClick={() => void run(() => backend.mailInboxAccountDelete(x.email), `Se quitó ${x.email}.`)}>Quitar</Button>}
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Dirección" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="contacto@tuempresa.cl" />
          <Field label="Clave de esa casilla" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} hint="Se guarda cifrada en la base de esta empresa." />
          <Field label="Nombre del remitente" value={fromName} onChange={(e) => setFromName(e.target.value)} placeholder={st.from_name} optional hint="Vacío: el de la casilla principal." />
          <Field label="Servidor de lectura" value={host} onChange={(e) => setHost(e.target.value)} placeholder={st.imap_host} optional />
          <div><Button variant="secondary" onClick={() => void add()} disabled={!email.trim() || !password}>Agregar casilla</Button></div>
        </div>
      )}
    </div>
  );
}
