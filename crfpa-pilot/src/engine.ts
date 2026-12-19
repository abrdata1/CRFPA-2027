import type {
  AssignedTask, BlockInstance, BlockTemplate, BlockType, Course, Exam, ISODate, Mastery, Occ, Plan, Proposal, Reminder,
  State, Target, Task, TaskKind, Theme, TplId,
} from './types';
import { BUILTIN_TYPES } from './seed';
import { addDays, diffDays, dow, endTime, fmtShort, iso, mondayOf, toMin } from './dates';

/* ------------------------------------------------------------------ rappels */
export const OFFSETS = [1, 7, 14, 21, 30];
export const EXERCISE: Record<number, string> = {
  1: 'Récitation sans support du plan et des notions clés',
  7: 'Questions de cours et jurisprudences',
  14: 'Reconstitution du plan détaillé de mémoire',
  21: 'Mini-cas pratique',
  30: 'Test global transversal',
};
export const REM_MIN: Record<number, number> = { 1: 15, 7: 20, 14: 30, 21: 30, 30: 45 };
const CAS_HINT: Record<string, string> = {
  obl: 'qualification, régime, responsabilité',
  adm: 'acte, compétence, légalité',
  pac: 'recevabilité, compétence, voie de recours',
};
export function exerciseLabel(offset: number, subjectId: string) {
  const base = EXERCISE[offset] ?? 'Rappel';
  return offset === 21 && CAS_HINT[subjectId] ? `${base} (${CAS_HINT[subjectId]})` : base;
}
export function makeReminders(ficheDate: ISODate): Reminder[] {
  return OFFSETS.map((offset) => ({ offset, due: addDays(ficheDate, offset), done: false }));
}
export const MASTERY_LABEL: Record<Mastery, string> = { none: 'Non évalué', fragile: 'Fragile', partiel: 'Partiellement maîtrisé', maitrise: 'Maîtrisé' };
const RANK: Record<Mastery, number> = { fragile: 0, partiel: 1, none: 2, maitrise: 3 };

/* ------------------------------------------------------------------ calendrier */
export const allTypes = (s: State): BlockType[] => [...BUILTIN_TYPES, ...s.settings.customTypes];
export const typeOf = (s: State, id: string): BlockType =>
  allTypes(s).find((t) => t.id === id) ?? { id, label: id, cat: 'Autres', fixed: false };
export function weekType(s: State, date: ISODate): 'A' | 'B' {
  const w = Math.floor(diffDays(s.settings.weekAStart, mondayOf(date)) / 7);
  return ((w % 2) + 2) % 2 === 0 ? 'A' : 'B';
}
export const phaseOf = (s: State, date: ISODate) => (date >= s.settings.summerStart ? 2 : 1);
export function templateFor(s: State, date: ISODate): TplId {
  const mode = phaseOf(s, date) === 1 ? s.settings.phase1Mode : s.settings.phase2Mode;
  return mode === 'constant' ? 'C' : weekType(s, date);
}
export const blocksInTemplate = (s: State, tpl: TplId, date: ISODate): BlockTemplate[] =>
  s.templates[tpl].filter((b) => b.day === dow(date) && (!b.from || b.from <= date) && (!b.to || b.to >= date));
export const activeThemes = (s: State) => s.themes.filter((t) => !t.archived);
const usable = (s: State, date: ISODate) => dow(date) < 5 || s.settings.allowWeekend;

/* ------------------------------------------------------------------ tâches */
interface Ctx {
  s: State;
  theme: Map<string, Theme>;
  course: Map<string, Course>;
  exam: Map<string, Exam>;
}
const mkCtx = (s: State): Ctx => ({
  s,
  theme: new Map(s.themes.map((t) => [t.id, t])),
  course: new Map(s.courses.map((c) => [c.id, c])),
  exam: new Map(s.exams.map((e) => [e.id, e])),
});

