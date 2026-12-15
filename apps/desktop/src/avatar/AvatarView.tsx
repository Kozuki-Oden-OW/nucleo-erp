// El avatar del asistente en pantalla. Elige el modelo del negocio (Core o Sentinel, en 3D) y lo
// conecta con lo que el asistente está haciendo de verdad. Si el negocio prefiere la cara clásica, si
// el equipo no tiene gráficos 3D o si algo falla, se muestra el dibujo 2D de siempre: nunca queda
// un hueco. El motor gráfico se carga recién cuando se necesita.
import { useEffect, useMemo, useRef, useState } from "react";
import type { AssistantPersona } from "../data";
import { Face } from "../assistant/Face";
import { useAssistant } from "../assistant/store";
import { onSpeechWord } from "../assistant/voice";
import { POSES, avatarState, type AvatarSignals, type AvatarState } from "./state";
import type { AvatarModel, ViewHandle } from "./stage";

export const AVATAR_MODELS: { id: string; label: string; hint: string }[] = [
  { id: "core", label: "Core", hint: "Esfera tecnológica con ojos de luz" },
  { id: "sentinel", label: "Sentinel", hint: "Robot ejecutivo de visor negro" },
  { id: "clasico", label: "Clásico", hint: "La cara dibujada, con sus rasgos" },
];
export const ACCENT_NAMES = ["Cian", "Violeta", "Azul", "Blanco"];
export const ACCENT_SWATCHES = ["#22d3ee", "#8b5cf6", "#3b82f6", "#e2e8f0"];
const is3d = (m: string | undefined): m is AvatarModel => m === "core" || m === "sentinel";

/** El estado del avatar según lo que el asistente hace ahora. */
export function useAvatarState(): AvatarState {
  const a = useAssistant();
  // «Listo» dura un momento después de un trabajo que terminó bien.
  const [justDone, setJustDone] = useState(false);
  const wasBusy = useRef(false);
  const lastUser = a.items.map((i) => i.kind).lastIndexOf("user");
  const run = a.items.slice(lastUser + 1);
  const failed = run.at(-1)?.kind === "error";
  const troubled = run.some((i) => i.kind === "tool" && (i.status === "error" || i.status === "rechazada"));
  useEffect(() => {
    if (wasBusy.current && !a.busy && !failed && !troubled) {
      setJustDone(true);
      const t = window.setTimeout(() => setJustDone(false), 3500);
      wasBusy.current = a.busy;
      return () => window.clearTimeout(t);
    }
    wasBusy.current = a.busy;
    return undefined;
  }, [a.busy, failed, troubled]);
  const s: AvatarSignals = { configured: !!a.status?.configured, busy: a.busy, doing: a.doing, speaking: a.speaking, confirming: !!a.confirm, failed, troubled, justDone };
  return avatarState(s);
}

export function AvatarView({ persona, size = 96, state: forced, speaking: forcedSpeaking, className }: {
  persona: AssistantPersona; size?: number;
  /** Para la vista previa del editor: muestra este estado en vez del real. */
  state?: AvatarState; speaking?: boolean; className?: string;
}) {
  const live = useAvatarState();
  const a = useAssistant();
  const state = forced ?? live;
  const speaking = forcedSpeaking ?? a.speaking;
  const canvas = useRef<HTMLCanvasElement>(null);
  const handle = useRef<ViewHandle | null>(null);
  const [failed, setFailed] = useState(false);
  const model = persona.model;
  const show3d = is3d(model) && !failed;
  const px = useMemo(() => Math.round(size * Math.min(2, typeof devicePixelRatio === "number" ? devicePixelRatio : 1)), [size]);
  const props = useRef({ model: "core" as AvatarModel, accent: 0, state, speaking });
  props.current = { model: is3d(model) ? model : "core", accent: persona.accent ?? 0, state, speaking };

  useEffect(() => {
    if (!show3d || !canvas.current) return undefined;
    let gone = false;
    let off: (() => void) | undefined;
    const el = canvas.current;
    void import("./stage").then((stage) => {
      if (gone) return;
      handle.current = stage.mount(el, props.current);
      off = onSpeechWord(stage.speechPulse);
    }).catch(() => { if (!gone) setFailed(true); }); // sin gráficos 3D: queda la cara clásica
    return () => { gone = true; off?.(); handle.current?.dispose(); handle.current = null; };
  }, [show3d]);
  useEffect(() => { handle.current?.set(props.current); }, [model, persona.accent, state, speaking]);

  if (!show3d) return <Face persona={persona} size={size} speaking={speaking} className={className} />;
  return (
    <canvas ref={canvas} width={px} height={px} role="img" aria-label={`${persona.name}: ${POSES[state].label}`}
      className={className} style={{ width: size, height: size, display: "block", flex: "none" }} />
  );
}
