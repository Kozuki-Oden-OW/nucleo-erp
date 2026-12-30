// Las respuestas automáticas en la demostración. Refleja `auto_reply_ops.rs`.
import { AppError } from "../backend";
import type { AutoReply, AutoReplyBoard, AutoReplyDue, AutoReplySettings, ReplyExample } from "../types";

const bad = (m: string) => new AppError("validacion", m);
export const AUTO_TOPICS: [string, string][] = [["consulta", "Consultas de productos y del negocio"], ["cotizacion", "Cotizaciones"], ["documento", "Documentos que pide el cliente"], ["estado", "Dónde va su pedido"]];

export const autoDefaults = (): AutoReplySettings => ({
  mail: false, whatsapp: false, topics: AUTO_TOPICS.map((t) => t[0]), quote_max_minor: 1_000_000, quote_max_units: 50, per_contact_day: 4, per_day: 80, skip_public: true, public_to: "", team: [], share_folder: "",
  engine: "auto", every_min: 5, while_locked: true, mail_since: "", whatsapp_since: "", resumed: {},
});

export interface AutoHost { problems(s: AutoReplySettings): string[]; local(): boolean; assistant(): boolean; person(what: string): void; me(): string; teach(e: ReplyExample): void; folders(): { name: string; builtin: boolean }[] }

export class DemoAuto {
  settings = autoDefaults();
  rows: AutoReply[] = [];
  private seq = 1;
  constructor(private host: AutoHost) {}

