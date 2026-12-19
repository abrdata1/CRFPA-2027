import type { BlockTemplate, Course, DateStatus, Exam, ExamKind, ISODate, State, Subject, TplId } from './types';
import { act, pushBackup } from './store';
import { DAYS, addDays, isValidISO, todayISO, uid } from './dates';
import { BUILTIN_TYPES } from './seed';
import { newCourse, newExam, newTheme } from './actions';

/* =================================================================== modèle */
export type ItemKind = 'theme' | 'course' | 'exam' | 'correction';
export interface ImportItem {
  id: string;
  kind: ItemKind;
  subjectId: string; // '' = à renseigner
  cycleLabel: string;
  title: string;
  date?: ISODate;
  dateRaw?: string; // date lue mais non exploitable (ex. année absente) : jamais devinée
  dateStatus: DateStatus;
  start?: string;
  examKind?: ExamKind;
  courseLink?: string; // pour un thème : id de l'élément « cours » auquel il se rattache
  examLink?: string; // pour une correction : id de l'élément « épreuve »
  selected: boolean;
  moveCycle?: boolean;
  source: string;
}
export interface RawDoc { name: string; rows: string[][]; weeks?: { tpl: TplId; rows: string[][] }[] }

/* =================================================================== utilitaires texte */
export const norm = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const themeKey = (s: string) => norm(s).replace(/^(theme|chapitre|section)\s*\d*\s*/, '').replace(/^(\d+\s+)+/, '').replace(/^[a-z]\s+/, '');
const tokens = (s: string) => new Set(themeKey(s).split(' ').filter((w) => w.length > 2));
const jaccard = (a: Set<string>, b: Set<string>) => {
  if (!a.size || !b.size) return 0;
  let i = 0;
  for (const x of a) if (b.has(x)) i++;
  return i / (a.size + b.size - i);
};
export const cycleNumber = (s: string) => { const m = /(\d+)/.exec(s); return m ? Number(m[1]) : undefined; };
const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };

/* =================================================================== dates / heures */
const MONTHS = ['janv', 'fevr', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
const p2 = (n: number) => String(n).padStart(2, '0');
interface DateHit { iso?: ISODate; raw: string; index: number; len: number }
const okYear = (y: number) => y >= 2025 && y <= 2030;

export function findDate(text: string): DateHit | null {
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text);
  const mk = (y: number, mo: number, d: number, hit: RegExpExecArray): DateHit => {
    const s = `${y}-${p2(mo)}-${p2(d)}`;
    return { iso: okYear(y) && isValidISO(s) ? s : undefined, raw: hit[0], index: hit.index, len: hit[0].length };
  };
  if (m) return mk(+m[1], +m[2], +m[3], m);
  m = /\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})\b/.exec(text);
  if (m) return mk(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1], m);
  m = /\b(\d{1,2})(?:er)?\s+(janv(?:ier)?|f[ée]vr(?:ier)?|mars|avr(?:il)?|mai|juin|juil(?:let)?|ao[uû]t|sept(?:embre)?|oct(?:obre)?|nov(?:embre)?|d[ée]c(?:embre)?)\.?(?:\s+(\d{4}))?/i.exec(text);
  if (m) {
    const mo = MONTHS.findIndex((p) => norm(m![2]).startsWith(p)) + 1;
    if (!m[3]) return { raw: m[0], index: m.index, len: m[0].length }; // année absente : on n'invente pas
    return mk(+m[3], mo, +m[1], m);
  }
  m = /\b(\d{1,2})\/(\d{1,2})\b(?![/\d])/.exec(text);
  if (m && +m[1] <= 31 && +m[2] <= 12) return { raw: m[0], index: m.index, len: m[0].length };
  return null;
}
const findTime = (text: string) => {
  const m = /\b([01]?\d|2[0-3])\s*[h:]\s*([0-5]\d)\b/.exec(text);
  return m ? { start: `${p2(+m[1])}:${m[2]}`, index: m.index, len: m[0].length } : null;
};
const DAYNAMES = /\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/gi;
function stripDateTime(text: string) {
  const d = findDate(text);
  let t = text;
  if (d) t = t.slice(0, d.index) + ' ' + t.slice(d.index + d.len);
  const tm = findTime(t);
  if (tm) t = t.slice(0, tm.index) + ' ' + t.slice(tm.index + tm.len);
  return cleanTitle(t.replace(DAYNAMES, ' '));
}
const frDate = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('/') : v);
const clean = (s: string) =>
  s.replace(/\s+/g, ' ').replace(/\s*[-–—]\s*:\s*/g, ' : ').replace(/^[\s\-–—:|,;.•*]+|[\s\-–—:|,;|]+$/g, '').trim();
