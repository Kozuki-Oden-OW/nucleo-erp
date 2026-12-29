// Motores para leer documentos en el computador (src/agent/docText.ts): el OCR con su idioma y los
// decodificadores de imágenes de los PDF. Van como archivos aparte en «lectura/» porque los carga un
// proceso propio (worker), y solo cuando se usan.
import { createReadStream, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const need = createRequire(import.meta.url);
const dir = (name) => dirname(need.resolve(`${name}/package.json`));
const FILES = {
  "worker.min.js": join(dir("tesseract.js"), "dist/worker.min.js"),
  "tesseract-core-simd-lstm.wasm.js": join(dir("tesseract.js-core"), "tesseract-core-simd-lstm.wasm.js"),
  "spa.traineddata.gz": join(dir("@tesseract.js-data/spa"), "4.0.0_best_int/spa.traineddata.gz"),
  "openjpeg.wasm": join(dir("pdfjs-dist"), "wasm/openjpeg.wasm"),
  "jbig2.wasm": join(dir("pdfjs-dist"), "wasm/jbig2.wasm"),
  "qcms_bg.wasm": join(dir("pdfjs-dist"), "wasm/qcms_bg.wasm"),
};
const mime = (file) => (file.endsWith(".js") ? "text/javascript" : file.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");

export function lectura() {
  return {
    name: "nucleo-lectura",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = /\/lectura\/([\w.-]+)(?:\?.*)?$/.exec(req.url ?? "")?.[1];
        const file = name ? FILES[name] : undefined;
        if (!file) return next();
        res.setHeader("Content-Type", mime(file));
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const [name, file] of Object.entries(FILES)) this.emitFile({ type: "asset", fileName: `lectura/${name}`, source: readFileSync(file) });
    },
  };
}
