import type {
  BlockInstance, BlockTemplate, Course, Exam, ISODate, Mastery, Proposal, Settings, State, Subject, Target, Task, TaskSnap, Theme, TplId,
} from './types';
import { act } from './store';
import { addDays, dow, todayISO, uid } from './dates';
import { makeReminders, templateFor } from './engine';

/* ---------------------------------------------------------------- réglages / matières */
export const setSettings = (patch: Partial<Settings>) => act('Réglages modifiés', (d) => { Object.assign(d.settings, patch); });
export const setSubject = (id: string, patch: Partial<Subject>) => act('Matière modifiée', (d) => { Object.assign(d.subjects.find((s) => s.id === id)!, patch); });

/* ---------------------------------------------------------------- programme */
export const addCycle = (subjectId: string, name: string) => act('Cycle ajouté', (d) => {
  const order = Math.max(0, ...d.cycles.filter((c) => c.subjectId === subjectId).map((c) => c.order)) + 1;
  d.cycles.push({ id: uid(), subjectId, name: name || `Cycle ${order}`, order });
});
export const renameCycle = (id: string, name: string) => act('Cycle renommé', (d) => { d.cycles.find((c) => c.id === id)!.name = name; });
export const deleteCycle = (id: string) => act('Cycle supprimé', (d) => {
  const target = d.cycles.find((c) => c.id === id);
  if (!target || d.themes.some((t) => t.cycleId === id && !t.archived)) return;
  d.cycles = d.cycles.filter((c) => c.id !== id);
});
export const addTheme = (subjectId: string, cycleId: string, title: string) => act('Thème ajouté', (d) => {
  const order = Math.max(0, ...d.themes.filter((t) => t.cycleId === cycleId).map((t) => t.order)) + 1;
  d.themes.push(newTheme(subjectId, cycleId, title, order));
});
export const newTheme = (subjectId: string, cycleId: string, title: string, order: number, source?: string): Theme => ({
  id: uid(), subjectId, cycleId, title, order, lecture: false, cours: false, fiche: false, mastery: 'none', reminders: [], errors: [], source,
});
export const updateTheme = (id: string, patch: Partial<Theme>, label = 'Thème modifié') => act(label, (d) => {
  const t = d.themes.find((x) => x.id === id);
  if (!t) return;
  if (patch.cycleId && patch.cycleId !== t.cycleId) t.subjectId = d.cycles.find((c) => c.id === patch.cycleId)?.subjectId ?? t.subjectId;
  Object.assign(t, patch);
});
export const archiveTheme = (id: string, archived = true) => act(archived ? 'Thème supprimé (historique conservé)' : 'Thème restauré', (d) => { d.themes.find((t) => t.id === id)!.archived = archived || undefined; });
export const moveThemeOrder = (id: string, dir: -1 | 1) => act('Thème déplacé', (d) => {
  const t = d.themes.find((x) => x.id === id)!;
  const sibs = d.themes.filter((x) => x.cycleId === t.cycleId && !x.archived).sort((a, b) => a.order - b.order);
  const i = sibs.findIndex((x) => x.id === id);
  const o = sibs[i + dir];
  if (!o) return;
  [t.order, o.order] = [o.order, t.order];
  if (t.order === o.order) t.order += dir;
});
export const setMastery = (id: string, m: Mastery) => updateTheme(id, { mastery: m }, 'Maîtrise modifiée');

function applyFiche(t: Theme, done: boolean, date: ISODate) {
  if (done && !t.fiche) { t.fiche = true; t.ficheDate = date; t.reminders = makeReminders(date); }
  else if (!done && t.fiche) { t.fiche = false; t.ficheDate = undefined; t.reminders = []; }
}
export const setFiche = (id: string, done: boolean, date = todayISO()) => act(done ? 'Fiche terminée' : 'Fiche annulée', (d) => applyFiche(d.themes.find((t) => t.id === id)!, done, date));
/** Corrige la date réelle du fichage : les rappels non réalisés sont recalculés, les réalisés restent. */
export const setFicheDate = (id: string, date: ISODate) => act('Date de fichage corrigée', (d) => {
  const t = d.themes.find((x) => x.id === id)!;
  t.ficheDate = date;
  const done = new Map(t.reminders.filter((r) => r.done).map((r) => [r.offset, r]));
  t.reminders = makeReminders(date).map((r) => done.get(r.offset) ?? r);
});

