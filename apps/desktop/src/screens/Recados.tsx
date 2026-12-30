// Recados entre las personas del negocio (D-AGENTE-16). En modo oficina los ven los dos computadores.
import { useCallback, useEffect, useState } from "react";
import { Check, MessageSquareText, Send } from "lucide-react";
import { errorMessage, useBackend, type TeamBoard } from "../data";
import { Badge, Button, Checkbox, EmptyState, Field, Notice, PageHeader, Select, Spinner, TextArea, cx } from "../ui/kit";
import { useToast } from "../ui/overlay";

const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("es-CL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }); };

export function Recados() {
  const backend = useBackend();
  const toast = useToast();
  const [v, setV] = useState<TeamBoard | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [to, setTo] = useState("");
  const [text, setText] = useState("");
  const [about, setAbout] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const b = await backend.teamBoard(!all, 200);
      setV(b);
      const fresh = b.notes.filter((n) => !n.read).map((n) => n.uid);
      if (fresh.length) { await backend.teamNotesRead(fresh); window.dispatchEvent(new Event("nucleo:recados")); }
    } catch (e) { setErr(errorMessage(e)); }
  }, [backend, all]);
  useEffect(() => { void load(); }, [load]);
  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!v) return <Spinner />;
  const others = v.people.filter((p) => !p.me);
  const send = async () => { setBusy(true); try { const n = await backend.teamNoteSend(to, text, about); toast("success", `Recado para ${n.to || "todos"}.`); setText(""); setAbout(""); await load(); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); } };
  const done = async (uid: string, on: boolean) => { try { await backend.teamNoteDone(uid, on); await load(); } catch (e) { toast("danger", errorMessage(e)); } };
  return (
    <div className="anim-in flex max-w-3xl flex-col gap-5">
      <PageHeader title="Recados" subtitle="Lo que se dejan dicho las personas del negocio. También puedes decirle al asistente «dile a Sofía que…»." />
      {others.length === 0 ? <Notice tone="info" title="Trabajas con un solo usuario">Para dejarle recados a otra persona, créale su usuario en Configuración → Usuarios.</Notice> : (
        <form className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Para" value={to} onChange={(e) => setTo(e.target.value)} options={[{ value: "", label: "Todos" }, ...others.map((p) => ({ value: p.username, label: p.name }))]} />
            <Field label="Sobre" optional value={about} onChange={(e) => setAbout(e.target.value)} placeholder="Una venta, un cliente, una factura" />
          </div>
          <TextArea label="Recado" value={text} onChange={(e) => setText(e.target.value)} rows={3} />
          <Button type="submit" icon={Send} className="self-start" disabled={busy || text.trim().length < 3}>Dejar el recado</Button>
        </form>
      )}
      <Checkbox label="Mostrar también los terminados" checked={all} onChange={setAll} />
      {v.notes.length === 0 ? <EmptyState icon={MessageSquareText} title="Sin recados abiertos" /> : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {v.notes.map((n) => (
            <li key={n.uid} className={cx("flex items-start gap-3 px-4 py-3", n.done_at && "opacity-60")}>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted"><span className="font-medium text-ink">{n.mine ? "Tú" : n.from}</span> para {n.to || "todos"} · {when(n.created_at)}{n.about && <Badge>{n.about}</Badge>}{!n.read && <Badge tone="accent">nuevo</Badge>}{n.done_at && <Badge tone="success">hecho por {n.done_by}</Badge>}</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{n.text}</p>
              </div>
              <Button size="sm" variant="ghost" icon={Check} onClick={() => void done(n.uid, !n.done_at)}>{n.done_at ? "Reabrir" : "Hecho"}</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
