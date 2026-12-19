import { useState, type ReactNode } from 'react';
import type { BlockInstance, Mastery, Proposal, State, Subject, Task, Target } from './types';
import { MASTERY_LABEL } from './engine';
import { acceptProposal, acceptProposals, dismissProposal, setTaskDone } from './actions';
import { getState, useAppState } from './store';
import { fmtShort } from './dates';

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <header><h3>{title}</h3><button className="icon" onClick={onClose} aria-label="Fermer">✕</button></header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export const subjectOf = (s: State, id?: string): Subject | undefined => s.subjects.find((x) => x.id === id);
export function SubjectChip({ id }: { id?: string }) {
  const s = useAppState();
  const sub = subjectOf(s, id);
  if (!sub) return null;
  return <span className="chip" style={{ background: sub.color + '22', color: sub.color, borderColor: sub.color + '66' }}>{sub.short}</span>;
}
export const MasteryBadge = ({ m }: { m: Mastery }) => <span className={'mastery m-' + m}>{MASTERY_LABEL[m]}</span>;

/* ---------------------------------------------------------------- tâches (avec fenêtres d'évaluation) */
interface Pending { task: Task; date: string; instKey: string }

export function useTaskActions() {
  const [queue, setQueue] = useState<Pending[]>([]);
  const toggle = (task: Task, date: string, inst: Pick<BlockInstance, 'key'>) => {
    if (task.done) return setTaskDone(task, false, date, inst.key);
    if (task.kind === 'rappel' || task.kind === 'cours') setQueue((q) => [...q, { task, date, instKey: inst.key }]);
    else setTaskDone(task, true, date, inst.key);
  };
  const completeBlock = (inst: BlockInstance) => {
    for (const t of inst.tasks.filter((x) => !x.done)) toggle(t, inst.date, inst);
  };
  const cur = queue[0];
  const next = () => setQueue((q) => q.slice(1));
  const modals = cur ? (
    cur.task.kind === 'rappel' ? <RatingModal p={cur} onDone={next} /> : <CourseDoneModal p={cur} onDone={next} />
  ) : null;
  return { toggle, completeBlock, modals };
}

function RatingModal({ p, onDone }: { p: Pending; onDone: () => void }) {
  return (
    <Modal title="Évaluer ce rappel" onClose={onDone}>
      <p><strong>{p.task.label}</strong></p>
      <p className="muted">{p.task.detail}</p>
      <p>Comment s’est passé le rappel ?</p>
      <div className="row wrap">
        {(['fragile', 'partiel', 'maitrise'] as const).map((r) => (
          <button key={r} className={'btn m-' + r} onClick={() => { setTaskDone(p.task, true, p.date, p.instKey, { rating: r }); onDone(); }}>{MASTERY_LABEL[r]}</button>
        ))}
      </div>
    </Modal>
  );
}

function CourseDoneModal({ p, onDone }: { p: Pending; onDone: () => void }) {
  const s = useAppState();
  const course = s.courses.find((c) => c.id === p.task.courseId)!;
  const pool = s.themes.filter((t) => !t.archived && t.subjectId === course.subjectId && (t.cycleId === course.cycleId || course.themeIds.includes(t.id)));
  const [sel, setSel] = useState<Set<string>>(new Set(course.themeIds));
  const toggle = (id: string) => setSel((x) => { const n = new Set(x); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return (
    <Modal title="Cours terminé : thèmes réellement abordés" onClose={onDone}>
      <p><strong>{course.title}</strong></p>
      <p className="muted">Confirmez les thèmes traités : ceux qui ne sont pas encore fichés vous seront proposés pour les blocs de fichage.</p>
      <div className="checklist">
        {pool.map((t) => (
          <label key={t.id}><input type="checkbox" checked={sel.has(t.id)} onChange={() => toggle(t.id)} /> {t.title} {t.fiche && <span className="badge ok">déjà fiché</span>}</label>
        ))}
        {!pool.length && <p className="muted">Aucun thème rattaché à ce cours : ajoutez-en dans l’onglet Programme.</p>}
      </div>
      <div className="row end">
        <button className="btn" onClick={onDone}>Annuler</button>
        <button className="btn primary" onClick={() => { setTaskDone(p.task, true, p.date, p.instKey, { themeIds: [...sel] }); onDone(); }}>Valider le cours</button>
      </div>
    </Modal>
  );
}

export function TaskRow({ t, date, inst, toggle }: { t: Task; date: string; inst: BlockInstance; toggle: (t: Task, d: string, i: BlockInstance) => void }) {
  return (
    <label className={'task' + (t.done ? ' done' : '')}>
      <input type="checkbox" checked={t.done} onChange={() => toggle(t, date, inst)} />
      <span>
        <span className="t-label">{t.label}</span>
        {t.detail && <span className="t-detail">{t.detail}</span>}
        {t.status === 'indicatif' && <span className="badge warn" title="Date issue d’un programme indicatif">date indicative</span>}
        {t.suggested && !t.done && <span className="badge info">proposé</span>}
      </span>
    </label>
  );
}

/* ---------------------------------------------------------------- propositions à valider */
export function Proposals({ list, compact }: { list: Proposal[]; compact?: boolean }) {
  const [open, setOpen] = useState(!compact);
  if (!list.length) return null;
  const easy = list.filter((p) => p.options[0] && !p.conflict);
  return (
    <section className="card proposals">
      <header className="card-h" onClick={() => setOpen(!open)} style={{ cursor: 'pointer' }}>
        <h3>Propositions à valider <span className="badge info">{list.length}</span></h3>
        <span className="muted small">{open ? 'Réduire' : 'Afficher'}</span>
      </header>
      {open && (
        <>
          <p className="muted small">Rien n’est appliqué sans votre accord. Les cours et épreuves fixes ne sont jamais déplacés.</p>
          {easy.length > 1 && <button className="btn small" onClick={() => acceptProposals(easy)}>Accepter les {easy.length} propositions sans conflit</button>}
          <ul className="plist">{list.map((p) => <ProposalRow key={p.id} p={p} />)}</ul>
        </>
      )}
    </section>
  );
}
function ProposalRow({ p }: { p: Proposal }) {
  const [idx, setIdx] = useState(0);
  const target: Target | undefined = p.options[idx];
  const s = getState();
  return (
    <li className={p.conflict ? 'conflict' : ''}>
      <div className="p-main">
        <span className="p-title"><SubjectChip id={p.subjectId} /> {p.title}</span>
        <span className="muted small">{p.detail}</span>
        {p.conflict && <span className="badge warn">Conflit : {p.conflict}</span>}
      </div>
      <div className="p-act">
        {p.options.length > 0 && (
          <select value={idx} onChange={(e) => setIdx(+e.target.value)} aria-label="Créneau proposé">
            {p.options.map((o, i) => <option key={o.key + i} value={i}>{o.label}</option>)}
          </select>
        )}
        <button className="btn small primary" disabled={!target} onClick={() => target && acceptProposal(p, target)}>Accepter</button>
        <button className="btn small" onClick={() => dismissProposal(p.id)}>Refuser</button>
      </div>
      <span hidden>{s.v}</span>
    </li>
  );
}

export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
export function Progress({ value, max, color }: { value: number; max: number; color?: string }) {
  return <div className="bar"><div style={{ width: pct(value, max) + '%', background: color }} /></div>;
}
export const dateLabel = (d?: string, status?: string) => (d ? fmtShort(d) + (status === 'indicatif' ? ' (indicatif)' : '') : 'date à définir');
