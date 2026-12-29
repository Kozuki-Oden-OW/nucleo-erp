// Prueba del guion del Navegador de NÚCLEO (apps/desktop/src-tauri/src/browser.js) en Chromium, con
// páginas de mentira servidas por intercepción: marcos de otro origen, clic, escribir, guardar un
// archivo, leer un PDF y rellenar un ingreso solo en el sitio del acceso.
//
//   node tools/test_navegador.cjs        (necesita Playwright con Chromium)
const { chromium } = require('playwright');
const assert = require('assert');
const JS = require('path').join(__dirname, '..', 'apps', 'desktop', 'src-tauri', 'src', 'browser.js');
// PDF mínimo con texto (flujo Flate), para probar la lectura de documentos.
const SAMPLE_PDF = 'JVBERi0xLjMKJZOMi54gUmVwb3J0TGFiIEdlbmVyYXRlZCBQREYgZG9jdW1lbnQgKG9wZW5zb3VyY2UpCjEgMCBvYmoKPDwKL0YxIDIgMCBSCj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9CYXNlRm9udCAvSGVsdmV0aWNhIC9FbmNvZGluZyAvV2luQW5zaUVuY29kaW5nIC9OYW1lIC9GMSAvU3VidHlwZSAvVHlwZTEgL1R5cGUgL0ZvbnQKPj4KZW5kb2JqCjMgMCBvYmoKPDwKL0NvbnRlbnRzIDcgMCBSIC9NZWRpYUJveCBbIDAgMCA1OTUuMjc1NiA4NDEuODg5OCBdIC9QYXJlbnQgNiAwIFIgL1Jlc291cmNlcyA8PAovRm9udCAxIDAgUiAvUHJvY1NldCBbIC9QREYgL1RleHQgL0ltYWdlQiAvSW1hZ2VDIC9JbWFnZUkgXQo+PiAvUm90YXRlIDAgL1RyYW5zIDw8Cgo+PiAKICAvVHlwZSAvUGFnZQo+PgplbmRvYmoKNCAwIG9iago8PAovUGFnZU1vZGUgL1VzZU5vbmUgL1BhZ2VzIDYgMCBSIC9UeXBlIC9DYXRhbG9nCj4+CmVuZG9iago1IDAgb2JqCjw8Ci9BdXRob3IgKGFub255bW91cykgL0NyZWF0aW9uRGF0ZSAoRDoyMDAwMDEwMTAwMDAwMCswMCcwMCcpIC9DcmVhdG9yIChhbm9ueW1vdXMpIC9LZXl3b3JkcyAoKSAvTW9kRGF0ZSAoRDoyMDAwMDEwMTAwMDAwMCswMCcwMCcpIC9Qcm9kdWNlciAoUmVwb3J0TGFiIFBERiBMaWJyYXJ5IC0gXChvcGVuc291cmNlXCkpIAogIC9TdWJqZWN0ICh1bnNwZWNpZmllZCkgL1RpdGxlICh1bnRpdGxlZCkgL1RyYXBwZWQgL0ZhbHNlCj4+CmVuZG9iago2IDAgb2JqCjw8Ci9Db3VudCAxIC9LaWRzIFsgMyAwIFIgXSAvVHlwZSAvUGFnZXMKPj4KZW5kb2JqCjcgMCBvYmoKPDwKL0ZpbHRlciBbIC9GbGF0ZURlY29kZSBdIC9MZW5ndGggMTkzCj4+CnN0cmVhbQp4nH2QQQuCQBCF7/2Kd+igQdvOtql123QLwTRkoouXUjsEUkT9/yCNgrDLHB7fN8M8goQEvWbZAEvGZEUgBT6BtNDgBJYH75xe+VSoT07diplEICW4gbM369TmSOJNzCYyLvgMHv3yftDyudgJFgv4niA1FXrmjSH7La+10owNIoswt1HMGWxiQ86zNA7/XNSdWyhfkernVMttb5fqUd4vqGpcb4/6eEDhKF24/WbXAWdsEgxBNBdSfn+DwRM+eVJzZW5kc3RyZWFtCmVuZG9iagp4cmVmCjAgOAowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwNjEgMDAwMDAgbiAKMDAwMDAwMDA5MiAwMDAwMCBuIAowMDAwMDAwMTk5IDAwMDAwIG4gCjAwMDAwMDA0MDIgMDAwMDAgbiAKMDAwMDAwMDQ3MCAwMDAwMCBuIAowMDAwMDAwNzMxIDAwMDAwIG4gCjAwMDAwMDA3OTAgMDAwMDAgbiAKdHJhaWxlcgo8PAovSUQgCls8MWMxNzgxOThmYmRmYTUxYjI1OTk1ZDg5ZDQxMDIwNDM+PDFjMTc4MTk4ZmJkZmE1MWIyNTk5NWQ4OWQ0MTAyMDQzPl0KJSBSZXBvcnRMYWIgZ2VuZXJhdGVkIFBERiBkb2N1bWVudCAtLSBkaWdlc3QgKG9wZW5zb3VyY2UpCgovSW5mbyA1IDAgUgovUm9vdCA0IDAgUgovU2l6ZSA4Cj4+CnN0YXJ0eHJlZgoxMDU4CiUlRU9GCg==';