/** Retire les liaisons résiduelles (« le », « du »…) laissées par l'extraction d'une date en début de titre. */
const cleanTitle = (s: string) => clean(s).replace(/^(?:le|du|au|à|a|de|d')\s+(?=\S)/, '');

/* =================================================================== lecture des fichiers */
export async function readFile(file: File): Promise<RawDoc> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'pdf') {
    const pdfjs: any = await import('pdfjs-dist');
    const worker: any = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const rows: string[][] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const content = await (await doc.getPage(p)).getTextContent();
      const items = (content.items as any[]).filter((i) => typeof i.str === 'string' && i.str.trim() !== '');
      const lines: { y: number; items: any[] }[] = [];
      for (const it of items) {
        const y = it.transform[5];
        const l = lines.find((x) => Math.abs(x.y - y) < 3);
        if (l) l.items.push(it); else lines.push({ y, items: [it] });
      }
      lines.sort((a, b) => b.y - a.y);
      for (const l of lines) {
        l.items.sort((a, b) => a.transform[4] - b.transform[4]);
        let txt = '';
        let prevEnd: number | null = null;
        for (const it of l.items) {
          const gap = prevEnd === null ? 0 : it.transform[4] - prevEnd;
          txt += (prevEnd === null ? '' : gap > 14 ? '\t' : gap > 1.5 ? ' ' : '') + it.str;
          prevEnd = it.transform[4] + (it.width ?? 0);
        }
        rows.push(txt.split('\t').map((c) => c.trim()).filter(Boolean));
      }
    }
    return { name: file.name, rows };
  }
  if (ext === 'xlsx' || ext === 'xls' || ext === 'xlsm' || ext === 'csv' || ext === 'ods') {
    const XLSX: any = await import('xlsx');
    const wb = ext === 'csv' ? XLSX.read(await file.text(), { type: 'string', cellDates: false }) : XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const rows: string[][] = [];
    const weeks: { tpl: TplId; rows: string[][] }[] = [];
    for (const name of wb.SheetNames) {
      const n = norm(name);
      if (/^(instructions?|listes?|legende|lisez)/.test(n)) continue;
      const data: any[][] = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, dateNF: 'dd/mm/yyyy', defval: '' });
      const cells = data.map((r) => r.map((c) => String(c ?? '').trim()));
      if (n.startsWith('semaine')) { weeks.push({ tpl: /constante/.test(n) ? 'C' : /\bb$/.test(n) ? 'B' : 'A', rows: cells }); continue; }
      if (wb.SheetNames.length > 1) rows.push([name]);
      rows.push(...cells);
    }
    return { name: file.name, rows, weeks };
  }
  return textToDoc(file.name, await file.text());
}
export function textToDoc(name: string, text: string): RawDoc {
  return { name, rows: text.split(/\r?\n/).map((l) => (l.includes('\t') ? l.split('\t') : l.includes(';') ? l.split(';') : [l]).map((c) => c.trim())) };
}
export const detectStatus = (doc: RawDoc): DateStatus => {
  const all = doc.rows.map((r) => r.join(' ')).join('\n');
  if (/(pr[ée]visionnel|indicatif|provisoire|sous r[ée]serve)/i.test(all)) return 'indicatif';
  return /(calendrier|dates?)\s+(confirm|d[ée]finitif)|confirm[ée]e?s?\b/i.test(all) ? 'confirme' : 'indicatif';
};

