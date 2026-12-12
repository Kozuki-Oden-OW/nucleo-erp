// IA de NÚCLEO (D-IA-01): el servidor de IA propio. Viene apagada y el programa funciona igual sin
// ella. Encenderla es decisión de la persona, leyendo qué sale del computador; el modo «De prueba»
// responde dentro de NÚCLEO, sin red, para ver cómo funciona antes de conectar nada.
import { useEffect, useState } from "react";
import { Cpu, Inbox, PlugZap, Save, ShieldCheck } from "lucide-react";
import { errorMessage, useBackend, type IaMode, type IaStatus } from "../../data";
import { navigate } from "../../lib/router";
import { useSession } from "../../lib/session";
import { Badge, Button, Card, Checkbox, Field, Notice, Segmented } from "../../ui/kit";
import { useToast } from "../../ui/overlay";

const MODES: { value: IaMode; label: string }[] = [
  { value: "apagado", label: "Apagada" },
  { value: "simulado", label: "De prueba" },
  { value: "local", label: "Servidor" },
];
const ABOUT: Record<IaMode, string> = {
  apagado: "NÚCLEO trabaja solo con sus reglas. Nada sale de este computador.",
  simulado: "Responde NÚCLEO mismo con reglas fijas, para probar. Nada sale de este computador.",
  local: "NÚCLEO le pide al servidor de IA que lea un mensaje o proponga una respuesta. Siempre es una propuesta: tú decides.",
};

/** Qué cambia al guardar: sirve para saber si hay algo pendiente y si hay que pedir el aviso. */
export function iaPending(st: IaStatus, mode: IaMode, url: string, key: string): { dirty: boolean; askConsent: boolean } {
  const clean = url.trim().replace(/\/+$/, "");
  return {
    dirty: mode !== st.mode || (mode === "local" && (clean !== st.url || key.trim() !== "")),
    askConsent: mode === "local" && (st.needs_consent || clean !== st.url),
  };
}

export function IaCard() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const editable = can("config.editar");
  const [st, setSt] = useState<IaStatus | null>(null);
  const [mode, setMode] = useState<IaMode>("apagado");
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const apply = (s: IaStatus) => { setSt(s); setMode(s.mode); setUrl(s.url); setKey(""); setConsent(false); };
  useEffect(() => { backend.iaStatus().then(apply).catch(() => setSt(null)); }, [backend]);
  if (!st) return null;
  const { dirty, askConsent } = iaPending(st, mode, url, key);
  const run = async (what: string, f: () => Promise<void>) => {
    setBusy(what);
    try { await f(); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(null); }
  };
  const save = () => run("guardar", async () => {
    // Lo escrito en los campos del servidor solo se guarda si ese es el modo elegido.
    const server = mode === "local";
    apply(await backend.iaSave({ mode, url: server ? url : st.url, key: server ? key : "", consent: server && consent }));
    toast("success", mode === "apagado" ? "La IA de NÚCLEO quedó apagada." : mode === "simulado" ? "La IA quedó en modo de prueba." : "La IA de NÚCLEO quedó encendida.");
  });
  const test = () => run("probar", async () => {
    const s = await backend.iaTest();
    apply(s);
    toast(s.check?.ok ? "success" : "danger", s.check?.message ?? "No se pudo probar.");
  });
  const remove = () => run("quitar", async () => { apply(await backend.iaDisconnect()); toast("success", "Se quitó la llave y la IA quedó apagada."); });
  const tone = st.mode === "local" ? "success" : st.mode === "simulado" ? "info" : "neutral";

  return (
    <Card title={<span className="inline-flex items-center gap-2"><Cpu size={17} aria-hidden />IA de NÚCLEO</span>}
      subtitle="La inteligencia propia de NÚCLEO. Apagada, el programa funciona igual; encendida, lee y propone, y lo que importa lo sigues decidiendo tú."
      actions={<Badge tone={tone} icon={st.mode === "local" ? ShieldCheck : undefined}>{st.mode === "local" ? "Encendida" : st.mode === "simulado" ? "De prueba" : "Apagada"}</Badge>}>
      {!editable ? <Notice tone="info">La IA de NÚCLEO la configura quien administra el programa.</Notice> : (
        <div data-agent-human className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <div><Segmented label="Modo de la IA" value={mode} onChange={setMode} options={MODES} /></div>
            <p className="text-[13px] text-muted">{ABOUT[mode]}</p>
          </div>
          {mode === "local" && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Dirección del servidor" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://ia.nucleoerp.cl" autoComplete="off" hint="Te la entrega NÚCLEO junto con la llave." />
                <Field label="Llave de este negocio" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)}
                  placeholder={st.has_key ? `Guardada · termina en ${st.key_hint} (escribe para cambiarla)` : "nia_…"} hint="Se guarda cifrada en la base de esta empresa y no vuelve a mostrarse." />
              </div>
              <Notice tone="info" icon={ShieldCheck} title="Qué sale de este computador y qué no">
                <ul className="list-disc space-y-1 pl-5 text-[13px]">
                  <li>Sale solo el texto que hay que procesar en ese momento (por ejemplo, el mensaje de un cliente) y un resumen mínimo del negocio. Viaja cifrado.</li>
                  <li>El servidor lo procesa, responde y no guarda nada: ni mensajes, ni clientes, ni ventas.</li>
                  <li>Los números de tarjeta y las claves se tapan antes de enviar. Los precios, los datos tributarios y el dinero nunca los decide la IA.</li>
                  <li>Tus correos, WhatsApp, clientes, ventas y documentos siguen guardados solo aquí.</li>
                </ul>
              </Notice>
              {askConsent
                ? <Checkbox label="Leí el aviso y acepto que el texto a procesar viaje al servidor de IA" checked={consent} onChange={setConsent} />
                : st.consent_at && <p className="text-xs text-muted">Aviso aceptado por {st.consent_by} el {new Date(st.consent_at).toLocaleDateString("es-CL")}.</p>}
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button icon={Save} onClick={() => void save()} disabled={!!busy || !dirty || (askConsent && !consent)}>{busy === "guardar" ? "Guardando…" : "Guardar"}</Button>
            {st.mode !== "apagado" && !dirty && <Button variant="secondary" icon={PlugZap} onClick={() => void test()} disabled={!!busy}>{busy === "probar" ? "Probando…" : "Probar"}</Button>}
            {st.has_key && <Button variant="ghost" onClick={() => void remove()} disabled={!!busy}>Quitar la llave</Button>}
            {st.mode !== "apagado" && <Button variant="ghost" icon={Inbox} onClick={() => navigate("/asistente/bandeja")}>Abrir la bandeja</Button>}
          </div>
          {st.check && st.check.mode === st.mode && (
            <Notice tone={st.check.ok ? "success" : "danger"} title={st.check.ok ? "La última prueba salió bien" : "La última prueba falló"}>
              <p className="text-[13px]">{st.check.message}</p>
              <p className="mt-1 text-xs text-muted">
                {[st.check.version && `Servidor ${st.check.version}`, st.check.models.length > 0 && `modelos: ${st.check.models.join(", ")}`, st.check.ok && `${st.check.ms} ms`, st.checked_at && new Date(st.checked_at).toLocaleString("es-CL")].filter(Boolean).join(" · ")}
              </p>
            </Notice>
          )}
        </div>
      )}
    </Card>
  );
}
