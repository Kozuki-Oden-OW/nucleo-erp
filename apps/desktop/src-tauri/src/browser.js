// Guion del Navegador de NÚCLEO. Se inyecta en todos los marcos de cada página, antes que sus guiones.
//
// NÚCLEO le habla a la página con `window.__nucleoWeb.run(orden)` (solo en el marco principal) y
// recoge el resultado con `size`/`part`/`done`. Los marcos de otro origen se leen por mensajes entre
// ventanas: cada marco contesta con su propio texto y sus propios controles.
//
// La clave de un ingreso solo la recibe un documento del sitio guardado en el acceso: el marco
// principal comprueba su propio host, y a un marco se le envía con el origen exacto como destino.
(function () {
  "use strict";
  // Choque de nombres con el propio navegador. La ventana de NÚCLEO trae definido `window.ipc`
  // (lo pone el motor de la ventana y no se puede borrar ni redefinir). Las aplicaciones GWT
  // antiguas del SII («Upload de muestras impresas») cargan su código en un marco «….cache.html»,
  // con nombres abreviados al azar, y una de sus funciones se llama justamente `ipc`: declararla
  // falla («Identifier 'ipc' has already been declared»), ese bloque de código no corre y la
  // página queda en blanco. En esos documentos, que traen todo su código dentro del propio archivo,
  // se cambia el nombre `ipc` por otro en cada bloque antes de que se ejecute (el analizador de la
  // página deja pasar a los observadores justo antes de ejecutar cada bloque).
  //
  // Esas aplicaciones crean su marco vacío y lo llevan de inmediato a «….cache.html». El navegador
  // reutiliza entonces la MISMA ventana (con sus variables) para el documento nuevo y este guion no
  // vuelve a correr: quien queda vivo es el que corrió en el marco vacío. Por eso el marco vacío
  // deja un aviso en `$wnd`, la primera variable que asigna el código de GWT («var $wnd = parent»):
  // al asignarla, se pone el observador en el documento que haya en ese momento.
  var ipcRenamed = 0;
  try {
    var ipcProp = Object.getOwnPropertyDescriptor(window, "ipc");
    if (ipcProp && !ipcProp.configurable && typeof MutationObserver === "function") {
      var IPC_RX = new RegExp("(?<![\\w$])ipc(?=[^\\w$])", "g");
      var renameIpc = function (s) {
        if (!s || s.tagName !== "SCRIPT" || s.src) return;
        var t = s.textContent;
        if (!t || t.indexOf("ipc") < 0) return;
        var n = t.replace(IPC_RX, "ipc$nucleo");
        if (n !== t) {
          s.textContent = n;
          ipcRenamed++;
        }
      };
      var ipcWatched = null;
      var watchIpc = function () {
        var d = document;
        if (d === ipcWatched || !/\.cache\.html$/i.test(location.pathname)) return;
        ipcWatched = d;
        new MutationObserver(function (recs) {
          for (var i = 0; i < recs.length; i++) {
            var r = recs[i];
            if (r.type === "characterData") {
              renameIpc(r.target && r.target.parentNode);
              continue;
            }
            renameIpc(r.target);
            for (var j = 0; j < r.addedNodes.length; j++) {
              var nd = r.addedNodes[j];
              renameIpc(nd.nodeType === 1 ? nd : nd.parentNode);
            }
          }
        }).observe(d, { childList: true, subtree: true, characterData: true });
      };
      watchIpc();
      var inFrame = true;
      try {
        inFrame = window.top !== window;
      } catch (e) {}
      if (inFrame && location.href === "about:blank" && !Object.getOwnPropertyDescriptor(window, "$wnd")) {
        var gwtWnd;
        Object.defineProperty(window, "$wnd", {
          configurable: true,
          enumerable: false,
          get: function () {
            return gwtWnd;
          },
          set: function (v) {
            gwtWnd = v;
            try {
              watchIpc();
            } catch (e) {}
          },
        });
      }
    }
  } catch (e) {}

  if (window.__nucleoWebLoaded) return;
  try {
    Object.defineProperty(window, "__nucleoWebLoaded", { value: true });
  } catch (e) {
    return;
  }

  // Modo de compatibilidad. Algunas aplicaciones antiguas (del SII, hechas con GWT y compiladas solo
  // para Internet Explorer y Firefox) eligen su versión mirando `navigator.userAgent` y, ante un
  // navegador Chromium, no cargan nada. Si la persona o el agente abrió la página en este modo,
  // el documento se presenta como Firefox ANTES de que corran los guiones de la página. La marca
  // vive en `sessionStorage`: vale solo para ese sitio y mientras dure la ventana.
  var COMPAT_KEY = "__nucleo_compat";
  var FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0";
  var COMPAT = "";
  try {
    COMPAT = window.sessionStorage.getItem(COMPAT_KEY) === "firefox" ? "firefox" : "";
  } catch (e) {}
  if (COMPAT) {
    try {
      var navProto = Object.getPrototypeOf(navigator);
      var fake = function (k, v) {
        try {
          Object.defineProperty(navProto, k, {
            get: function () {
              return v;
            },
            configurable: true,
          });
        } catch (e) {}
      };
      fake("userAgent", FIREFOX);
      fake("appVersion", "5.0 (Windows)");
      fake("vendor", "");
      fake("productSub", "20100101");
      fake("userAgentData", undefined);
    } catch (e) {}
  }

  // Errores de la página (guiones que fallan, archivos que no cargan): quedan anotados para el
  // diagnóstico de la lectura. Solo los últimos.
  var errs = [];
  function noteError(t) {
    t = String(t == null ? "" : t).replace(/\s+/g, " ").trim();
    if (!t) return;
    if (t.length > 240) t = t.slice(0, 239) + "…";
    if (errs.length && errs[errs.length - 1] === t) return;
    errs.push(t);
    if (errs.length > 8) errs.shift();
  }
  function shortSrc(u) {
    u = String(u || "").split("?")[0].split("#")[0];
    return u.length > 140 ? "…" + u.slice(-139) : u;
  }
  try {
    window.addEventListener(
      "error",
      function (ev) {
        var el = ev && ev.target;
        if (el && el !== window && el.tagName) {
          var src = el.src || el.href || "";
          if (src && /^(SCRIPT|LINK|IFRAME|FRAME)$/.test(el.tagName)) noteError("no cargó " + el.tagName.toLowerCase() + ": " + shortSrc(src));
          return;
        }
        if (ev && ev.message) noteError(ev.message + (ev.filename ? " (" + shortSrc(ev.filename) + ":" + (ev.lineno || 0) + ")" : ""));
      },
      true
    );
    window.addEventListener("unhandledrejection", function (ev) {
      var r = ev && ev.reason;
      noteError("promesa rechazada: " + (r && r.message ? r.message : r));
    });
  } catch (e) {}
  // Pedidos de la página (XHR) que el servidor rechazó o que no llegaron: una aplicación que se
  // queda en blanco suele ser por uno de estos. Solo se anota el resultado; el pedido no se toca.
  try {
    var xhrSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function () {
      try {
        var x = this;
        x.addEventListener("loadend", function () {
          try {
            if (x.status === 0 || x.status >= 400) noteError("pedido sin respuesta válida (" + x.status + "): " + shortSrc(x.responseURL || ""));
          } catch (e) {}
        });
      } catch (e) {}
      return xhrSend.apply(this, arguments);
    };
  } catch (e) {}

  var K = "__nucleo_web__";
  var TOP = false;
  try {
    TOP = window.top === window;
  } catch (e) {}
  var MAX_TEXT = 200000;
  var MAX_CONTROLS = 400;
  var MAX_FILE = 25 * 1024 * 1024;
  // Los controles conservan su número mientras dure el documento: así, después de una acción,
  // NÚCLEO puede informar solo lo que cambió. `DOC` distingue este documento del que lo reemplace
  // en el mismo marco.
  var DOC = Math.random().toString(36).slice(2, 10);
  var els = []; // número local → WeakRef del elemento
  var known = typeof WeakMap === "function" ? new WeakMap() : null;
  var alerts = []; // avisos (alert) que mostró la página desde la última lectura

  function refOf(el) {
    var n = known ? known.get(el) : undefined;
    if (n === undefined) {
      n = els.length;
      els.push(typeof WeakRef === "function" ? new WeakRef(el) : { deref: function () { return el; } });
      if (known) known.set(el, n);
    }
    return n;
  }
  function elAt(n) {
    var r = els[n];
    return r ? r.deref() : null;
  }

  // Un `alert` nativo detiene la página hasta que alguien lo cierra y el agente no lo ve. Es solo un
  // aviso: se muestra en una franja dentro de la página y queda anotado para la próxima lectura.
  // `confirm` y `prompt` no se tocan: son decisiones de la persona.
  try {
    window.alert = function (m) {
      var t = clean(m, 400);
      if (!t) return;
      alerts.push(t);
      if (alerts.length > 5) alerts.shift();
      try {
        var b = document.createElement("div");
        b.textContent = "Aviso de la página: " + t + "  ✕";
        b.setAttribute("role", "alert");
        b.style.cssText =
          "position:fixed;z-index:2147483647;top:8px;left:50%;transform:translateX(-50%);max-width:min(720px,92vw);" +
          "background:#1f2937;color:#fff;font:14px/1.4 system-ui,sans-serif;padding:10px 14px;border-radius:8px;" +
          "box-shadow:0 6px 24px rgba(0,0,0,.35);cursor:pointer;white-space:pre-wrap";
        b.addEventListener("click", function () {
          b.remove();
        });
        (document.body || document.documentElement).appendChild(b);
        setTimeout(function () {
          b.remove();
        }, 15000);
      } catch (e) {}
    };
  } catch (e) {}

  function clean(s, n) {
    s = String(s == null ? "" : s).replace(/\s+/g, " ").trim();
    return n && s.length > n ? s.slice(0, n - 1) + "…" : s;
  }

  function visible(el) {
    if (!el || !el.getClientRects || !el.getClientRects().length) return false;
    var st = window.getComputedStyle(el);
    return st.visibility !== "hidden" && st.display !== "none";
  }

  function labelOf(el) {
    var t = el.getAttribute("aria-label") || "";
    if (!t && el.id) {
      try {
        var l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
        if (l) t = l.innerText;
      } catch (e) {}
    }
    if (!t && el.closest) {
      var wrap = el.closest("label");
      if (wrap) t = wrap.innerText;
    }
    if (!t) t = el.innerText || "";
    if (!clean(t)) t = el.getAttribute("placeholder") || el.getAttribute("title") || "";
    if (!clean(t) && (el.type === "submit" || el.type === "button")) t = el.value || "";
    if (!clean(t)) {
      var img = el.querySelector && el.querySelector("img[alt]");
      if (img) t = img.getAttribute("alt");
    }
    if (!clean(t)) t = el.getAttribute("name") || el.id || "";
    return clean(t, 90);
  }

  // Cuadro de texto que no es <input> ni <textarea>: un elemento editable (el cuadro de mensaje de
  // WhatsApp Web, los editores de correo o de fichas). Vale el elemento que lleva el atributo, no lo
  // que tiene dentro.
  function isEditable(el) {
    if (!el || !el.getAttribute) return false;
    var ce = el.getAttribute("contenteditable");
    if (ce === null) return false;
    ce = String(ce).toLowerCase();
    return ce === "" || ce === "true" || ce === "plaintext-only";
  }

  // Nombre de un cuadro editable: su etiqueta accesible o su texto de ayuda, nunca lo que tiene escrito.
  function editableLabel(el) {
    var t = el.getAttribute("aria-label") || "";
    if (!clean(t)) {
      var by = el.getAttribute("aria-labelledby");
      if (by) {
        try {
          var parts = by.split(/\s+/);
          for (var i = 0; i < parts.length; i++) {
            var l = document.getElementById(parts[i]);
            if (l) t += " " + (l.innerText || "");
          }
        } catch (e) {}
      }
    }
    if (!clean(t))
      t = el.getAttribute("aria-placeholder") || el.getAttribute("data-placeholder") || el.getAttribute("placeholder") || el.getAttribute("title") || "";
    return clean(t, 90) || "cuadro de texto";
  }

  // Una seña del control que no cambia cuando el sitio cambia sus textos: su identificador de prueba,
  // su nombre de campo o su id. Un id armado por un programa («:r3:», «mat-input-7») no sirve.
  function stableAttr(el) {
    var names = ["data-testid", "data-test", "data-cy", "data-qa", "formcontrolname", "name", "id"];
    for (var i = 0; i < names.length; i++) {
      var v = el.getAttribute && el.getAttribute(names[i]);
      if (!v || v.length > 80) continue;
      if (/[:{}]|\d{3,}|^(mui|mat|cdk|radix|headlessui|react|ember|ng|p-|el-)[-_\d]|[0-9a-f]{8,}/i.test(v)) continue;
      if (names[i] === "id" && /\d$/.test(v)) continue;
      return names[i] + "=" + v;
    }
    return "";
  }

  function editableText(el) {
    var t = "";
    try {
      t = el.innerText || el.textContent || "";
    } catch (e) {}
    return t.replace(/[\u200b\ufeff]/g, "");
  }

  function kindOf(el) {
    var tag = el.tagName.toLowerCase();
    if (tag === "a") return "enlace";
    if (tag === "select") return "lista";
    if (tag === "textarea") return "campo";
    if (tag === "iframe" || tag === "embed" || tag === "object") return "documento";
    if (tag === "input") {
      var t = (el.type || "text").toLowerCase();
      if (t === "checkbox" || t === "radio") return "casilla";
      if (t === "submit" || t === "button" || t === "image" || t === "reset") return "botón";
      if (t === "password") return "clave";
      if (t === "file") return "archivo";
      return "campo";
    }
    if (isEditable(el)) return "campo";
    var role = el.getAttribute("role");
    if (role === "link") return "enlace";
    if (role === "tab") return "pestaña";
    if (role === "checkbox" || role === "switch" || role === "radio") return "casilla";
    return "botón";
  }

  // Un botón sin texto (solo un ícono) se nombra por lo que tiene al lado: el título de su fila o,
  // si no hay, el nombre del ícono. Así se pueden abrir acordeones como los del SII.
  function contextLabel(el) {
    var p = el.parentElement;
    for (var k = 0; k < 3 && p && p !== document.body; k++, p = p.parentElement) {
      var t = clean(p.innerText);
      if (t && t.length <= 90) return t;
      if (t) break;
    }
    var m = /(?:^|\s)(?:bi|fa|fas|far|icon|glyphicon|mdi)-([a-z0-9-]+)/i.exec(typeof el.className === "string" ? el.className : "");
    return m ? m[1].replace(/-/g, " ") : "";
  }

  var DOC_URL = /\.(pdf|xml|csv|xlsx?|zip)(\?|#|$)|pdf|descarg|download/i;

  var CONTROLS =
    "a[href], button, input, select, textarea, [role=button], [role=link], [role=tab], " +
    "[role=menuitem], [role=checkbox], [role=switch], [onclick], iframe[src], embed[src], object[data], " +
    "[contenteditable]:not([contenteditable=false])";

  // Elementos que se pulsan sin ser botones ni enlaces (menús y acordeones hechos con <div>, <li> o
  // <a> sin dirección): se reconocen por el cursor de mano. Solo el más externo y con texto corto.
  function pointerExtras(limit) {
    var out = [];
    var all = [];
    try {
      all = document.querySelectorAll("a:not([href]), summary, li, div, span, td, h2, h3, h4, h5, p, [tabindex], [data-toggle], [data-bs-toggle]");
    } catch (e) {}
    for (var i = 0; i < all.length && i < 6000 && out.length < limit; i++) {
      var el = all[i];
      try {
        if (window.getComputedStyle(el).cursor !== "pointer") continue;
        var p = el.parentElement;
        if (p && p !== document.body && window.getComputedStyle(p).cursor === "pointer") continue;
        if (el.closest(CONTROLS) || el.querySelector(CONTROLS + ", label")) continue;
        if (!visible(el)) continue;
        var t = clean(el.innerText);
        // Una tarjeta que es solo una imagen (un medio de pago, un ícono) vale por su texto alternativo.
        if (!t) t = iconLabel(el);
        if (!t || t.length > 80) continue;
        out.push(el);
      } catch (e) {}
    }
    return out;
  }

  // Nombre de un elemento sin texto: su etiqueta accesible, su título o el de la imagen que contiene.
  function iconLabel(el) {
    var t = el.getAttribute("aria-label") || el.getAttribute("title") || "";
    if (!clean(t) && el.querySelector) {
      var img = el.querySelector("img[alt], svg[aria-label], [title]");
      if (img) t = img.getAttribute("alt") || img.getAttribute("aria-label") || img.getAttribute("title") || "";
    }
    return clean(t, 90);
  }

  // Una casilla u opción oculta (dibujada con una tarjeta o una imagen) se maneja por su etiqueta
  // visible: se pulsa la etiqueta y el estado se lee de la casilla.
  function proxyOf(el) {
    var l = null;
    try {
      if (el.id) l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
    } catch (e) {}
    if (!l && el.closest) l = el.closest("label");
    if (!l && el.parentElement && el.parentElement !== document.body) l = el.parentElement;
    return l && visible(l) ? l : null;
  }

  // Datos para el diagnóstico de una página que no carga: estado, guiones y errores de este marco.
  function diagOf() {
    var scripts = [];
    var inline = 0;
    try {
      var list = document.getElementsByTagName("script");
      for (var i = 0; i < list.length; i++) {
        if (!list[i].src) inline++;
        else if (scripts.length < 14) scripts.push(shortSrc(list[i].src));
      }
    } catch (e) {}
    var nodes = 0;
    var fields = 0;
    var hidden = 0;
    try {
      nodes = document.getElementsByTagName("*").length;
      var fs = document.querySelectorAll("input:not([type=hidden]),select,textarea,button");
      fields = fs.length;
      for (var j = 0; j < fs.length; j++) if (!visible(fs[j])) hidden++;
    } catch (e) {}
    return {
      href: shortSrc(location.href),
      ready: document.readyState || "",
      scripts: scripts,
      inline: inline,
      nodes: nodes,
      fields: fields,
      hidden: hidden,
      renamed: ipcRenamed,
      fileInputs: (function () {
        try {
          return document.querySelectorAll("input[type=file]").length;
        } catch (e) {
          return 0;
        }
      })(),
      errors: errs.slice(),
      ua: TOP ? String(navigator.userAgent || "").slice(0, 160) : undefined,
    };
  }

  function snapshot(a) {
    var out = [];
    var list = [];
    try {
      list = Array.prototype.slice.call(document.querySelectorAll(CONTROLS));
    } catch (e) {}
    var std = list.length;
    list = list.concat(pointerExtras(120));
    for (var i = 0; i < list.length && out.length < MAX_CONTROLS; i++) {
      var el = list[i];
      var tag = el.tagName.toLowerCase();
      if (tag === "input" && (el.type || "").toLowerCase() === "hidden") continue;
      var kind = kindOf(el);
      var target = el;
      var hiddenFile = false;
      if (i < std && !visible(el)) {
        if (kind === "archivo") {
          // Un campo de archivo oculto tras un botón propio de la página: se informa igual, porque
          // es por donde se le entregan archivos.
          hiddenFile = true;
        } else {
          if (kind !== "casilla" || tag !== "input") continue;
          target = proxyOf(el);
          if (!target) continue;
        }
      }
      var rich = tag !== "input" && tag !== "textarea" && isEditable(el);
      // De un editor con partes editables anidadas cuenta solo la de afuera.
      if (rich && el.parentElement && el.parentElement.isContentEditable) continue;
      var c = { n: 0, k: kind, l: rich ? editableLabel(el) : labelOf(el) };
      if (hiddenFile) {
        c.l = c.l || "campo de archivo";
        c.h = 1;
      }
      if (target !== el) c.l = clean(target.innerText, 90) || iconLabel(target) || c.l;
      if (kind === "documento") {
        var src = el.src || el.data || "";
        if (!DOC_URL.test(src) && !/pdf/i.test(el.type || "")) continue;
        c.l = c.l || "documento incrustado";
      } else if (kind === "campo") {
        c.v = clean(rich ? editableText(el) : el.value, 120);
      } else if (kind === "clave") {
        c.v = el.value ? "(con contenido)" : "";
      } else if (kind === "lista") {
        var o = el.options[el.selectedIndex];
        c.v = o ? clean(o.text, 60) : "";
        c.o = [];
        for (var j = 0; j < el.options.length && j < 14; j++) c.o.push(clean(el.options[j].text, 40));
        if (el.options.length > 14) c.o.push("… " + (el.options.length - 14) + " más");
      } else if (kind === "casilla") {
        c.v = el.checked || el.getAttribute("aria-checked") === "true" ? "marcada" : "sin marcar";
      } else if (!c.l) {
        c.l = contextLabel(el);
        if (!c.l) continue;
      }
      if (kind === "botón" && el.hasAttribute("aria-expanded"))
        c.v = el.getAttribute("aria-expanded") === "true" ? "abierto" : "cerrado";
      if (el.disabled || el.getAttribute("aria-disabled") === "true") c.d = 1;
      var sign = stableAttr(el);
      if (sign) c.a = sign;
      c.n = refOf(target);
      out.push(c);
    }
    var said = alerts;
    alerts = [];
    var text = "";
    try {
      text = (document.body && document.body.innerText) || "";
    } catch (e) {}
    var tidy = function (s) {
      return s.replace(/[ \t ]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    };
    text = tidy(text);
    // Las opciones de una lista desplegable ya van en su control (las primeras y cuántas más hay):
    // en el texto queda solo la elegida. Una lista de comunas no ocupa cientos de líneas.
    try {
      var sels = document.querySelectorAll("select");
      for (var si = 0; si < sels.length && si < 80; si++) {
        var sel = sels[si];
        if (sel.options.length < 4) continue;
        var blk = tidy(sel.innerText || "");
        if (blk.length < 30) continue;
        var at = text.indexOf(blk);
        if (at < 0) continue;
        var cur = sel.options[sel.selectedIndex];
        text = text.slice(0, at) + (cur ? clean(cur.text, 60) : "") + text.slice(at + blk.length);
      }
    } catch (e) {}
    return {
      href: location.href,
      title: clean(document.title, 200),
      type: document.contentType || "",
      text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + "\n[…texto recortado…]" : text,
      controls: out,
      doc: DOC,
      alerts: said,
      errors: errs.length,
      diag: a && a.diag ? diagOf() : undefined,
    };
  }

  function setValue(el, v) {
    var proto =
      el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var d = Object.getOwnPropertyDescriptor(proto, "value");
    try {
      el.focus();
    } catch (e) {}
    if (d && d.set) d.set.call(el, v);
    else el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // ¿El campo quedó con lo que se escribió? Un sitio puede darle formato (un teléfono con espacios, un
  // monto con puntos, el RUT con guion): vale si las letras y los números son los mismos.
  function sameValue(shown, wanted) {
    var n = function (t) {
      return String(t == null ? "" : t).toLowerCase().replace(/[^0-9a-z\u00e0-\u024f]/g, "");
    };
    var a = n(shown);
    var b = n(wanted);
    if (!b) return !clean(shown) || clean(shown) === clean(wanted);
    if (a === b) return true;
    // Con el prefijo del país puesto por el sitio: +56 9 1234 5678.
    return /^\d{6,}$/.test(b) && /^\d+$/.test(a) && a.slice(-b.length) === b;
  }

  // Un cuadro que despliega opciones mientras se escribe: salir de él las cerraría.
  function isCombo(el) {
    return el.getAttribute("role") === "combobox" || !!el.getAttribute("aria-autocomplete") || !!el.getAttribute("list") || el.getAttribute("aria-expanded") !== null;
  }

  // Escribe como lo haría el teclado: selecciona lo que hay y lo reemplaza. Lo entienden los
  // formularios que ignoran un valor puesto desde un guion.
  function typeOver(el, v) {
    try {
      el.focus();
      el.select();
    } catch (e) {}
    try {
      if (v) document.execCommand("insertText", false, v);
      else document.execCommand("delete", false, null);
    } catch (e) {}
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // Al terminar un campo, la página espera que se salga de él: ahí muchas lo validan y lo guardan.
  // Si la ventana no tiene el foco, el navegador no avisa: se avisa aquí.
  function leaveField(el) {
    if (isCombo(el)) return;
    try {
      if (document.hasFocus() && document.activeElement === el) return;
      el.dispatchEvent(new FocusEvent("blur", { bubbles: false }));
      el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    } catch (e) {}
  }

  // Escribe y comprueba que el campo conservó el valor: una página que vuelve a dibujar su
  // formulario puede borrarlo un instante después. Si no quedó, prueba de otra manera; si tampoco,
  // devuelve lo que hay.
  function typeChecked(el, v) {
    var ways = [setValue, typeOver, setValue];
    var attempt = function (i) {
      ways[i](el, v);
      return later(i ? 260 : 160).then(function () {
        if (!el.isConnected || sameValue(el.value, v)) return true;
        return i + 1 < ways.length ? attempt(i + 1) : false;
      });
    };
    return attempt(0);
  }

  function sameText(a, b) {
    var n = function (t) {
      return String(t == null ? "" : t).replace(/[\u200b\ufeff]/g, "").replace(/\s+/g, " ").trim();
    };
    return n(a) === n(b);
  }

  function selectAllIn(el) {
    try {
      var r = document.createRange();
      r.selectNodeContents(el);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    } catch (e) {}
  }

  function later(ms) {
    return new Promise(function (ok) {
      setTimeout(ok, ms);
    });
  }

  // Deja el cuadro editable vacío y con el cursor dentro. El editor de la página toma la selección
  // nueva en su propio turno: por eso se espera un momento entre seleccionar y borrar.
  function emptyRich(el) {
    try {
      el.focus();
    } catch (e) {}
    selectAllIn(el);
    return later(80).then(function () {
      if (sameText(editableText(el), "")) return;
      try {
        document.execCommand("delete", false, null);
      } catch (e) {}
      return later(80).then(function () {
        if (sameText(editableText(el), "")) return;
        // Si el navegador no ejecutó el borrado (ventana sin foco), se le pide al editor de la
        // página con el mismo aviso que recibe del teclado.
        try {
          selectAllIn(el);
          el.dispatchEvent(new InputEvent("beforeinput", { inputType: "deleteContentBackward", bubbles: true, cancelable: true }));
        } catch (e) {}
        return later(120);
      });
    });
  }

  // Como lo haría el teclado: texto y saltos de línea, uno por uno.
  function typeKeys(el, lines) {
    try {
      for (var i = 0; i < lines.length; i++) {
        if (i > 0) document.execCommand("insertLineBreak", false, null);
        if (lines[i]) document.execCommand("insertText", false, lines[i]);
      }
    } catch (e) {}
  }

  // Como texto pegado: los editores modernos lo leen del propio evento, con sus saltos de línea.
  function typePaste(el, v) {
    try {
      var dt = new DataTransfer();
      dt.setData("text/plain", v);
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    } catch (e) {}
  }

  // Escribe en un cuadro editable de modo que el editor de la página (el de WhatsApp Web, por
  // ejemplo) se entere: reemplaza lo que había, respeta los saltos de línea y comprueba que el
  // texto quedó. Una línea va como teclado; varias, como texto pegado; si la primera forma no
  // resulta, se prueba la otra. Sin comprobación no se informa «escrito».
  function typeRich(el, v) {
    v = String(v).replace(/\r\n?/g, "\n");
    var lines = v.split("\n");
    var multi = lines.length > 1;
    var ways = multi ? [typePaste, typeKeys] : [typeKeys, typePaste];
    var attempt = function (i) {
      return emptyRich(el)
        .then(function () {
          if (!v) return;
          if (ways[i] === typeKeys) typeKeys(el, lines);
          else typePaste(el, v);
          return later(220);
        })
        .then(function () {
          if (sameText(editableText(el), v)) return true;
          return i + 1 < ways.length ? attempt(i + 1) : false;
        });
    };
    return attempt(0);
  }

  function pressEnter(el) {
    var k = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
    el.dispatchEvent(new KeyboardEvent("keydown", k));
    el.dispatchEvent(new KeyboardEvent("keypress", k));
    el.dispatchEvent(new KeyboardEvent("keyup", k));
  }

  function press(el) {
    try {
      el.scrollIntoView({ block: "center", inline: "nearest" });
    } catch (e) {}
    var o = { bubbles: true, cancelable: true, view: window };
    try {
      el.dispatchEvent(new MouseEvent("mousedown", o));
      el.dispatchEvent(new MouseEvent("mouseup", o));
    } catch (e) {}
    el.click();
  }

  // Acciones sobre un control de la última lectura de ESTE marco.
  function act(a) {
    var el = a.doc && a.doc !== DOC ? null : elAt(a.n);
    if (!el || !el.isConnected) return { error: "ese control ya no está: vuelve a leer la página" };
    var kind = kindOf(el);
    if (a.op === "clic") {
      if (el.disabled) return { error: "ese control está desactivado" };
      setTimeout(function () {
        press(el);
      }, 120);
      return { ok: "clic en «" + labelOf(el) + "»" };
    }
    if (a.op === "escribir") {
      if (kind === "clave")
        return { error: "las claves no se escriben: las rellena NÚCLEO con el acceso guardado" };
      if (kind !== "campo") return { error: "ese control no es un campo de texto" };
      if (el.tagName !== "INPUT" && el.tagName !== "TEXTAREA") {
        var name = editableLabel(el);
        return typeRich(el, String(a.texto == null ? "" : a.texto)).then(function (ok) {
          if (!ok) return { error: "la página no tomó el texto en «" + name + "»: vuelve a leerla antes de seguir" };
          if (a.enter)
            setTimeout(function () {
              pressEnter(el);
            }, 120);
          return { ok: "escrito en «" + name + "»" };
        });
      }
      var wanted = String(a.texto == null ? "" : a.texto);
      var label = labelOf(el);
      if (el.readOnly || el.disabled) return { error: "«" + label + "» no se puede escribir (está bloqueado en la página)" };
      return typeChecked(el, wanted).then(function (ok) {
        // La página lo volvió a dibujar: si conservó el texto lo comprueba quien lee después.
        if (!el.isConnected) return { ok: "escrito en «" + label + "»", redibujado: true };
        if (!ok) {
          var cut = el.maxLength > 0 && wanted.length > el.maxLength ? " (admite " + el.maxLength + " caracteres)" : "";
          return { error: "la página no conservó el texto en «" + label + "»: quedó " + (clean(el.value) ? "«" + clean(el.value, 60) + "»" : "vacío") + cut };
        }
        if (!a.enter) leaveField(el);
        else {
          var k = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
          setTimeout(function () {
            el.dispatchEvent(new KeyboardEvent("keydown", k));
            el.dispatchEvent(new KeyboardEvent("keypress", k));
            el.dispatchEvent(new KeyboardEvent("keyup", k));
            if (el.form && el.form.requestSubmit) {
              try {
                el.form.requestSubmit();
              } catch (e) {}
            }
          }, 120);
        }
        return { ok: "escrito en «" + label + "»" };
      });
    }
    if (a.op === "elegir") {
      if (kind !== "lista") return { error: "ese control no es una lista" };
      var want = clean(a.opcion).toLowerCase();
      var hit = -1;
      for (var i = 0; i < el.options.length; i++) {
        var t = clean(el.options[i].text).toLowerCase();
        if (t === want) {
          hit = i;
          break;
        }
        if (hit < 0 && want && t.indexOf(want) >= 0) hit = i;
      }
      if (hit < 0) return { error: "no hay una opción «" + a.opcion + "» en esa lista" };
      var chosen = clean(el.options[hit].text, 60);
      el.selectedIndex = hit;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return later(160).then(function () {
        var o = el.isConnected ? el.options[el.selectedIndex] : null;
        if (el.isConnected && (!o || clean(o.text, 60) !== chosen))
          return { error: "la página no conservó «" + chosen + "» en «" + labelOf(el) + "»: quedó «" + (o ? clean(o.text, 60) : "") + "»" };
        leaveField(el);
        return { ok: "elegido «" + chosen + "»" };
      });
    }
    if (a.op === "direccion") {
      var u = el.href || el.src || el.data || "";
      return u ? { url: u } : { error: "ese control no lleva a un archivo" };
    }
    return { error: "acción desconocida" };
  }

  function toBase64(buf) {
    var bytes = new Uint8Array(buf);
    var s = "";
    for (var i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }

  // Texto de un PDF sencillo (como los documentos del SII): descomprime cada flujo de contenido y
  // junta lo que se dibuja con Tj/TJ, una línea por salto. Si el PDF usa otra codificación, no sale
  // texto y se informa: el archivo se guarda igual.
  async function pdfText(bytes) {
    if (typeof DecompressionStream === "undefined") return null;
    var s = "";
    for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    var lines = [];
    var pos = 0;
    var dec = function (t) {
      return t
        .replace(/\\([0-7]{1,3})/g, function (_, o) {
          return String.fromCharCode(parseInt(o, 8));
        })
        .replace(/\\([()\\])/g, "$1");
    };
    var re = /\((?:\\.|[^\\)])*\)\s*Tj|\[(?:[^\]\\]|\\.)*\]\s*TJ|T\*|-?[\d.]+\s+-?[\d.]+\s+T[dD]|(?:-?[\d.]+\s+){6}Tm|ET/g;
    for (var guard = 0; guard < 400; guard++) {
      var a = s.indexOf("stream", pos);
      if (a < 0) break;
      var st = a + 6;
      if (s[st] === "\r") st++;
      if (s[st] === "\n") st++;
      var e = s.indexOf("endstream", st);
      if (e < 0) break;
      pos = e + 9;
      var dict = s.slice(Math.max(0, a - 300), a);
      if (/\/Subtype\s*\/Image/.test(dict) || !/FlateDecode/.test(dict) || /ASCII85Decode|ASCIIHexDecode/.test(dict)) continue;
      var txt = "";
      try {
        var ds = new DecompressionStream("deflate");
        var w = ds.writable.getWriter();
        w.write(bytes.subarray(st, e));
        w.close();
        var out = new Uint8Array(await new Response(ds.readable).arrayBuffer());
        for (var k = 0; k < out.length; k += 0x8000) txt += String.fromCharCode.apply(null, out.subarray(k, k + 0x8000));
      } catch (err) {
        continue;
      }
      if (!/BT[\s\S]*ET/.test(txt)) continue;
      var cur = "";
      var m;
      re.lastIndex = 0;
      while ((m = re.exec(txt))) {
        var t = m[0];
        if (/Tj$/.test(t)) cur += dec(t.slice(1, t.lastIndexOf(")")));
        else if (/TJ$/.test(t)) {
          var inner = t.slice(1, t.lastIndexOf("]"));
          var r2 = /\((?:\\.|[^\\)])*\)/g;
          var q;
          while ((q = r2.exec(inner))) cur += dec(q[0].slice(1, -1));
        } else {
          if (cur.trim()) lines.push(cur.trim());
          cur = "";
        }
      }
      if (cur.trim()) lines.push(cur.trim());
    }
    var text = lines.join("\n");
    return text.length > 20000 ? text.slice(0, 20000) + "\n[…recortado…]" : text;
  }

  // Trae un archivo con la sesión de este marco y lo entrega en base64.
  function grab(a) {
    var url = a.url || "";
    if (a.n != null) {
      var r = act({ op: "direccion", n: a.n, doc: a.doc });
      if (r.error) return Promise.resolve(r);
      url = r.url;
    }
    if (!url) {
      if (/pdf/i.test(document.contentType || "")) url = location.href;
      else {
        var docs = document.querySelectorAll("iframe[src], embed[src], object[data]");
        var found = [];
        for (var i = 0; i < docs.length; i++) {
          var s = docs[i].src || docs[i].data || "";
          if (DOC_URL.test(s) || /pdf/i.test(docs[i].type || "")) found.push(s);
        }
        if (found.length === 1) url = found[0];
        else
          return Promise.resolve({
            error: found.length
              ? "hay más de un documento en la página: indica cuál (elemento)"
              : "no veo un documento en esta página: indica el enlace (elemento) o la dirección",
          });
      }
    }
    var abs;
    try {
      abs = new URL(url, location.href);
    } catch (e) {
      return Promise.resolve({ error: "esa dirección no es válida" });
    }
    if (abs.protocol !== "https:") return Promise.resolve({ error: "solo se guardan archivos de direcciones https" });
    return fetch(abs.href, { credentials: "include" })
      .then(function (res) {
        if (!res.ok) throw new Error("el sitio respondió " + res.status);
        var disp = res.headers.get("content-disposition") || "";
        var m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disp);
        var type = res.headers.get("content-type") || "";
        return res.arrayBuffer().then(function (buf) {
          if (buf.byteLength > MAX_FILE) throw new Error("el archivo pesa más de 25 MB");
          var head = new Uint8Array(buf.slice(0, 5));
          var magic = String.fromCharCode.apply(null, head);
          var file = {
            suggested: m ? decodeURIComponent(m[1]) : abs.pathname.split("/").pop() || "",
            type: type,
            pdf: magic === "%PDF-",
            html: /text\/html/i.test(type),
            size: buf.byteLength,
            b64: toBase64(buf),
          };
          if (!file.pdf) return { file: file };
          return pdfText(new Uint8Array(buf))
            .catch(function () {
              return null;
            })
            .then(function (text) {
              if (text) file.text = text;
              return { file: file };
            });
        });
      })
      .catch(function (e) {
        return { error: "no se pudo traer el archivo: " + (e && e.message ? e.message : e) };
      });
  }

  /* ───────────── Ingreso con el gestor de contraseñas ───────────── */

  var USER_HINT = /user|usuario|\brut\b|login|e-?mail|correo|identif/i;
  var NOT_USER = /busc|search|filtr/i;
  var GO_HINT = /ingres|entrar|iniciar|continuar|siguiente|acceder|aceptar|login|log in|sign in|enviar/i;

  function textInputs(root) {
    var all = root.querySelectorAll("input");
    var out = [];
    for (var i = 0; i < all.length; i++) {
      var t = (all[i].type || "text").toLowerCase();
      if (["text", "email", "tel", "number", "search", ""].indexOf(t) >= 0 && visible(all[i]) && !all[i].disabled)
        out.push(all[i]);
    }
    return out;
  }

  function loginFields() {
    var pws = document.querySelectorAll("input[type=password]");
    var pw = null;
    for (var i = 0; i < pws.length; i++) {
      if (visible(pws[i]) && !pws[i].disabled) {
        pw = pws[i];
        break;
      }
    }
    var scope = (pw && pw.form) || document;
    var texts = textInputs(scope);
    var user = null;
    if (pw) {
      for (var j = 0; j < texts.length; j++) {
        if (texts[j].compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING) user = texts[j];
      }
    } else {
      for (var k = 0; k < texts.length; k++) {
        var x = texts[k];
        var hint = [x.name, x.id, x.placeholder, x.getAttribute("autocomplete"), x.getAttribute("aria-label")].join(" ");
        // Sin campo de clave a la vista (ingreso en dos pasos) solo vale un campo que diga ser el
        // del usuario: un buscador u otro campo cualquiera no se toca.
        if (USER_HINT.test(hint) && !NOT_USER.test(hint) && (x.type || "").toLowerCase() !== "search") {
          user = x;
          break;
        }
      }
    }
    return { pw: pw, user: user };
  }

  function submitOf(f) {
    var form = (f.pw && f.pw.form) || (f.user && f.user.form) || null;
    var root = form || document;
    var c = root.querySelectorAll("button, input[type=submit], input[type=button], [role=button]");
    var best = null;
    for (var i = 0; i < c.length; i++) {
      if (!visible(c[i]) || c[i].disabled) continue;
      var t = (c[i].type || "").toLowerCase();
      if (form && t === "submit") return c[i];
      if (!best && GO_HINT.test(labelOf(c[i]))) best = c[i];
    }
    return best || form;
  }

  function probeLogin() {
    var f = loginFields();
    return { host: location.host, origin: location.origin, clave: !!f.pw, usuario: !!f.user };
  }

  function fillLogin(a) {
    var site = String(a.site || "");
    var host = location.hostname.toLowerCase();
    if (!site || !(host === site || host.slice(-(site.length + 1)) === "." + site))
      return { error: "esta página no es del sitio del acceso" };
    if (location.protocol !== "https:") return { error: "la página no es https" };
    var f = loginFields();
    if (!f.pw && !f.user) return { usuario: false, clave: false, enviado: false };
    if (f.user && a.usuario) setValue(f.user, a.usuario);
    if (f.pw) setValue(f.pw, a.clave);
    var sent = false;
    if (a.enviar) {
      var go = submitOf(f);
      if (go) {
        sent = true;
        setTimeout(function () {
          if (go.tagName === "FORM") {
            if (go.requestSubmit) go.requestSubmit();
            else go.submit();
          } else press(go);
        }, 150);
      }
    }
    return { usuario: !!f.user, clave: !!f.pw, enviado: sent };
  }

  /* ───────────── Subir un archivo ───────────── */

  // Pone en un campo de archivo de la página un documento que NÚCLEO leyó de sus carpetas. No abre
  // el selector de Windows: el archivo llega ya leído y la página lo ve como si se hubiera elegido.
  // Archivos que NÚCLEO leyó de sus carpetas, como objetos File de la página.
  function filesOf(a) {
    var list = a.files && a.files.length ? a.files : [{ nombre: a.nombre, tipo: a.tipo, b64: a.b64 }];
    var out = [];
    for (var k = 0; k < list.length; k++) {
      var bin = atob(String(list[k].b64 || ""));
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      out.push(new File([bytes], String(list[k].nombre || "archivo"), { type: String(list[k].tipo || "application/octet-stream") }));
    }
    return out;
  }
  function namesOf(files) {
    var n = [];
    for (var i = 0; i < files.length; i++) n.push(files[i].name);
    return n.length === 1 ? "archivo «" + n[0] + "»" : n.length + " archivos (" + n.join(", ") + ")";
  }

  // Pone los archivos en un campo de archivo (aunque esté oculto: muchas páginas lo esconden tras un
  // botón propio) y avisa a la página con los eventos de siempre.
  function putInInput(el, files) {
    if (el.disabled) return { error: "ese campo de archivo está desactivado" };
    if (files.length > 1 && !el.multiple) return { error: "ese campo recibe un solo archivo por vez" };
    var dt = new DataTransfer();
    for (var i = 0; i < files.length; i++) dt.items.add(files[i]);
    el.files = dt.files;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    // Una página puede vaciar el campo apenas toma los archivos: eso también es haberlos recibido.
    var size = 0;
    for (var j = 0; j < files.length; j++) size += files[j].size;
    return { ok: namesOf(files) + " puesto en «" + (labelOf(el) || "campo de archivo") + "»", bytes: size, via: "campo" };
  }

  // Suelta los archivos sobre un elemento, como si la persona los arrastrara desde una carpeta. La
  // página los recibe en `dataTransfer.files`. Si nadie atiende el evento, se informa.
  function dropOn(el, files) {
    var dt = new DataTransfer();
    for (var i = 0; i < files.length; i++) dt.items.add(files[i]);
    var taken = false;
    var types = ["dragenter", "dragover", "drop"];
    for (var k = 0; k < types.length; k++) {
      var ev = new DragEvent(types[k], { bubbles: true, cancelable: true, composed: true, dataTransfer: dt });
      el.dispatchEvent(ev);
      if (types[k] === "drop" && ev.defaultPrevented) taken = true;
    }
    if (!taken) return { error: "esa zona no recibe archivos soltados (la página no atendió el evento)" };
    var size = 0;
    for (var j = 0; j < files.length; j++) size += files[j].size;
    return { ok: namesOf(files) + " soltado en «" + (clean(el.innerText, 60) || labelOf(el) || "la zona") + "»", bytes: size, via: "zona" };
  }

  function setFile(a) {
    var el = a.doc && a.doc !== DOC ? null : elAt(a.n);
    if (!el || !el.isConnected) return { error: "ese control ya no está: vuelve a leer la página" };
    try {
      var files = filesOf(a);
      if (el.tagName === "INPUT" && (el.type || "").toLowerCase() === "file") return putInInput(el, files);
      // Un botón o una zona: primero el campo de archivo que tenga dentro; si no, se sueltan encima.
      var inner = el.querySelector ? el.querySelector("input[type=file]") : null;
      if (inner) return putInInput(inner, files);
      return dropOn(el, files);
    } catch (e) {
      return { error: "la página no aceptó el archivo" };
    }
  }

  var plain = function (t) {
    return clean(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  };
  // La zona donde se sueltan archivos, buscada por su texto visible («Arrastre archivos aquí»): el
  // elemento visible más pequeño que lo contiene.
  function dropZone(text) {
    var want = plain(text);
    if (want.length < 3) return null;
    var all = document.body ? document.body.getElementsByTagName("*") : [];
    var best = null;
    var bestLen = Infinity;
    for (var i = 0; i < all.length && i < 20000; i++) {
      var el = all[i];
      var tag = el.tagName;
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") continue;
      var t = el.textContent || "";
      if (t.length < want.length || t.length > 4000 || plain(t).indexOf(want) < 0) continue;
      if (t.length <= bestLen && visible(el)) {
        best = el;
        bestLen = t.length;
      }
    }
    return best;
  }
  function dropByText(a) {
    var el = dropZone(a.zona);
    if (!el) return { sin_zona: true };
    try {
      return dropOn(el, filesOf(a));
    } catch (e) {
      return { error: "la página no aceptó el archivo" };
    }
  }

  /* ───────────── Firma de un documento (SII) ───────────── */

  // La página de firma tiene un solo campo de clave y un botón «Firmar». NÚCLEO escribe ahí la
  // clave de firma solo después de que la persona aprobó ese documento en la aplicación.
  var SIGN_HINT = /^\s*firmar?\b/i;

  function signFields() {
    var pws = document.querySelectorAll("input[type=password]");
    var live = [];
    for (var i = 0; i < pws.length; i++) if (visible(pws[i]) && !pws[i].disabled) live.push(pws[i]);
    var pw = live.length === 1 ? live[0] : null;
    var go = null;
    var roots = pw && pw.form ? [pw.form, document] : [document];
    for (var r = 0; r < roots.length && !go; r++) {
      var c = roots[r].querySelectorAll("button, input[type=submit], input[type=button], [role=button]");
      for (var j = 0; j < c.length; j++) {
        if (!visible(c[j]) || c[j].disabled) continue;
        if (SIGN_HINT.test(labelOf(c[j]))) {
          go = c[j];
          break;
        }
      }
    }
    return { pw: pw, go: go, claves: live.length };
  }

  function probeSign() {
    var f = signFields();
    var body = "";
    try {
      body = document.body ? document.body.innerText : "";
    } catch (e) {}
    return {
      host: location.host,
      clave: !!f.pw,
      claves: f.claves,
      boton: f.go ? clean(labelOf(f.go), 60) : "",
      titulo: clean(document.title, 120),
      texto: clean(body, 500),
    };
  }

  function fillSign(a) {
    var site = String(a.site || "");
    var host = location.hostname.toLowerCase();
    if (!site || !(host === site || host.slice(-(site.length + 1)) === "." + site))
      return { error: "esta página no es del SII" };
    if (location.protocol !== "https:") return { error: "la página no es https" };
    var f = signFields();
    if (!f.pw || !f.go) return { error: "la página de firma cambió: no hay un campo de clave y un botón «Firmar»" };
    setValue(f.pw, a.clave);
    var go = f.go;
    setTimeout(function () {
      press(go);
    }, 150);
    return { clave: true, enviado: true, boton: clean(labelOf(go), 60) };
  }

  /* ───────────── Mensajes entre marcos ───────────── */

  function handle(op, a) {
    if (op === "leer") return Promise.resolve(snapshot(a));
    // Escribir en un cuadro editable termina un momento después: `act` puede devolver una promesa.
    if (op === "actuar") return Promise.resolve(act(a));
    if (op === "guardar") return grab(a);
    if (op === "sondear") return Promise.resolve(probeLogin());
    if (op === "rellenar") return Promise.resolve(fillLogin(a));
    if (op === "subir") return Promise.resolve(setFile(a));
    if (op === "soltar") return Promise.resolve(dropByText(a));
    if (op === "sondear_firma") return Promise.resolve(probeSign());
    if (op === "firmar") return Promise.resolve(fillSign(a));
    return Promise.resolve({ error: "orden desconocida" });
  }

  window.addEventListener(
    "message",
    function (ev) {
      var m = ev.data;
      if (!m || m[K] !== 1 || TOP) return;
      // Las órdenes solo valen si vienen del marco principal.
      var fromTop = false;
      try {
        fromTop = ev.source === window.top;
      } catch (e) {}
      if (!fromTop) return;
      handle(m.op, m.a || {}).then(function (data) {
        var msg = { id: m.id, path: m.path, data: data };
        msg[K] = 2;
        window.top.postMessage(msg, "*");
      });
    },
    false
  );

  if (!TOP) return;

  /* ───────────── Solo el marco principal ───────────── */

  var waiting = {}; // id → { left, got, done }
  var refs = []; // número global − 1 → { path, n, doc }
  var lastUnique = {}; // "marco|documento|" → { "tipo|rótulo": número global } de la última lectura
  var refKeys = {}; // "marco|documento|número local" → número global (se conserva entre lecturas)

  window.addEventListener(
    "message",
    function (ev) {
      var m = ev.data;
      if (!m || m[K] !== 2) return;
      var w = waiting[m.id];
      if (!w || !(m.path in w.left)) return;
      // La respuesta tiene que venir del mismo marco al que se le preguntó.
      if (w.left[m.path] !== ev.source) return;
      delete w.left[m.path];
      w.got.push({ path: m.path, origin: ev.origin, data: m.data });
      if (!Object.keys(w.left).length) w.done();
    },
    false
  );

  function frameList() {
    var out = [];
    (function walk(win, path, depth) {
      var n = 0;
      try {
        n = win.length;
      } catch (e) {}
      for (var i = 0; i < n && out.length < 60; i++) {
        var child = null;
        try {
          child = win[i];
        } catch (e) {}
        if (!child) continue;
        var p = path ? path + "." + i : String(i);
        out.push({ path: p, win: child });
        if (depth < 4) walk(child, p, depth + 1);
      }
    })(window, "", 0);
    return out;
  }

  function winAt(path) {
    var w = window;
    var parts = String(path).split(".");
    for (var i = 0; i < parts.length; i++) {
      try {
        w = w[Number(parts[i])];
      } catch (e) {
        return null;
      }
      if (!w) return null;
    }
    return w;
  }

  // Pregunta a varios marcos y junta lo que alcancen a contestar.
  function ask(id, targets, op, a, ms, origin) {
    return new Promise(function (resolve) {
      var w = { left: {}, got: [] };
      var timer = setTimeout(finish, ms);
      function finish() {
        clearTimeout(timer);
        delete waiting[id];
        resolve(w.got);
      }
      w.done = finish;
      waiting[id] = w;
      var sent = 0;
      for (var i = 0; i < targets.length; i++) {
        var msg = { id: id, path: targets[i].path, op: op, a: a };
        msg[K] = 1;
        try {
          targets[i].win.postMessage(msg, origin || "*");
          w.left[targets[i].path] = targets[i].win;
          sent++;
        } catch (e) {}
      }
      if (!sent) finish();
    });
  }

  function readAll(id, diag) {
    var own = snapshot({ diag: diag });
    var asked = frameList();
    return ask(id, asked, "leer", { diag: diag }, 1500).then(function (got) {
      got.sort(function (x, y) {
        return x.path < y.path ? -1 : 1;
      });
      var frames = [{ path: "", data: own }].concat(got);
      var out = [];
      var said = [];
      var errors = 0;
      var marcos = [];
      for (var i = 0; i < frames.length; i++) {
        var d = frames[i].data;
        if (!d || !d.controls) continue;
        errors += d.errors || 0;
        delete d.errors;
        if (d.diag) {
          d.diag.path = frames[i].path;
          marcos.push(d.diag);
        }
        delete d.diag;
        // Un sitio hecho con React o Angular vuelve a crear sus controles al escribir o pulsar: es el
        // mismo «Siguiente», pero otro elemento. Si su rótulo es único en el marco, antes y ahora, y
        // el anterior ya no está, conserva su número. Con rótulos repetidos (un «Editar» por fila) no
        // se arriesga: recibe uno nuevo.
        var times = {};
        var present = {};
        var home = frames[i].path + "|" + d.doc + "|";
        for (var q = 0; q < d.controls.length; q++) {
          var sg = d.controls[q].k + "|" + d.controls[q].l;
          times[sg] = (times[sg] || 0) + 1;
          present[d.controls[q].n] = 1;
        }
        var before = lastUnique[home] || {};
        var now = {};
        for (var j = 0; j < d.controls.length; j++) {
          var c = d.controls[j];
          var key = home + c.n;
          var sig = c.k + "|" + c.l;
          if (!refKeys[key]) {
            var old = times[sig] === 1 ? before[sig] : 0;
            if (old && !present[refs[old - 1].n]) {
              delete refKeys[home + refs[old - 1].n];
              refs[old - 1].n = c.n;
              refKeys[key] = old;
            } else {
              refs.push({ path: frames[i].path, n: c.n, doc: d.doc });
              refKeys[key] = refs.length;
            }
          }
          if (times[sig] === 1) now[sig] = refKeys[key];
          c.n = refKeys[key];
        }
        lastUnique[home] = now;
        if (d.alerts && d.alerts.length) said = said.concat(d.alerts);
        delete d.alerts;
        delete d.doc;
        if (frames[i].path === "" || d.text || d.controls.length) {
          d.path = frames[i].path;
          out.push(d);
        }
      }
      var res = { url: location.href, title: clean(document.title, 200), frames: out, alerts: said };
      if (errors) res.errors = errors;
      if (COMPAT) res.compat = COMPAT;
      if (diag) res.diag = { marcos: marcos, sin_respuesta: Math.max(0, asked.length - got.length) };
      return res;
    });
  }

  // Activa o quita el modo de compatibilidad para este sitio. Si cambió, NÚCLEO recarga la página.
  function setCompat(a) {
    var want = a && a.modo === "firefox" ? "firefox" : "";
    var had = "";
    try {
      had = window.sessionStorage.getItem(COMPAT_KEY) === "firefox" ? "firefox" : "";
      if (want) window.sessionStorage.setItem(COMPAT_KEY, want);
      else window.sessionStorage.removeItem(COMPAT_KEY);
    } catch (e) {
      return { error: "esta página no permite guardar el modo de compatibilidad" };
    }
    return { modo: want, cambio: want !== had };
  }

  function onRef(id, num, op, a, ms) {
    var r = refs[Number(num) - 1];
    if (!r) return Promise.resolve({ error: "no conozco «w" + num + "»: vuelve a leer la página" });
    a = a || {};
    a.n = r.n;
    a.doc = r.doc;
    if (r.path === "") return handle(op, a);
    var win = winAt(r.path);
    if (!win) return Promise.resolve({ error: "ese marco ya no está: vuelve a leer la página" });
    return ask(id, [{ path: r.path, win: win }], op, a, ms || 4000).then(function (got) {
      return got.length ? got[0].data : { error: "el marco no respondió: vuelve a leer la página" };
    });
  }

  function login(id, a) {
    var mine = probeLogin();
    var site = String(a.site || "");
    function sameSite(h) {
      h = String(h || "").toLowerCase().split(":")[0];
      return !!site && (h === site || h.slice(-(site.length + 1)) === "." + site);
    }
    if ((mine.clave || mine.usuario) && sameSite(location.hostname)) return Promise.resolve(fillLogin(a));
    return ask(id + "s", frameList(), "sondear", {}, 1200).then(function (got) {
      var pick = null;
      for (var i = 0; i < got.length; i++) {
        var d = got[i].data || {};
        // El origen lo informa el navegador (ev.origin), no el marco.
        var o = got[i].origin || "";
        if (!/^https:\/\//.test(o) || !sameSite(o.slice(8))) continue;
        if (d.clave) {
          pick = got[i];
          break;
        }
        if (d.usuario && !pick) pick = got[i];
      }
      if (!pick) {
        if (mine.clave || mine.usuario) return { error: "esta página no es del sitio del acceso" };
        return { usuario: false, clave: false, enviado: false };
      }
      var win = winAt(pick.path);
      if (!win) return { error: "el formulario de ingreso ya no está" };
      // Con el origen exacto como destino: si el marco cambió de sitio, el mensaje no se entrega.
      return ask(id + "f", [{ path: pick.path, win: win }], "rellenar", a, 4000, pick.origin).then(function (r) {
        return r.length ? r[0].data : { error: "el formulario de ingreso no respondió" };
      });
    });
  }

  // Busca la página de firma (en el documento principal o en un marco del mismo sitio).
  function signTarget(id, site) {
    function sameSite(h) {
      h = String(h || "").toLowerCase().split(":")[0];
      return !!site && (h === site || h.slice(-(site.length + 1)) === "." + site);
    }
    var own = { path: "", origin: location.origin, data: probeSign() };
    return ask(id + "s", frameList(), "sondear_firma", {}, 1200).then(function (got) {
      var all = [own].concat(got);
      var claves = 0;
      for (var i = 0; i < all.length; i++) {
        var d = all[i].data || {};
        // El origen lo informa el navegador (ev.origin), no el marco.
        var o = all[i].origin || "";
        if (!/^https:\/\//.test(o) || !sameSite(o.slice(8))) continue;
        claves += d.claves || 0;
        if (d.clave && d.boton) return { pick: all[i], claves: claves };
      }
      return { pick: null, claves: claves };
    });
  }

  function signProbe(id, a) {
    return signTarget(id, String(a.site || "")).then(function (t) {
      if (!t.pick) return { firma: false, claves: t.claves, titulo: clean(document.title, 120) };
      var d = t.pick.data;
      return { firma: true, boton: d.boton, titulo: d.titulo || clean(document.title, 120), texto: d.texto };
    });
  }

  function sign(id, a) {
    var site = String(a.site || "");
    return signTarget(id, site).then(function (t) {
      if (!t.pick) return { error: "la página de firma ya no está a la vista" };
      if (t.pick.path === "") return fillSign(a);
      var win = winAt(t.pick.path);
      if (!win) return { error: "la página de firma ya no está a la vista" };
      // Con el origen exacto como destino: si el marco cambió de sitio, el mensaje no se entrega.
      return ask(id + "f", [{ path: t.pick.path, win: win }], "firmar", a, 4000, t.pick.origin).then(function (r) {
        return r.length ? r[0].data : { error: "la página de firma no respondió" };
      });
    });
  }

  /* ───────────── Respuesta a NÚCLEO ───────────── */

  // Suelta archivos en la zona que tenga ese texto: primero en la página, después en sus marcos.
  function dropAnywhere(id, a) {
    var own = dropByText(a);
    if (!own.sin_zona) return Promise.resolve(own);
    return ask(id, frameList(), "soltar", a, 8000).then(function (got) {
      for (var i = 0; i < got.length; i++) if (got[i].data && !got[i].data.sin_zona) return got[i].data;
      return { error: "no encuentro en la página una zona con el texto «" + clean(a.zona, 60) + "»" };
    });
  }

  // NÚCLEO lanza la orden y después pregunta por el resultado (evaluación con respuesta, que no
  // depende de la política del sitio). El resultado se guarda como JSON solo ASCII para poder
  // entregarlo por partes sin cortar caracteres.
  var results = {};

  function finish(id, obj) {
    var body;
    try {
      body = JSON.stringify(obj);
    } catch (e) {
      body = JSON.stringify({ error: "la página devolvió algo que no se puede leer" });
    }
    results[id] = body.replace(/[\u0080-\uffff]/g, function (c) {
      return "\\u" + ("0000" + c.charCodeAt(0).toString(16)).slice(-4);
    });
  }

  var api = {
    size: function (id) {
      return id in results ? results[id].length : -1;
    },
    part: function (id, from, to) {
      return id in results ? results[id].slice(from, to) : "";
    },
    done: function (id) {
      delete results[id];
      return true;
    },
    run: function (cmd) {
      var id = String(cmd.id);
      var p;
      try {
        if (cmd.op === "leer") p = readAll(id, cmd.diag === true);
        else if (cmd.op === "compat") p = Promise.resolve(setCompat(cmd));
        else if (cmd.op === "clic" || cmd.op === "escribir" || cmd.op === "elegir")
          p = onRef(id, cmd.ref, "actuar", { op: cmd.op, texto: cmd.texto, enter: cmd.enter, opcion: cmd.opcion });
        else if (cmd.op === "guardar")
          p = cmd.ref ? onRef(id, cmd.ref, "guardar", {}, 60000) : grab({ url: cmd.url });
        else if (cmd.op === "rellenar") p = login(id, cmd);
        else if (cmd.op === "subir")
          p = cmd.ref
            ? onRef(id, cmd.ref, "subir", { files: cmd.files, nombre: cmd.nombre, tipo: cmd.tipo, b64: cmd.b64 }, 20000)
            : dropAnywhere(id, { zona: cmd.zona, files: cmd.files });
        else if (cmd.op === "sondear_firma") p = signProbe(id, cmd);
        else if (cmd.op === "firmar") p = sign(id, cmd);
        else if (cmd.op === "volver") {
          setTimeout(function () {
            history.back();
          }, 150);
          p = Promise.resolve({ ok: "volviendo a la página anterior" });
        } else p = Promise.resolve({ error: "orden desconocida" });
      } catch (e) {
        p = Promise.resolve({ error: String(e && e.message ? e.message : e) });
      }
      p.then(
        function (data) {
          finish(id, data);
        },
        function (e) {
          finish(id, { error: String(e && e.message ? e.message : e) });
        }
      );
      return "ok";
    },
  };
  try {
    Object.defineProperty(window, "__nucleoWeb", { value: api });
  } catch (e) {}
})();