/* =================================================================== extraction */
const SUBJECT_RX: Record<string, RegExp> = {
  pac: /proc[ée]dure administrative contentieuse|\bPAC\b|contentieux administratif/i,
  adm: /droit administratif|^administratif\b/i,
  obl: /droit des obligations|\bobligations\b|droit des contrats/i,
  syn: /note de synth[èe]se/i,
};
function subjectMatch(line: string, subjects: Subject[]): { id: string; len: number } | null {
  for (const sub of subjects) {
    const rx = SUBJECT_RX[sub.id];
    const m = rx ? rx.exec(line) : norm(line).includes(norm(sub.name)) ? ([sub.name] as unknown as RegExpExecArray) : null;
    if (m) return { id: sub.id, len: m[0].length };
  }
  return null;
}
const CYCLE_RX = /^\s*(?:cycle|module|bloc|s[ée]quence)\s*(?:n[°ºo]\s*)?(\d{1,2}|[ivx]{1,4})\b\s*[:.\-–—)]*\s*(.*)$/i;
const EXAM_RX = /(?<![\p{L}])(?:[ée]preuve|devoir|examen|simulation|concours blanc|annale|blanch?e?s?)(?![\p{L}])/iu;
const COURSE_RX = /\b(cours|s[ée]ance|conf[ée]rence|amphi|td)\b/i;
const NOISE_RX = /^(sommaire|table des mati[èe]res|programme|calendrier|planning|ann[ée]e|page\b|www\.|http|tel\b|©|crfpa\b|pr[ée]pa\b|pour la|version|mise [àa] jour)/i;
const STATUS_IN_LINE = (l: string): DateStatus | undefined => (/(indicatif|pr[ée]visionnel|provisoire|sous r[ée]serve)/i.test(l) ? 'indicatif' : /(confirm[ée]|d[ée]finitif)/i.test(l) ? 'confirme' : undefined);

const HEADER_ROLE = (cell: string) => {
  const n = norm(cell);
  if (!n || n.length > 40 || /\d/.test(n)) return null; // un en-tête est court et ne contient pas de chiffre (≠ « Chapitre 3 : … »)
  if (n.includes('matiere')) return 'subject';
  if (/^(cycle|module|bloc)\b/.test(n) && !n.includes('date')) return 'cycle';
  if (n.includes('date') || n === 'jour') {
    if (/(epreuve|devoir|examen)/.test(n)) return 'dateExam';
    if (n.includes('correction')) return 'dateCorr';
    if (/(cours|seance)/.test(n)) return 'dateCourse';
    return 'date';
  }
  if (/(theme|intitule|libelle|sujet|titre|contenu|chapitre)/.test(n)) return 'theme';
  if (/(heure|horaire|debut)/.test(n)) return 'time';
  if (/^(type|nature|categorie)/.test(n)) return 'type';
  if (/(statut|etat|confirm)/.test(n)) return 'status';
  return null;
};