/* ---------------------------------------------------------------- cours / épreuves */
export const newCourse = (p: Partial<Course> & Pick<Course, 'subjectId' | 'title'>): Course => ({
  id: uid(), cycleId: '', dateStatus: 'indicatif', themeIds: [], done: false, lectureDone: false, ...p,
});
export const upsertCourse = (c: Course) => act('Cours enregistré', (d) => {
  const i = d.courses.findIndex((x) => x.id === c.id);
  if (i >= 0) d.courses[i] = c; else d.courses.push(c);
});
export const deleteCourse = (id: string) => act('Cours supprimé', (d) => { d.courses = d.courses.filter((c) => c.id !== id); });
export const newExam = (p: Partial<Exam> & Pick<Exam, 'subjectId' | 'title' | 'kind'>): Exam => ({
  id: uid(), cycleId: '', main: false, dateStatus: 'indicatif', themeIds: [], done: false, correctionStatus: 'indicatif', correctionDone: false,
  errors: [], reworkThemeIds: [], errorsReworked: false, annotationsDone: false, grade: null, ...p,
});
export const upsertExam = (e: Exam) => act('Épreuve enregistrée', (d) => {
  const i = d.exams.findIndex((x) => x.id === e.id);
  if (i >= 0) d.exams[i] = e; else d.exams.push(e);
});
export const deleteExam = (id: string) => act('Épreuve supprimée', (d) => { d.exams = d.exams.filter((e) => e.id !== id); });

/* ---------------------------------------------------------------- tâches */
const snapOf = (t: Task): TaskSnap => ({ key: t.key, kind: t.kind, label: t.label, detail: t.detail, minutes: t.minutes, themeId: t.themeId, courseId: t.courseId, examId: t.examId, offset: t.offset, subjectId: t.subjectId });

export interface TaskExtra { rating?: Exclude<Mastery, 'none'>; themeIds?: string[] }
/** Marque une tâche réalisée / non réalisée et fige dans le bloc ce qui a été fait (historique). */
export function setTaskDone(task: Task, done: boolean, date: ISODate, instKey: string, extra: TaskExtra = {}) {
  act(done ? 'Tâche réalisée' : 'Tâche rouverte', (d) => {
    const today = todayISO();
    const occ = (d.occ[instKey] ??= {});
    const theme = task.themeId ? d.themes.find((t) => t.id === task.themeId) : undefined;
    const course = task.courseId ? d.courses.find((c) => c.id === task.courseId) : undefined;
    const exam = task.examId ? d.exams.find((e) => e.id === task.examId) : undefined;
    switch (task.kind) {
      case 'lecture':
        if (course) { course.lectureDone = done; for (const id of course.themeIds) { const t = d.themes.find((x) => x.id === id); if (t) t.lecture = done; } }
        else { occ.taskDone ??= {}; if (done) occ.taskDone[task.key] = today; else delete occ.taskDone[task.key]; }
        break;
      case 'fiche': if (theme) applyFiche(theme, done, date < today ? date : today); break;
      case 'rappel': {
        const r = theme?.reminders.find((x) => x.offset === task.offset);
        if (!theme || !r) break;
        r.done = done;
        if (done) { r.doneDate = today; r.rating = extra.rating ?? 'partiel'; theme.mastery = r.rating; }
        else { r.doneDate = undefined; r.rating = undefined; }
        break;
      }
      case 'cours':
        if (course) {
          course.done = done;
          if (done) {
            if (extra.themeIds) course.themeIds = extra.themeIds;
            for (const id of course.themeIds) { const t = d.themes.find((x) => x.id === id); if (t) t.cours = true; }
          }
        }
        break;
      case 'epreuve': if (exam) exam.done = done; break;
      case 'correction': if (exam) exam.correctionDone = done; break;
      case 'reprise': if (exam) exam.errorsReworked = done; break;
      case 'annot': if (exam) exam.annotationsDone = done; break;
      default:
        occ.taskDone ??= {};
        if (done) occ.taskDone[task.key] = today; else delete occ.taskDone[task.key];
    }
    // on ne fige dans le bloc que ce qui est réalisé ; le reste reste dynamique
    occ.snap = (occ.snap ?? []).filter((t) => t.key !== task.key);
    if (done) occ.snap.push(snapOf(task));
  });
}

