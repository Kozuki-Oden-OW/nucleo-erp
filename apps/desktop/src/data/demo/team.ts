// El equipo de NÚCLEO en la demostración: respuestas de las que aprende, oportunidades, posibles
// clientes, recados y turnos. Refleja `style_ops.rs`, `growth_ops.rs`, `team_ops.rs` y `shift_ops.rs`.
import { AppError } from "../backend";
import type { GrowthSettings, InboxFetch, Opportunity, Prospect, ProspectBoard, ProspectSaved, ReplyExample, ShiftSettings, TeamBoard, TeamNote } from "../types";

export interface TeamHost {
  today(): string;
  me(): { username: string; name: string };
  people(): { username: string; name: string }[];
  customers(): { uid: string; name: string; email: string | null; phone: string | null; rut: string | null }[];
  /** Lo que cada cliente ha comprado: fecha, número, neto y qué. */
  sales(): { customer_uid: string; date: string; number: string; net: number; items: string[] }[];
  quotes(): { number: string; date: string; total: number; customer_uid: string | null; customer: string }[];
}

const bad = (m: string) => new AppError("validacion", m);
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9ñ ]/g, " ").replace(/\s+/g, " ").trim();
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const FREE = new Set(["gmail.com", "hotmail.com", "outlook.com", "live.com", "yahoo.com", "yahoo.es", "icloud.com"]);
const mailDomain = (m: string) => { const d = m.toLowerCase().split("@")[1] ?? ""; return d && !FREE.has(d) ? d : ""; };
const PUBLIC = /\b(municipalidad|hospital|servicio de salud|ministerio|subsecretaria|gobierno regional|servicio nacional)\b/;
const STATUSES = ["nuevo", "contactado", "respondio", "cotizado", "cliente", "descartado", "no_contactar"];
const CLOSED = new Set(["cliente", "descartado", "no_contactar"]);

export const parseHours = (s: string): string => {
  const out = new Set<string>();
  for (const h of s.split(/[,; ]+/).filter(Boolean)) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(h);
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw bad(`«${h}» no es una hora: escribe por ejemplo 08:45`);
    out.add(`${m[1]!.padStart(2, "0")}:${m[2]}`);
  }
  if (out.size > 6) throw bad("Hasta 6 turnos al día por especialista.");
  return [...out].sort().join(",");
};

export class DemoTeam {
  examples: ReplyExample[] = [];
  private growth: GrowthSettings = { target: "", daily_max: 10, repeat_days: 21, optout: "Si prefieres que no te escribamos, responde «no» y no te volveremos a contactar." };
  private list: Prospect[] = [];
  private notes: (TeamNote & { from_user: string; to_user: string; readers: string[] })[] = [];
  private shifts: ShiftSettings = { full_hours: "" };
  private seq = 1;
  constructor(private host: TeamHost) {}

  /* Respuestas */
  examplesAdd(list: ReplyExample[]): number {
    let n = 0;
    for (const e of list) {
      if (!e.reference || e.question.trim().length < 4 || e.answer.trim().length < 25 || this.examples.some((x) => x.reference === e.reference)) continue;
      this.examples.push({ ...e, contact: e.contact.toLowerCase() }); n += 1;
    }
    return n;
  }
  examplesFind(text: string, contact: string, channel: string, limit: number): ReplyExample[] {
    const words = [...new Set(fold(text).split(" ").filter((w) => w.length > 4))];
    const score = (e: ReplyExample) => words.filter((w) => fold(`${e.subject} ${e.question}`).includes(w)).length + (e.channel === channel ? 0.5 : 0);
    const out = this.examples.filter((e) => score(e) >= 1).sort((a, b) => score(b) - score(a)).slice(0, limit);
    const who = contact.trim().toLowerCase();
    const last = who && !out.some((e) => e.contact === who) ? this.examples.filter((e) => e.contact === who).at(-1) : undefined;
    return last ? [...out, last] : out;
  }
  examplesCount(): [number, number] { return [this.examples.filter((e) => e.channel === "correo").length, this.examples.filter((e) => e.channel === "whatsapp").length]; }
  examplesClear(): number { const n = this.examples.length; this.examples = []; return n; }

