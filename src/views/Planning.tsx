import { useMemo, useState } from 'react';
import type { BlockInstance, ISODate, Plan, TplId } from '../types';
import { useAppState } from '../store';
import { allTypes, blocksInTemplate, buildPlan, computeProposals, templateFor, typeOf, weekType } from '../engine';
import { TYPE_COLORS } from '../seed';
import { DAYS, addDays, dow, endTime, fmtDay, fmtLong, fmtShort, mondayOf, toMin, todayISO } from '../dates';
import { addBlock, moveOcc, removeBlock, saveBlock, type Scope } from '../actions';
import { MasteryBadge, Modal, Proposals, SubjectChip, TaskRow, useTaskActions } from '../ui';

type Mode = 'day' | 'week' | 'template';
const PX = 1; // pixel par minute

function colorOf(s: ReturnType<typeof useAppState>, b: BlockInstance) {
  return s.subjects.find((x) => x.id === b.subjectId)?.color ?? TYPE_COLORS[b.type] ?? '#b0bec5';
}

function Grid({ days, plan, onBlock, headers, today }: { days: ISODate[]; plan: Plan; onBlock: (b: BlockInstance) => void; headers: string[]; today: ISODate }) {
  const s = useAppState();
  const all = days.flatMap((d) => plan.days.get(d) ?? []);
  const minM = Math.floor(Math.min(7 * 60, ...all.map((i) => toMin(i.start))) / 60) * 60;
  const maxM = Math.ceil(Math.max(21 * 60, ...all.map((i) => toMin(i.start) + i.duration)) / 60) * 60;
  const hours = Array.from({ length: (maxM - minM) / 60 }, (_, i) => minM / 60 + i);
  return (
    <div className="grid-wrap">
      <div className="grid" style={{ gridTemplateColumns: `44px repeat(${days.length}, minmax(${days.length > 1 ? 118 : 200}px, 1fr))` }}>
        <div className="g-corner" />
        {days.map((d, i) => (
          <div key={d + i} className={'g-head' + (d === today ? ' today' : '')}>
            {headers[i]}
            {(plan.loose.get(d) ?? []).map((t) => <div key={t.key} className="g-loose" title="Aucun créneau défini pour cet événement">⚑ {t.label}{t.status === 'indicatif' ? ' (indic.)' : ''}</div>)}
          </div>
        ))}
        <div className="g-hours" style={{ height: (maxM - minM) * PX }}>
          {hours.map((h) => <div key={h} style={{ top: (h * 60 - minM) * PX }}>{h}h</div>)}
        </div>
        {days.map((d) => {
          const insts = plan.days.get(d) ?? [];
          // répartition en colonnes des blocs qui se chevauchent
          const lanes: { inst: BlockInstance; lane: number; n: number }[] = [];
          let cluster: typeof lanes = [], ends: number[] = [], cEnd = -1;
          const flush = () => { cluster.forEach((c) => (c.n = ends.length)); lanes.push(...cluster); cluster = []; ends = []; };
          for (const inst of insts) {
            const st = toMin(inst.start), en = st + inst.duration;
            if (st >= cEnd && cluster.length) flush();
            let lane = ends.findIndex((e) => e <= st);
            if (lane < 0) { lane = ends.length; ends.push(en); } else ends[lane] = en;
            cluster.push({ inst, lane, n: 1 });
            cEnd = Math.max(cEnd, en);
          }
          flush();
          return (
            <div key={d} className="g-col" style={{ height: (maxM - minM) * PX }}>
              {hours.map((h) => <div key={h} className="g-line" style={{ top: (h * 60 - minM) * PX }} />)}
              {lanes.map(({ inst: b, lane, n }) => {
                const c = colorOf(s, b);
                const doneN = b.tasks.filter((t) => t.done).length;
                const type = typeOf(s, b.type);
                return (
                  <button key={b.key} className={'g-block' + (b.fixed ? ' fixed' : '') + (b.tasks.length && doneN === b.tasks.length ? ' done' : '') + (b.type === 'pause' || b.type === 'repos' ? ' rest' : '')}
                    style={{ top: (toMin(b.start) - minM) * PX, height: Math.max(b.duration * PX - 2, 20), left: `calc(${(lane / n) * 100}% + 1px)`, width: `calc(${100 / n}% - 3px)`, background: c + '30', borderColor: c }}
                    onClick={() => onBlock(b)} title={`${b.start}–${endTime(b.start, b.duration)} ${type.label}`}>
                    <span className="gb-t">{b.fixed && '🔒 '}{b.label || type.label}</span>
                    <span className="gb-s">{b.start}–{endTime(b.start, b.duration)}</span>
                    {b.tasks.slice(0, Math.floor(b.duration / 35)).map((t) => <span key={t.key} className={'gb-task' + (t.done ? ' done' : '')}>{t.done ? '✓' : '•'} {t.label.replace(/^(Fiche|Cours|Lecture préparatoire|Épreuve) — /, '')}</span>)}
                    {b.tasks.length > 0 && <span className="gb-n">{doneN}/{b.tasks.length}</span>}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function Planning() {
  const s = useAppState();
  const today = todayISO();
  const [mode, setMode] = useState<Mode>('week');
  const [date, setDate] = useState(s.settings.startDate > today ? s.settings.startDate : today);
  const [tpl, setTpl] = useState<TplId>('A');
  const [sel, setSel] = useState<{ key: string; date: ISODate } | null>(null);
  const [editor, setEditor] = useState<null | { kind: 'edit' | 'delete' | 'add'; inst?: BlockInstance }>(null);
  const { toggle, completeBlock, modals } = useTaskActions();

  const days = mode === 'day' ? [date] : Array.from({ length: 7 }, (_, i) => addDays(mondayOf(date), i));
  // semaine type : prochaine occurrence de chaque jour (>= aujourd'hui)
  const tplDays = Array.from({ length: 7 }, (_, d) => addDays(today, (d - dow(today) + 7) % 7));
  const plan = useMemo(() => {
    if (mode !== 'template') return buildPlan(s, days[0], days[days.length - 1]);
    const p: Plan = { days: new Map(), loose: new Map() };
    tplDays.forEach((d) => p.days.set(d, blocksInTemplate(s, tpl, d).map((b) => ({ key: `${b.baseId}@${d}`, baseId: b.baseId, date: d, start: b.start, duration: b.duration, type: b.type, subjectId: b.subjectId, fixed: b.fixed, label: b.label, tasks: [], used: 0 })).sort((a, b) => toMin(a.start) - toMin(b.start))));
    return p;
  }, [s, mode, date, tpl]); // eslint-disable-line react-hooks/exhaustive-deps
  const proposals = useMemo(() => computeProposals(s), [s]);

  const gridDays = mode === 'template' ? tplDays : days;
  const headers = mode === 'template' ? DAYS : days.map((d) => fmtDay(d));
  const step = mode === 'day' ? 1 : 7;
  const selInst = sel ? plan.days.get(sel.date)?.find((b) => b.key === sel.key) : undefined;
  const wt = weekType(s, date);
  const tplHere = templateFor(s, date);

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="seg">
          {(['day', 'week', 'template'] as Mode[]).map((m) => <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m === 'day' ? 'Jour' : m === 'week' ? 'Semaine' : 'Semaines types'}</button>)}
        </div>
        {mode !== 'template' ? (
          <div className="row">
            <button className="btn small" onClick={() => setDate(addDays(date, -step))}>‹</button>
            <button className="btn small" onClick={() => setDate(today)}>Aujourd’hui</button>
            <button className="btn small" onClick={() => setDate(addDays(date, step))}>›</button>
            <strong className="cur-date">{mode === 'day' ? fmtLong(date) : `Semaine du ${fmtShort(days[0])}`}</strong>
            <span className="badge info" title="Semaine type appliquée">{tplHere === 'C' ? 'Semaine constante' : 'Semaine ' + wt}</span>
          </div>
        ) : (
          <div className="seg">{(['A', 'B', 'C'] as TplId[]).map((t) => <button key={t} className={tpl === t ? 'on' : ''} onClick={() => setTpl(t)}>{t === 'C' ? 'Constante' : 'Semaine ' + t}</button>)}</div>
        )}
        <button className="btn small primary" onClick={() => setEditor({ kind: 'add' })}>+ Bloc</button>
      </div>
      {mode === 'template' && <p className="muted small">Modèle {tpl === 'C' ? 'de la semaine constante' : 'de la semaine ' + tpl}. Utilisé en {s.settings.phase1Mode === 'AB' && tpl !== 'C' ? 'phase 1 (alternance A/B)' : ''}{s.settings.phase1Mode === 'constant' && tpl === 'C' ? 'phase 1 ' : ''}{s.settings.phase2Mode === 'constant' && tpl === 'C' ? 'phase 2 (préparation estivale) ' : ''}{s.settings.phase2Mode === 'AB' && tpl !== 'C' ? 'phase 2' : ''}. Cliquez sur un bloc pour le modifier : le passé et les tâches réalisées ne sont jamais touchés.</p>}
      {mode !== 'template' && <Proposals list={proposals} compact />}
      <Grid days={gridDays} plan={plan} headers={headers} today={today} onBlock={(b) => (mode === 'template' ? setEditor({ kind: 'edit', inst: b }) : setSel({ key: b.key, date: b.date }))} />

      {selInst && sel && (
        <BlockDetail inst={selInst} date={sel.date} onClose={() => setSel(null)} toggle={toggle} complete={() => completeBlock(selInst)}
          onEdit={() => setEditor({ kind: 'edit', inst: selInst })} onDelete={() => setEditor({ kind: 'delete', inst: selInst })} />
      )}
      {editor && <BlockEditor kind={editor.kind} inst={editor.inst} date={editor.inst?.date ?? (mode === 'template' ? today : date)} template={mode === 'template' ? tpl : undefined} onClose={() => { setEditor(null); if (editor.kind !== 'add') setSel(null); }} />}
      {modals}
    </div>
  );
}

/* ------------------------------------------------------------------ détail d'un bloc */
function BlockDetail({ inst, date, onClose, toggle, complete, onEdit, onDelete }: {
  inst: BlockInstance; date: ISODate; onClose: () => void; toggle: any; complete: () => void; onEdit: () => void; onDelete: () => void;
}) {
  const s = useAppState();
  const type = typeOf(s, inst.type);
  const [mv, setMv] = useState(false);
  const [nd, setNd] = useState(date);
  const [ns, setNs] = useState(inst.start);
  const themeIds = [...new Set(inst.tasks.flatMap((t) => [t.themeId, ...(t.courseId ? s.courses.find((c) => c.id === t.courseId)?.themeIds ?? [] : []), ...(t.examId ? s.exams.find((e) => e.id === t.examId)?.themeIds ?? [] : [])]).filter(Boolean) as string[])];
  const cycles = [...new Set(themeIds.map((id) => s.themes.find((t) => t.id === id)?.cycleId))].map((id) => s.cycles.find((c) => c.id === id)?.name).filter(Boolean);
  const pending = inst.tasks.some((t) => !t.done);
  return (
    <Modal title={inst.label || type.label} onClose={onClose}>
      <div className="meta">
        <span>{fmtLong(date)} · {inst.start}–{endTime(inst.start, inst.duration)}</span>
        <span><span className="badge">{type.label}</span> {inst.fixed ? <span className="badge warn">fixe</span> : <span className="badge">flexible</span>} <SubjectChip id={inst.subjectId} /></span>
        {cycles.length > 0 && <span>Cycle : {cycles.join(', ')}</span>}
      </div>
      <h4>Tâches</h4>
      {inst.tasks.length === 0 && <p className="muted">Aucune tâche prévue : créneau libre (rattrapage, fichage ou lecture ajoutés dès qu’une proposition est acceptée).</p>}
      {inst.tasks.map((t) => <TaskRow key={t.key} t={t} date={date} inst={inst} toggle={toggle} />)}
      {themeIds.length > 0 && (
        <>
          <h4>Thèmes associés</h4>
          <ul className="theme-mini">{themeIds.map((id) => { const t = s.themes.find((x) => x.id === id); return t ? <li key={id}>{t.title} <MasteryBadge m={t.mastery} /> {t.fiche ? <span className="badge ok">fiché</span> : <span className="badge">à ficher</span>}</li> : null; })}</ul>
        </>
      )}
      {mv && (
        <div className="row wrap box">
          <label>Date <input type="date" value={nd} onChange={(e) => setNd(e.target.value)} /></label>
          <label>Heure <input type="time" value={ns} onChange={(e) => setNs(e.target.value)} /></label>
          <button className="btn primary small" onClick={() => { moveOcc(inst.key, nd, ns); onClose(); }}>Reporter</button>
        </div>
      )}
      <div className="row wrap end">
        {pending && inst.tasks.length > 0 && <button className="btn primary" onClick={complete}>Marquer comme terminé</button>}
        <button className="btn" onClick={() => setMv(!mv)}>Reporter</button>
        <button className="btn" onClick={onEdit}>Modifier</button>
        <button className="btn danger" onClick={onDelete}>Supprimer</button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ ajout / modification / suppression */
function BlockEditor({ kind, inst, date, template, onClose }: { kind: 'edit' | 'delete' | 'add'; inst?: BlockInstance; date: ISODate; template?: TplId; onClose: () => void }) {
  const s = useAppState();
  const today = todayISO();
  const types = allTypes(s);
  const [type, setType] = useState(inst?.type ?? 'fichage');
  const [subjectId, setSubjectId] = useState(inst?.subjectId ?? '');
  const [start, setStart] = useState(inst?.start ?? '09:00');
  const [duration, setDuration] = useState(inst?.duration ?? 60);
  const [fixed, setFixed] = useState(inst?.fixed ?? false);
  const [label, setLabel] = useState(inst?.label ?? '');
  const [day, setDay] = useState(inst ? dow(inst.date) : dow(date));
  const [on, setOn] = useState(date);
  const canOcc = !template;
  const canFuture = !template ? on >= today : true;
  const [scope, setScope] = useState<Scope>(template ? 'future' : on >= today ? 'future' : 'occ');
  const [end, setEnd] = useState(addDays(date < today ? today : date, 27));
  const tplId: TplId = template ?? templateFor(s, on);
  const effScope: Scope = !canFuture && scope !== 'occ' ? 'occ' : scope;

  const submit = () => {
    const changes = { type, subjectId: subjectId || undefined, start, duration, fixed, label: label || undefined };
    if (kind === 'add') {
      const dd = template ? today : on;
      addBlock(tplId, { day: template ? day : dow(on), start, duration, type, subjectId: subjectId || undefined, fixed, label: label || undefined }, effScope, dd, effScope === 'period' ? end : undefined);
    } else if (kind === 'edit' && inst) {
      saveBlock(inst, template ? { ...changes, day } : changes, effScope, template ? today : inst.date, effScope === 'period' ? end : undefined, template);
    } else if (kind === 'delete' && inst) {
      removeBlock(inst, effScope, template ? today : inst.date, effScope === 'period' ? end : undefined, template);
    }
    onClose();
  };

  return (
    <Modal title={kind === 'add' ? 'Ajouter un bloc' : kind === 'edit' ? 'Modifier le bloc' : 'Supprimer le bloc'} onClose={onClose}>
      {kind !== 'delete' && (
        <div className="form">
          <label>Type
            <select value={type} onChange={(e) => { setType(e.target.value); setFixed(typeOf(s, e.target.value).fixed); }}>
              {[...new Set(types.map((t) => t.cat))].map((cat) => <optgroup key={cat} label={cat}>{types.filter((t) => t.cat === cat).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</optgroup>)}
            </select>
          </label>
          <label>Matière (facultatif)
            <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}><option value="">— toutes —</option>{s.subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          </label>
          {kind === 'add' && !template && <label>Date <input type="date" value={on} onChange={(e) => { setOn(e.target.value); if (e.target.value < today) setScope('occ'); }} /></label>}
          {template && <label>Jour<select value={day} onChange={(e) => setDay(+e.target.value)}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>}
          <label>Début <input type="time" step={900} value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <label>Durée (min) <input type="number" min={15} step={15} value={duration} onChange={(e) => setDuration(Math.max(15, +e.target.value))} /></label>
          <label>Libellé (facultatif) <input value={label} onChange={(e) => setLabel(e.target.value)} /></label>
          <label className="check"><input type="checkbox" checked={fixed} onChange={(e) => setFixed(e.target.checked)} /> Bloc fixe (jamais déplacé automatiquement)</label>
        </div>
      )}
      {kind === 'delete' && <p>Supprimer « {inst?.label || typeOf(s, inst!.type).label} » ({inst?.start}) ? Les tâches déjà réalisées restent dans l’historique.</p>}
      <fieldset className="scope">
        <legend>Appliquer à</legend>
        {canOcc && <label><input type="radio" checked={effScope === 'occ'} onChange={() => setScope('occ')} /> {kind === 'add' ? 'Ce jour uniquement' : 'Cette occurrence uniquement'}</label>}
        <label><input type="radio" disabled={!canFuture} checked={effScope === 'future'} onChange={() => setScope('future')} /> Toutes les occurrences futures du modèle{tplId !== 'C' && !template && kind !== 'delete' ? ` (semaine ${tplId})` : ''}</label>
        <label><input type="radio" disabled={!canFuture} checked={effScope === 'period'} onChange={() => setScope('period')} /> Une période déterminée {effScope === 'period' && <>jusqu’au <input type="date" value={end} min={date} onChange={(e) => setEnd(e.target.value)} /></>}</label>
      </fieldset>
      <div className="row end">
        <button className="btn" onClick={onClose}>Annuler</button>
        <button className={'btn ' + (kind === 'delete' ? 'danger' : 'primary')} onClick={submit}>{kind === 'delete' ? 'Supprimer' : 'Enregistrer'}</button>
      </div>
    </Modal>
  );
}
