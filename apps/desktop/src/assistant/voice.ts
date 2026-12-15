// Voz del asistente: usa las voces en español que trae el sistema (sin red y sin costo). Las
// preferencias son de este computador: hablar o no, mostrar el texto y silenciar.
export interface VoicePrefs { /** Lee las respuestas en voz alta. */ voice: boolean; /** Muestra el texto de las respuestas. */ text: boolean; /** Silencio momentáneo sin cambiar lo anterior. */ muted: boolean }

const KEY = "nucleo.asistente.voz";
const DEFAULTS: VoicePrefs = { voice: false, text: true, muted: false };

export function loadVoicePrefs(): VoicePrefs {
  try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<VoicePrefs>) }; } catch { return { ...DEFAULTS }; }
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
export function speak(text: string, onState?: (speaking: boolean) => void): void {
  const s = synth();
  if (!s) return;
  stopSpeaking();
  const mine = token;
  const parts = chunks(text);
  if (!parts.length) return;
  const voices = s.getVoices();
  const idx = pickVoice(voices);
  let left = parts.length;
  const done = () => { left -= 1; if (left <= 0 && mine === token) onState?.(false); };
  parts.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(p);
    u.lang = idx >= 0 ? voices[idx]!.lang : "es-CL";
    if (idx >= 0) u.voice = voices[idx]!;
    if (i === 0) u.onstart = () => { if (mine === token) onState?.(true); };
    u.onboundary = () => { if (mine === token) wordListeners.forEach((cb) => cb()); };
    u.onend = done;
    u.onerror = done;
    s.speak(u);
  });
}
