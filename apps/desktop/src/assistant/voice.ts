// Voz del asistente: usa las voces en español que trae el sistema (sin red y sin costo). Las
// preferencias son de este computador: hablar o no, mostrar el texto y silenciar.
/** Con qué voz habla: de mujer, de hombre o de robot (una voz grave y pareja, tipo cíborg). */
export type VoiceKind = "mujer" | "hombre" | "robot";
export const VOICE_KINDS: { value: VoiceKind; label: string }[] = [
  { value: "mujer", label: "Mujer" }, { value: "hombre", label: "Hombre" }, { value: "robot", label: "Robot" },
];

export interface VoicePrefs { /** Lee las respuestas en voz alta. */ voice: boolean; /** Muestra el texto de las respuestas. */ text: boolean; /** Silencio momentáneo sin cambiar lo anterior. */ muted: boolean; /** Con qué voz. */ kind: VoiceKind }

const KEY = "nucleo.asistente.voz";
const DEFAULTS: VoicePrefs = { voice: false, text: true, muted: false, kind: "mujer" };

export function loadVoicePrefs(): VoicePrefs {
  try {
    const p = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<VoicePrefs>) };
    return VOICE_KINDS.some((k) => k.value === p.kind) ? p : { ...p, kind: DEFAULTS.kind };
  } catch { return { ...DEFAULTS }; }
}
export function saveVoicePrefs(p: VoicePrefs): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* sin almacenamiento: vale solo para esta sesión */ }
}

const synth = (): SpeechSynthesis | null => (typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null);
export const canSpeak = (): boolean => !!synth();

/** Voz en español, prefiriendo la de Chile y después las de América Latina. */
export function pickVoice(voices: { lang: string; name: string; localService?: boolean }[]): number {
  const rank = (l: string) => { const x = l.toLowerCase().replace("_", "-"); return x === "es-cl" ? 0 : ["es-mx", "es-us", "es-419", "es-ar", "es-co", "es-pe"].includes(x) ? 1 : x.startsWith("es") ? 2 : 9; };
  let best = -1;
  voices.forEach((v, i) => { if (rank(v.lang) < 9 && (best < 0 || rank(v.lang) < rank(voices[best]!.lang))) best = i; });
  return best;
}

type SysVoice = { lang: string; name: string; localService?: boolean };

const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const localeRank = (l: string) => { const x = l.toLowerCase().replace("_", "-"); return x === "es-cl" ? 0 : ["es-mx", "es-us", "es-419", "es-ar", "es-co", "es-pe"].includes(x) ? 1 : x.startsWith("es") ? 2 : 9; };
// Nombres con que los sistemas llaman a sus voces en español (Windows, Edge, macOS, Chrome).
const WOMEN = ["sabina", "helena", "laura", "catalina", "dalia", "elvira", "paloma", "elena", "paulina", "monica", "marisol", "ximena", "francisca", "camila", "valentina", "sofia", "lucia", "female", "mujer", "femenin"];
const MEN = ["raul", "pablo", "lorenzo", "jorge", "alvaro", "diego", "juan", "carlos", "tomas", "gerardo", "andres", "mateo", "male", "hombre", "masculin"];
/** "mujer", "hombre" o desconocido, por el nombre de la voz. */
export function voiceGender(name: string): "mujer" | "hombre" | null {
  const n = norm(name);
  // Palabra completa («juan» no es «juana»); «femenin…» y «masculin…» valen como comienzo.
  const has = (list: string[]) => list.some((w) => new RegExp(`(^|[^a-z])${w}${w.endsWith("in") ? "" : "($|[^a-z])"}`).test(n));
  // «female» contiene «male»: las de mujer se miran primero.
  return has(WOMEN) ? "mujer" : has(MEN) ? "hombre" : null;
}

export interface VoiceChoice {
  /** Posición en la lista del sistema (-1: no hay voz en español; el sistema usa la suya). */
  index: number;
  /** Tono y velocidad con que se le pide hablar (1 = como viene). */
  pitch: number; rate: number;
  /** La voz elegida es de Chile. */
  chilean: boolean;
  /** Hay una voz instalada de ese tipo; si no, se imita cambiando el tono de la que hay. */
  exact: boolean;
}

