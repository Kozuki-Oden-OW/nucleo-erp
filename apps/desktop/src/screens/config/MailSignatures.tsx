// Firmas de correo por persona (Configuración → Integraciones → Correo): texto para `{firma}` y,
// si se quiere, una firma HTML con logo y colores. Cada correo sale con la firma de quien lo envía o
// lo programó; sin firma propia, la del negocio.
import { useEffect, useMemo, useState } from "react";
import { PenLine, Save, Wand2 } from "lucide-react";
import { errorMessage, useBackend, type UserSignature } from "../../data";
import { useSession } from "../../lib/session";
import { Button, Field, Select, TextArea } from "../../ui/kit";
import { useToast } from "../../ui/overlay";

interface Design { name: string; badge: string; company: string; subline: string; phone: string; email: string; web: string; city: string; logo: string; primary: string; accent: string; seal: string }

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Firma HTML de tablas (como la piden los programas de correo): franjas de color, logo, nombre y datos. */
export function signatureHtml(d: Design): string {
  const bar = (a: string, b: string, wa: number) => `<tr><td style="padding:0;line-height:0;font-size:0"><table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse"><tr><td style="height:18px;background:${a};width:${wa}%"></td><td style="height:18px;background:${b};width:${100 - wa}%"></td></tr></table></td></tr>`;
  const web = d.web.replace(/^https?:\/\//, "");
  return `<table cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;font-family:Arial,Helvetica,sans-serif;border-collapse:collapse;margin-top:16px">
${bar(d.primary, d.accent, 70)}
<tr><td style="padding:22px 0 18px 0"><table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr>
${d.logo ? `<td valign="middle" style="padding-right:18px"><table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr><td align="center" valign="middle" style="width:92px;height:92px;background:${d.primary};border-radius:10px"><img src="${esc(d.logo)}" width="84" alt="${esc(d.company)}" style="display:block;width:84px;border:0"></td></tr></table></td>` : ""}
<td valign="top" style="border-left:4px solid #E3E8F0;padding-left:22px">
<div style="font-size:17px;font-weight:bold;color:${d.primary};margin:0 0 6px 0">${esc(d.name)}</div>
${d.badge ? `<div style="margin:0 0 14px 0"><span style="display:inline-block;background:${d.primary};color:${d.accent};font-size:10px;font-weight:bold;letter-spacing:.4px;padding:4px 12px;border-radius:12px">${esc(d.badge.toUpperCase())}</span></div>` : ""}
<div style="font-size:14px;font-weight:bold;color:${d.primary};margin:0 0 ${d.subline ? 2 : 10}px 0">${esc(d.company)}</div>
${d.subline ? `<div style="font-size:11px;color:#6B7280;margin:0 0 10px 0">${esc(d.subline)}</div>` : ""}
<div style="font-size:12px;color:#333333;line-height:20px;padding-left:22px">
${[d.phone && esc(d.phone), d.email && `<a href="mailto:${esc(d.email)}" style="color:${d.primary};font-weight:bold;text-decoration:none">${esc(d.email)}</a>`, web && `<a href="https://${esc(web)}" style="color:${d.primary};font-weight:bold;text-decoration:none">${esc(web)}</a>`, d.city && esc(d.city)].filter(Boolean).join("<br>\n")}
</div>
${d.seal ? `<div style="margin-top:12px;border:1px solid ${d.accent};background:#FFFBEA;padding:7px 14px;font-size:11px;font-weight:bold;color:${d.primary}">&#10003;&nbsp; ${esc(d.seal)}</div>` : ""}
</td></tr></table></td></tr>
${bar(d.accent, d.primary, 30)}
<tr><td style="padding-top:8px;font-size:9px;color:#9AA0A6;line-height:13px">Este correo y sus adjuntos son de carácter confidencial y están dirigidos exclusivamente al destinatario indicado. Si ha recibido este mensaje por error, por favor elimínelo e informe al remitente.</td></tr>
</table>`;
}

/** Firma de texto equivalente (para los programas que no muestran HTML y para `{firma}`). */
export function signatureText(d: Design): string {
  return [d.name, d.badge, d.subline ? `${d.company} · ${d.subline}` : d.company, [d.phone, d.email].filter(Boolean).join(" · "), [d.web.replace(/^https?:\/\//, ""), d.city].filter(Boolean).join(" · ")].filter(Boolean).join("\n");
}

export function MailSignatures({ fromEmail }: { fromEmail: string }) {
  const backend = useBackend();
  const toast = useToast();
  const { session, can } = useSession();
  const me = session.user?.username ?? "";
  const [rows, setRows] = useState<UserSignature[] | null>(null);
  const [who, setWho] = useState("");
  const [text, setText] = useState("");
  const [html, setHtml] = useState("");
  const [design, setDesign] = useState<Design | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    backend.mailSignatures().then((r) => {
      setRows(r);
      const first = r.find((x) => x.username === me) ?? r[0];
      if (first) { setWho(first.username); setText(first.text); setHtml(first.html); }
    }).catch(() => setRows([]));
  }, [backend, me]);

  const pick = (u: string) => { const r = rows?.find((x) => x.username === u); setWho(u); setText(r?.text ?? ""); setHtml(r?.html ?? ""); setDesign(null); };
  const editable = who === me || can("config.editar");
  const startDesign = async () => {
    const b = await backend.business().catch(() => null);
    const r = rows?.find((x) => x.username === who);
    setDesign({ name: r?.display_name ?? "", badge: "", company: b?.legal_name || b?.name || "", subline: "", phone: b?.phone ?? "", email: fromEmail, web: "", city: "", logo: "", primary: "#1E3A8A", accent: "#F5C400", seal: "" });
  };
  const applyDesign = () => { if (!design) return; setHtml(signatureHtml(design)); setText(signatureText(design)); setDesign(null); };
  const save = async () => {
    setBusy(true);
    try { const r = await backend.mailSaveSignature(who, text, html); setRows(r); toast("success", "Firma guardada: los próximos correos salen con ella."); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  const preview = useMemo(() => html || `<pre style="font-family:Arial,sans-serif;font-size:13px;white-space:pre-wrap">${esc(text)}</pre>`, [html, text]);

  if (!rows) return null;
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-ink">Firmas</h3>
      <p className="text-xs text-muted">Cada correo sale con la firma de quien lo envía (o lo programó). Sin firma propia se usa la del negocio. La firma de texto va donde dice {"{firma}"} en las plantillas; la HTML, con logo y colores, la reemplaza en los programas de correo que la muestran.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Select label="Persona" value={who} onChange={(e) => pick(e.target.value)} className="w-64"
          options={rows.map((r) => ({ value: r.username, label: `${r.display_name}${r.html || r.text ? "" : " (sin firma)"}` }))} />
        {editable && <Button variant="secondary" icon={Wand2} onClick={() => void startDesign()}>Diseñar con logo</Button>}
      </div>
      {design && (
        <div className="grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-2">
          <Field label="Nombre" value={design.name} onChange={(e) => setDesign({ ...design, name: e.target.value })} />
          <Field label="Cargo o insignia" optional value={design.badge} onChange={(e) => setDesign({ ...design, badge: e.target.value })} placeholder="Técnico certificado NT 147" />
          <Field label="Empresa" value={design.company} onChange={(e) => setDesign({ ...design, company: e.target.value })} />
          <Field label="Bajo la empresa" optional value={design.subline} onChange={(e) => setDesign({ ...design, subline: e.target.value })} placeholder="Distribuidor oficial…" />
          <Field label="Teléfono" value={design.phone} onChange={(e) => setDesign({ ...design, phone: e.target.value })} />
          <Field label="Correo" value={design.email} onChange={(e) => setDesign({ ...design, email: e.target.value })} />
          <Field label="Sitio web" value={design.web} onChange={(e) => setDesign({ ...design, web: e.target.value })} />
          <Field label="Ciudad" optional value={design.city} onChange={(e) => setDesign({ ...design, city: e.target.value })} />
          <Field label="Logo (dirección https://)" optional value={design.logo} onChange={(e) => setDesign({ ...design, logo: e.target.value })} hint="Una imagen publicada en tu sitio web: los programas de correo no muestran imágenes incrustadas." />
          <Field label="Sello" optional value={design.seal} onChange={(e) => setDesign({ ...design, seal: e.target.value })} placeholder="Certificado ISP | RE 6590" />
          <Field label="Color principal" type="color" value={design.primary} onChange={(e) => setDesign({ ...design, primary: e.target.value })} />
          <Field label="Color de acento" type="color" value={design.accent} onChange={(e) => setDesign({ ...design, accent: e.target.value })} />
          <div className="flex gap-2 sm:col-span-2"><Button icon={PenLine} onClick={applyDesign}>Usar este diseño</Button><Button variant="ghost" onClick={() => setDesign(null)}>Cancelar</Button></div>
        </div>
      )}
      <TextArea label="Firma de texto" rows={5} value={text} onChange={(e) => setText(e.target.value)} disabled={!editable} />
      <TextArea label="Firma HTML" optional rows={5} value={html} onChange={(e) => setHtml(e.target.value)} disabled={!editable} hint="Opcional. Se puede pegar la firma de Titan u Outlook (su HTML) o armarla con «Diseñar con logo»." />
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted">Vista previa</span>
        <iframe title="Vista previa de la firma" sandbox="" srcDoc={`<body style="margin:8px;background:#fff">${preview}</body>`} className="h-72 w-full rounded-lg border border-line bg-white" />
      </div>
      <div><Button variant="secondary" icon={Save} onClick={() => void save()} disabled={!editable || busy || !who}>{busy ? "Guardando…" : "Guardar firma"}</Button></div>
    </div>
  );
}
