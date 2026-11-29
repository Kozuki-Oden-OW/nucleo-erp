// Cara del asistente dibujada con las opciones que elige cada negocio (8 características, 5 opciones
// cada una). Es un dibujo 2D; el editor y los datos son los mismos que usará el modelo 3D.
import type { AssistantPersona } from "../data";
import { FACE } from "./persona";

const sw = (key: string, i: number, fallback: string) => FACE.find((f) => f.key === key)?.swatches?.[i] ?? fallback;
const LINE = "rgb(40 24 16 / .55)";

function Hair({ style, color, back }: { style: number; color: string; back?: boolean }) {
  if (back) {
    if (style === 2) return <path d="M27 58 C24 30 42 16 60 16 C78 16 96 30 93 58 L96 104 L80 104 L80 60 L40 60 L40 104 L24 104 Z" fill={color} />;
    if (style === 3) return <circle cx="60" cy="14" r="10" fill={color} />;
    if (style === 1) return <path d="M24 56 C18 26 42 10 60 10 C78 10 102 26 96 56 C92 44 84 36 60 36 C36 36 28 44 24 56 Z" fill={color} />;
    return null;
  }
  switch (style) {
    case 4: return <path d="M31 52 C30 30 44 22 60 22 C76 22 90 30 89 52 C84 40 74 34 60 34 C46 34 36 40 31 52 Z" fill={color} opacity=".45" />;
    case 1: return <path d="M28 54 C24 26 44 14 60 14 C76 14 96 26 92 54 C88 40 78 32 66 34 C56 28 40 34 28 54 Z" fill={color} />;
    case 2: return <path d="M29 56 C26 30 44 19 60 19 C76 19 94 30 91 56 C86 42 76 36 60 40 C48 34 34 42 29 56 Z" fill={color} />;
    case 3: return <path d="M30 52 C29 30 44 21 60 21 C76 21 91 30 90 52 C84 38 74 31 60 31 C46 31 36 38 30 52 Z" fill={color} />;
    default: return <path d="M30 54 C28 30 44 20 60 20 C76 20 92 30 90 54 C86 42 78 34 64 36 C52 32 38 38 30 54 Z" fill={color} />;
  }
}

function Brows({ kind, color }: { kind: number; color: string }) {
  const w = kind === 2 ? 4 : kind === 3 ? 1.6 : 2.6;
  const d = [
    ["M40 52 L52 52", "M68 52 L80 52"],
    ["M40 53 Q46 47 52 52", "M68 52 Q74 47 80 53"],
    ["M39 52 Q46 49 53 52", "M67 52 Q74 49 81 52"],
    ["M40 52 Q46 49 52 52", "M68 52 Q74 49 80 52"],
    ["M40 50 L52 54", "M68 54 L80 50"],
  ][kind] ?? ["M40 52 L52 52", "M68 52 L80 52"];
  return <g stroke={color} strokeWidth={w} strokeLinecap="round" fill="none">{d.map((p) => <path key={p} d={p} />)}</g>;
}

function Nose({ kind }: { kind: number }) {
  const d = ["M58 70 Q60 72 62 70", "M60 60 L60 70 M57 71 Q60 73 63 71", "M55 70 Q60 75 65 70 M56 70 Q54 67 57 66 M64 70 Q66 67 63 66", "M61 61 Q63 68 59 70 Q61 72 63 70", "M59 58 Q64 66 62 71 Q59 73 56 71"][kind] ?? "";
  return <path d={d} stroke={LINE} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />;
}

function Lips({ kind, speaking }: { kind: number; speaking: boolean }) {
  if (speaking) return <ellipse className="nucleo-face-talk" cx="60" cy="82" rx="7" ry="4" fill="#7a2e2a" />;
  switch (kind) {
    case 0: return <path d="M52 82 Q60 85 68 82" stroke="#a8544d" strokeWidth="2" strokeLinecap="round" fill="none" />;
    case 2: return <path d="M51 81 Q56 78 60 80 Q64 78 69 81 Q60 90 51 81 Z" fill="#b85c55" />;
    case 3: return <path d="M50 79 Q60 91 70 79 Q60 84 50 79 Z" fill="#b85c55" stroke="#8f3f3a" strokeWidth="1" />;
    case 4: return <path d="M52 83 L68 83" stroke="#a8544d" strokeWidth="2.6" strokeLinecap="round" />;
    default: return <path d="M52 81 Q56 79 60 81 Q64 79 68 81 Q60 87 52 81 Z" fill="#b85c55" />;
  }
}

