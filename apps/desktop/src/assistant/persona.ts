// Cara y personalidad del asistente: las opciones del editor y el tono que resulta de la
// personalidad (mismo texto que arma el programa en Rust, `persona_tone`).
import type { AssistantPersona } from "../data";

export const DEFAULT_PERSONA: AssistantPersona = {
  name: "Núcleo", skin: 1, brows: 0, eyes: 0, hair_color: 0, hair_style: 0, lips: 0, nose: 0, beard: 0,
  sincerity: 70, enthusiasm: 50, humor: 20, directness: 70, model: "core", accent: 0,
};

export type FaceKey = "skin" | "brows" | "eyes" | "hair_color" | "hair_style" | "lips" | "nose" | "beard";
export type TraitKey = "sincerity" | "enthusiasm" | "humor" | "directness";

/** Las ocho características de la cara, con cinco opciones cada una. */
export const FACE: { key: FaceKey; label: string; options: string[]; swatches?: string[] }[] = [
  { key: "skin", label: "Color de piel", options: ["Muy clara", "Clara", "Trigueña", "Morena", "Oscura"], swatches: ["#f7dcc8", "#edc3a2", "#d29b72", "#a66f47", "#6f452c"] },
  { key: "brows", label: "Cejas", options: ["Rectas", "Arqueadas", "Gruesas", "Finas", "Inclinadas"] },
  { key: "eyes", label: "Color de ojos", options: ["Café", "Negro", "Verde", "Azul", "Miel"], swatches: ["#5b3a22", "#1f1a17", "#3f7a52", "#3a6ea5", "#a8742a"] },
  { key: "hair_color", label: "Color de pelo", options: ["Negro", "Castaño", "Rubio", "Colorín", "Cano"], swatches: ["#1c1917", "#5a3a26", "#d9b46a", "#a8482a", "#c9c7c2"] },
  { key: "hair_style", label: "Estilo de pelo", options: ["Corto", "Con volumen", "Largo", "Tomado", "Rapado"] },
  { key: "lips", label: "Labios", options: ["Finos", "Medios", "Gruesos", "Sonrisa", "Serios"] },
  { key: "nose", label: "Nariz", options: ["Pequeña", "Recta", "Ancha", "Respingada", "Marcada"] },
  { key: "beard", label: "Barba", options: ["Sin barba", "Sombra", "Candado", "Barba corta", "Bigote"] },
];

export const TRAITS: { key: TraitKey; label: string; low: string; high: string }[] = [
  { key: "sincerity", label: "Sinceridad", low: "Con mucho tacto", high: "Sin rodeos" },
  { key: "enthusiasm", label: "Entusiasmo", low: "Sobrio", high: "Animado" },
  { key: "humor", label: "Humor", low: "Sin bromas", high: "Con chispa" },
  { key: "directness", label: "Directo", low: "Explica el porqué", high: "Va al grano" },
];

const band = (v: number, low: string, mid: string, high: string) => (v <= 33 ? low : v <= 66 ? mid : high);

/** Cómo habla el asistente. Cambia el tono, nunca los datos. */
export function personaTone(p: AssistantPersona): string {
  return [
    `Te llamas ${p.name}.`,
    band(p.sincerity, "Dices las cosas con mucho tacto, cuidando cómo caen.", "Dices las cosas con franqueza y respeto.", "Dices las cosas sin rodeos ni adornos, aunque incomoden."),
    band(p.enthusiasm, "Tu tono es sobrio y calmado.", "Tu tono es cordial.", "Tu tono es animado y motivador: celebras los avances."),
    band(p.humor, "No haces bromas.", "Usas una nota de humor liviano cuando calza.", "Tienes humor y chispa, sin perder la precisión."),
    band(p.directness, "Das contexto y explicas el porqué antes de la conclusión.", "Equilibras la conclusión con algo de contexto.", "Vas al grano: la conclusión primero y solo el contexto necesario."),
    "La personalidad cambia tu tono, nunca los datos: las cifras, las fechas y los riesgos se dicen completos y exactos.",
  ].join(" ");
}