export function extract(doc: RawDoc, subjects: Subject[], defaultStatus: DateStatus): ImportItem[] {
  const items: ImportItem[] = [];
  let subject = '';
  let cycle = '';
  let course: ImportItem | undefined;
  let lastExam: ImportItem | undefined;
  const src = doc.name;
  const groups = new Map<string, ImportItem>();
  const mk = (p: Partial<ImportItem> & Pick<ImportItem, 'kind' | 'title'>): ImportItem => {
    const it: ImportItem = { id: uid(), subjectId: subject, cycleLabel: cycle, dateStatus: defaultStatus, selected: true, source: src, ...p };
    items.push(it);
    return it;
  };
  const setCycle = (num: string, label: string) => {
    const n = ROMAN[num.toLowerCase()] ?? Number(num);
    cycle = label ? `Cycle ${n} — ${label}` : `Cycle ${n}`;
    course = undefined;
  };
  const dateFields = (text: string) => {
    const d = findDate(text);
    const t = findTime(text);
    return { date: d?.iso, dateRaw: d && !d.iso ? d.raw : undefined, start: t?.start, hasDate: !!d, status: STATUS_IN_LINE(text) };
  };

  /** Traitement d'une ligne de texte libre (PDF, liste, etc.). */
  const textLine = (raw: string) => {
    const line = raw.replace(/\s+/g, ' ').replace(/\.{3,}\s*\d*$/, '').trim();
    if (line.length < 3 || /^\d+$/.test(line) || NOISE_RX.test(line)) return;
    const df = dateFields(line);
    // en-têtes : matière / cycle
    if (!df.hasDate) {
      const cm = CYCLE_RX.exec(line);
      if (cm) { setCycle(cm[1], clean(cm[2])); return; }
      const sm = line.length <= 90 ? subjectMatch(line, subjects) : null;
      if (sm && !EXAM_RX.test(line) && sm.len / line.replace(/[^\p{L}\d]/gu, '').length >= 0.5 && !/^[-•*▪·●○\d]/.test(line)) { subject = sm.id; cycle = ''; course = undefined; return; }
    }
    const sm2 = subjectMatch(line, subjects);
    if (/correction/i.test(line)) {
      const it = mk({ kind: 'correction', title: stripDateTime(line) || 'Correction', date: df.date, dateRaw: df.dateRaw, dateStatus: df.status ?? defaultStatus, subjectId: subject || (sm2?.id ?? ''), examLink: lastExam?.id });
      if (lastExam && lastExam.cycleLabel !== it.cycleLabel) it.examLink = undefined;
      return;
    }
    if (EXAM_RX.test(line)) {
      const synth = /synth[èe]se/i.test(line);
      const kind: ExamKind = synth ? 'synthese' : /suppl[ée]mentaire/i.test(line) ? 'supp' : 'juridique';
      lastExam = mk({ kind: 'exam', examKind: kind, title: stripDateTime(line) || 'Épreuve', date: df.date, dateRaw: df.dateRaw, start: df.start, dateStatus: df.status ?? defaultStatus, subjectId: synth ? subjects.find((s) => s.kind === 'synthese')?.id ?? subject : subject || (sm2?.id ?? '') });
      return;
    }
    if (COURSE_RX.test(line) || df.hasDate) {
      course = mk({ kind: 'course', title: stripDateTime(line) || 'Cours', date: df.date, dateRaw: df.dateRaw, start: df.start, dateStatus: df.status ?? defaultStatus });
      return;
    }
    // thème
    const title = clean(line.replace(/^\s*(?:[-•*▪·–—●○]|\d+(?:\.\d+)*[.)]?|[a-z][.)])\s+/i, '').replace(/^th[èe]me\s*\d*\s*[:.\-–—]?\s*/i, ''));
    if (title.length < 4 || title.length > 200) return;
    mk({ kind: 'theme', title, courseLink: course?.id });
  };

  /** Traitement d'une ligne de tableau (colonnes identifiées par l'en-tête). */
  const tableRow = (cells: string[], roles: (string | null)[]) => {
    const get = (role: string) => { const i = roles.indexOf(role); return i >= 0 ? (cells[i] ?? '').trim() : ''; };
    const sTxt = get('subject');
    if (sTxt) { const sm = subjectMatch(sTxt, subjects); if (sm) { subject = sm.id; } }
    const cTxt = get('cycle');
    if (cTxt) { const cm = CYCLE_RX.exec(cTxt) ?? /^(\d{1,2})$/.exec(cTxt); cycle = cm ? (cm[2] ? `Cycle ${ROMAN[cm[1].toLowerCase()] ?? Number(cm[1])} — ${clean(cm[2])}` : `Cycle ${ROMAN[cm[1].toLowerCase()] ?? Number(cm[1])}`) : cTxt; }
    const st = get('status');
    const status: DateStatus = /confirm|d[ée]finitif/i.test(st) ? 'confirme' : /indicatif|pr[ée]vision|provisoire/i.test(st) ? 'indicatif' : defaultStatus;
    const time = findTime(get('time'))?.start ?? (get('time') && /^\d{1,2}[h:]\d{2}$/.test(get('time')) ? get('time').replace('h', ':').padStart(5, '0') : undefined);
    const dv = (role: string) => { const t = get(role); if (!t) return null; const f = findDate(t); return f ? { date: f.iso, raw: f.iso ? undefined : f.raw } : { date: undefined, raw: t }; };
    const theme = clean(get('theme'));
    const type = norm(get('type'));
    const mkDated = (kind: ItemKind, key: string, title: string, dt: { date?: ISODate; raw?: string }, extra: Partial<ImportItem> = {}) => {
      const gk = `${kind}|${subject}|${cycle}|${dt.date ?? dt.raw}`;
      const ex = groups.get(gk);
      if (ex) return ex;
      const it = mk({ kind, title, date: dt.date, dateRaw: dt.raw, dateStatus: status, start: time, ...extra });
      groups.set(gk, it);
      return it;
    };
    const cyc = cycle || 'cycle';
    let courseItem: ImportItem | undefined;
    const dc = dv('dateCourse');
    const dg = dv('date');
    const synthKind = subjects.find((x) => x.id === subject)?.kind === 'synthese' || /synth/.test(norm(theme));
    if (/epreuve|devoir|examen|simulation|blanc/.test(type) && dg) { lastExam = mkDated('exam', 'e', theme || `Épreuve — ${cyc}`, dg, { examKind: synthKind ? 'synthese' : 'juridique' }); }
    else if (/correction/.test(type) && dg) { mkDated('correction', 'c', theme || `Correction — ${cyc}`, dg, { examLink: lastExam?.id }); }
    else if (/cours|seance|conf/.test(type) && dg) courseItem = mkDated('course', 'k', `Cours du ${frDate(dg.date ?? dg.raw)} — ${cyc}`, dg);
    else if (dc) courseItem = mkDated('course', 'k', `Cours du ${frDate(dc.date ?? dc.raw)} — ${cyc}`, dc);
    else if (dg && !/epreuve|correction/.test(type) && theme) courseItem = mkDated('course', 'k', `Cours du ${frDate(dg.date ?? dg.raw)} — ${cyc}`, dg);
    const de = dv('dateExam');
    if (de) lastExam = mkDated('exam', 'e', synthKind ? theme || 'Note de synthèse' : `Épreuve — ${cyc}`, de, { examKind: synthKind ? 'synthese' : 'juridique' });
    const dr = dv('dateCorr');
    if (dr) mkDated('correction', 'c', `Correction — ${cyc}`, dr, { examLink: lastExam?.id });
    const isThemeRow = theme && !/epreuve|devoir|examen|simulation|blanc|correction/.test(type) && !de && !dr;
    if (isThemeRow) mk({ kind: 'theme', title: theme, courseLink: courseItem?.id });
  };

  // détection d'un tableau
  const rolesOf = (row: string[]) => row.map(HEADER_ROLE);
  let roles: (string | null)[] | null = null;
  for (const row of doc.rows) {
    const cells = row.map((c) => c.trim());
    const filled = cells.filter(Boolean);
    if (!filled.length) continue;
    const r = rolesOf(cells);
    if (r.includes('theme') && r.filter(Boolean).length >= 2 && filled.length >= 2) { roles = r; continue; }
    if (roles && filled.length >= 2) { tableRow(cells, roles); continue; }
    textLine(filled.join(' '));
  }
  return items;
}