function Beard({ kind, color }: { kind: number; color: string }) {
  switch (kind) {
    case 1: return <path d="M33 70 Q36 96 60 100 Q84 96 87 70 Q82 86 68 86 Q60 82 52 86 Q38 86 33 70 Z" fill={color} opacity=".28" />;
    case 2: return <path d="M50 78 Q60 74 70 78 L69 90 Q60 97 51 90 Z M54 81 Q60 86 66 81 Q60 79 54 81 Z" fill={color} fillRule="evenodd" />;
    case 3: return <path d="M32 66 Q34 96 60 101 Q86 96 88 66 Q83 82 69 78 Q60 74 51 78 Q37 82 32 66 Z M53 81 Q60 87 67 81 Q60 79 53 81 Z" fill={color} fillRule="evenodd" />;
    case 4: return <path d="M49 79 Q55 73 60 76 Q65 73 71 79 Q65 78 60 79 Q55 78 49 79 Z" fill={color} />;
    default: return null;
  }
}

export function Face({ persona, size = 96, speaking = false, className }: { persona: AssistantPersona; size?: number; speaking?: boolean; className?: string }) {
  const skin = sw("skin", persona.skin, "#edc3a2");
  const hair = sw("hair_color", persona.hair_color, "#1c1917");
  const eyes = sw("eyes", persona.eyes, "#5b3a22");
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label={`Cara de ${persona.name}`} className={className} style={{ display: "block", flex: "none" }}>
      <style>{"@keyframes nucleo-face-talk{0%,100%{transform:scaleY(.35)}50%{transform:scaleY(1.15)}}@keyframes nucleo-face-blink{0%,92%,100%{transform:scaleY(1)}96%{transform:scaleY(.1)}}.nucleo-face-talk{transform-origin:60px 82px;animation:nucleo-face-talk .32s ease-in-out infinite}.nucleo-face-eyes{transform-origin:60px 60px;animation:nucleo-face-blink 5s infinite}@media (prefers-reduced-motion:reduce){.nucleo-face-talk,.nucleo-face-eyes{animation:none}}"}</style>
      <circle cx="60" cy="60" r="58" fill="var(--color-accent-soft, #f3e3da)" />
      <clipPath id="nucleo-face-clip"><circle cx="60" cy="60" r="58" /></clipPath>
      <g clipPath="url(#nucleo-face-clip)">
        <Hair style={persona.hair_style} color={hair} back />
        <path d="M22 122 Q24 98 48 94 L72 94 Q96 98 98 122 Z" fill="var(--color-accent, #c2410c)" />
        <path d="M50 84 L50 97 Q60 104 70 97 L70 84 Z" fill={skin} />
        <path d="M50 90 Q60 96 70 90 L70 86 L50 86 Z" fill="rgb(0 0 0 / .12)" />
        <ellipse cx="31" cy="62" rx="4.5" ry="7" fill={skin} />
        <ellipse cx="89" cy="62" rx="4.5" ry="7" fill={skin} />
        <path d="M32 56 C32 34 44 26 60 26 C76 26 88 34 88 56 C88 78 76 94 60 94 C44 94 32 78 32 56 Z" fill={skin} />
        <Beard kind={persona.beard} color={hair} />
        <g className="nucleo-face-eyes">
          <ellipse cx="46" cy="60" rx="5.4" ry="3.8" fill="#fff" />
          <ellipse cx="74" cy="60" rx="5.4" ry="3.8" fill="#fff" />
          <circle cx="46" cy="60" r="3" fill={eyes} />
          <circle cx="74" cy="60" r="3" fill={eyes} />
          <circle cx="46" cy="60" r="1.3" fill="#111" />
          <circle cx="74" cy="60" r="1.3" fill="#111" />
          <circle cx="47.2" cy="58.8" r=".7" fill="#fff" />
          <circle cx="75.2" cy="58.8" r=".7" fill="#fff" />
        </g>
        <Brows kind={persona.brows} color={hair} />
        <Nose kind={persona.nose} />
        <Lips kind={persona.lips} speaking={speaking} />
        <Hair style={persona.hair_style} color={hair} />
      </g>
    </svg>
  );
}