/* ---------------------------------------------------------------- propositions */
function applyProposal(d: State, p: Proposal, target: Target) {
  const occ = (d.occ[target.key] ??= {});
  switch (p.kind) {
    case 'fiche': (occ.assigned ??= []).push({ id: uid(), kind: 'fiche', themeId: p.themeId }); break;
    case 'lecture': (occ.assigned ??= []).push({ id: uid(), kind: 'lecture', courseId: p.courseId }); break;
    case 'move': {
      const from = d.occ[p.fromKey!];
      const a = from?.assigned?.find((x) => x.id === p.assignedId);
      if (!from || !a) break;
      from.assigned = from.assigned!.filter((x) => x.id !== a.id);
      (occ.assigned ??= []).push({ ...a, id: uid() });
      break;
    }
    case 'rappel': {
      const r = d.themes.find((t) => t.id === p.themeId)?.reminders.find((x) => x.offset === p.offset);
      if (r) r.planned = target.date; // la date initiale (due) n'est jamais modifiée
      break;
    }
  }
}
export const acceptProposal = (p: Proposal, target: Target) => act('Proposition acceptée : ' + p.title, (d) => applyProposal(d, p, target));
export const acceptProposals = (list: Proposal[]) => act(`${list.length} proposition(s) acceptée(s)`, (d) => {
  for (const p of list) if (p.options[0] && !p.conflict) applyProposal(d, p, p.options[0]);
});
export const dismissProposal = (id: string) => act('Proposition refusée', (d) => { d.dismissed.push(id); });
export const markPastCoursesDone = () => act('Cours passés marqués comme suivis', (d) => {
  const today = todayISO();
  for (const c of d.courses) if (c.date && c.date < today && !c.done) {
    c.done = true;
    for (const id of c.themeIds) { const t = d.themes.find((x) => x.id === id); if (t) t.cours = true; }
  }
});
export const resetDismissed = () => act('Propositions refusées réinitialisées', (d) => { d.dismissed = []; });

/* ---------------------------------------------------------------- semaines types et occurrences */
export type Scope = 'occ' | 'future' | 'period';
const covers = (b: BlockTemplate, date: ISODate) => (!b.from || b.from <= date) && (!b.to || b.to >= date);

/** Ferme la version courante d'un bloc au jour `from` et insère éventuellement la nouvelle version (et le reliquat après `to`). */
function splitBlock(d: State, tpl: TplId, baseId: string, originDate: ISODate, from: ISODate, to: ISODate | undefined, changes: Partial<BlockTemplate> | null) {
  const list = d.templates[tpl];
  const cur = list.find((b) => b.baseId === baseId && covers(b, originDate));
  if (!cur) return;
  const orig = { ...cur };
  cur.to = addDays(from, -1);
  if (cur.from && cur.from > cur.to) list.splice(list.indexOf(cur), 1);
  if (changes) list.push({ ...orig, ...changes, id: uid(), baseId, from, to: to ?? orig.to });
  if (to && (!orig.to || to < orig.to)) list.push({ ...orig, id: uid(), baseId, from: addDays(to, 1), to: orig.to });
}
const clampFrom = (scope: Scope, date: ISODate) => (date < todayISO() ? todayISO() : date);

