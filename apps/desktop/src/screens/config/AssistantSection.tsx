// Configuración → Asistente: el proveedor del modelo (Anthropic, DeepSeek o Kimi) y su llave (la pega la
// persona y no vuelve a mostrarse), la cara y la personalidad del asistente, y el medidor de gasto
// por tarea, modelo y día.
import { useCallback, useEffect, useState } from "react";
import { Bot, ChevronLeft, ChevronRight, Gauge, Globe, KeyRound, PlugZap, Save, ShieldCheck, Smile } from "lucide-react";
import { errorMessage, useBackend, type AssistantPersona, type AssistantPrice, type AssistantSetup, type AssistantStatus, type AssistantUsage, type AssistantUsageGroup, type ConfirmLevel } from "../../data";
import { useSession } from "../../lib/session";
import { Badge, Button, Card, Checkbox, Field, Notice, Select, Spinner, cx } from "../../ui/kit";
import { useToast } from "../../ui/overlay";
import { ACCENT_NAMES, ACCENT_SWATCHES, AVATAR_MODELS, AvatarView } from "../../avatar/AvatarView";
import { POSES, type AvatarState } from "../../avatar/state";
import { clp, usd } from "../../assistant/loop";
import { FACE, TRAITS, personaTone } from "../../assistant/persona";
import { setAssistantStatus } from "../../assistant/store";
import { IaCard } from "./IaCard";
import { NotesCard } from "./NotesCard";
import { LibraryCard } from "./LibraryCard";

const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
const perMTok = (milli: number) => (milli / 1000).toLocaleString("es-CL", { maximumFractionDigits: 3 });
const tokens = (n: number) => n.toLocaleString("es-CL");