  /* Crecer */
  growthGet(): GrowthSettings { return { ...this.growth }; }
  growthSet(s: GrowthSettings): GrowthSettings {
    if (s.daily_max < 0 || s.daily_max > 50) throw bad("Los primeros contactos al día van de 0 a 50.");
    if (s.repeat_days < 7 || s.repeat_days > 365) throw bad("Los días antes de volver a escribir van de 7 a 365.");
    if (s.optout.trim().length < 15) throw bad("Un primer contacto tiene que decir cómo pedir que no le escriban más.");
    this.growth = { ...s, target: s.target.trim(), optout: s.optout.trim() };
    return this.growthGet();
  }
  opportunities(all: boolean): Opportunity[] {
    const today = this.host.today();
    const customers = new Map(this.host.customers().map((c) => [c.uid, c]));
    const out: Opportunity[] = [];
    const base = (uid: string | null, name: string) => { const c = uid ? customers.get(uid) : undefined; return { customer_uid: uid, customer: name, email: c?.email ?? null, phone: c?.phone ?? null, public_buying: PUBLIC.test(fold(name)), last_contact: null }; };
    for (const q of this.host.quotes()) {
      const d = days(q.date, today);
      if (d < 3 || d > 60) continue;
      out.push({ ...base(q.customer_uid, q.customer), kind: "cotizacion", reference: q.number, why: `se le cotizó hace ${d} días y no ha comprado`, amount_minor: q.total, days: d, products: [] });
    }
    for (const c of customers.values()) {
      if (out.some((o) => o.customer_uid === c.uid)) continue;
      const mine = this.host.sales().filter((s) => s.customer_uid === c.uid).sort((a, b) => a.date.localeCompare(b.date));
      const last = mine.at(-1);
      if (!last) continue;
      const since = days(last.date, today);
      const every = mine.length >= 2 ? Math.max(1, Math.floor(days(mine[0]!.date, last.date) / (mine.length - 1))) : 0;
      const row = { ...base(c.uid, c.name), reference: last.number, amount_minor: mine.reduce((n, s) => n + s.net, 0), days: since, products: last.items.slice(0, 3) };
      if (since >= 330 && since <= 400) out.push({ ...row, kind: "aniversario", why: `su última compra cumple un año (hace ${since} días): buen momento para renovar, calibrar o reponer` });
      else if (mine.length >= 2 && since > Math.max(2 * every, 45) && since < 540) out.push({ ...row, kind: "dejo_de_comprar", why: `compraba cada ${every} días en promedio (${mine.length} compras) y lleva ${since} sin comprar` });
    }
    const rank: Record<string, number> = { cotizacion: 0, dejo_de_comprar: 1 };
    return out.filter((o) => all || !o.public_buying).sort((a, b) => (rank[a.kind] ?? 2) - (rank[b.kind] ?? 2) || b.amount_minor - a.amount_minor);
  }
  private left(): number { return Math.max(0, this.growth.daily_max - this.list.filter((p) => p.contacts === 1 && (p.last_contact_at ?? "").slice(0, 10) === new Date().toISOString().slice(0, 10)).length); }
  prospects(status: string, query: string, limit: number): ProspectBoard {
    if (status && status !== "todos" && !STATUSES.includes(status)) throw bad(`«${status}» no es un estado de un posible cliente.`);
    const q = fold(query);
    const rows = this.list.filter((p) => (status === "todos" ? true : status ? p.status === status : !CLOSED.has(p.status)) && (!q || fold(`${p.name} ${p.activity} ${p.place} ${p.email} ${p.contact_name}`).includes(q))).slice(0, limit);
    const counts = STATUSES.map((s): [string, number] => [s, this.list.filter((p) => p.status === s).length]).filter(([, n]) => n > 0);
    return { settings: this.growthGet(), counts, rows: structuredClone(rows), left_today: this.left() };
  }
  prospectSave(input: Partial<Prospect> & { name: string }): ProspectSaved {
    const name = input.name.trim();
    const email = (input.email ?? "").trim().toLowerCase();
    if (name.length < 3) throw bad("Falta el nombre del posible cliente.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad(`La dirección «${email}» no es válida.`);
    if (!(input.source ?? "").trim()) throw bad("Di de dónde salió: la página donde aparece o quién lo recomendó.");
    if (!input.uid) {
      const d = mailDomain(email);
      const known = this.host.customers().find((c) => (email && c.email?.toLowerCase() === email) || (d && mailDomain(c.email ?? "") === d));
      if (known) return { prospect: null, existed: true, customer: known.name };
    }
    const old = this.list.find((p) => (input.uid ? p.uid === input.uid : (email && p.email === email) || fold(p.name) === fold(name)));
    if (old) {
      for (const k of ["activity", "place", "contact_name", "email", "phone", "website", "why", "notes"] as const) { const v = (input[k] ?? "").toString().trim(); if (v && (input.uid || !old[k])) old[k] = v; }
      return { prospect: { ...old }, existed: true, customer: null };
    }
    const p: Prospect = { uid: `prospecto-${this.seq++}`, name, rut: input.rut ?? null, activity: input.activity ?? "", place: input.place ?? "", contact_name: input.contact_name ?? "", email, phone: input.phone ?? "", website: input.website ?? "", source: (input.source ?? "").trim(), why: input.why ?? "", status: "nuevo", customer: null, contacts: 0, last_contact_at: null, next_on: null, notes: input.notes ?? "", created_by: this.host.me().username, created_at: new Date().toISOString() };
    this.list.unshift(p);
    return { prospect: { ...p }, existed: false, customer: null };
  }
  prospectMove(uid: string, status: string, note: string, next_on: string | null, agent: boolean): Prospect {
    const p = this.list.find((x) => x.uid === uid);
    if (!p) throw new AppError("no_encontrado", "No se encontró ese posible cliente.");
    if (!STATUSES.includes(status)) throw bad(`Estado desconocido: usa ${STATUSES.join(", ")}.`);
    if (p.status === "no_contactar" && agent) throw bad(`${p.name} pidió que no le escribieran: solo la persona puede cambiar eso.`);
    p.status = status as Prospect["status"]; p.next_on = next_on;
    if (note.trim()) p.notes = `${p.notes}\n${this.host.today()}: ${note.trim()}`.trim();
    return { ...p };
  }
  /** Lo que se revisa antes de que salga un correo (`outreach_check`). */
  outreachCheck(to: string, body: string, agent: boolean): void {
    for (const a of to.split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean)) {
      const p = this.list.find((x) => x.email === a);
      if (!p) continue;
      if (p.status === "no_contactar") throw bad(`${p.name} (${a}) pidió que no le escribieran: no se le envía.`);
      if (p.contacts > 0 || !agent || p.status === "respondio" || p.status === "cliente") continue;
      if (this.left() < 1) throw bad(`Hoy ya salieron los ${this.growth.daily_max} primeros contactos que permite el negocio: ${p.name} queda para mañana.`);
      if (!/no (te|le) (escriba|volver|contact)|no recibir|dejar de recibir/.test(fold(body))) throw bad(`Es el primer contacto con ${p.name}: el correo tiene que terminar diciendo cómo pedir que no le escriban más. El negocio usa: «${this.growth.optout}»`);
    }
  }
  outreachSent(to: string): void {
    for (const a of to.split(/[,;]/).map((x) => x.trim().toLowerCase())) { const p = this.list.find((x) => x.email === a && a); if (p) { p.contacts += 1; p.last_contact_at = new Date().toISOString(); if (p.status === "nuevo") p.status = "contactado"; } }
  }
  fromInbox(f: InboxFetch): void { for (const m of f.mails) { const p = this.list.find((x) => x.email && x.email === m.from_email.toLowerCase() && x.status === "contactado"); if (p && !m.auto) p.status = "respondio"; } }

