import { createEditor, $getRoot, KEY_ENTER_COMMAND, COMMAND_PRIORITY_HIGH, $createParagraphNode } from "lexical";
import { registerPlainText } from "@lexical/plain-text";
import { registerRichText, HeadingNode, QuoteNode } from "@lexical/rich-text";

function make(id, rich) {
  const el = document.getElementById(id);
  const editor = createEditor({ namespace: id, nodes: rich ? [HeadingNode, QuoteNode] : [], onError: (e) => { window.__errs = (window.__errs || []).concat(String(e)); } });
  editor.setRootElement(el);
  (rich ? registerRichText : registerPlainText)(editor);
  // Como WhatsApp: Enter envía (y limpia), no inserta salto.
  editor.registerCommand(KEY_ENTER_COMMAND, (ev) => {
    if (ev && ev.shiftKey) return false;
    if (ev) ev.preventDefault();
    send(id, editor);
    return true;
  }, COMMAND_PRIORITY_HIGH);
  return editor;
}
function textOf(editor) { let t = ""; editor.getEditorState().read(() => { t = $getRoot().getTextContent(); }); return t; }
function send(id, editor) {
  const t = textOf(editor);
  if (!t.trim()) return;
  (window.__sent = window.__sent || []).push({ id, t });
  editor.update(() => { const r = $getRoot(); r.clear(); r.append($createParagraphNode()); });
}
window.__editors = { plain: make("plain", false), rich: make("rich", true) };
window.__textOf = (k) => textOf(window.__editors[k]);
document.getElementById("enviar").addEventListener("click", () => send("rich", window.__editors.rich));
