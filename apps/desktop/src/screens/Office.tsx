// Modo oficina (docs/OFICINA.md): este computador trabaja conectado al NÚCLEO del computador
// central de la oficina. Primero se conecta con el código de un solo uso que muestra el central
// (Configuración → Celular y oficina) y después cada persona entra con su usuario y contraseña.
import { useState } from "react";
import { Building2, KeyRound, Lock, LogIn, Network, Unplug } from "lucide-react";
import { errorMessage, type OfficeView } from "../data";
import { office } from "../data/tauri";
import { Button, Field, Notice } from "../ui/kit";
import { OfficeUpdate } from "./OfficeUpdate";
import simbolo from "../assets/simbolo.png";

export function OfficeConnect({ status, onLogged, onLocal }: {
  status: OfficeView;
  onLogged: () => void | Promise<void>;
  /** Volver a los negocios de este computador. */
  onLocal: () => void;
}) {
  const [view, setView] = useState(status);
  const [code, setCode] = useState("");
  const [name, setName] = useState(status.computer);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(f: () => Promise<void>) {
    setBusy(true); setErr(null);
    try { await f(); } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }

  const join = (e: React.FormEvent) => { e.preventDefault(); void run(async () => { setView(await office.join(code, name)); setCode(""); }); };
  const login = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      try { await office.login(username, password); } finally { setPassword(""); }
      await onLogged();
    });
  };
  const forget = () => void run(async () => { setView(await office.forget()); });

  return (
    <main className="flex min-h-full items-center justify-center bg-bg px-4 py-12">
      <div className="anim-in w-full max-w-md rounded-2xl border border-line bg-surface p-8 shadow-pop">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src={simbolo} alt="" width={56} height={56} />
          <h1 className="mt-3 text-xl font-semibold tracking-tight">{view.linked ? view.business : "NÚCLEO de la oficina"}</h1>
          <p className="mt-1 text-sm text-muted">
            {view.linked
              ? <>Conectado al computador central <b>{view.central}</b> ({view.address}). Entra con tu usuario.</>
              : "Trabaja en este computador con el negocio que está en el computador central de la oficina, por la red local."}
          </p>
        </div>

        {!view.linked ? (
          <form onSubmit={join} className="flex flex-col gap-4">
            <Notice tone="info" icon={Network} title="Cómo conectarlo">
              En el computador central abre NÚCLEO y ve a <b>Configuración → Celular y oficina → Conectar un computador</b>. Escribe aquí el código que aparece (vale 10 minutos y sirve una vez).
            </Notice>
            <Field label="Código del computador central" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD-EFGH-…" leading={<KeyRound size={15} />} autoFocus />
            <Field label="Nombre de este computador" value={name} onChange={(e) => setName(e.target.value)} hint="Así aparece en la lista del central (por ejemplo «Computador de ventas»)." leading={<Building2 size={15} />} />
            {err && <Notice tone="danger">{err}</Notice>}
            <Button type="submit" size="lg" icon={Network} disabled={busy || !code.trim() || !name.trim()}>{busy ? "Conectando…" : "Conectar"}</Button>
          </form>
        ) : (
          <form onSubmit={login} className="flex flex-col gap-4">
            <Field label="Usuario" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="ej. maria.lopez" autoFocus />
            <Field label="Contraseña" type="password" value={password} onChange={(e) => setPassword(e.target.value)} leading={<Lock size={15} />} />
            {err && <Notice tone="danger">{err}</Notice>}
            <Button type="submit" size="lg" icon={LogIn} disabled={busy || !username.trim() || !password}>{busy ? "Entrando…" : "Entrar"}</Button>
            <p className="text-center text-xs text-muted">
              El computador central debe estar encendido, con NÚCLEO abierto en el negocio. Tu usuario y contraseña te los da el dueño en Configuración → Usuarios y roles.
            </p>
            {/* Antes de entrar ya se puede igualar la versión con la del central. */}
            <OfficeUpdate />
          </form>
        )}

        <div className="mt-6 flex flex-wrap justify-center gap-2 border-t border-line pt-4">
          <Button variant="ghost" size="sm" onClick={onLocal}>Usar un negocio de este computador</Button>
          {view.linked && <Button variant="ghost" size="sm" icon={Unplug} onClick={forget} disabled={busy}>Desconectar de la oficina</Button>}
        </div>
      </div>
    </main>
  );
}