export function isDone(cx: Ctx, t: { kind: TaskKind; key: string; themeId?: string; courseId?: string; examId?: string; offset?: number }, occ?: Occ) {
  switch (t.kind) {
    case 'lecture': {
      const c = t.courseId ? cx.course.get(t.courseId) : undefined;
      return c ? c.lectureDone : !!occ?.taskDone?.[t.key];
    }
    case 'fiche': return !!cx.theme.get(t.themeId!)?.fiche;
    case 'rappel': return !!cx.theme.get(t.themeId!)?.reminders.find((r) => r.offset === t.offset)?.done;
    case 'cours': return !!cx.course.get(t.courseId!)?.done;
    case 'epreuve': return !!cx.exam.get(t.examId!)?.done;
    case 'correction': return !!cx.exam.get(t.examId!)?.correctionDone;
    case 'reprise': return !!cx.exam.get(t.examId!)?.errorsReworked;
    case 'annot': return !!cx.exam.get(t.examId!)?.annotationsDone;
    default: return !!occ?.taskDone?.[t.key];
  }
}
const withDone = (cx: Ctx, t: Omit<Task, 'done'>, occ?: Occ): Task => ({ ...t, done: isDone(cx, t, occ) });

const ficheTask = (cx: Ctx, th: Theme): Omit<Task, 'done'> => ({
  key: `fiche:${th.id}`, kind: 'fiche', label: `Fiche — ${th.title}`, minutes: cx.s.settings.ficheMinutes, themeId: th.id, subjectId: th.subjectId,
});
const lectureTask = (cx: Ctx, c: Course): Omit<Task, 'done'> => ({
  key: `lecture:${c.id}`, kind: 'lecture', label: `Lecture préparatoire — ${c.title}`,
  detail: c.themeIds.map((i) => cx.theme.get(i)?.title).filter(Boolean).join(' · ') || undefined,
  minutes: cx.s.settings.lectureMinutes, courseId: c.id, subjectId: c.subjectId,
});
const remTask = (th: Theme, r: Reminder): Omit<Task, 'done'> => ({
  key: `rappel:${th.id}:${r.offset}`, kind: 'rappel', label: `J+${r.offset} — ${th.title}`, detail: exerciseLabel(r.offset, th.subjectId),
  minutes: REM_MIN[r.offset] ?? 20, themeId: th.id, offset: r.offset, subjectId: th.subjectId,
});

/** Tâche stockée (assignation persistée) → tâche affichable. */
function assignedToTask(cx: Ctx, a: AssignedTask): Omit<Task, 'done'> | null {
  if (a.kind === 'fiche') { const th = cx.theme.get(a.themeId!); return th ? ficheTask(cx, th) : null; }
  const c = a.courseId ? cx.course.get(a.courseId) : undefined;
  return c ? lectureTask(cx, c) : null;
}

/* ------------------------------------------------------------------ plan */
interface Ev { compat: string[]; subjectId: string; task: Task; start?: string; dur: number }

function collectEvents(cx: Ctx, from: ISODate, to: ISODate): Map<ISODate, Ev[]> {
  const out = new Map<ISODate, Ev[]>();
  const push = (d: ISODate | undefined, e: Ev) => { if (d && d >= from && d <= to) out.set(d, [...(out.get(d) ?? []), e]); };
  for (const c of cx.s.courses) {
    const t = withDone(cx, {
      key: `cours:${c.id}`, kind: 'cours', label: `Cours — ${c.title}`, courseId: c.id, subjectId: c.subjectId, status: c.dateStatus,
      detail: c.themeIds.map((i) => cx.theme.get(i)?.title).filter(Boolean).join(' · ') || undefined, minutes: 0,
    });
    push(c.date, { compat: ['cours'], subjectId: c.subjectId, task: t, start: c.start, dur: c.start && c.end ? toMin(c.end) - toMin(c.start) : 120 });
  }
  for (const e of cx.s.exams) {
    const compat = e.kind === 'synthese' ? ['epreuve_synthese'] : e.kind === 'supp' ? ['epreuve_supp'] : ['epreuve_juridique'];
    const t = withDone(cx, { key: `exam:${e.id}`, kind: 'epreuve', label: `Épreuve — ${e.title}`, examId: e.id, subjectId: e.subjectId, status: e.dateStatus, minutes: 0 });
    push(e.date, { compat, subjectId: e.subjectId, task: t, start: e.start, dur: e.durationMin ?? 240 });
    const c = withDone(cx, { key: `corr:${e.id}`, kind: 'correction', label: `Correction collective — ${e.title}`, examId: e.id, subjectId: e.subjectId, status: e.correctionStatus, minutes: 0 });
    push(e.correctionDate, { compat: ['correction_collective'], subjectId: e.subjectId, task: c, dur: 120 });
  }
  return out;
}