/* =================================================================== analyse / rapprochement */
export interface Analysis {
  flags: Map<string, string[]>;
  existing: Map<string, string>; // item id -> id existant
  absent: { id: string; title: string; subjectId: string }[];
  blocking: Set<string>;
}
/** Cycle cible (id) qui serait utilisé pour cet élément, ou undefined s'il serait créé. */
export function findCycle(s: Pick<State, 'cycles' | 'subjects'>, subjectId: string, label: string): string | undefined {
  const cs = s.cycles.filter((c) => c.subjectId === subjectId);
  const n = cycleNumber(label);
  if (n !== undefined) return cs.find((c) => cycleNumber(c.name) === n)?.id;
  return cs.find((c) => norm(c.name) === norm(label))?.id;
}
const isSynth = (s: State, subjectId: string) => s.subjects.find((x) => x.id === subjectId)?.kind === 'synthese';

export function analyze(items: ImportItem[], s: State): Analysis {
  const flags = new Map<string, string[]>();
  const existing = new Map<string, string>();
  const blocking = new Set<string>();
  const add = (id: string, f: string, block = false) => { flags.set(id, [...(flags.get(id) ?? []), f]); if (block) blocking.add(id); };
  const seenT = new Map<string, ImportItem>();
  const seenOther = new Set<string>();
  const subjTouched = new Set<string>();
  const foundExisting = new Set<string>();
  for (const it of items) {
    if (!it.subjectId) add(it.id, 'matière manquante', true); else subjTouched.add(it.subjectId);
    if (it.dateRaw && !it.date) add(it.id, `date non exploitable (« ${it.dateRaw} ») : à compléter`);
    if (it.kind === 'theme') {
      if (!it.cycleLabel && !isSynth(s, it.subjectId)) add(it.id, 'cycle manquant');
      if (it.title.length < 4) add(it.id, 'intitulé trop court', true);
      const key = `${it.subjectId}|${themeKey(it.title)}`;
      const ex = s.themes.find((t) => t.subjectId === it.subjectId && themeKey(t.title) === themeKey(it.title));
      if (seenT.has(key)) { add(it.id, 'doublon dans le fichier', true); continue; }
      seenT.set(key, it);
      if (ex) {
        existing.set(it.id, ex.id); foundExisting.add(ex.id);
        add(it.id, ex.archived ? 'existant (supprimé : sera restauré)' : 'existant (progression conservée)');
        const target = findCycle(s, it.subjectId, it.cycleLabel);
        if (it.cycleLabel && target && target !== ex.cycleId) add(it.id, 'cycle différent de l’existant');
        continue;
      }
      const tk = tokens(it.title);
      const nums = (x: string) => (themeKey(x).match(/\b\d+\b/g) ?? []).join(',');
      const near = [...s.themes.filter((t) => t.subjectId === it.subjectId && !t.archived).map((t) => t.title), ...[...seenT.values()].filter((o) => o !== it && o.subjectId === it.subjectId).map((o) => o.title)]
        .find((t) => jaccard(tk, tokens(t)) >= 0.8 && nums(t) === nums(it.title));
      if (near) add(it.id, `très proche de « ${near} »`, true);
    } else {
      const key = `${it.kind}|${it.subjectId}|${norm(it.title)}|${it.date ?? ''}`;
      if (seenOther.has(key)) { add(it.id, 'doublon dans le fichier', true); continue; }
      seenOther.add(key);
      if (it.kind === 'course') {
        const ex = s.courses.find((c) => c.subjectId === it.subjectId && norm(c.title) === norm(it.title));
        if (ex) { existing.set(it.id, ex.id); add(it.id, ex.date !== it.date ? 'existant : date mise à jour' : 'existant'); }
      } else if (it.kind === 'exam') {
        const ex = s.exams.find((c) => c.subjectId === it.subjectId && norm(c.title) === norm(it.title));
        if (ex) { existing.set(it.id, ex.id); add(it.id, ex.date !== it.date ? 'existant : date mise à jour' : 'existant'); }
      }
      if (!it.date && !it.dateRaw && it.kind !== 'correction') add(it.id, 'date absente (non inventée)');
      if (it.kind === 'correction' && !it.examLink && !it.date) add(it.id, 'correction sans épreuve ni date');
    }
  }
  const absent = s.themes.filter((t) => !t.archived && subjTouched.has(t.subjectId) && !foundExisting.has(t.id)).map((t) => ({ id: t.id, title: t.title, subjectId: t.subjectId }));
  return { flags, existing, absent, blocking };
}
/** Sélection par défaut : tout ce qui est propre et nouveau/mis à jour. */
export function defaultSelection(items: ImportItem[], s: State): ImportItem[] {
  const a = analyze(items, s);
  return items.map((it) => ({ ...it, selected: !a.blocking.has(it.id) }));
}