function shiftMonth(m: string, by: number): string {
  const [y, mo] = m.split("-").map(Number);
  const i = (y ?? 2026) * 12 + ((mo ?? 1) - 1) + by;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

function UsageTable({ title, rows, usdClp, name }: { title: string; rows: AssistantUsageGroup[]; usdClp: number; name: string }) {
  if (!rows.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] text-left text-[13px]">
        <caption className="mb-1.5 text-left text-xs font-semibold uppercase tracking-wide text-muted">{title}</caption>
        <thead className="text-xs text-muted">
          <tr><th className="py-1 pr-3 font-medium">{name}</th><th className="py-1 pr-3 text-right font-medium">Llamadas</th><th className="py-1 pr-3 text-right font-medium">Tokens leídos</th><th className="py-1 pr-3 text-right font-medium">Tokens escritos</th><th className="py-1 pr-3 text-right font-medium">Dólares</th><th className="py-1 text-right font-medium">Pesos</th></tr>
        </thead>
        <tbody className="num">
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-line">
              <td className="max-w-[18rem] truncate py-1.5 pr-3 text-ink">{r.key}</td>
              <td className="py-1.5 pr-3 text-right">{r.calls}</td>
              <td className="py-1.5 pr-3 text-right">{tokens(r.input_tokens + r.cache_write_tokens + r.cache_read_tokens)}</td>
              <td className="py-1.5 pr-3 text-right">{tokens(r.output_tokens)}</td>
              <td className="py-1.5 pr-3 text-right">{usd(r.cost_nano)}</td>
              <td className="py-1.5 text-right">{clp(r.cost_nano, usdClp)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** El precio por tramo de un modelo (contexto largo) no se edita en esta pantalla: se conserva tal
 *  como está guardado para que al guardar otra cosa no se pierda. */
function tierOf(st: AssistantStatus | null, model: string): Partial<AssistantPrice> {
  const p = st?.prices.find((x) => x.model === model);
  if (!p || !p.tier_tokens) return {};
  return { tier_tokens: p.tier_tokens, input_above: p.input_above ?? 0, output_above: p.output_above ?? 0, cache_write_above: p.cache_write_above ?? 0, cache_read_above: p.cache_read_above ?? 0 };
}

/** De qué respuestas del negocio aprende, y cómo borrarlas. */
function ReplyExamples() {
  const backend = useBackend();
  const toast = useToast();
  const [n, setN] = useState<[number, number] | null>(null);
  useEffect(() => { backend.replyExamplesCount().then(setN).catch(() => setN(null)); }, [backend]);
  if (!n) return null;
  const total = n[0] + n[1];
  const clear = async () => { try { await backend.replyExamplesClear(); setN([0, 0]); toast("success", "Borré las respuestas de las que aprendía."); } catch (e) { toast("danger", errorMessage(e)); } };
  return (
    <div data-agent-human className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface-2 px-3 py-2">
      <p className="min-w-0 flex-1 text-[13px] text-muted">{total ? `Aprende cómo respondes: guarda ${n[0]} respuestas de correo y ${n[1]} de WhatsApp, cifradas en este computador.` : "Todavía no guarda respuestas tuyas de las que aprender: lo hace al revisar los correos enviados y los chats."}</p>
      {total > 0 && <Button size="sm" variant="ghost" onClick={() => void clear()}>Borrarlas</Button>}
    </div>
  );
}

const EFFORT_OPTIONS = [
  { value: "low", label: "Bajo" }, { value: "medium", label: "Medio" }, { value: "high", label: "Alto" },
  { value: "xhigh", label: "Extra" }, { value: "max", label: "Máximo" },
];

export function AssistantSection() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const editable = can("config.editar");
  const [st, setSt] = useState<AssistantStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [f, setF] = useState<{ provider: string; thinking: boolean; effort_fast: string; effort_smart: string; model_fast: string; model_smart: string; api_version: string; budget: string; usd_clp: string; auto_brief: boolean; confirm: ConfirmLevel } | null>(null);
  const [prices, setPrices] = useState<{ model: string; input: string; output: string; cache_write: string; cache_read: string }[]>([]);
  const [persona, setPersona] = useState<AssistantPersona | null>(null);
  // Vista previa del avatar: el gesto que se está probando (vacío = el estado real del asistente).
  const [tryState, setTryState] = useState<AvatarState | "">("");
  const [usage, setUsage] = useState<AssistantUsage | null>(null);
  const [month, setMonth] = useState("");
  const [busy, setBusy] = useState<"guardar" | "probar" | "quitar" | "cara" | null>(null);

  const apply = useCallback((x: AssistantStatus) => {
    setSt(x);
    setAssistantStatus(x);
    setF({ provider: x.provider, thinking: x.thinking, effort_fast: x.effort_fast, effort_smart: x.effort_smart, confirm: x.confirm, model_fast: x.model_fast, model_smart: x.model_smart, api_version: x.api_version, budget: x.budget_cents ? String(x.budget_cents / 100).replace(".", ",") : "", usd_clp: String(x.usd_clp), auto_brief: x.auto_brief });
    setPrices(x.prices.map((p) => ({ model: p.model, input: perMTok(p.input), output: perMTok(p.output), cache_write: perMTok(p.cache_write), cache_read: perMTok(p.cache_read) })));
    setPersona(x.persona);
  }, []);
  useEffect(() => { backend.assistantStatus().then(apply).catch((e) => setErr(errorMessage(e))); }, [backend, apply]);
  useEffect(() => { backend.assistantUsage(month).then((u) => { setUsage(u); if (!month) setMonth(u.month); }).catch(() => setUsage(null)); }, [backend, month, st?.month_calls]);

  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!st || !f || !persona) return <Spinner />;

  const info = st.providers.find((p) => p.id === f.provider) ?? st.providers[0]!;
  /** El proveedor elegido es el que está guardado, y ya tiene llave. */
  const saved = f.provider === st.provider;
  const hasKey = st.with_key.includes(f.provider);
  const priceRow = (p: AssistantPrice) => ({ model: p.model, input: perMTok(p.input), output: perMTok(p.output), cache_write: perMTok(p.cache_write), cache_read: perMTok(p.cache_read) });
  /** Al cambiar de proveedor se proponen sus modelos y se agregan sus precios si faltan. */
  const pick = (id: string) => {
    if (id === f.provider) return;
    const next = st.providers.find((p) => p.id === id);
    if (!next) return;
    const back = id === st.provider;
    setF({ ...f, provider: id, model_fast: back ? st.model_fast : next.model_fast, model_smart: back ? st.model_smart : next.model_smart });
    setPrices((rows) => [...rows, ...next.prices.filter((p) => !rows.some((r) => r.model.trim() === p.model)).map(priceRow)]);
    setKey("");
  };
  const setup = (): AssistantSetup => ({
    key: key.trim(), provider: f.provider, thinking: info.can_think ? f.thinking : null, effort_fast: f.effort_fast, effort_smart: f.effort_smart, model_fast: f.model_fast.trim(), model_smart: f.model_smart.trim(), api_version: f.api_version.trim(),
    budget_cents: f.budget.trim() ? Math.round(num(f.budget) * 100) : 0, usd_clp: Math.round(num(f.usd_clp)), auto_brief: f.auto_brief, confirm: f.confirm,
    prices: prices.filter((p) => p.model.trim()).map((p): AssistantPrice => ({ model: p.model.trim(), input: Math.round(num(p.input || "0") * 1000), output: Math.round(num(p.output || "0") * 1000), cache_write: Math.round(num(p.cache_write || "0") * 1000), cache_read: Math.round(num(p.cache_read || "0") * 1000), ...tierOf(st, p.model.trim()) })),
  });
  const save = async () => {
    setBusy("guardar");
    try {
      const s = setup();
      if ([s.budget_cents, s.usd_clp, ...s.prices.flatMap((p) => [p.input, p.output, p.cache_write, p.cache_read])].some((n) => !Number.isFinite(n) || n < 0)) throw new Error("Revisa los números: el tope, el dólar y los precios se escriben solo con cifras.");
      apply(await backend.assistantSave(s));
      setKey("");
      toast("success", key.trim() ? `Asistente conectado con ${info.name}. La llave quedó cifrada y no se vuelve a mostrar.` : saved ? "Ajustes del asistente guardados." : `Desde ahora el asistente trabaja con ${info.name}.`);
    } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(null); }
  };
  const test = async () => {
    setBusy("probar");
    try { const r = await backend.assistantTest(); toast("success", `Conexión correcta: ${r.join(" y ")}.`); apply(await backend.assistantStatus()); }
    catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(null); }
  };
  const disconnect = async () => {
    setBusy("quitar");
    try { apply(await backend.assistantDisconnect()); toast("success", `Se quitó la llave de ${st.provider_name} del asistente de NÚCLEO.`); }
    catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(null); }
  };
  const saveFace = async () => {
    setBusy("cara");
    try { apply(await backend.assistantSavePersona(persona)); toast("success", `Listo: así se ve y así habla ${persona.name.trim()}.`); }
    catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(null); }
  };
  const faceChanged = JSON.stringify(persona) !== JSON.stringify(st.persona);
  const spent = st.month_cost_nano;
  const budgetNano = st.budget_cents * 10_000_000;

  return (
    <div className="flex flex-col gap-6">
      <IaCard />
      <Card title={<span className="inline-flex items-center gap-2"><Bot size={17} aria-hidden />Asistente de NÚCLEO</span>}
        subtitle={`La IA que administra el negocio desde dentro del programa. Trabaja con la llave de ${st.provider_name} de tu negocio; cada llamada se cobra en tu cuenta de ${st.provider_name} y NÚCLEO te muestra cuánto va.`}
        actions={st.configured ? <Badge tone="success" icon={ShieldCheck}>Conectado · {st.provider_name} · llave …{st.key_hint}</Badge> : <Badge>Sin conectar</Badge>}>
        {editable ? (
          // La llave y estos ajustes son de la persona: ni el asistente ni Claude los escriben o guardan.
          <div data-agent-human className="flex flex-col gap-4">
            <fieldset className="min-w-0">
              <legend className="mb-1 text-[13px] font-medium text-ink">Proveedor del modelo</legend>
              <div className="flex flex-wrap gap-1.5">
                {st.providers.map((p) => (
                  <button key={p.id} type="button" aria-pressed={f.provider === p.id} onClick={() => pick(p.id)}
                    className={cx("inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm transition-colors", f.provider === p.id ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface text-muted hover:text-ink")}>
                    {p.name}{st.with_key.includes(p.id) && <span className="text-xs text-faint">· con llave</span>}
                  </button>
                ))}
              </div>
            </fieldset>
            <Notice tone="info" title={`A dónde viajan los datos con ${info.name}`} icon={Globe}>{info.data_note}</Notice>
            {!hasKey && (
              <Notice tone="info" title="Cómo se conecta" icon={KeyRound}>
                1. Entra a {info.console} con tu cuenta y carga saldo. 2. En API keys crea una llave y cópiala. 3. Pégala aquí y guarda. No la envíes por chat ni por correo.
              </Notice>
            )}
            <Field label={hasKey ? `Cambiar la llave de ${info.name}` : `Llave de ${info.name}`} type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="new-password"
              placeholder={hasKey ? "Guardada (pega otra para cambiarla)" : info.key_example} hint="Queda cifrada en la base de este negocio. No se sincroniza ni se vuelve a mostrar." />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Modelo rápido (lo rutinario)" value={f.model_fast} onChange={(e) => setF({ ...f, model_fast: e.target.value })} hint="Buscar, registrar y seguir recetas." />
              <Field label="Modelo de criterio (analizar y recomendar)" value={f.model_smart} onChange={(e) => setF({ ...f, model_smart: e.target.value })} hint="Respuestas a clientes, cuadrar el banco, el resumen del día y las decisiones." />
              {f.provider === "anthropic" && (
                <>
                  <Select label="Esfuerzo en lo rutinario" value={f.effort_fast} onChange={(e) => setF({ ...f, effort_fast: e.target.value })} options={EFFORT_OPTIONS} hint="Más esfuerzo es más lento y más caro." />
                  <Select label="Esfuerzo al analizar y responder" value={f.effort_smart} onChange={(e) => setF({ ...f, effort_smart: e.target.value })} options={EFFORT_OPTIONS} hint="Con «Extra» o «Máximo» responde mejor y se demora más." />
                </>
              )}
              <Field label="Tope de gasto al mes" optional inputMode="decimal" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} suffix="US$" hint="Al llegar al tope, el asistente deja de llamar hasta el mes siguiente. Vacío = sin tope." />
              <Field label="Valor del dólar" inputMode="numeric" value={f.usd_clp} onChange={(e) => setF({ ...f, usd_clp: e.target.value })} suffix="pesos" hint="Solo para mostrar el gasto en pesos." />
            </div>
            <ReplyExamples />
            {info.can_think && <Checkbox label="Pensar antes de responder" checked={f.thinking} onChange={(v) => setF({ ...f, thinking: v })} hint="El modelo razona antes de actuar: tarda más y gasta más tokens de salida, y se equivoca menos en tareas de varios pasos." />}
            <div data-agent-human>
              <Select label="Cuándo te pide permiso" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value as ConfirmLevel })}
                options={[
                  { value: "minimo", label: "Solo lo que no se deshace: pagar, firmar, aceptar condiciones, emitir" },
                  { value: "envios", label: "Lo anterior y lo que envía: correos, WhatsApp y cobranza" },
                  { value: "todo", label: "Todo lo que sale o cambia algo, también cada clic que guarda o envía en un sitio" },
                ]}
                hint="Llenar un formulario y avanzar en una página no pide permiso. Enviar documentos al SII siempre te lo pregunta NÚCLEO en un aviso aparte. Solo tú puedes cambiar esto." />
            </div>
            <Checkbox label="Escribir el resumen del día al abrir NÚCLEO" checked={f.auto_brief} onChange={(v) => setF({ ...f, auto_brief: v })} hint="Una llamada al modelo de criterio por día. Aparece en el Inicio." />
            <details className="rounded-lg border border-line p-3">
              <summary className="cursor-pointer text-sm font-medium text-ink">Precios por modelo y versión de la API</summary>
              <p className="mt-2 text-[13px] text-muted">Dólares por millón de tokens, como los publica {info.name}. NÚCLEO calcula el gasto con estos valores: si {info.name} cambia sus precios, corrígelos aquí.{info.price_note ? ` ${info.price_note}` : ""}</p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[34rem] text-[13px]">
                  <thead className="text-left text-xs text-muted"><tr><th className="pb-1 font-medium">Modelo</th><th className="pb-1 font-medium">Entrada</th><th className="pb-1 font-medium">Salida</th><th className="pb-1 font-medium">Guardar en caché</th><th className="pb-1 font-medium">Leer de caché</th></tr></thead>
                  <tbody>
                    {prices.map((p, i) => (
                      <tr key={i}>
                        {(["model", "input", "output", "cache_write", "cache_read"] as const).map((k) => (
                          <td key={k} className="py-1 pr-2"><input aria-label={`${k} ${p.model}`} value={p[k]} onChange={(e) => setPrices(prices.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} inputMode={k === "model" ? "text" : "decimal"}
                            className={cx("h-8 w-full rounded-md border border-line-strong bg-surface px-2 text-ink outline-none focus:border-accent", k !== "model" && "num text-right")} /></td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-2 flex flex-wrap items-end gap-3">
                <Button size="sm" variant="ghost" onClick={() => setPrices([...prices, { model: "", input: "", output: "", cache_write: "", cache_read: "" }])}>Agregar modelo</Button>
                {info.id === "anthropic" && <div className="w-44"><Field label="Versión de la API" value={f.api_version} onChange={(e) => setF({ ...f, api_version: e.target.value })} /></div>}
              </div>
            </details>
            <div className="flex flex-wrap gap-2">
              <Button icon={Save} onClick={() => void save()} disabled={!!busy || (!hasKey && !key.trim())}>{busy === "guardar" ? "Guardando…" : !hasKey ? "Conectar" : saved ? "Guardar" : `Usar ${info.name}`}</Button>
              {saved && st.configured && <Button variant="secondary" icon={PlugZap} onClick={() => void test()} disabled={!!busy}>{busy === "probar" ? "Probando…" : "Probar conexión"}</Button>}
              {saved && st.configured && <Button variant="ghost" onClick={() => void disconnect()} disabled={!!busy}>Quitar la llave</Button>}
            </div>
          </div>
        ) : <Notice tone="info">La conexión del asistente la administra quien configura NÚCLEO.</Notice>}
      </Card>

      <NotesCard />

      <Card title={<span className="inline-flex items-center gap-2"><Smile size={17} aria-hidden />Cara y personalidad</span>}
        subtitle="Arma al asistente de tu negocio: cómo se ve y cómo habla. La personalidad cambia el tono, nunca los datos.">
        <div data-agent-human className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <div className="flex flex-col items-center gap-3">
            <div className="rounded-2xl bg-[radial-gradient(circle_at_50%_35%,#16324a,#070d16_72%)] p-2">
              <AvatarView persona={persona} size={192} state={tryState || undefined} speaking={tryState === "speaking" ? true : undefined} />
            </div>
            <div className="w-full"><Field label="Nombre" value={persona.name} maxLength={24} onChange={(e) => setPersona({ ...persona, name: e.target.value })} disabled={!editable} /></div>
            {persona.model !== "clasico" && (
              <label className="flex w-full flex-col gap-1 text-[13px]">
                <span className="font-medium text-ink">Probar un gesto</span>
                <Select aria-label="Probar un gesto" value={tryState} onChange={(e) => setTryState(e.target.value as AvatarState | "")}
                  options={[{ value: "", label: "Como está ahora" }, ...(Object.keys(POSES) as AvatarState[]).map((k) => ({ value: k, label: POSES[k].label }))]} />
              </label>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-5">
            <fieldset className="min-w-0">
              <legend className="mb-1 text-[13px] font-medium text-ink">Cómo se ve</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {AVATAR_MODELS.map((m) => (
                  <button key={m.id} type="button" disabled={!editable} aria-pressed={persona.model === m.id} onClick={() => setPersona({ ...persona, model: m.id })}
                    className={cx("flex flex-col rounded-lg border px-3 py-2 text-left transition-colors disabled:opacity-60", persona.model === m.id ? "border-accent bg-accent-soft" : "border-line hover:bg-surface-2")}>
                    <span className={cx("text-sm font-medium", persona.model === m.id ? "text-accent" : "text-ink")}>{m.label}</span>
                    <span className="text-xs text-muted">{m.hint}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            {persona.model !== "clasico" && (
              <fieldset className="min-w-0">
                <legend className="mb-1 text-[13px] font-medium text-ink">Color de acento</legend>
                <div className="flex flex-wrap gap-1.5">
                  {ACCENT_NAMES.map((n, i) => (
                    <button key={n} type="button" disabled={!editable} aria-pressed={persona.accent === i} onClick={() => setPersona({ ...persona, accent: i })}
                      className={cx("inline-flex h-8 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors disabled:opacity-60", persona.accent === i ? "border-accent bg-accent-soft text-accent" : "border-line text-ink hover:bg-surface-2")}>
                      <span className="h-3.5 w-3.5 rounded-full border border-line-strong" style={{ background: ACCENT_SWATCHES[i] }} aria-hidden />{n}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
            <div className={cx("grid gap-x-6 gap-y-3 sm:grid-cols-2", persona.model !== "clasico" && "hidden")}>
              {FACE.map((c) => (
                <fieldset key={c.key} className="min-w-0">
                  <legend className="mb-1 text-[13px] font-medium text-ink">{c.label}</legend>
                  <div className="flex flex-wrap gap-1.5">
                    {c.options.map((o, i) => (
                      <button key={o} type="button" disabled={!editable} aria-pressed={persona[c.key] === i} title={o} onClick={() => setPersona({ ...persona, [c.key]: i })}
                        className={cx("inline-flex h-8 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors disabled:opacity-60", persona[c.key] === i ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface text-muted hover:text-ink")}>
                        {c.swatches && <span className="h-3.5 w-3.5 rounded-full border border-line-strong" style={{ background: c.swatches[i] }} aria-hidden />}
                        {o}
                      </button>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {TRAITS.map((t) => (
                <label key={t.key} className="flex min-w-0 flex-col gap-1 text-[13px]">
                  <span className="flex items-baseline justify-between font-medium text-ink">{t.label}<span className="num text-muted">{persona[t.key]} %</span></span>
                  <input type="range" min={0} max={100} step={5} value={persona[t.key]} disabled={!editable} onChange={(e) => setPersona({ ...persona, [t.key]: Number(e.target.value) })} className="w-full accent-[var(--accent)]" />
                  <span className="flex justify-between text-xs text-faint"><span>{t.low}</span><span>{t.high}</span></span>
                </label>
              ))}
            </div>
            <p className="rounded-lg bg-surface-2 p-3 text-[13px] text-muted"><strong className="text-ink">Así va a hablar:</strong> {personaTone(persona)}</p>
            {editable && <div><Button icon={Save} onClick={() => void saveFace()} disabled={!!busy || !faceChanged}>{busy === "cara" ? "Guardando…" : "Guardar cara y personalidad"}</Button></div>}
          </div>
        </div>
      </Card>

      <Card title={<span className="inline-flex items-center gap-2"><Gauge size={17} aria-hidden />Gasto del asistente</span>}
        subtitle="Cada llamada al modelo queda anotada con sus tokens y su costo. Es una estimación con los precios de arriba; el cobro real lo hace el proveedor del modelo."
        actions={usage && (
          <span className="inline-flex items-center gap-1">
            <Button size="sm" variant="ghost" icon={ChevronLeft} aria-label="Mes anterior" onClick={() => setMonth(shiftMonth(usage.month, -1))} />
            <span className="num w-16 text-center text-[13px] text-ink">{usage.month}</span>
            <Button size="sm" variant="ghost" icon={ChevronRight} aria-label="Mes siguiente" onClick={() => setMonth(shiftMonth(usage.month, 1))} disabled={usage.month >= st.month} />
          </span>
        )}>
        {!usage ? <Spinner /> : !usage.total.calls ? <p className="text-sm text-muted">Sin llamadas en {usage.month}.</p> : (
          <div className="flex flex-col gap-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-line p-3"><p className="text-xs text-muted">Gasto del mes</p><p className="num text-xl font-semibold text-ink">{usd(usage.total.cost_nano)}</p><p className="num text-[13px] text-muted">{clp(usage.total.cost_nano, usage.usd_clp)}</p></div>
              <div className="rounded-lg border border-line p-3"><p className="text-xs text-muted">Llamadas</p><p className="num text-xl font-semibold text-ink">{usage.total.calls}</p><p className="num text-[13px] text-muted">{usage.runs.length} tareas</p></div>
              <div className="rounded-lg border border-line p-3"><p className="text-xs text-muted">Promedio por tarea</p><p className="num text-xl font-semibold text-ink">{usd(usage.total.cost_nano / Math.max(1, usage.runs.length))}</p><p className="num text-[13px] text-muted">{clp(usage.total.cost_nano / Math.max(1, usage.runs.length), usage.usd_clp)}</p></div>
            </div>
            {usage.month === st.month && budgetNano > 0 && (
              <Notice tone={spent >= budgetNano ? "danger" : spent >= budgetNano * 0.8 ? "warning" : "info"}>
                Llevas {usd(spent)} de un tope de {usd(budgetNano)} este mes.{spent >= budgetNano ? " El asistente no hará más llamadas hasta que subas el tope o cambie el mes." : ""}
              </Notice>
            )}
            <UsageTable title="Por modelo" name="Modelo" rows={usage.by_model} usdClp={usage.usd_clp} />
            <UsageTable title="Por tarea" name="Tarea" rows={usage.by_task.slice(0, 25)} usdClp={usage.usd_clp} />
            <UsageTable title="Por día" name="Día" rows={usage.by_day} usdClp={usage.usd_clp} />
          </div>
        )}
      </Card>

      <LibraryCard />
    </div>
  );
}