  /* Recados */
  board(only_open: boolean, limit: number): TeamBoard {
    const me = this.host.me().username;
    const notes = this.notes.filter((n) => (n.to_user === me || !n.to_user || n.from_user === me) && (!only_open || !n.done_at)).slice(0, limit)
      .map(({ from_user, to_user: _t, readers, ...n }): TeamNote => ({ ...n, mine: from_user === me, read: from_user === me || readers.includes(me) }));
    return { people: this.host.people().map((p) => ({ ...p, me: p.username === me })), notes, unread: notes.filter((n) => !n.read && !n.done_at).length };
  }
  send(to: string, text: string, about: string): TeamNote {
    const t = text.trim();
    if (t.length < 3) throw bad("El recado va de 3 a 2.000 caracteres.");
    const people = this.host.people();
    const w = fold(to);
    const who = !w || w === "todos" ? null : people.filter((p) => p.username.toLowerCase() === to.trim().toLowerCase() || fold(p.name) === w || fold(p.name).split(" ")[0] === w);
    if (who && who.length !== 1) throw bad(`No sé a quién dejarle el recado: en este negocio están ${people.map((p) => p.name).join(", ")}.`);
    const n = { uid: `recado-${this.seq++}`, from: this.host.me().name, to: who?.[0]?.name ?? "", text: t, about: about.trim(), created_at: new Date().toISOString(), done_at: null, done_by: null, mine: true, read: true, from_user: this.host.me().username, to_user: who?.[0]?.username ?? "", readers: [] };
    this.notes.unshift(n);
    return this.board(true, 300).notes.find((x) => x.uid === n.uid)!;
  }
  read(uids: string[]): void { for (const n of this.notes) if (uids.includes(n.uid)) n.readers.push(this.host.me().username); }
  done(uid: string, done: boolean): void { const n = this.notes.find((x) => x.uid === uid); if (!n) throw new AppError("no_encontrado", "No se encontró ese recado."); n.done_at = done ? new Date().toISOString() : null; n.done_by = done ? this.host.me().name : null; }

  /* Turnos */
  shiftGet(): ShiftSettings { return { ...this.shifts }; }
  shiftSet(s: ShiftSettings): ShiftSettings { this.shifts = { full_hours: parseHours(s.full_hours) }; return this.shiftGet(); }
}
