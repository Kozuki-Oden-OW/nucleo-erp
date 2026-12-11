// Configuración → Integraciones → WhatsApp. WhatsApp se usa en WhatsApp Web dentro del Navegador de
// NÚCLEO (vinculado una vez con el código QR, como en cualquier navegador): no hay puente ni llave.
// Aquí la persona permite el sitio, abre WhatsApp Web, y decide qué chats quedan fuera y si Claude
// puede enviar. Esas dos decisiones son solo de ella.
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, MessageCircle, Save, ShieldCheck } from "lucide-react";
import { errorMessage, useBackend, type BrowserView, type WspSetup, type WspStatus } from "../../data";
import { useSession } from "../../lib/session";
import { Badge, Button, Card, Checkbox, Notice, Spinner, TextArea } from "../../ui/kit";
import { useToast } from "../../ui/overlay";
import { WHATSAPP_URL } from "../../agent/whatsappWeb";

const SITE = "web.whatsapp.com";
/** Un chat excluido como lo escribe la persona: el teléfono con «+», o el nombre del contacto. */
const shown = (n: string) => (/^\d+$/.test(n) ? `+${n}` : n);

export function WhatsAppCard() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const editable = can("config.editar");
  const [st, setSt] = useState<WspStatus | null>(null);
  const [form, setForm] = useState<WspSetup>({ agent_send: false, ignore: [] });
  const [ignoreText, setIgnoreText] = useState("");
  const [browser, setBrowser] = useState<BrowserView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const apply = useCallback((s: WspStatus) => {
    setSt(s);
    setForm({ agent_send: s.agent_send, ignore: s.ignore });
    setIgnoreText(s.ignore.map(shown).join("\n"));
  }, []);
  useEffect(() => {
    backend.wspStatus().then(apply).catch((e) => setErr(errorMessage(e)));
    backend.browserInfo().then(setBrowser).catch(() => setBrowser(null));
  }, [backend, apply]);

  if (err) return <Card title="WhatsApp"><Notice tone="danger">{err}</Notice></Card>;
  if (!st) return <Card title="WhatsApp"><Spinner /></Card>;

  const run = async (what: string, f: () => Promise<void>) => {
    setBusy(what);
    try { await f(); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(null); }
  };
  const allowed = !!browser?.allowed.some((s) => SITE === s || SITE.endsWith(`.${s}`));
  const allow = () => run("allow", async () => {
    if (!browser) return;
    setBrowser(await backend.browserSaveSettings({ ...browser.settings, sites: [...browser.settings.sites, SITE] }));
    toast("success", "WhatsApp Web quedó permitido en el Navegador de NÚCLEO.");
  });
  const open = () => run("open", async () => {
    await backend.browserOpen(WHATSAPP_URL, null);
    toast("success", "WhatsApp Web está abierto en el Navegador de NÚCLEO. Si muestra un código QR, escanéalo con el teléfono de la empresa.");
  });
  const save = () => run("save", async () => {
    apply(await backend.wspSave({ ...form, ignore: ignoreText.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean) }));
    toast("success", "WhatsApp guardado.");
  });

  return (
    <Card title="WhatsApp" subtitle="Tu WhatsApp de empresa se usa en WhatsApp Web, dentro del Navegador de NÚCLEO: ahí se leen los chats y se responden."
      actions={allowed ? <Badge icon={CheckCircle2} tone="success">WhatsApp Web permitido</Badge> : <Badge icon={MessageCircle}>Sin permitir</Badge>}>
      <div className="flex flex-col gap-4">
        <details className="text-sm text-muted" open={!allowed}>
          <summary className="cursor-pointer font-medium text-ink">Cómo se activa</summary>
          <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5">
            <li>Permite WhatsApp Web en el Navegador de NÚCLEO (botón de abajo).</li>
            <li>Abre WhatsApp Web. La primera vez muestra un código QR.</li>
            <li>En el teléfono de la empresa: WhatsApp → Dispositivos vinculados → Vincular un dispositivo, y escanea el código. Queda vinculado; no hay que repetirlo.</li>
          </ol>
          <p className="mt-2">Es el mismo WhatsApp Web de cualquier navegador: no hay puente, llave ni programa aparte, y no es la API de Meta. Sirve para la atención normal, no para envíos masivos. NÚCLEO no guarda las conversaciones: las lee de la página en el momento. Ver la lista de chats no marca nada como leído; abrir un chat sí, igual que en el teléfono.</p>
        </details>

        {!allowed && (
          <Notice tone="warning">El Navegador de NÚCLEO todavía no puede abrir {SITE}.{" "}
            {editable ? "Permítelo aquí o en Integraciones → Navegador." : "Lo permite quien administra el negocio."}</Notice>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {!allowed && editable && <span data-agent-human><Button icon={ShieldCheck} onClick={allow} disabled={!!busy || !browser}>{busy === "allow" ? "Permitiendo…" : "Permitir WhatsApp Web"}</Button></span>}
          <Button variant={allowed ? "primary" : "secondary"} icon={ExternalLink} onClick={open} disabled={!!busy || !allowed}>{busy === "open" ? "Abriendo…" : "Abrir WhatsApp Web"}</Button>
        </div>

        <div data-agent-human className="flex flex-col gap-3 rounded-lg border border-line p-3">
          <TextArea label="Chats que las herramientas de WhatsApp no muestran" optional rows={3} value={ignoreText} onChange={(e) => setIgnoreText(e.target.value)} disabled={!editable}
            placeholder={"+56 9 1234 5678\nMamá"} />
          <p className="-mt-1 text-xs text-muted">Uno por línea: el teléfono con código de país o, si el contacto está guardado, su nombre tal como aparece en WhatsApp. Familia, amigos, chats personales. Claude y el asistente no los listan, no los abren y no les escriben. En la página de WhatsApp Web siguen a la vista, igual que en el teléfono.</p>
          <Checkbox label="Permitir que Claude envíe los mensajes que apruebes" checked={form.agent_send} onChange={(v) => { if (editable) setForm({ ...form, agent_send: v }); }}
            hint="Apagado, Claude lee los chats y te propone la respuesta, pero no envía. Encendido, puede escribir en WhatsApp Web el texto que tú aprobaste (y adjuntar el PDF de una cotización). Cada envío queda en la auditoría con «(Claude)». Solo tú puedes cambiar esto." />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button icon={Save} onClick={save} disabled={!editable || !!busy}>{busy === "save" ? "Guardando…" : "Guardar"}</Button>
        </div>
      </div>
    </Card>
  );
}
