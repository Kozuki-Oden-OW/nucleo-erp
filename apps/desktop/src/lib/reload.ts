// F5 (o Ctrl R) recarga la pantalla, no la aplicación: la empresa sigue abierta en NÚCLEO con la
// persona que entró. Sin esto, la carga inicial volvía a abrir la empresa desde cero y pedía la
// contraseña otra vez. Se recuerda cómo se estaba trabajando (en este computador o conectado a la
// oficina) solo mientras dura la ventana: al cerrar NÚCLEO se olvida y se entra como siempre.

export type WorkMode = "local" | "oficina";

const KEY = "nucleo:trabajando";

export function rememberWorkMode(mode: WorkMode): void {
  try {
    window.sessionStorage.setItem(KEY, mode);
  } catch {
    /* sin almacenamiento: F5 vuelve a la entrada, como antes */
  }
}

export function workModeBeforeReload(): WorkMode | null {
  try {
    const v = window.sessionStorage.getItem(KEY);
    return v === "local" || v === "oficina" ? v : null;
  } catch {
    return null;
  }
}
