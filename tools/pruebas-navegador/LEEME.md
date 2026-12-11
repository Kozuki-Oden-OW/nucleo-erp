# Prueba del navegador de NÚCLEO con editores reales

`apps/desktop/src-tauri/src/browser.js` es el guion que NÚCLEO inyecta en cada página de su
navegador. Esta prueba lo carga en Chromium (el mismo motor de la ventana en Windows) sobre una
página con los cuadros de texto que usan los sitios de mensajería: dos editores Lexical (el de
WhatsApp Web es de esa familia), un elemento editable simple, uno anidado y un campo común.

Comprueba que:

- el cuadro de mensaje aparece en la lectura como «campo», con su etiqueta y lo que tiene escrito;
- escribir deja el texto exacto en el **estado interno del editor** (no solo en lo que se ve), que
  volver a escribir reemplaza, que los saltos de línea se respetan sin enviar, y que «Enviar» manda
  lo escrito;
- si la página no toma el texto, la acción responde con error en vez de decir «escrito»;
- todo lo anterior también vale cuando el navegador no ejecuta los comandos de edición
  (`SIN_EXEC=1`), que es lo que puede pasar con la ventana en segundo plano. En ese modo el elemento
  editable simple falla y lo dice: es el resultado esperado.

## Cómo correrla

```
cd tools/pruebas-navegador
npm install
npx playwright install chromium   # solo la primera vez
npm run probar
```

No es parte de la aplicación: sus dependencias (Lexical, esbuild, Playwright) se instalan solo aquí
y no entran al instalador. Correrla cada vez que cambie `browser.js`.