function rawInstances(s: State, date: ISODate, movedIn: Map<ISODate, [string, Occ][]>): BlockInstance[] {
  const out: BlockInstance[] = [];
  for (const b of blocksInTemplate(s, templateFor(s, date), date)) {
    const key = `${b.baseId}@${date}`;
    const o = s.occ[key];
    if (o?.deleted || o?.movedTo) continue;
    out.push({ key, baseId: b.baseId, date, start: b.start, duration: b.duration, type: b.type, subjectId: b.subjectId, fixed: b.fixed, label: b.label, tasks: [], used: 0, ...(o?.patch ?? {}) });
  }
  for (const [key, o] of movedIn.get(date) ?? []) {
    const [baseId, origin] = key.split('@');
    const b = blocksInTemplate(s, templateFor(s, origin), origin).find((x) => x.baseId === baseId);
    if (!b || o.deleted) continue;
    out.push({ key, baseId, date, start: o.movedTo!.start, duration: b.duration, type: b.type, subjectId: b.subjectId, fixed: b.fixed, label: b.label, tasks: [], used: 0, ...(o.patch ?? {}) });
  }
  return out.sort((a, b) => toMin(a.start) - toMin(b.start));
}

export function buildPlan(s: State, from: ISODate, to: ISODate, now = new Date()): Plan {
  const today = iso(now);
  const cx = mkCtx(s);
  const first = from < today ? from : today;
  const plan: Plan = { days: new Map(), loose: new Map() };
  const movedIn = new Map<ISODate, [string, Occ][]>();
  for (const [k, o] of Object.entries(s.occ)) if (o.movedTo) movedIn.set(o.movedTo.date, [...(movedIn.get(o.movedTo.date) ?? []), [k, o]]);
  const events = collectEvents(cx, first, to);
  const themes = activeThemes(s);

  // rappels à placer (non en retard)
  const pool = themes.flatMap((th) =>
    th.fiche ? th.reminders.filter((r) => !r.done && (r.planned ?? r.due) >= today).map((r) => ({ th, r, eff: r.planned ?? r.due, al: false })) : [],
  ).sort((a, b) => a.eff.localeCompare(b.eff) || a.r.offset - b.r.offset);
  // thèmes à consolider
  const reworkIds = new Set(s.exams.filter((e) => e.done && !e.errorsReworked).flatMap((e) => e.reworkThemeIds));
  const weak = themes.filter((th) => th.fiche && (th.mastery === 'fragile' || th.mastery === 'partiel' || reworkIds.has(th.id)))
    .sort((a, b) => RANK[a.mastery] - RANK[b.mastery] || (a.ficheDate ?? '').localeCompare(b.ficheDate ?? ''));
  const weakUsed = new Set<string>();
  const corrUsed = new Set<string>();
  const repUsed = new Set<string>();
  const annUsed = new Set<string>();

  for (let d = first; d <= to; d = addDays(d, 1)) {
    const insts = rawInstances(s, d, movedIn);
    const future = d >= today;
    // 1. contenu persistant
    for (const inst of insts) {
      const occ = s.occ[inst.key];
      const seen = new Set<string>();
      for (const a of occ?.assigned ?? []) {
        const t = assignedToTask(cx, a);
        if (t && !seen.has(t.key)) { seen.add(t.key); inst.tasks.push(withDone(cx, t, occ)); inst.used += t.minutes; }
      }
      for (const sn of occ?.snap ?? []) if (!seen.has(sn.key)) { seen.add(sn.key); inst.tasks.push(withDone(cx, sn, occ)); inst.used += sn.minutes; }
    }
    // 2. événements fixes (cours, épreuves, corrections collectives)
    for (const ev of events.get(d) ?? []) {
      const cands = insts.filter((i) => ev.compat.includes(i.type) && !i.virtual);
      const target = cands.find((i) => i.subjectId === ev.subjectId) ?? cands.find((i) => !i.subjectId)
        ?? (ev.compat[0].startsWith('epreuve') ? insts.find((i) => i.type.startsWith('epreuve') && (!i.subjectId || i.subjectId === ev.subjectId)) : undefined);
      if (target) { if (!target.tasks.some((t) => t.key === ev.task.key)) target.tasks.push(ev.task); target.used = target.duration; }
      else if (ev.start) insts.push({ key: `ev:${ev.task.key}`, baseId: 'ev', date: d, start: ev.start, duration: ev.dur, type: ev.compat[0], subjectId: ev.subjectId, fixed: true, tasks: [ev.task], used: ev.dur, virtual: true });
      else plan.loose.set(d, [...(plan.loose.get(d) ?? []), ev.task]);
    }
    insts.sort((a, b) => toMin(a.start) - toMin(b.start));
    // 3. contenu proposé automatiquement (jours à venir uniquement)
    for (const inst of insts) {
      const occ = s.occ[inst.key];
      const room = () => inst.duration - inst.used;
      const add = (t: Omit<Task, 'done'>) => { if (!inst.tasks.some((x) => x.key === t.key)) { inst.tasks.push({ ...withDone(cx, t, occ), suggested: true }); inst.used += t.minutes; } };
      const ok = future && usable(s, d) && !inst.virtual;
      switch (inst.type) {
        case 'rappels': {
          if (!ok) break;
          const ab = templateFor(s, d) !== 'C';
          const pref = ab ? (weekType(s, d) === 'A' ? [1, 14, 30] : [7, 21]) : [];
          const c = pool.filter((p) => !p.al && p.eff <= d && (!inst.subjectId || p.th.subjectId === inst.subjectId))
            .sort((a, b) => Number(pref.includes(b.r.offset)) - Number(pref.includes(a.r.offset)) || a.eff.localeCompare(b.eff) || a.r.offset - b.r.offset);
          for (const p of c) if (room() >= (REM_MIN[p.r.offset] ?? 20)) { p.al = true; add(remTask(p.th, p.r)); }
          break;
        }
        case 'consolidation':
        case 'exercices': {
          if (!ok) break;
          for (const th of weak) {
            if (room() < 30) break;
            if (weakUsed.has(th.id) || (inst.subjectId && th.subjectId !== inst.subjectId)) continue;
            weakUsed.add(th.id);
            add({
              key: `conso:${th.id}`, kind: 'conso', themeId: th.id, subjectId: th.subjectId, minutes: 30,
              label: `${inst.type === 'exercices' ? 'Exercice d’application' : 'Consolider'} — ${th.title}`,
              detail: th.mastery === 'fragile' ? 'Point fragile' : reworkIds.has(th.id) ? 'À retravailler (épreuve)' : 'Partiellement maîtrisé',
            });
          }
          break;
        }
        case 'epreuve_supp':
          if (ok && !inst.tasks.some((t) => t.kind === 'epreuve')) add({ key: `gen:supp:${inst.key}`, kind: 'generic', label: 'Épreuve supplémentaire — choisir un sujet', minutes: inst.duration });
          break;
        case 'auto_correction':
          if (ok) for (const e of s.exams.filter((x) => x.done && !x.correctionDone && !x.correctionDate).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))) {
            if (corrUsed.has(e.id) || room() < 60) continue;
            corrUsed.add(e.id);
            add({ key: `corr:${e.id}`, kind: 'correction', examId: e.id, subjectId: e.subjectId, label: `Auto-correction — ${e.title}`, minutes: Math.min(room(), 120) });
          }
          break;
        case 'reprise_erreurs':
          if (ok) for (const e of s.exams.filter((x) => x.correctionDone && !x.errorsReworked && x.errors.length)) {
            if (repUsed.has(e.id) || room() < 30) continue;
            repUsed.add(e.id);
            add({ key: `rep:${e.id}`, kind: 'reprise', examId: e.id, subjectId: e.subjectId, label: `Reprise des erreurs — ${e.title}`, detail: e.errors.join(' · '), minutes: Math.min(room(), 60) });
          }
          break;
        case 'annotations':
          if (ok) for (const e of s.exams.filter((x) => x.correctionDone && !x.annotationsDone)) {
            if (annUsed.has(e.id) || room() < 30) continue;
            annUsed.add(e.id);
            add({ key: `ann:${e.id}`, kind: 'annot', examId: e.id, subjectId: e.subjectId, label: `Annotations du correcteur — ${e.title}`, minutes: Math.min(room(), 45) });
          }
          break;
        default:
          if (!['lecture', 'fichage', 'cours', 'pause', 'repos', 'correction_collective'].includes(inst.type) && !inst.type.startsWith('epreuve') && !inst.virtual)
            add({ key: `blk:${inst.key}`, kind: 'generic', label: inst.label || typeOf(s, inst.type).label, minutes: inst.duration });
      }
    }
    plan.days.set(d, insts);
  }
  return plan;
}

