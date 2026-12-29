// Recetas del negocio (docs/recetas): los flujos ya recorridos y anotados paso a paso. El asistente
// las lee con la herramienta `receta` antes de hacer un flujo, en vez de improvisarlo.
const files = import.meta.glob<string>("../../../../docs/recetas/*.md", { query: "?raw", import: "default", eager: true });

/**
 * La certificación del SII y conectar el asistente son trámites de una vez, no flujos del día; la de
 * los pendientes explica una pantalla a la persona. No se ofrecen: cada nombre ocupa lugar en cada llamada.
 */
const SKIP = ["certificacion-sii-paso-a-paso", "asistente-con-deepseek", "asistente-con-kimi", "pendientes-del-asistente", "oficina-claude-y-actualizar"];
const MAX = 16000;

export const RECIPES: Record<string, { title: string; text: string }> = {};
for (const [path, text] of Object.entries(files)) {
  const name = path.split("/").pop()!.replace(/\.md$/, "");
  if (SKIP.includes(name)) continue;
  const title = (text.split("\n").find((l) => l.startsWith("# ")) ?? name).replace(/^#\s*/, "").replace(/^Receta( del (robot|agente))?:\s*/i, "");
  RECIPES[name] = { title, text: text.length > MAX ? `${text.slice(0, MAX)}\n\n[La receta sigue; lo anterior cubre el flujo principal.]` : text };
}
export const RECIPE_NAMES = Object.keys(RECIPES).sort();

export type RecipeBook = Record<string, { title: string; text: string }>;
/** Las recetas de NÚCLEO con los procedimientos del negocio encima. Con el mismo nombre, lo que dice el
 *  negocio va primero y manda; la receta de NÚCLEO queda debajo como referencia. */
export function recipeBook(own: { name: string; title: string; text: string }[]): RecipeBook {
  const out: RecipeBook = { ...RECIPES };
  for (const p of own) {
    const base = RECIPES[p.name];
    out[p.name] = { title: p.title, text: base ? `# ${p.title}\n\nASÍ LO PIDE ESTE NEGOCIO (manda sobre lo de abajo):\n${p.text}\n\n---\n\nReceta de NÚCLEO, como referencia:\n${base.text}` : `# ${p.title}\n\n${p.text}` };
  }
  return out;
}
