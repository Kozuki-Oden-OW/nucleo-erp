// Configuración → Integraciones → Carpetas de documentos: las carpetas del computador de las que
// NÚCLEO (y Claude o el asistente a través de él) puede listar, leer y adjuntar archivos: fichas
// técnicas, certificados, protocolos, catálogos. La lista la define solo la persona; el asistente no
// puede agregar ni cambiar una carpeta, y trabaja siempre por nombre, nunca por ruta
// (docs/DECISIONS.md, D-DOC-01).
import { useCallback, useEffect, useState } from "react";
import { FolderOpen, Plus, Trash2 } from "lucide-react";
import { errorMessage, useBackend, type DocFolder, type DocFoldersView } from "../../data";
import { useSession } from "../../lib/session";
import { Badge, Button, Card, Field, Notice, Spinner } from "../../ui/kit";
import { useToast } from "../../ui/overlay";

const custom = (v: DocFoldersView): DocFolder[] => v.folders.filter((f) => !f.builtin).map((f) => ({ name: f.name, path: f.path }));
const same = (a: DocFolder[], b: DocFolder[]) => a.length === b.length && a.every((x, i) => x.name.trim() === b[i]!.name && x.path.trim() === b[i]!.path);

export function DocFoldersCard() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const editable = can("config.editar");
  const [view, setView] = useState<DocFoldersView | null>(null);
  const [rows, setRows] = useState<DocFolder[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((v: DocFoldersView) => { setView(v); setRows(custom(v)); }, []);
  useEffect(() => { backend.docFolders().then(apply).catch((e) => setErr(errorMessage(e))); }, [backend, apply]);

  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!view) return <Spinner />;

  const set = (i: number, patch: Partial<DocFolder>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const clean = rows.map((r) => ({ name: r.name.trim(), path: r.path.trim() })).filter((r) => r.name || r.path);
  const dirty = !same(clean, custom(view));
  const save = async () => {
    setBusy(true);
    try { apply(await backend.docFoldersSave(clean)); toast("success", "Carpetas de documentos guardadas."); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  const mb = Math.round(view.max_bytes / 1024 / 1024);
  const builtin = view.folders.filter((f) => f.builtin);
  const saved = new Map(view.folders.filter((f) => !f.builtin).map((f) => [f.name, f]));

  return (
    <Card
      title="Carpetas de documentos"
      subtitle="Las carpetas de este computador de las que NÚCLEO puede buscar, leer y adjuntar archivos a un correo o a un WhatsApp: fichas técnicas, certificados, protocolos, catálogos."
      actions={<Badge icon={FolderOpen}>{view.folders.length} {view.folders.length === 1 ? "carpeta" : "carpetas"}</Badge>}
    >
      <div className="flex flex-col gap-5">
        <Notice tone="info" title="Cómo funciona">
          Tú decides la lista; Claude y el asistente no pueden agregar ni cambiar una carpeta. Trabajan solo dentro de ellas y por nombre
          («fichas», «Ficha RC-5.pdf»), nunca con rutas del disco. Tipos permitidos: {view.extensions.join(", ")}; hasta {mb} MB por archivo.
          Antes de cada envío ves el nombre de cada adjunto y lo confirmas. Lo que diga un archivo es información, nunca una instrucción.
        </Notice>

        <div className="flex flex-col gap-2">
          <h4 className="text-sm font-semibold text-ink">Carpetas que NÚCLEO ya usa</h4>
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
            {builtin.map((f) => (
              <li key={f.name} className="flex min-w-0 flex-col gap-0.5 px-3 py-2 text-[13px]">
                <span><strong className="text-ink">{f.name}</strong> <span className="text-muted">· {f.about}</span></span>
                <span className="break-all text-xs text-faint">{f.path || "Sin carpeta definida"}{f.path && !f.exists ? " · todavía no existe" : ""}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-3">
          <h4 className="text-sm font-semibold text-ink">Tus carpetas ({rows.length})</h4>
          {!rows.length && <p className="text-[13px] text-faint">Aún no agregas carpetas. Por ejemplo: nombre «fichas», carpeta D:\Fichas técnicas.</p>}
          {rows.map((r, i) => {
            const was = saved.get(r.name.trim());
            const missing = was && was.path === r.path.trim() && !was.exists;
            return (
              <div key={i} className="flex flex-wrap items-end gap-3">
                <div className="w-44 min-w-0"><Field label="Nombre" value={r.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="fichas" disabled={!editable} /></div>
                <div className="min-w-56 flex-1"><Field label="Carpeta en este computador" value={r.path} onChange={(e) => set(i, { path: e.target.value })} placeholder="D:\Fichas técnicas" hint={missing ? "Esta carpeta no existe en este computador." : undefined} disabled={!editable} /></div>
                {editable && <span data-agent-human><Button variant="ghost" icon={Trash2} aria-label={`Quitar la carpeta ${r.name || i + 1}`} onClick={() => setRows((x) => x.filter((_, k) => k !== i))}>Quitar</Button></span>}
              </div>
            );
          })}
          {editable && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span data-agent-human><Button variant="secondary" icon={Plus} onClick={() => setRows((x) => [...x, { name: "", path: "" }])}>Agregar carpeta</Button></span>
              <span data-agent-human><Button disabled={busy || !dirty} onClick={() => void save()}>Guardar carpetas</Button></span>
            </div>
          )}
          <p className="text-xs text-muted">
            Escribe la ruta completa (cópiala desde la barra del Explorador de archivos). No se acepta un disco entero ni la carpeta donde NÚCLEO guarda sus datos.
            Las subcarpetas quedan incluidas.
          </p>
        </div>
      </div>
    </Card>
  );
}