/* =================================================================== application (après validation) */
export interface ApplyResult { themesAdded: number; themesKept: number; courses: number; exams: number }
export function applyImport(items: ImportItem[], fileNames: string): ApplyResult {
  pushBackup('Avant import : ' + fileNames);
  const res: ApplyResult = { themesAdded: 0, themesKept: 0, courses: 0, exams: 0 };
  act('Import validé : ' + fileNames, (d) => {
    const resolveCycle = (subjectId: string, label: string): string => {
      if (isSynth(d, subjectId)) return '';
      const label2 = label || 'À classer';
      const found = findCycle(d, subjectId, label2);
      if (found) return found;
      const order = Math.max(0, ...d.cycles.filter((c) => c.subjectId === subjectId).map((c) => c.order)) + 1;
      const c = { id: uid(), subjectId, name: label2, order: cycleNumber(label2) ?? order };
      d.cycles.push(c);
      return c.id;
    };
    const sel = items.filter((i) => i.selected && i.subjectId);
    const themeMap = new Map<string, string>();
    for (const it of sel.filter((i) => i.kind === 'theme')) {
      const cycleId = resolveCycle(it.subjectId, it.cycleLabel);
      const ex = d.themes.find((t) => t.subjectId === it.subjectId && themeKey(t.title) === themeKey(it.title));
      if (ex) {
        // l'identifiant, l'historique et la progression ne sont jamais touchés
        if (ex.archived) ex.archived = undefined;
        if (it.moveCycle && cycleId) { ex.cycleId = cycleId; }
        themeMap.set(it.id, ex.id); res.themesKept++;
      } else {
        const order = Math.max(0, ...d.themes.filter((t) => t.cycleId === cycleId).map((t) => t.order)) + 1;
        const t = newTheme(it.subjectId, cycleId, it.title, order, it.source);
        d.themes.push(t); themeMap.set(it.id, t.id); res.themesAdded++;
      }
    }
    const courseMap = new Map<string, string>();
    for (const it of sel.filter((i) => i.kind === 'course')) {
      const cycleId = resolveCycle(it.subjectId, it.cycleLabel);
      const linked = sel.filter((t) => t.kind === 'theme' && t.courseLink === it.id).map((t) => themeMap.get(t.id)!).filter(Boolean);
      const ex = d.courses.find((c) => c.subjectId === it.subjectId && norm(c.title) === norm(it.title));
      if (ex) {
        if (it.date) ex.date = it.date;
        if (it.start) ex.start = it.start;
        if (it.date || it.dateStatus === 'confirme') ex.dateStatus = it.dateStatus;
        ex.themeIds = [...new Set([...ex.themeIds, ...linked])];
        courseMap.set(it.id, ex.id);
      } else {
        const c: Course = newCourse({ subjectId: it.subjectId, cycleId, title: it.title, date: it.date, start: it.start, dateStatus: it.dateStatus, themeIds: linked });
        d.courses.push(c); courseMap.set(it.id, c.id);
      }
      res.courses++;
    }
    const examMap = new Map<string, string>();
    for (const it of sel.filter((i) => i.kind === 'exam')) {
      const cycleId = resolveCycle(it.subjectId, it.cycleLabel);
      const ex = d.exams.find((e) => e.subjectId === it.subjectId && norm(e.title) === norm(it.title));
      if (ex) { if (it.date) ex.date = it.date; if (it.start) ex.start = it.start; ex.dateStatus = it.dateStatus; examMap.set(it.id, ex.id); }
      else {
        const e: Exam = newExam({ kind: it.examKind ?? 'juridique', subjectId: it.subjectId, cycleId, title: it.title, date: it.date, start: it.start, dateStatus: it.dateStatus, main: it.examKind === 'juridique' && !!cycleId });
        // une épreuve principale porte sur l'ensemble des thèmes du cycle (pas une épreuve par thème)
        if (cycleId) e.themeIds = d.themes.filter((t) => t.cycleId === cycleId && !t.archived).map((t) => t.id);
        d.exams.push(e); examMap.set(it.id, e.id);
      }
      res.exams++;
    }
    for (const it of sel.filter((i) => i.kind === 'correction')) {
      const e = d.exams.find((x) => x.id === (it.examLink ? examMap.get(it.examLink) : undefined))
        ?? d.exams.find((x) => x.subjectId === it.subjectId && x.cycleId === resolveCycle(it.subjectId, it.cycleLabel) && !x.correctionDate && x.cycleId);
      if (e) { if (it.date) e.correctionDate = it.date; e.correctionStatus = it.dateStatus; }
    }
    d.importLog.push({ ts: Date.now(), name: fileNames, added: res.themesAdded, existing: res.themesKept });
  });
  return res;
}