export function saveBlock(inst: Pick<BlockInstance, 'key' | 'baseId'>, changes: Partial<BlockTemplate>, scope: Scope, date: ISODate, periodEnd?: ISODate, tpl?: TplId) {
  act('Bloc modifié (' + (scope === 'occ' ? 'occurrence' : scope === 'future' ? 'occurrences futures' : 'période') + ')', (d) => {
    const origin = inst.key.split('@')[1];
    if (scope === 'occ') {
      const o = (d.occ[inst.key] ??= {});
      const { start, duration, type, subjectId, fixed, label } = changes;
      o.patch = { ...o.patch, ...Object.fromEntries(Object.entries({ start, duration, type, subjectId, fixed, label }).filter(([k, v]) => v !== undefined || k === 'subjectId' || k === 'label')) } as any;
      return;
    }
    splitBlock(d, tpl ?? templateFor(d, origin), inst.baseId, origin, clampFrom(scope, date), scope === 'period' ? periodEnd : undefined, changes);
  });
}
export function removeBlock(inst: Pick<BlockInstance, 'key' | 'baseId'>, scope: Scope, date: ISODate, periodEnd?: ISODate, tpl?: TplId) {
  act('Bloc supprimé', (d) => {
    const origin = inst.key.split('@')[1];
    if (scope === 'occ') { (d.occ[inst.key] ??= {}).deleted = true; return; }
    splitBlock(d, tpl ?? templateFor(d, origin), inst.baseId, origin, clampFrom(scope, date), scope === 'period' ? periodEnd : undefined, null);
  });
}
export function addBlock(tpl: TplId, b: Omit<BlockTemplate, 'id' | 'baseId'>, scope: Scope, date: ISODate, periodEnd?: ISODate) {
  act('Bloc ajouté', (d) => {
    const id = uid();
    const block: BlockTemplate = { ...b, id, baseId: id };
    if (scope === 'occ') { block.day = dow(date); block.from = date; block.to = date; d.templates[templateFor(d, date)].push(block); return; }
    block.from = clampFrom(scope, date);
    if (scope === 'period') block.to = periodEnd;
    d.templates[tpl].push(block);
  });
}
export const moveOcc = (key: string, date: ISODate, start: string) => act('Bloc reporté', (d) => {
  const o = (d.occ[key] ??= {});
  const origin = key.split('@')[1];
  if (date === origin) { delete o.movedTo; o.patch = { ...o.patch, start }; } else o.movedTo = { date, start };
});

/* ---------------------------------------------------------------- données de démonstration */
export function loadDemo() {
  act('Exemple chargé', (d) => {
    const demo: Record<string, Record<string, string[]>> = {
      adm: { 'Cycle 1': ['Les sources du droit administratif', 'Le principe de légalité', 'La hiérarchie des normes'], 'Cycle 2': ['La notion de service public', 'Les modes de gestion du service public'] },
      obl: { 'Cycle 1': ['La formation du contrat', 'Les vices du consentement', 'Le contenu du contrat'], 'Cycle 2': ['L’inexécution du contrat', 'La responsabilité contractuelle'] },
      pac: { 'Cycle 1': ['La compétence de la juridiction administrative', 'La recevabilité du recours pour excès de pouvoir'] },
    };
    for (const [sid, cyc] of Object.entries(demo)) for (const [cn, titles] of Object.entries(cyc)) {
      const cycle = d.cycles.find((c) => c.subjectId === sid && c.name === cn)!;
      titles.forEach((t, i) => { if (!d.themes.some((x) => x.cycleId === cycle.id && x.title === t)) d.themes.push(newTheme(sid, cycle.id, t, i + 1, 'exemple')); });
    }
    const adm1 = d.themes.filter((t) => t.subjectId === 'adm' && d.cycles.find((c) => c.id === t.cycleId)?.name === 'Cycle 1');
    const c1 = d.cycles.find((c) => c.subjectId === 'adm' && c.name === 'Cycle 1')!;
    if (!d.courses.length) d.courses.push(newCourse({ subjectId: 'adm', cycleId: c1.id, title: 'Cours 1 — Introduction au droit administratif', date: addDays(todayISO(), 1), start: '18:00', end: '20:00', themeIds: adm1.map((t) => t.id), dateStatus: 'confirme' }));
  });
}