  private paused(): string[] {
    return AUTO_TOPICS.map((t) => t[0]).filter((t) => this.rows.filter((r) => r.topic === t && r.verdict && (r.decided_at ?? "") > (this.settings.resumed[t] ?? "")).slice(-10).filter((r) => r.verdict === "mal").length >= 2);
  }
  save(s: AutoReplySettings): AutoReplySettings {
    this.host.person("decidir qué se contesta solo");
    if (s.per_contact_day < 1 || s.per_contact_day > 20 || s.per_day < 1 || s.per_day > 500) throw bad("Los topes van de 1 a 20 respuestas al día por persona y de 1 a 500 en total.");
    if (s.every_min < 2 || s.every_min > 60) throw bad("Se revisa cada 2 a 60 minutos.");
    const team = [...new Set(s.team.map((t) => t.trim().toLowerCase()).filter(Boolean))];
    const odd = team.find((t) => !/^[^\s@,]+@[^\s@,]+$/.test(t));
    if (odd) throw bad(`«${odd}» no es una dirección de correo.`);
    if (s.share_folder) {
      const f = this.host.folders().find((x) => x.name === s.share_folder);
      if (!f) throw bad(`La carpeta «${s.share_folder}» no está autorizada.`);
      if (f.builtin) throw bad(`«${s.share_folder}» tiene documentos de otros clientes: elige una carpeta solo con fichas y documentos públicos.`);
    }
    const now = new Date().toISOString();
    const resumed = { ...this.settings.resumed };
    for (const [t, at] of Object.entries(s.resumed)) if (at === "ahora") resumed[t] = now;
    const next: AutoReplySettings = { ...s, team, topics: AUTO_TOPICS.map((t) => t[0]).filter((t) => s.topics.includes(t)), resumed, mail_since: s.mail && !this.settings.mail ? now : this.settings.mail_since, whatsapp_since: s.whatsapp && !this.settings.whatsapp ? now : this.settings.whatsapp_since };
    if ((next.mail && !this.settings.mail) || (next.whatsapp && !this.settings.whatsapp)) { const p = this.host.problems(next)[0]; if (p) throw bad(p); if (!next.topics.length) throw bad("Elige al menos un tema para contestar solo."); }
    this.settings = next;
    return structuredClone(next);
  }
  due(): AutoReplyDue { const p = this.host.problems(this.settings)[0] ?? ""; return { mail: this.settings.mail && !p, whatsapp: this.settings.whatsapp && !p, waits: this.settings.mail || this.settings.whatsapp ? p : "" }; }
  known(channel: string, refs: string[]): string[] { return refs.filter((r) => this.rows.some((x) => x.channel === channel && x.reference === r)); }
  open(m: AutoReply): AutoReply | null {
    if (this.known(m.channel, [m.reference]).length) return null;
    const r: AutoReply = { ...m, uid: `auto-${(this.seq += 1)}`, contact: m.contact.toLowerCase(), state: "trabajando", created_at: new Date().toISOString() };
    this.rows.push(r);
    return structuredClone(r);
  }
  get(uid: string): AutoReply { const r = this.rows.find((x) => x.uid === uid); if (!r) throw new AppError("no_encontrado", "No encontré el mensaje."); return r; }
  put(m: AutoReply): AutoReply {
    const r = this.get(m.uid);
    if (r.state !== "trabajando" && r.state !== "enviando") throw bad("Ese mensaje ya se resolvió.");
    if (m.state === "enviada" && r.state !== "enviando") throw bad("Antes de enviar hay que pedir permiso.");
    Object.assign(r, { topic: m.topic, state: m.state, why: m.why, answer: m.answer, call: m.call, facts: m.facts, files: m.files, engine: m.engine, cost_nano: m.cost_nano, customer_uid: m.customer_uid, decided_at: m.state === "trabajando" ? r.decided_at : new Date().toISOString() });
    return structuredClone(r);
  }
  send(uid: string): AutoReply {
    const r = this.get(uid);
    const s = this.settings;
    if (r.state !== "trabajando") throw bad("Ese mensaje ya se resolvió.");
    if (!(r.channel === "correo" ? s.mail : s.whatsapp)) throw bad("Las respuestas automáticas de este canal están apagadas.");
    const t = AUTO_TOPICS.find((x) => x[0] === r.topic);
    if (!t) throw bad("Ese tema lo contestas tú.");
    if (!s.topics.includes(r.topic)) throw bad(`«${t[1]}» no está entre lo que se contesta solo.`);
    if (this.paused().includes(r.topic)) throw bad(`«${t[1]}» dejó de salir solo porque marcaste respuestas equivocadas.`);
    const today = this.rows.filter((x) => (x.state === "enviada" || x.state === "enviando") && !x.decided_by);
    const mine = today.filter((x) => x.channel === r.channel && x.contact === r.contact).length;
    if (mine >= s.per_contact_day) throw bad(`Ya se le contestó ${mine} veces hoy: sigue tú la conversación.`);
    if (today.length >= s.per_day) throw bad(`Se llegó al tope de ${s.per_day} respuestas del día.`);
    r.state = "enviando"; r.decided_at = new Date().toISOString();
    return structuredClone(r);
  }
  resolve(uid: string, sent: boolean, text: string): AutoReply {
    this.host.person("resolver una respuesta que espera");
    const r = this.get(uid);
    if (r.state !== "espera" && r.state !== "fallo") throw bad("Ese mensaje ya se resolvió.");
    const t = text.trim();
    Object.assign(r, { state: sent ? "enviada" : "descartada", decided_by: this.host.me(), decided_at: new Date().toISOString(), verdict: sent && r.answer ? "bien" : "", fixed: sent && r.answer && t !== r.answer.trim() ? t : "", answer: r.answer || t });
    if (sent) this.teach(r, t);
    return structuredClone(r);
  }
  judge(uid: string, good: boolean, fixed: string): AutoReply {
    this.host.person("calificar una respuesta");
    const r = this.get(uid);
    if (r.state !== "enviada") throw bad("Solo se califica lo que ya salió.");
    Object.assign(r, { verdict: good ? "bien" : "mal", fixed: good ? "" : fixed.trim() });
    if (good || fixed.trim()) this.teach(r, good ? r.answer : fixed.trim());
    return structuredClone(r);
  }
  private teach(r: AutoReply, answer: string): void { this.host.teach({ channel: r.channel, reference: `auto:${r.uid}`, contact: r.contact, subject: r.subject, question: r.question, answer, at: new Date().toISOString() }); }
  board(view: string, limit: number): AutoReplyBoard {
    const of: Record<string, (r: AutoReply) => boolean> = { espera: (r) => r.state === "espera" || r.state === "fallo", enviadas: (r) => r.state === "enviada", omitidas: (r) => r.state === "omitida" || r.state === "descartada" };
    const paused = this.paused();
    return structuredClone({
      settings: this.settings, problems: this.host.problems(this.settings), local_ready: this.host.local(), assistant_ready: this.host.assistant(),
      waiting: this.rows.filter(of.espera!).length, sent_today: this.rows.filter((r) => r.state === "enviada" && !r.decided_by).length,
      topics: AUTO_TOPICS.map(([id, label]) => { const l = this.rows.filter((r) => r.topic === id && r.state === "enviada" && !r.decided_by); return { id, label, enabled: this.settings.topics.includes(id), paused: paused.includes(id), sent: l.length, good: l.filter((r) => r.verdict === "bien").length, bad: l.filter((r) => r.verdict === "mal").length }; }),
      rows: this.rows.filter(of[view] ?? (() => true)).slice().reverse().slice(0, limit),
    });
  }
}