export const CSV_TEMPLATE =
  'Matière;Cycle;Thème;Date cours;Heure;Date épreuve;Date correction;Statut\n' +
  'Droit administratif;Cycle 1;Les sources du droit administratif;28/01/2027;18:00;;;indicatif\n' +
  'Droit administratif;Cycle 1;Le principe de légalité;28/01/2027;18:00;;;indicatif\n' +
  'Droit administratif;Cycle 1;;;;12/02/2027;19/02/2027;confirmé\n' +
  'Droit des obligations;Cycle 1;La formation du contrat;;;;;\n';

/* =================================================================== semaines types (onglets « Semaine A/B/constante ») */
export interface WeekBlock { tpl: TplId; day: number; start: string; duration: number; type: string; subjectId?: string; fixed: boolean; label?: string; error?: string; line: string }
export function parseWeeks(doc: RawDoc, s: State): WeekBlock[] {
  const types = [...BUILTIN_TYPES, ...s.settings.customTypes];
  const out: WeekBlock[] = [];
  for (const w of doc.weeks ?? []) {
    let col: Record<string, number> | null = null;
    for (const row of w.rows) {
      const n = row.map(norm);
      if (n.includes('jour') && n.some((c) => c.startsWith('debut'))) {
        col = { day: n.indexOf('jour'), start: n.findIndex((c) => c.startsWith('debut')), dur: n.findIndex((c) => c.startsWith('duree')), type: n.findIndex((c) => c.startsWith('type')), subj: n.findIndex((c) => c.startsWith('matiere')), fixed: n.findIndex((c) => c.startsWith('fixe')), label: n.findIndex((c) => c.startsWith('libelle')) };
        continue;
      }
      if (!col || !row.some(Boolean)) continue;
      const g = (i: number) => (i >= 0 ? (row[i] ?? '').trim() : '');
      const line = `${w.tpl}: ${row.filter(Boolean).join(' · ')}`;
      const day = DAYS.findIndex((d) => norm(d) === norm(g(col!.day)));
      const tm = /(\d{1,2})\s*[h:]\s*(\d{2})?/.exec(g(col.start));
      const dur = parseInt(g(col.dur), 10);
      const ty = types.find((t) => norm(t.label) === norm(g(col!.type)));
      const sub = g(col.subj) ? s.subjects.find((x) => norm(x.short) === norm(g(col!.subj)) || norm(x.name) === norm(g(col!.subj))) ?? s.subjects.find((x) => x.id === subjectMatch(g(col!.subj), s.subjects)?.id) : undefined;
      const fx = norm(g(col.fixed));
      const errs = [day < 0 && 'jour inconnu', !tm && 'heure de début illisible', !(dur >= 15) && 'durée invalide', !ty && `type inconnu « ${g(col.type)} »`, g(col.subj) && !sub && `matière inconnue « ${g(col.subj)} »`].filter(Boolean) as string[];
      out.push({ tpl: w.tpl, day, start: tm ? `${tm[1].padStart(2, '0')}:${tm[2] ?? '00'}` : '', duration: dur, type: ty?.id ?? '', subjectId: sub?.id, fixed: fx ? /^(oui|o|x|1|vrai|yes)$/.test(fx) : !!ty?.fixed, label: g(col.label) || undefined, error: errs.length ? errs.join(', ') : undefined, line });
    }
  }
  return out;
}
/** Remplace les semaines types fournies à partir d'aujourd'hui : le passé (blocs déjà écoulés) est conservé. */
export function applyWeeks(blocks: WeekBlock[]) {
  pushBackup('Avant import des semaines types');
  act('Semaines types importées', (d) => {
    const today = todayISO();
    const from = d.settings.startDate > today ? d.settings.startDate : today; // rien avant le début des révisions
    for (const tpl of [...new Set(blocks.map((b) => b.tpl))]) {
      d.templates[tpl] = d.templates[tpl].filter((b) => !(b.from && b.from >= today)).map((b) => (b.to && b.to < today ? b : { ...b, to: addDays(today, -1) }));
      for (const b of blocks.filter((x) => x.tpl === tpl && !x.error)) {
        const id = uid();
        const t: BlockTemplate = { id, baseId: id, day: b.day, start: b.start, duration: b.duration, type: b.type, subjectId: b.subjectId, fixed: b.fixed, label: b.label, from };
        d.templates[tpl].push(t);
      }
    }
  });
}
