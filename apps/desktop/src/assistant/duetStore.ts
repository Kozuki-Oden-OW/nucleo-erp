// Los pendientes de NÚCLEO DUET, compartidos entre el botón del asistente (que los calcula, en todo
// NÚCLEO) y la pantalla del asistente (donde los ofrece su avatar). Qué se ocultó «por hoy» se
// guarda en este computador.
import { useSyncExternalStore } from "react";
import { hiddenToday, hideToday, type DuetNotice } from "./duet";

interface DuetState { notices: DuetNotice[]; hidden: string[] }

let state: DuetState = { notices: [], hidden: [] };
const listeners = new Set<() => void>();
const set = (next: DuetState) => { state = next; listeners.forEach((l) => l()); };

/** Deja los pendientes recién calculados y relee lo oculto de hoy. */
export function setDuetNotices(notices: DuetNotice[], today: string): void { set({ notices, hidden: hiddenToday(today) }); }
/** Oculta un pendiente por hoy. */
export function hideDuetNotice(today: string, id: string): void { set({ ...state, hidden: hideToday(today, id) }); }

/** Los pendientes que se muestran (sin los ocultos de hoy). */
export function shownNotices(s: DuetState): DuetNotice[] { return s.notices.filter((x) => !s.hidden.includes(x.id)); }

/** El estado de ahora (fuera de una pantalla). */
export const duetSnapshot = (): DuetState => state;

export function useDuet(): DuetState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => state);
}