/* ------------------------------------------------------------------ propositions (validation obligatoire) */
interface Slot extends Target { id: string; free: number; subjectId?: string }

export function computeProposals(s: State, now = new Date()): Proposal[] {
  const today = iso(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const cx = mkCtx(s);
  const plan = buildPlan(s, today, addDays(today, 60), now);
  const slotsOf = (type: string): Slot[] => {
    const out: Slot[] = [];
    for (const [date, insts] of plan.days) {
      if (date < today || !usable(s, date)) continue;
      for (const i of insts) {
        if (i.type !== type || i.virtual) continue;
        if (date === today && toMin(i.start) < nowMin) continue;
        out.push({ id: i.key, key: i.key, date, start: i.start, subjectId: i.subjectId, free: i.duration - i.used, label: `${fmtShort(date)} ${i.start}–${endTime(i.start, i.duration)}` });
      }
    }
    return out;
  };
  const slots = { fichage: slotsOf('fichage'), lecture: slotsOf('lecture'), rappels: slotsOf('rappels') };
  const pick = (kind: keyof typeof slots, minutes: number, subjectId: string, before?: ISODate) => {
    const opts = slots[kind].filter((sl) => sl.free >= minutes && (!sl.subjectId || sl.subjectId === subjectId) && (!before || sl.date <= before));
    return { opts, take: () => { const f = opts[0]; if (f) f.free -= minutes; } };
  };
  const out: Proposal[] = [];
  const queued = new Set<string>(); // thèmes / cours déjà traités

  // 1. tâches assignées en retard
  const lateKeys = Object.entries(s.occ).filter(([k, o]) => o.assigned?.length && k.split('@')[1] < today).sort((a, b) => a[0].split('@')[1].localeCompare(b[0].split('@')[1]));
  for (const [key, o] of lateKeys) {
    for (const a of o.assigned!) {
      const t = assignedToTask(cx, a);
      if (!t || isDone(cx, t, o)) continue;
      const th = a.themeId ? cx.theme.get(a.themeId) : undefined;
      const co = a.courseId ? cx.course.get(a.courseId) : undefined;
      if (th?.archived || (co && co.date && co.date < today)) continue;
      const kind = a.kind === 'fiche' ? 'fichage' : 'lecture';
      const sub = th?.subjectId ?? co?.subjectId ?? '';
      const p = pick(kind, t.minutes, sub, co?.date);
      queued.add(a.kind === 'fiche' ? `t:${a.themeId}` : `c:${a.courseId}`);
      out.push({
        id: `move:${key}:${a.id}`, kind: 'move', title: `En retard — ${t.label}`, detail: `Prévu le ${fmtShort(key.split('@')[1])}, non réalisé`, subjectId: sub,
        fromKey: key, assignedId: a.id, themeId: a.themeId, courseId: a.courseId, options: p.opts.slice(0, 8),
        conflict: p.opts[0] ? undefined : 'Aucun créneau libre : conflit à arbitrer (ajouter un créneau ou autoriser le week-end).',
      });
      p.take();
    }
  }
  // 2. rappels en retard : on conserve la date initiale, on propose une date de réalisation
  const overdue = activeThemes(s).flatMap((th) => th.reminders.filter((r) => !r.done && (r.planned ?? r.due) < today).map((r) => ({ th, r })))
    .sort((a, b) => a.r.due.localeCompare(b.r.due));
  for (const { th, r } of overdue) {
    const p = pick('rappels', REM_MIN[r.offset] ?? 20, th.subjectId);
    out.push({
      id: `rappel:${th.id}:${r.offset}`, kind: 'rappel', title: `Rappel J+${r.offset} en retard — ${th.title}`,
      detail: `Échéance initiale ${fmtShort(r.due)} (conservée) · ${exerciseLabel(r.offset, th.subjectId)}`, subjectId: th.subjectId, themeId: th.id, offset: r.offset,
      options: p.opts.slice(0, 8), conflict: p.opts[0] ? undefined : 'Aucun bloc « Rappels » libre dans les 60 prochains jours.',
    });
    p.take();
  }
  // 3. fiches à placer (cours terminé, thème non fiché, pas encore assigné)
  const assignedFuture = new Set(Object.entries(s.occ).filter(([k]) => k.split('@')[1] >= today).flatMap(([, o]) => o.assigned ?? []).map((a) => (a.kind === 'fiche' ? `t:${a.themeId}` : `c:${a.courseId}`)));
  const courseDate = (th: Theme) => s.courses.filter((c) => c.themeIds.includes(th.id) && c.date).map((c) => c.date!).sort()[0] ?? '9999';
  const cycOrder = new Map(s.cycles.map((c) => [c.id, c.order]));
  const subjIdx = new Map(s.subjects.map((x, i) => [x.id, i]));
  const eligible = activeThemes(s).filter((th) => th.cours && !th.fiche && !assignedFuture.has(`t:${th.id}`) && !queued.has(`t:${th.id}`))
    .sort((a, b) => courseDate(a).localeCompare(courseDate(b)) || (subjIdx.get(a.subjectId) ?? 0) - (subjIdx.get(b.subjectId) ?? 0) || (cycOrder.get(a.cycleId) ?? 0) - (cycOrder.get(b.cycleId) ?? 0) || a.order - b.order);
  for (const th of eligible) {
    const p = pick('fichage', s.settings.ficheMinutes, th.subjectId);
    const first = p.opts[0];
    let conflict: string | undefined;
    if (!first) conflict = 'Aucun créneau de fichage libre dans les 60 prochains jours.';
    else if (today <= s.settings.deadlineP1 && first.date > s.settings.deadlineP1) conflict = 'Le premier créneau libre dépasse la date limite de première couverture.';
    out.push({ id: `fiche:${th.id}`, kind: 'fiche', title: `Fiche — ${th.title}`, detail: `Cours suivi · à ficher`, subjectId: th.subjectId, themeId: th.id, options: p.opts.slice(0, 8), conflict });
    p.take();
  }
  // 4. lectures préparatoires (une seule par cours)
  for (const c of s.courses.filter((x) => x.date && x.date >= today && x.date <= addDays(today, 14) && !x.done && !x.lectureDone && !assignedFuture.has(`c:${x.id}`) && !queued.has(`c:${x.id}`)).sort((a, b) => a.date!.localeCompare(b.date!))) {
    const p = pick('lecture', s.settings.lectureMinutes, c.subjectId, c.date);
    out.push({
      id: `lecture:${c.id}`, kind: 'lecture', title: `Lecture préparatoire — ${c.title}`, detail: `Cours le ${fmtShort(c.date)} (une seule lecture par cours)`, subjectId: c.subjectId, courseId: c.id,
      options: p.opts.slice(0, 8), conflict: p.opts[0] ? undefined : 'Aucun créneau de lecture libre avant ce cours.',
    });
    p.take();
  }
  return out.filter((p) => !s.dismissed.includes(p.id));
}

/* ------------------------------------------------------------------ couverture du programme */
export interface Coverage {
  total: number; fiched: number; remaining: number; daysLeft: number; weeksLeft: number;
  slotMinutes: number; neededMinutes: number; perWeek: number; recentPerWeek: number;
  status: 'ok' | 'tendu' | 'retard'; deficitMinutes: number; extraBlocksPerWeek: number;
  weeks: { start: ISODate; target: number }[];
}
export function coverage(s: State, now = new Date()): Coverage {
  const today = iso(now);
  const dl = s.settings.deadlineP1;
  const themes = activeThemes(s);
  const total = themes.length;
  const fiched = themes.filter((t) => t.fiche).length;
  const remaining = total - fiched;
  const daysLeft = Math.max(0, diffDays(today, dl));
  const weeksLeft = Math.max(daysLeft / 7, 1 / 7);
  const plan = buildPlan(s, today, dl > today ? dl : today, now);
  let slotMinutes = 0;
  if (dl >= today) for (const [d, insts] of plan.days) if (d >= today && d <= dl && usable(s, d)) for (const i of insts) if (i.type === 'fichage') slotMinutes += i.duration;
  const neededMinutes = remaining * s.settings.ficheMinutes;
  const since = addDays(today, -14);
  const recent = themes.filter((t) => t.ficheDate && t.ficheDate >= since && t.ficheDate <= today).length;
  const status: Coverage['status'] = remaining === 0 ? 'ok' : daysLeft <= 0 ? 'retard' : neededMinutes <= slotMinutes * 0.85 ? 'ok' : neededMinutes <= slotMinutes ? 'tendu' : 'retard';
  const deficitMinutes = Math.max(0, neededMinutes - slotMinutes);
  const nW = Math.max(1, Math.ceil(daysLeft / 7));
  const weeks: Coverage['weeks'] = [];
  let left = remaining;
  for (let i = 0; i < nW && left > 0; i++) {
    const n = Math.ceil(left / (nW - i));
    weeks.push({ start: addDays(mondayOf(today), i * 7), target: n });
    left -= n;
  }
  return { total, fiched, remaining, daysLeft, weeksLeft, slotMinutes, neededMinutes, perWeek: remaining / weeksLeft, recentPerWeek: recent / 2, status, deficitMinutes, extraBlocksPerWeek: Math.ceil(deficitMinutes / 120 / weeksLeft), weeks };
}

/* ------------------------------------------------------------------ notes */
export interface GradeStats {
  bySubject: { id: string; name: string; color: string; coef: number; n: number; avg: number | null; series: { date: string; grade: number }[] }[];
  general: number | null; provisional: boolean; count: number; errors: { label: string; n: number }[];
}
export function gradeStats(s: State): GradeStats {
  const graded = s.exams.filter((e) => typeof e.grade === 'number' && !Number.isNaN(e.grade));
  const bySubject = s.subjects.map((sub) => {
    const ex = graded.filter((e) => e.subjectId === sub.id).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
    const avg = ex.length ? ex.reduce((a, e) => a + (e.grade as number), 0) / ex.length : null;
    return { id: sub.id, name: sub.name, color: sub.color, coef: sub.coef, n: ex.length, avg, series: ex.map((e) => ({ date: e.date ?? '', grade: e.grade as number })) };
  });
  const withAvg = bySubject.filter((b) => b.avg !== null && b.coef > 0);
  const sumCoef = withAvg.reduce((a, b) => a + b.coef, 0);
  const general = sumCoef ? withAvg.reduce((a, b) => a + (b.avg as number) * b.coef, 0) / sumCoef : null;
  const provisional = bySubject.some((b) => b.coef > 0 && b.avg === null);
  const counts = new Map<string, { label: string; n: number }>();
  for (const e of s.exams) for (const er of e.errors) {
    const k = er.trim().toLowerCase();
    if (!k) continue;
    counts.set(k, { label: er.trim(), n: (counts.get(k)?.n ?? 0) + 1 });
  }
  return { bySubject, general, provisional, count: s.exams.filter((e) => e.done).length, errors: [...counts.values()].sort((a, b) => b.n - a.n) };
}

export function dayTaskCount(insts: BlockInstance[] | undefined) {
  let planned = 0, done = 0;
  for (const b of insts ?? []) {
    if (b.type === 'pause' || b.type === 'repos') continue;
    for (const t of b.tasks) { planned++; if (t.done) done++; }
  }
  return { planned, done };
}
