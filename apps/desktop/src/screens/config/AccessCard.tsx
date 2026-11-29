// Configuración → Integraciones → Accesos: el gestor de contraseñas de NÚCLEO. Guarda el usuario y la clave
// de cuentas de SOLO LECTURA (colaborador de Mercado Libre, operador de consulta del banco…). La clave se
// escribe aquí, queda cifrada y no se vuelve a mostrar; Claude no puede escribirla ni verla
// (docs/AGENTE_CLAUDE.md §7).
import { useCallback, useEffect, useState } from "react";
import { KeyRound, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { errorMessage, useBackend, type AccessInput, type AccessRow } from "../../data";
import { useSession } from "../../lib/session";
import { Badge, Button, Card, Checkbox, Field, IconButton, Notice, Select, Spinner, TextArea } from "../../ui/kit";
import { DataTable, type Column } from "../../ui/table";
import { Dialog, useToast } from "../../ui/overlay";
import { SigningKeyBox } from "./SigningKey";

const EMPTY: AccessInput = { name: "", login_url: "", extra_urls: ["", ""], username: "", password: "", kind: "lectura", notes: "", no_payments: false };
/** El único acceso del SII que se guarda: e-Boleta, que solo admite RUT y Clave Tributaria. */
const isEboleta = (url: string) => /^https:\/\/eboleta\.sii\.cl(\/|$)/i.test(url.trim());
const PRESETS: { label: string; name: string; url: string; kind?: AccessInput["kind"] }[] = [
  { label: "Mercado Libre (colaborador)", name: "Mercado Libre", url: "https://www.mercadolibre.cl/" },
  { label: "BCI Pyme (operador de consulta)", name: "BCI Pyme", url: "https://www.bci.cl/corporativo/banco-en-linea/pyme" },
  { label: "Bluexpress", name: "Bluexpress", url: "https://www.blue.cl/" },
  { label: "SII e-Boleta (RUT y clave)", name: "SII e-Boleta", url: "https://eboleta.sii.cl/", kind: "operador" },
  { label: "WordPress / WooCommerce", name: "WordPress", url: "https://tu-tienda.cl/wp-login.php", kind: "operador" },
];

export function AccessCard() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const editable = can("config.editar");
  const [rows, setRows] = useState<AccessRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ uid: string | null; form: AccessInput } | null>(null);
  const [removing, setRemoving] = useState<AccessRow | null>(null);

  const load = useCallback(async () => {
    try { setRows(await backend.accesses()); } catch (e) { setErr(errorMessage(e)); }
  }, [backend]);
  useEffect(() => { void load(); }, [load]);

  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!rows) return <Spinner />;

  const open = (a?: AccessRow) => setEditing(a
    ? { uid: a.uid, form: { name: a.name, login_url: a.login_url, extra_urls: [a.extra_urls[0] ?? "", a.extra_urls[1] ?? ""], username: a.username, password: "", kind: a.kind, notes: a.notes ?? "", no_payments: true } }
    : { uid: null, form: EMPTY });
  const set = (patch: Partial<AccessInput>) => setEditing((e) => e && { ...e, form: { ...e.form, ...patch } });
  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      const a = await backend.saveAccess(editing.uid, editing.form);
      setEditing(null);
      await load();
      window.dispatchEvent(new Event("nucleo:datos"));
      toast("success", `Acceso a ${a.name} guardado. La clave quedó cifrada y no se vuelve a mostrar.`);
    } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      setRows(await backend.deleteAccess(removing.uid));
      window.dispatchEvent(new Event("nucleo:datos"));
      toast("success", `Se borró el acceso a ${removing.name} y su clave.`);
      setRemoving(null);
    } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };

  const columns: Column<AccessRow>[] = [
    { key: "name", header: "Sitio", width: "minmax(8rem,1fr)", render: (a) => <span className="flex min-w-0 flex-col"><strong className="truncate">{a.name}</strong><span className="truncate text-xs text-muted">{a.login_url}</span></span> },
    { key: "user", header: "Usuario", width: "minmax(8rem,1fr)", render: (a) => <span className="truncate">{a.username}</span> },
    { key: "kind", header: "Tipo", width: "9rem", render: (a) => isEboleta(a.login_url) ? <Badge tone="warning" icon={KeyRound}>Clave Tributaria</Badge> : <Badge tone="success" icon={ShieldCheck}>{a.kind === "lectura" ? "Solo lectura" : "Operador sin pagos"}</Badge> },
    { key: "pass", header: "Clave", width: "6.5rem", render: (a) => a.has_password ? "Guardada" : "—" },
    ...(editable ? [{ key: "actions", header: "", width: "5rem", align: "right" as const, render: (a: AccessRow) => (
      <span className="flex justify-end gap-1">
        <IconButton icon={Pencil} label={`Cambiar el acceso a ${a.name}`} onClick={() => open(a)} />
        <IconButton icon={Trash2} label={`Borrar el acceso a ${a.name}`} onClick={() => setRemoving(a)} />
      </span>
    ) }] : []),
  ];
  const f = editing?.form;

  return (
    <Card
      title="Accesos"
      subtitle="Usuario y clave de cuentas de solo lectura (colaborador de Mercado Libre, operador de consulta del banco) para que NÚCLEO pueda iniciar sesión cuando no esté abierta."
      actions={editable ? <Button variant="secondary" icon={Plus} onClick={() => open()}>Agregar acceso</Button> : <Badge icon={KeyRound}>{rows.length}</Badge>}
    >
      <div className="flex flex-col gap-4">
        <Notice tone="info" title="Cómo se usan">
          La clave queda cifrada en tu computador y no se vuelve a mostrar: ni en esta pantalla ni a Claude. Quien la usa es el <strong>Navegador de NÚCLEO</strong>{" "}
          (más abajo), y solo los días en que tú pulsas «Autorizar por hoy» para ese acceso.
          Guarda solo cuentas que <strong>no puedan pagar ni transferir</strong>. Única excepción: el acceso a e-Boleta del SII, que se usa solo en ese sitio.
        </Notice>
        <DataTable label="Accesos guardados" columns={columns} rows={rows} rowKey={(a) => a.uid} empty="Aún no hay accesos guardados." />
        <SigningKeyBox editable={editable} />
      </div>

      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.uid ? "Cambiar acceso" : "Agregar acceso"}
        footer={<>
          <Button variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
          <Button onClick={save} disabled={busy || !f?.name.trim() || !f?.username.trim() || !f?.no_payments}>{busy ? "Guardando…" : "Guardar acceso"}</Button>
        </>}
      >
        {f && (
          <div className="flex flex-col gap-3">
            {!editing?.uid && (
              <div className="flex flex-wrap gap-2">
                {PRESETS.map((p) => <Button key={p.name} size="sm" variant="secondary" onClick={() => set({ name: p.name, login_url: p.url, ...(p.kind ? { kind: p.kind } : {}) })}>{p.label}</Button>)}
              </div>
            )}
            <Field label="Sitio" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Mercado Libre" />
            <Field label="Dirección de ingreso" value={f.login_url} onChange={(e) => set({ login_url: e.target.value })} placeholder="https://…" hint={/tu-tienda\.cl/.test(f.login_url) ? "Cambia «tu-tienda.cl» por la dirección de tu sitio. Conviene un usuario con el perfil «Gestor de la tienda», no el administrador." : "La página donde se inicia sesión. NÚCLEO solo usará la clave en las direcciones de este acceso."} />
            {!isEboleta(f.login_url) && [0, 1].map((i) => (
              <Field key={i} label={i === 0 ? "Segunda dirección" : "Tercera dirección"} optional value={f.extra_urls?.[i] ?? ""} placeholder="https://…"
                onChange={(e) => set({ extra_urls: [0, 1].map((j) => (j === i ? e.target.value : f.extra_urls?.[j] ?? "")) })}
                hint={i === 0 ? "Para sitios cuyo ingreso pasa por otro dominio (por ejemplo, Mercado Libre usa mercadolibre.cl y mercadolibre.com). Los sitios quedan permitidos en el navegador." : undefined} />
            ))}
            {isEboleta(f.login_url) && (
              <Notice tone="warning" title="Es tu Clave Tributaria">
                e-Boleta solo deja entrar con RUT y Clave Tributaria. NÚCLEO la guarda cifrada y la escribe <strong>únicamente al entrar a e-Boleta</strong> (en eboleta.sii.cl y en la página de ingreso del SII a la que e-Boleta lleva,
                clave.w.sii.cl), los días que tú pulses «Autorizar por hoy»; nunca en el resto del SII, donde se entra con el certificado digital. Cada boleta se emite con tu confirmación.
              </Notice>
            )}
            <Field label="Usuario o correo" value={f.username} onChange={(e) => set({ username: e.target.value })} autoComplete="off" />
            <Field label="Clave" type="password" value={f.password} onChange={(e) => set({ password: e.target.value })} autoComplete="new-password"
              placeholder={editing?.uid ? "Guardada (escribe para cambiarla)" : ""} hint="Escríbela tú aquí; no la envíes por chat. Queda cifrada y no se vuelve a mostrar." />
            <Select label="Tipo de cuenta" value={f.kind} onChange={(e) => set({ kind: e.target.value as AccessInput["kind"] })}
              options={[{ value: "lectura", label: "Solo lectura (ver datos)" }, { value: "operador", label: "Operador sin facultad de pagar" }]} />
            <TextArea label="Notas" optional rows={2} value={f.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} />
            {/* La declaración es de la persona: Claude no puede marcarla. */}
            <div data-agent-human>
              <Checkbox label={isEboleta(f.login_url) ? "Entiendo que es mi Clave Tributaria y autorizo a NÚCLEO a usarla solo para e-Boleta." : "Confirmo que esta cuenta no puede pagar, transferir ni firmar."}
                checked={f.no_payments} onChange={(v) => set({ no_payments: v })}
                hint={isEboleta(f.login_url) ? "Puedes quitar el acceso cuando quieras: la clave se borra de NÚCLEO." : "No guardes la clave de un apoderado del banco ni de Google. Del SII solo se guarda el acceso a e-Boleta."} />
            </div>
          </div>
        )}
      </Dialog>

      <Dialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        size="sm"
        title="Borrar acceso"
        footer={<>
          <Button variant="ghost" onClick={() => setRemoving(null)}>Cancelar</Button>
          <Button variant="danger" onClick={remove} disabled={busy}>Borrar acceso y clave</Button>
        </>}
      >
        {removing && <p className="text-sm">Se borra el acceso a <strong>{removing.name}</strong> ({removing.username}) y su clave guardada. La cuenta en el sitio no cambia.</p>}
      </Dialog>
    </Card>
  );
}