const pages = {
  'https://www.banco.test/': `<title>Banco</title><h1>Resumen</h1><p>Saldo $ 223.477</p>
    <a href="/doc.pdf">Cartola PDF</a> <button id=b onclick="this.textContent='Listo'">Ver más</button>
    <input name=buscar placeholder="Busca nombre"> <input type=password id=pw2 style="display:none">
    <select id=s><option>20</option><option>50</option><option>100 filas</option></select>
    <select id=comuna>${Array.from({ length: 30 }, (_, i) => `<option${i === 4 ? ' selected' : ''}>Comuna número ${i + 1}</option>`).join('')}</select>
    <iframe src="https://app.banco.test/mov" width=600 height=300></iframe>
    <iframe src="https://anuncios.test/x" width=100 height=50></iframe>`,
  'https://app.banco.test/mov': `<table><tr><td>26/11/26</td><td>Transferencia enviada a Quimnorte</td><td>- $ 296.989</td></tr>
    <tr><td>24/11/26</td><td>Transferencia recibida de Labsur</td><td>+ $ 126.200</td></tr></table>
    <button onclick="document.body.insertAdjacentHTML('beforeend','<p>Página 2 cargada</p>')">Siguiente</button>
    <iframe src="https://app.banco.test/inner"></iframe>`,
  'https://app.banco.test/inner': `<p>marco interior</p><input name=dato>`,
  'https://anuncios.test/x': `<p>publicidad</p><form><input name=usuario><input type=password name=p><button type=submit>Entrar</button></form>`,
  'https://www.banco.test/login': `<title>Ingreso</title><form action="/dentro" method="get"><input name=rut placeholder="RUT"><input type=password name=clave><button type=submit>Ingresar</button></form>`,
  'https://www.banco.test/dentro': `<title>Dentro</title><p id=q></p><script>document.getElementById('q').textContent=location.search</script>`,
  'https://www.banco.test/login2': `<title>Ingreso en marco</title><iframe src="https://login.banco.test/f" width=400 height=200></iframe><iframe src="https://anuncios.test/x"></iframe>`,
  'https://login.banco.test/f': `<form onsubmit="event.preventDefault();document.title='ENVIADO '+this.u.value+' '+this.p.value.length"><input name=u><input type=password name=p><input type=submit value="Entrar"></form>`,
  'https://malo.test/': `<title>Falso</title><form><input name=rut><input type=password name=clave><button>Ingresar</button></form>`,
  'https://www.sii.test/form': `<title>Formulario</title><style>.acc{cursor:pointer}</style>
    <div class=acc id=acc onmouseup="document.getElementById('act').hidden=false">VER ACTIVIDADES ECONÓMICAS VIGENTES</div>
    <div id=act hidden>Venta al por menor de equipos</div>
    <ul><li class=acc><span>Mis Movimientos</span></li></ul>
    <div class=row><p><h4>VER DOCUMENTOS AUTORIZADOS</h4></p><div><button class="open-btn bi bi-caret-down-square" aria-expanded="false"
      onclick="this.setAttribute('aria-expanded','true');document.getElementById('docs').hidden=false"></button></div></div>
    <div id=docs hidden>Factura electrónica: autorizada</div>
    <label class=acc style="display:inline-block"><input type=radio name=pago value=webpay style="display:none" onchange="document.getElementById('pagar').disabled=false"><img alt="Webpay Plus" width=40 height=20 src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></label>
    <div class=acc id=tarjeta onmouseup="this.dataset.ok=1"><img alt="Onepay" width=40 height=20 src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div>
    <button id=pagar disabled>Pagar</button>
    <input name=rut placeholder="Rut"> <input name=ciudad placeholder="Ciudad">
    <button id=val onclick="if(!document.querySelector('[name=ciudad]').value){alert('Debe ingresar la ciudad del receptor')}else{document.title='VALIDADO'}">Validar y visualizar</button>
    <button onclick="document.getElementById('lineas').insertAdjacentHTML('beforeend','<input name=linea2 placeholder=Linea2>')">Agrega linea de Detalle</button>
    <div id=lineas><input name=linea1 placeholder="Linea1"></div> <button id=fin>Guardar Borrador</button>`,
  // Formularios difíciles: uno que vuelve a crear sus campos en cada cambio, uno que solo acepta lo
  // tecleado, uno que borra siempre, uno que da formato y uno que guarda al salir del campo.
  'https://www.sii.test/dificil': `<title>Difícil</title><div id=f></div><p id=estado></p>
    <label>Tecleado <input name=tecleado></label> <label>Rebelde <input name=rebelde></label>
    <label>Teléfono <input name=fono></label> <label>Al salir <input name=salir></label>
    <label>Corto <input name=corto maxlength=5></label> <label>Fijo <input name=fijo readonly value=x></label>
    <script>var st={nombre:'',apellido:''};
      function dibuja(){var f=document.getElementById('f');f.innerHTML='<label>Nombre <input data-c=nombre></label><label>Apellido <input data-c=apellido></label><button onclick="document.title=st.nombre+\\' \\'+st.apellido">Continuar</button><button>Editar</button><button>Editar</button>';
        f.querySelectorAll('input').forEach(function(i){i.value=st[i.dataset.c];i.addEventListener('change',function(){st[i.dataset.c]=i.value;setTimeout(dibuja,20)})})}
      dibuja();
      var q=function(n){return document.querySelector('[name='+n+']')};
      q('tecleado').addEventListener('input',function(e){if(e.inputType!=='insertText')setTimeout(function(){q('tecleado').value=''},30)});
      q('rebelde').addEventListener('input',function(){setTimeout(function(){q('rebelde').value=''},30)});
      q('fono').addEventListener('input',function(){var d=q('fono').value.replace(/\\D/g,'');q('fono').value='+56 '+d.slice(-9,-8)+' '+d.slice(-8,-4)+' '+d.slice(-4)});
      q('salir').addEventListener('blur',function(){document.getElementById('estado').textContent='guardado '+q('salir').value});</script>`,
  'https://www.sii.test/subir': `<title>Subir</title><form onsubmit="event.preventDefault()"><input type=file name=archivo id=f
      onchange="var x=this.files[0];x.text().then(function(t){document.title='ELEGIDO '+x.name+' '+x.type+' '+x.size+' '+t.slice(0,5)})">
    <input name=otro placeholder="Otro"><button type=button>Subir</button></form>`,
  'https://www.sii.test/firma': `<title>Firma de documento tributario electrónico</title><h3>Firma de documento tributario electrónico</h3>
    <p>Factura Electrónica para 76123456-7 COMERCIAL EJEMPLO SPA. Monto total $ 37.900</p>
    <form onsubmit="event.preventDefault()"><label>Clave del certificado <input type=password name=pin></label>
    <input type=button value="Volver" onclick="document.title='VOLVIÓ'">
    <input type=button value="Firmar" onclick="document.title='FIRMADO '+this.form.pin.value.length"></form>`,
  'https://www.sii.test/firma-marco': `<title>Firma en marco</title><iframe src="https://www1.sii.test/f" width=400 height=200></iframe><iframe src="https://malo.test/"></iframe>`,
  'https://www1.sii.test/f': `<form onsubmit="event.preventDefault()"><input type=password name=pin><button type=button onclick="document.title='FIRMADO '+this.form.pin.value.length">Firmar</button></form>`,
  'https://malo.test/firma': `<title>Firma falsa</title><form><input type=password name=pin><button type=button onclick="document.title='ROBADO'">Firmar</button></form>`,
  // Aplicación antigua: elige su versión por el navegador y, si no lo reconoce, no dibuja nada.
  'https://www.sii.test/vieja': `<title>Aplicación antigua</title><div id=app></div>
    <script src="/falta.nocache.js"></script>
    <script>var ua=navigator.userAgent.toLowerCase();var v=ua.indexOf('webkit')!=-1?'safari':ua.indexOf('gecko')!=-1?'gecko1_8':'unknown';
      if(v==='gecko1_8'){document.getElementById('app').innerHTML='<p>Rut empresa</p><input type=file name=pdf>'}else{noExiste()}</script>
    <iframe src="/vieja-marco"></iframe>`,
  'https://www.sii.test/vieja-marco': `<script>parent.document.title+=' '+(navigator.userAgent.indexOf('Firefox')>0?'FX':'CR')</script>`,
  // Aplicación GWT antigua: su código viene dentro de un «….cache.html», en varios bloques, y una
  // de sus funciones se llama «ipc», igual que el objeto que trae la ventana de NÚCLEO.
  'https://www.sii.test/gwt': `<title>GWT</title><div id=app></div><iframe src="/gwt/71BC.cache.html"></iframe>`,
  // Así lo hace el arranque de GWT: marco vacío y, de inmediato, a «….cache.html». El navegador
  // reutiliza la ventana del marco vacío y el guion no vuelve a correr en el documento nuevo.
  'https://www.sii.test/gwt2': `<title>GWT2</title><div id=app></div><script>var f=document.createElement('iframe');f.src="javascript:''";f.id='pdfdte';
    document.body.appendChild(f);f.contentWindow.location.replace('/gwt/71BC.cache.html');</script>`,
  'https://www.sii.test/gwt/71BC.cache.html': `<html><head><script>var $gwt_version = "1.7.1";var $wnd = parent;var $doc = $wnd.document;var $moduleName, $moduleBase;</script></head><body><script><!--
function hpc(){return 'Rut '}
function ipc(a){return hpc()+a}function ipcx(){return ipc('empresa')}var o={ipc:1,$ipc:2};
--></script>
<script>var tipc=3;$doc.getElementById('app').innerHTML='<p>'+ipcx()+(o.ipc+o.$ipc+tipc)+'</p><input type=file name=pdf>';</script>`,
  'https://www.sii.test/choque': `<title>Choque</title><p id=r>sin correr</p><script>function ipc(){return 1}document.getElementById('r').textContent='corrio'</script>`,
  // Subida como la de «Upload de muestras impresas» del SII (biblioteca GWT Uploader): una zona
  // «arrastre archivos aquí» que toma `dataTransfer.files` y un campo de archivo oculto; los dos
  // envían cada archivo al servidor con XMLHttpRequest y FormData apenas lo reciben.
  'https://www.sii.test/muestras': `<title>Muestras</title><h3>Archivos a subir</h3>
    <script>function subir(fs){for(var i=0;i<fs.length;i++){(function(f){var d=new FormData();d.append('Filedata',f,f.name);var x=new XMLHttpRequest();
      x.open('POST','/upload');x.onload=function(){document.getElementById('lista').insertAdjacentHTML('beforeend','<li>'+f.name+' '+f.size+' '+x.responseText+'</li>')};x.send(d)})(fs[i])}}</script>
    <div id=zona style="border:1px dashed;padding:20px"><div><span>Arrastre Archivos Aquí</span></div></div>
    <input type=file id=oculto multiple style="display:none" onchange="subir(this.files)">
    <div id=sorda style="padding:20px">Zona que no escucha</div><ul id=lista></ul>
    <iframe src="https://app.sii.test/zona" width=300 height=120></iframe>
    <script>var z=document.getElementById('zona');z.addEventListener('dragover',function(e){e.preventDefault()});
      z.addEventListener('drop',function(e){e.preventDefault();subir(e.target.files||e.dataTransfer.files)})</script>`,
  'https://app.sii.test/zona': `<div id=z style="padding:10px">Suelte el respaldo aquí</div>
    <script>document.getElementById('z').addEventListener('drop',function(e){e.preventDefault();document.title='MARCO '+e.dataTransfer.files[0].name})</script>`,
  'https://www.sii.test/doc': `<title>Documento emitido</title><p>Factura 536</p><iframe src="/pdf?CODIGO=1" type="application/pdf" width=300 height=200></iframe>`,
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  // La ventana de NÚCLEO define `window.ipc` (fijo) en cada marco antes que cualquier guion.
  await ctx.addInitScript("Object.defineProperty(window, 'ipc', { value: Object.freeze({ postMessage: function () {} }) });");
  await ctx.addInitScript({ path: JS });
  const page = await ctx.newPage();
  await ctx.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.includes('/muestra.pdf')) {
      return route.fulfill({ status: 200, contentType: 'application/pdf', body: Buffer.from(SAMPLE_PDF, 'base64') });
    }
    if (url.endsWith('/upload')) {
      const body = req.postDataBuffer() || Buffer.alloc(0);
      const name = /filename="([^"]+)"/.exec(body.toString('latin1'));
      uploads.push({ name: name ? name[1] : '', pdf: body.includes(Buffer.from('%PDF-1.4 muestra')), field: body.includes(Buffer.from('name="Filedata"')) });
      return route.fulfill({ status: 200, contentType: 'text/plain', body: 'OK' });
    }
    if (url.includes('/doc.pdf') || url.includes('/pdf?')) {
      return route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'content-disposition': 'inline; filename="77334963.pdf"' }, body: Buffer.from('%PDF-1.4 contenido de prueba') });
    }
    const key = url.split('?')[0];
    if (pages[key]) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset=utf-8>' + pages[key] });
    return route.fulfill({ status: 404, body: 'no' });
  });
  const uploads = [];
  let seq = 0;
  const run = async (cmd, ms = 6000) => {
    const id = 'q' + (++seq);
    assert.equal(await page.evaluate((c) => window.__nucleoWeb.run(c), { id, ...cmd }), 'ok');
    const t0 = Date.now();
    for (;;) {
      const n = await page.evaluate((i) => window.__nucleoWeb ? window.__nucleoWeb.size(i) : -2, id).catch(() => -3);
      if (n >= 0) {
        let out = '';
        for (let a = 0; a < n; a += 7) out += await page.evaluate(([i, x, y]) => window.__nucleoWeb.part(i, x, y), [id, a, a + 7]);
        await page.evaluate((i) => window.__nucleoWeb.done(i), id);
        assert.ok(/^[\x00-\x7f]*$/.test(out), 'solo ASCII');
        return JSON.parse(out);
      }
      if (Date.now() - t0 > ms) throw new Error('sin respuesta: ' + JSON.stringify(cmd));
      await new Promise(r => setTimeout(r, 20));
    }
  };
  const find = (snap, label) => { for (const f of snap.frames) for (const c of f.controls) if (c.l.includes(label)) return c; throw new Error('no está ' + label); };

  // 1. Leer con marcos de otro origen y anidados.
  await page.goto('https://www.banco.test/');
  await page.waitForTimeout(300);
  let s = await run({ op: 'leer' });
  assert.equal(s.frames.length, 4, JSON.stringify(s.frames.map(f => f.path)));
  assert.ok(s.frames[0].text.includes('Saldo $ 223.477'));
  const mov = s.frames.find(f => f.href.includes('/mov'));
  assert.ok(mov.text.includes('Transferencia enviada a Quimnorte') && mov.text.includes('- $ 296.989'), mov.text);
  assert.ok(s.frames.some(f => f.text.includes('marco interior')));
  const nums = s.frames.flatMap(f => f.controls.map(c => c.n));
  assert.deepEqual(nums, nums.map((_, i) => i + 1));
  assert.ok(!s.frames[0].controls.some(c => c.k === 'clave'), 'la clave oculta no se lista');
  // Una lista larga no vuelca sus opciones en el texto: queda la elegida; el control dice cuántas hay.
  assert.ok(s.frames[0].text.includes('Comuna número 5'), 'la opción elegida sigue en el texto');
  assert.ok(!s.frames[0].text.includes('Comuna número 17'), 'las demás opciones no van en el texto: ' + s.frames[0].text);
  const comuna = s.frames[0].controls.filter(c => c.k === 'lista')[1];
  assert.equal(comuna.v, 'Comuna número 5');
  assert.ok(comuna.o.some(o => /16 más/.test(o)), JSON.stringify(comuna.o));
  assert.ok(s.frames[0].text.includes('Saldo $ 223.477') && s.frames[0].text.includes('Cartola PDF'), 'el resto del texto no cambia');
  console.log('1 leer ok ·', s.frames.map(f => `${f.path || 'top'}:${f.controls.length}`).join(' '));

  // 2. Clic en un control de un marco de otro origen.
  let r = await run({ op: 'clic', ref: find(s, 'Siguiente').n });
  assert.ok(r.ok, JSON.stringify(r));
  await page.waitForTimeout(400);
  s = await run({ op: 'leer' });
  assert.ok(s.frames.find(f => f.href.includes('/mov')).text.includes('Página 2 cargada'));
  r = await run({ op: 'clic', ref: find(s, 'Ver más').n });
  await page.waitForTimeout(300);
  s = await run({ op: 'leer' });
  assert.ok(find(s, 'Listo'));
  // 3. Escribir y elegir; una referencia vieja se rechaza.
  r = await run({ op: 'escribir', ref: find(s, 'Busca nombre').n, texto: 'Wagner' });
  assert.ok(r.ok);
  r = await run({ op: 'elegir', ref: s.frames[0].controls.find(c => c.k === 'lista').n, opcion: '100' });
  assert.ok(r.ok.includes('100 filas'), JSON.stringify(r));
  s = await run({ op: 'leer' });
  assert.equal(find(s, 'Busca nombre').v, 'Wagner');
  assert.equal(s.frames[0].controls.find(c => c.k === 'lista').v, '100 filas');
  r = await run({ op: 'clic', ref: 999 });
  assert.ok(r.error);
  console.log('2-3 clic, escribir, elegir ok');

  // 4. Guardar un archivo por enlace y el documento incrustado.
  r = await run({ op: 'guardar', ref: find(s, 'Cartola PDF').n });
  assert.ok(r.file && r.file.pdf && r.file.suggested === '77334963.pdf', JSON.stringify(r).slice(0, 200));
  assert.equal(Buffer.from(r.file.b64, 'base64').toString(), '%PDF-1.4 contenido de prueba');
  await page.goto('https://www.sii.test/doc');
  await page.waitForTimeout(300);
  r = await run({ op: 'guardar' });
  assert.ok(r.file && r.file.pdf && r.file.size === 28, JSON.stringify(r).slice(0, 200));
  r = await run({ op: 'guardar', url: 'http://www.sii.test/x.pdf' });
  assert.ok(r.error);
  r = await run({ op: 'guardar', url: 'https://www.sii.test/muestra.pdf' });
  assert.ok(r.file.pdf && /WAGNER LIMITADA\nR\.U\.T\.: 76\.123\.456- 0\nNOTA DE CREDITO ELECTRONICA/.test(r.file.text), JSON.stringify(r.file.text));
  assert.ok(r.file.text.includes('TOTAL $ 119.000'));
  console.log('4 guardar ok');

  // 5. Ingreso: formulario en la página.
  await page.goto('https://www.banco.test/login');
  r = await run({ op: 'rellenar', site: 'banco.test', usuario: '11111111-1', clave: 'secreta', enviar: true });
  assert.deepEqual(r, { usuario: true, clave: true, enviado: true });
  await page.waitForURL('**/dentro**');
  assert.ok((await page.textContent('#q')).includes('rut=11111111-1&clave=secreta'));
  // 5b. Formulario en un marco de otro origen del mismo sitio; el marco de otro sitio no recibe nada.
  await page.goto('https://www.banco.test/login2');
  await page.waitForTimeout(400);
  r = await run({ op: 'rellenar', site: 'banco.test', usuario: 'u1', clave: 'secreta', enviar: true });
  assert.deepEqual(r, { usuario: true, clave: true, enviado: true });
  await page.waitForTimeout(400);
  const fr = page.frames().find(f => f.url().includes('login.banco.test'));
  assert.equal(await fr.title(), 'ENVIADO u1 7');
  const ad = page.frames().find(f => f.url().includes('anuncios.test'));
  assert.equal(await ad.evaluate(() => document.querySelector('input[type=password]').value), '');
  // 5c. Una página de otro sitio no recibe la clave.
  await page.goto('https://malo.test/');
  r = await run({ op: 'rellenar', site: 'banco.test', usuario: 'u1', clave: 'secreta', enviar: true });
  assert.ok(r.error, JSON.stringify(r));
  assert.equal(await page.evaluate(() => document.querySelector('input[type=password]').value), '');
  // 5d. Página permitida sin formulario propio y con un marco ajeno que sí tiene: nada se rellena.
  await page.goto('https://www.banco.test/');
  await page.waitForTimeout(300);
  r = await run({ op: 'rellenar', site: 'banco.test', usuario: 'u1', clave: 'secreta', enviar: true });
  assert.deepEqual(r, { usuario: false, clave: false, enviado: false });
  const ad2 = page.frames().find(f => f.url().includes('anuncios.test'));
  assert.equal(await ad2.evaluate(() => document.querySelector('input[type=password]').value), '');
  // 5e. Las claves no se escriben a mano.
  await page.goto('https://www.banco.test/login');
  s = await run({ op: 'leer' });
  r = await run({ op: 'escribir', ref: s.frames[0].controls.find(c => c.k === 'clave').n, texto: 'x' });
  assert.ok(r.error && r.error.includes('NÚCLEO'));
  console.log('5 ingreso ok');

  // 6. Los números de los controles se conservan entre lecturas; un control nuevo recibe uno nuevo.
  await page.goto('https://www.sii.test/form');
  s = await run({ op: 'leer' });
  const before = Object.fromEntries(s.frames[0].controls.map(c => [c.l, c.n]));
  r = await run({ op: 'clic', ref: find(s, 'Agrega linea').n });
  await page.waitForTimeout(300);
  s = await run({ op: 'leer' });
  for (const c of s.frames[0].controls) if (before[c.l]) assert.equal(c.n, before[c.l], 'cambió el número de ' + c.l);
  assert.ok(find(s, 'Linea2').n > Math.max(...Object.values(before)), 'el control nuevo lleva un número nuevo');
  r = await run({ op: 'escribir', ref: before['Linea1'], texto: 'Servicio' });
  assert.ok(r.ok, 'un número de una lectura anterior sigue sirviendo');
  // 7. Elementos que se pulsan sin ser botones (acordeones y menús con cursor de mano).
  const acc = find(s, 'VER ACTIVIDADES');
  assert.equal(acc.k, 'botón');
  assert.ok(find(s, 'Mis Movimientos'));
  assert.ok(!s.frames[0].text.includes('Venta al por menor'));
  r = await run({ op: 'clic', ref: acc.n });
  await page.waitForTimeout(300);
  s = await run({ op: 'leer' });
  assert.ok(s.frames[0].text.includes('Venta al por menor de equipos'));
  // 7b. Un botón que es solo un ícono toma el nombre de su fila y dice si está abierto.
  const ico = find(s, 'VER DOCUMENTOS AUTORIZADOS');
  assert.equal(ico.v, 'cerrado');
  r = await run({ op: 'clic', ref: ico.n });
  await page.waitForTimeout(300);
  s = await run({ op: 'leer' });
  assert.equal(find(s, 'VER DOCUMENTOS AUTORIZADOS').v, 'abierto');
  assert.ok(s.frames[0].text.includes('Factura electrónica: autorizada'));
  // 7c. Una opción oculta dibujada con una imagen se pulsa por su etiqueta; una tarjeta que es solo
  // una imagen también aparece, con su texto alternativo.
  const medio = find(s, 'Webpay Plus');
  assert.equal(medio.k, 'casilla');
  assert.equal(medio.v, 'sin marcar');
  assert.ok(find(s, 'Pagar').d, 'Pagar parte desactivado');
  r = await run({ op: 'clic', ref: medio.n });
  await page.waitForTimeout(300);
  s = await run({ op: 'leer' });
  assert.equal(find(s, 'Webpay Plus').v, 'marcada');
  assert.ok(!find(s, 'Pagar').d, 'al elegir el medio de pago se activa Pagar');
  assert.equal(find(s, 'Onepay').k, 'botón');
  // 8. Un aviso (alert) de la página no la detiene y llega en la lectura siguiente, una sola vez.
  r = await run({ op: 'clic', ref: find(s, 'Validar y visualizar').n });
  await page.waitForTimeout(300);
  s = await run({ op: 'leer' });
  assert.deepEqual(s.alerts, ['Debe ingresar la ciudad del receptor']);
  assert.equal(await page.title(), 'Formulario');
  s = await run({ op: 'leer' });
  assert.deepEqual(s.alerts, []);
  r = await run({ op: 'escribir', ref: find(s, 'Ciudad').n, texto: 'SANTIAGO' });
  r = await run({ op: 'clic', ref: find(s, 'Validar y visualizar').n });
  await page.waitForTimeout(300);
  assert.equal(await page.title(), 'VALIDADO');
  console.log('6-8 números estables, elementos con cursor de mano y avisos ok');

  // 9. Firma de un documento: solo en la página de firma del sitio (un campo de clave y «Firmar»).
  // Un formulario de factura no es página de firma.
  r = await run({ op: 'sondear_firma', site: 'sii.test' });
  assert.equal(r.firma, false);
  r = await run({ op: 'firmar', site: 'sii.test', clave: 'secreta-123' });
  assert.ok(r.error, 'sin página de firma no se escribe nada');
  await page.goto('https://www.sii.test/firma');
  r = await run({ op: 'sondear_firma', site: 'sii.test' });
  assert.equal(r.firma, true);
  assert.equal(r.boton, 'Firmar');
  assert.ok(r.texto.includes('COMERCIAL EJEMPLO SPA') && r.texto.includes('37.900'));
  assert.ok(!JSON.stringify(r).includes('secreta'));
  r = await run({ op: 'firmar', site: 'sii.test', clave: 'secreta-123' });
  assert.deepEqual(r, { clave: true, enviado: true, boton: 'Firmar' });
  await page.waitForTimeout(400);
  assert.equal(await page.title(), 'FIRMADO 11');
  // En un marco del mismo sitio; el marco de otro sitio no recibe nada.
  await page.goto('https://www.sii.test/firma-marco');
  await page.waitForTimeout(400);
  r = await run({ op: 'sondear_firma', site: 'sii.test' });
  assert.equal(r.firma, true);
  r = await run({ op: 'firmar', site: 'sii.test', clave: 'secreta-123' });
  assert.equal(r.enviado, true);
  await page.waitForTimeout(400);
  assert.equal(await page.frames().find((f) => f.url().includes('www1.sii.test')).title(), 'FIRMADO 11');
  assert.equal(await page.frames().find((f) => f.url().includes('malo.test')).evaluate(() => document.querySelector('[type=password]').value), '');
  // Una página de otro sitio que imita la firma no recibe la clave.
  await page.goto('https://malo.test/firma');
  r = await run({ op: 'sondear_firma', site: 'sii.test' });
  assert.equal(r.firma, false);
  r = await run({ op: 'firmar', site: 'sii.test', clave: 'secreta-123' });
  assert.ok(r.error);
  assert.equal(await page.evaluate(() => document.querySelector('[type=password]').value), '');
  assert.equal(await page.title(), 'Firma falsa');
  console.log('9 firma solo en la página de firma del sitio ok');

  // 10. Subir: un documento leído por NÚCLEO queda en el campo de archivo, sin selector de Windows.
  await page.goto('https://www.sii.test/subir');
  s = await run({ op: 'leer' });
  const campo = s.frames[0].controls.find((c) => c.k === 'archivo');
  assert.ok(campo, 'el campo de archivo aparece como control');
  r = await run({ op: 'subir', ref: campo.n, nombre: '33-17.pdf', tipo: 'application/pdf', b64: Buffer.from('%PDF-1.4 muestra').toString('base64') });
  assert.equal(r.bytes, 16);
  assert.ok(r.ok.includes('33-17.pdf'));
  await page.waitForTimeout(300);
  assert.equal(await page.title(), 'ELEGIDO 33-17.pdf application/pdf 16 %PDF-');
  r = await run({ op: 'subir', ref: find(s, 'Otro').n, nombre: 'x.pdf', tipo: 'application/pdf', b64: 'eA==' });
  assert.ok(r.error, 'solo en un campo de archivo');
  console.log('10 subir un archivo a un campo de la página ok');

  // 11. Una aplicación antigua que no reconoce el navegador queda en blanco: el diagnóstico dice
  // por qué y el modo de compatibilidad (presentarse como Firefox) la hace cargar.
  await page.goto('https://www.sii.test/vieja');
  await page.waitForTimeout(300);
  s = await run({ op: 'leer', diag: true });
  assert.ok(!s.frames[0].text.includes('Rut empresa'), 'sin compatibilidad no dibuja nada');
  assert.ok(s.errors >= 2, 'anota los errores de la página');
  assert.equal(s.compat, undefined);
  let top = s.diag.marcos.find((m) => m.path === '');
  assert.ok(top.ua.includes('Chrome'));
  assert.ok(top.scripts.some((x) => x.endsWith('/falta.nocache.js')) && top.inline === 1);
  assert.ok(top.errors.some((e) => e.startsWith('no cargó script: ') && e.includes('falta.nocache.js')));
  assert.ok(top.errors.some((e) => e.includes('noExiste')));
  assert.ok(top.nodes > 3 && top.fields === 0);
  // Un pedido que el servidor rechaza queda anotado, sin alterar el pedido.
  const st = await page.evaluate(() => new Promise((ok) => { const x = new XMLHttpRequest(); x.open('GET', '/no-hay'); x.onloadend = () => ok(x.status); x.send(); }));
  assert.equal(st, 404);
  s = await run({ op: 'leer', diag: true });
  assert.ok(s.diag.marcos[0].errors.some((e) => e.startsWith('pedido sin respuesta válida (404)') && e.includes('/no-hay')));
  assert.equal(s.diag.marcos.length, 2, 'el marco vacío también se informa en el diagnóstico');
  s = await run({ op: 'leer' });
  assert.equal(s.diag, undefined, 'sin pedirlo no hay diagnóstico');
  r = await run({ op: 'compat', modo: 'firefox' });
  assert.deepEqual(r, { modo: 'firefox', cambio: true });
  await page.reload();
  await page.waitForTimeout(300);
  s = await run({ op: 'leer', diag: true });
  assert.ok(s.frames[0].text.includes('Rut empresa'), 'con compatibilidad la aplicación carga');
  assert.equal(s.compat, 'firefox');
  assert.ok(s.frames[0].controls.some((c) => c.k === 'archivo'));
  assert.ok(s.diag.marcos.find((m) => m.path === '').ua.includes('Firefox'));
  assert.equal(s.diag.marcos.find((m) => m.path === '').fields, 1);
  assert.ok((await page.title()).endsWith(' FX'), 'los marcos del sitio también ven Firefox');
  r = await run({ op: 'compat', modo: 'firefox' });
  assert.deepEqual(r, { modo: 'firefox', cambio: false });
  // Otro sitio no hereda el modo; y se quita al abrir sin él.
  await page.goto('https://www.banco.test/');
  s = await run({ op: 'leer', diag: true });
  assert.equal(s.compat, undefined);
  assert.ok(s.diag.marcos.find((m) => m.path === '').ua.includes('Chrome'));
  await page.goto('https://www.sii.test/vieja');
  r = await run({ op: 'compat', modo: '' });
  assert.deepEqual(r, { modo: '', cambio: true });
  await page.reload();
  await page.waitForTimeout(300);
  s = await run({ op: 'leer' });
  assert.ok(!s.frames[0].text.includes('Rut empresa'));
  console.log('11 modo de compatibilidad y diagnóstico de la página ok');

  // 12. El nombre «ipc» de la ventana choca con una función de una aplicación GWT antigua: en una
  // página cualquiera el bloque no corre (y queda anotado); en su «….cache.html» se le cambia el
  // nombre antes de ejecutarse y la aplicación carga.
  await page.goto('https://www.sii.test/choque');
  await page.waitForTimeout(200);
  s = await run({ op: 'leer', diag: true });
  assert.ok(s.frames[0].text.includes('sin correr'), 'el choque existe: el bloque no corre');
  assert.ok(s.diag.marcos[0].errors.some((e) => e.includes("'ipc' has already been declared")));
  await page.goto('https://www.sii.test/gwt');
  await page.waitForTimeout(400);
  s = await run({ op: 'leer', diag: true });
  assert.ok(s.frames[0].text.includes('Rut empresa6'), 'la aplicación GWT carga: ' + JSON.stringify(s.diag.marcos.map((m) => m.errors)));
  assert.ok(s.frames[0].controls.some((c) => c.k === 'archivo'));
  assert.ok(s.diag.marcos.every((m) => m.errors.length === 0));
  assert.ok(s.diag.marcos.some((m) => m.renamed >= 2), 'el diagnóstico dice cuántos bloques se renombraron');
  await page.goto('https://www.sii.test/gwt2');
  await page.waitForTimeout(500);
  s = await run({ op: 'leer', diag: true });
  assert.ok(s.frames[0].text.includes('Rut empresa6'), 'carga también con la ventana del marco reutilizada: ' + JSON.stringify(s.diag.marcos.map((m) => m.errors)));
  assert.ok(s.diag.marcos.every((m) => m.errors.length === 0));
  console.log('12 choque del nombre ipc en aplicaciones GWT antiguas ok');

  // 13. Entregar archivos como en «Upload de muestras impresas»: soltándolos en la zona (por su
  // texto) o en el campo de archivo oculto; la página los envía al servidor de inmediato.
  const pdf = (n) => ({ nombre: n, tipo: 'application/pdf', b64: Buffer.from('%PDF-1.4 muestra ' + n).toString('base64') });
  await page.goto('https://www.sii.test/muestras');
  await page.waitForTimeout(300);
  s = await run({ op: 'leer', diag: true });
  const oculto = s.frames[0].controls.find((c) => c.k === 'archivo');
  assert.ok(oculto && oculto.h === 1, 'el campo de archivo oculto aparece, marcado como oculto');
  assert.equal(s.diag.marcos[0].fileInputs, 1);
  r = await run({ op: 'subir', zona: 'arrastre archivos aqui', files: [pdf('33-9.pdf'), pdf('33-9-cedible.pdf')] });
  assert.equal(r.via, 'zona');
  assert.ok(r.ok.includes('2 archivos (33-9.pdf, 33-9-cedible.pdf) soltado en «Arrastre Archivos Aquí»'), r.ok);
  await page.waitForTimeout(500);
  assert.deepEqual(uploads.map((u) => u.name).sort(), ['33-9-cedible.pdf', '33-9.pdf']);
  assert.ok(uploads.every((u) => u.pdf && u.field), 'al servidor llega el contenido real de cada PDF');
  assert.equal(await page.evaluate(() => document.querySelectorAll('#lista li').length), 2);
  r = await run({ op: 'subir', ref: oculto.n, files: [pdf('61-7.pdf'), pdf('56-3.pdf'), pdf('61-8.pdf')] });
  assert.equal(r.via, 'campo');
  await page.waitForTimeout(500);
  assert.equal(uploads.length, 5);
  assert.ok(uploads.some((u) => u.name === '56-3.pdf' && u.pdf));
  r = await run({ op: 'subir', zona: 'Zona que no escucha', files: [pdf('x.pdf')] });
  assert.ok(r.error && r.error.includes('no recibe archivos'), 'una zona sin manejador se informa');
  r = await run({ op: 'subir', zona: 'no existe este texto', files: [pdf('x.pdf')] });
  assert.ok(r.error && r.error.includes('no encuentro'));
  assert.equal(uploads.length, 5, 'nada más llegó al servidor');
  r = await run({ op: 'subir', zona: 'Suelte el respaldo', files: [pdf('respaldo.pdf')] });
  assert.equal(r.via, 'zona');
  await page.waitForTimeout(200);
  assert.equal(await page.frames().find((f) => f.url().includes('app.sii.test')).title(), 'MARCO respaldo.pdf');
  console.log('13 archivos soltados en una zona y en un campo oculto, con envío real al servidor ok');

  // 14. Lo escrito se comprueba, y un control vuelto a crear conserva su número.
  await page.goto('https://www.sii.test/dificil');
  await page.waitForTimeout(200);
  s = await run({ op: 'leer' });
  const n0 = Object.fromEntries(s.frames[0].controls.map((c) => [c.l, c.n]));
  assert.equal(find(s, 'Teléfono').a, 'name=fono', 'seña estable del control');
  r = await run({ op: 'escribir', ref: n0['Nombre'], texto: 'Ana' });
  assert.ok(r.ok, JSON.stringify(r));
  await page.waitForTimeout(120);
  s = await run({ op: 'leer' });
  assert.equal(find(s, 'Nombre').v, 'Ana');
  assert.equal(find(s, 'Nombre').n, n0['Nombre'], 'otro elemento, mismo campo: mismo número');
  assert.equal(find(s, 'Apellido').n, n0['Apellido']);
  assert.equal(find(s, 'Continuar').n, n0['Continuar']);
  const editar = s.frames[0].controls.filter((c) => c.l === 'Editar').map((c) => c.n);
  assert.ok(editar.every((n) => n > Math.max(...Object.values(n0))), 'rótulos repetidos: número nuevo, no se adivina cuál es cuál');
  r = await run({ op: 'escribir', ref: n0['Apellido'], texto: 'Pérez' });
  await page.waitForTimeout(120);
  await run({ op: 'leer' });
  r = await run({ op: 'clic', ref: n0['Continuar'] });
  await page.waitForTimeout(250);
  assert.equal(await page.title(), 'Ana Pérez', 'los dos campos quedaron en el formulario');
  r = await run({ op: 'escribir', ref: n0['Tecleado'], texto: 'Hola' });
  assert.ok(r.ok, 'si no acepta el valor puesto, se teclea: ' + JSON.stringify(r));
  assert.equal(await page.evaluate(() => document.querySelector('[name=tecleado]').value), 'Hola');
  r = await run({ op: 'escribir', ref: n0['Rebelde'], texto: 'Hola' });
  assert.ok(r.error && r.error.includes('no conservó') && r.error.includes('vacío'), JSON.stringify(r));
  r = await run({ op: 'escribir', ref: n0['Teléfono'], texto: '912345678' });
  assert.ok(r.ok, 'el formato del sitio vale: ' + JSON.stringify(r));
  r = await run({ op: 'escribir', ref: n0['Al salir'], texto: 'dato' });
  assert.ok(r.ok);
  r = await run({ op: 'escribir', ref: n0['Corto'], texto: 'demasiado largo' });
  assert.ok(r.ok || r.error.includes('admite 5'), JSON.stringify(r));
  r = await run({ op: 'escribir', ref: n0['Fijo'], texto: 'y' });
  assert.ok(r.error.includes('bloqueado'));
  console.log('14 lo escrito se comprueba y los números se conservan ok');

  await browser.close();
  console.log('TODO OK');
})().catch(e => { console.error('FALLÓ:', e.message); process.exit(1); });