/**
 * Elige la voz del sistema para cada tipo. Primero que sea de mujer o de hombre, después el acento:
 * Chile, luego América Latina, luego cualquier español. Si el computador no tiene una voz de ese
 * tipo, usa la mejor que haya y le cambia el tono para que las tres opciones suenen distinto. El
 * robot es la voz más grave que haya, con el tono muy bajo y parejo.
 */
export function chooseVoice(voices: SysVoice[], kind: VoiceKind): VoiceChoice {
  const es = voices.map((v, i) => ({ i, rank: localeRank(v.lang), gender: voiceGender(v.name) })).filter((v) => v.rank < 9);
  if (!es.length) return { index: -1, pitch: kind === "robot" ? 0.35 : kind === "hombre" ? 0.7 : 1.15, rate: kind === "robot" ? 0.92 : 1, chilean: false, exact: false };
  const want = kind === "robot" ? "hombre" : kind;
  const score = (v: (typeof es)[number]) => (v.gender === want ? 0 : v.gender === null ? 10 : 20) + v.rank;
  const best = es.reduce((a, b) => (score(b) < score(a) ? b : a));
  const chilean = best.rank === 0;
  if (kind === "robot") return { index: best.i, pitch: 0.35, rate: 0.92, chilean, exact: true };
  const exact = best.gender === want;
  // Sin una voz de ese tipo: se sube o se baja el tono de la que hay.
  const pitch = exact ? 1 : kind === "mujer" ? (best.gender === "hombre" ? 1.6 : 1.2) : (best.gender === "mujer" ? 0.45 : 0.75);
  return { index: best.i, pitch, rate: 1, chilean, exact };
}

/** Las voces del sistema (llegan un momento después de abrir la ventana). */
export function systemVoices(): SysVoice[] { return synth()?.getVoices() ?? []; }
/** Avisa cuando el sistema termina de cargar sus voces. */
export function onVoices(cb: () => void): () => void {
  const s = synth();
  if (!s?.addEventListener) return () => {};
  s.addEventListener("voiceschanged", cb);
  return () => s.removeEventListener("voiceschanged", cb);
}

/** Parte el texto en frases cortas: las frases muy largas se cortan solas en algunos sistemas. */
export function chunks(text: string, max = 220): string[] {
  const clean = text.replace(/US\$/g, "dólares ").replace(/[*_#`>]/g, "").replace(/^\s*-\s+/gm, "").replace(/\s+/g, " ").trim();
  const out: string[] = [];
  for (const s of clean.split(/(?<=[.!?:;])\s+/)) {
    let rest = s.trim();
    while (rest.length > max) {
      const cut = rest.lastIndexOf(" ", max);
      out.push(rest.slice(0, cut > 40 ? cut : max));
      rest = rest.slice(cut > 40 ? cut + 1 : max);
    }
    if (rest) out.push(rest);
  }
  return out;
}

let token = 0;

// La voz avisa cada palabra que empieza (cuando la voz instalada lo permite): el avatar lo usa para
// acompañarla con la boca. No es el audio: solo el momento.
const wordListeners = new Set<() => void>();
export function onSpeechWord(cb: () => void): () => void { wordListeners.add(cb); return () => { wordListeners.delete(cb); }; }

export function stopSpeaking(): void {
  token += 1;
  synth()?.cancel();
}

/** Lee el texto. `onState(true)` al empezar a hablar y `onState(false)` al terminar o cortar. */
export function speak(text: string, onState?: (speaking: boolean) => void, kind: VoiceKind = "mujer"): void {
  const s = synth();
  if (!s) return;
  stopSpeaking();
  const mine = token;
  const parts = chunks(text);
  if (!parts.length) return;
  const voices = s.getVoices();
  const choice = chooseVoice(voices, kind);
  const idx = choice.index;
  let left = parts.length;
  const done = () => { left -= 1; if (left <= 0 && mine === token) onState?.(false); };
  parts.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(p);
    u.lang = idx >= 0 ? voices[idx]!.lang : "es-CL";
    if (idx >= 0) u.voice = voices[idx]!;
    u.pitch = choice.pitch;
    u.rate = choice.rate;
    if (i === 0) u.onstart = () => { if (mine === token) onState?.(true); };
    u.onboundary = () => { if (mine === token) wordListeners.forEach((cb) => cb()); };
    u.onend = done;
    u.onerror = done;
    s.speak(u);
  });
}
