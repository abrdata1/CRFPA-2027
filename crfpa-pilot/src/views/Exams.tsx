import { useMemo, useState } from 'react';
import type { Exam } from '../types';
import { useAppState } from '../store';
import { activeThemes, gradeStats } from '../engine';
import { deleteExam, newExam, setSubject, upsertExam } from '../actions';
import { fmtShort } from '../dates';
import { Modal, SubjectChip, dateLabel } from '../ui';

const KIND = { juridique: 'Épreuve juridique', synthese: 'Note de synthèse', supp: 'Épreuve supplémentaire' } as const;
const fmt = (n: number | null) => (n === null ? '—' : n.toFixed(2).replace('.', ',') + '/20');

function Spark({ pts, color }: { pts: number[]; color: string }) {
  if (pts.length < 2) return <span className="muted small">{pts.length ? '1 note' : '—'}</span>;
  const w = 90, h = 26;
  const xs = (i: number) => (i / (pts.length - 1)) * (w - 4) + 2;
  const ys = (v: number) => h - 3 - (Math.max(0, Math.min(20, v)) / 20) * (h - 6);
  return <svg width={w} height={h} aria-label="Évolution des notes"><polyline fill="none" stroke={color} strokeWidth="2" points={pts.map((v, i) => `${xs(i)},${ys(v)}`).join(' ')} />{pts.map((v, i) => <circle key={i} cx={xs(i)} cy={ys(v)} r="2.5" fill={color} />)}</svg>;
}

export default function Exams() {
  const s = useAppState();
  const st = useMemo(() => gradeStats(s), [s]);
  const [edit, setEdit] = useState<Exam | null>(null);
  const [filter, setFilter] = useState('all');
  const list = [...s.exams].filter((e) => filter === 'all' || e.subjectId === filter).sort((a, b) => (b.date ?? '9999').localeCompare(a.date ?? '9999'));
  const syn = s.subjects.find((x) => x.kind === 'synthese')!;
  return (
    <div className="stack">
      <section className="card">
        <header className="card-h"><h3>Notes et moyennes</h3><span className="badge info">{st.count} épreuve{st.count > 1 ? 's' : ''} réalisée{st.count > 1 ? 's' : ''}</span></header>
        <div className="avg-grid">
          {st.bySubject.map((b) => (
            <div key={b.id} className="avg">
              <span className="chip" style={{ background: b.color + '22', color: b.color }}>{b.name}</span>
              <strong>{fmt(b.avg)}</strong>
              <span className="muted small">{b.n} note{b.n > 1 ? 's' : ''} · coef. <input className="coef" type="number" min={0} step={0.5} value={b.coef} onChange={(e) => setSubject(b.id, { coef: Math.max(0, +e.target.value) })} /></span>
              <Spark pts={b.series.map((x) => x.grade)} color={b.color} />
            </div>
          ))}
          <div className="avg total"><span>Moyenne générale pondérée</span><strong>{fmt(st.general)}</strong>{st.provisional && <span className="badge warn">provisoire : une matière n’a pas encore de note</span>}</div>
        </div>
        {st.errors.length > 0 && (
          <><h4>Erreurs récurrentes</h4><div className="row wrap">{st.errors.slice(0, 12).map((e) => <span key={e.label} className={'badge ' + (e.n > 1 ? 'bad' : '')}>{e.label} ×{e.n}</span>)}</div></>
        )}
      </section>

      <div className="row wrap between">
        <div className="seg">
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>Toutes</button>
          {s.subjects.map((x) => <button key={x.id} className={filter === x.id ? 'on' : ''} onClick={() => setFilter(x.id)}>{x.short}</button>)}
        </div>
        <div className="row">
          <button className="btn" onClick={() => setEdit(newExam({ kind: 'synthese', subjectId: syn.id, title: 'Note de synthèse n°' + (s.exams.filter((e) => e.kind === 'synthese').length + 1) }))}>+ Note de synthèse</button>
          <button className="btn primary" onClick={() => setEdit(newExam({ kind: 'supp', subjectId: s.subjects[0].id, title: '' }))}>+ Épreuve</button>
        </div>
      </div>
      <p className="muted small">Une épreuve principale est rattachée à un cycle entier (une épreuve et une correction par cycle, pas par thème). Ajoutez autant d’épreuves supplémentaires que vous le souhaitez.</p>

      <div className="card">
        {list.length === 0 && <p className="muted">Aucune épreuve enregistrée.</p>}
        <table className="tbl"><tbody>
          {list.map((e) => (
            <tr key={e.id}>
              <td className="nowrap">{dateLabel(e.date, e.dateStatus)}</td>
              <td><SubjectChip id={e.subjectId} /> <strong>{e.title}</strong> <span className="badge">{e.main ? 'principale · ' : ''}{KIND[e.kind]}</span><br />
                <span className="muted small">{s.cycles.find((c) => c.id === e.cycleId)?.name ?? (e.kind === 'synthese' ? 'suivi indépendant' : 'sans cycle')} · {e.done ? 'réalisée' : 'à faire'} · correction {e.correctionDone ? 'faite' : e.correctionDate ? 'prévue le ' + fmtShort(e.correctionDate) + (e.correctionStatus === 'indicatif' ? ' (indicatif)' : '') : 'à faire'}{e.errors.length ? ` · ${e.errors.length} erreur(s)` : ''}</span></td>
              <td className="right nowrap"><strong>{typeof e.grade === 'number' ? e.grade.toString().replace('.', ',') + '/20' : '—'}</strong><br /><button className="btn small" onClick={() => setEdit(e)}>Modifier</button></td>
            </tr>
          ))}
        </tbody></table>
      </div>
      {edit && <ExamEditor e={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ExamEditor({ e, onClose }: { e: Exam; onClose: () => void }) {
  const s = useAppState();
  const [f, setF] = useState<Exam>(e);
  const [errs, setErrs] = useState(e.errors.join('\n'));
  const set = (p: Partial<Exam>) => setF({ ...f, ...p });
  const exists = s.exams.some((x) => x.id === e.id);
  const isSyn = f.kind === 'synthese';
  const cycles = s.cycles.filter((c) => c.subjectId === f.subjectId).sort((a, b) => a.order - b.order);
  const pool = activeThemes(s).filter((t) => t.subjectId === f.subjectId && (!f.cycleId || t.cycleId === f.cycleId));
  const save = () => {
    const themeIds = f.main && f.cycleId ? activeThemes(s).filter((t) => t.cycleId === f.cycleId).map((t) => t.id) : f.themeIds;
    upsertExam({ ...f, title: f.title.trim() || KIND[f.kind], themeIds, errors: errs.split('\n').map((x) => x.trim()).filter(Boolean), grade: f.grade === undefined || Number.isNaN(f.grade as number) ? null : f.grade, cycleId: isSyn ? '' : f.cycleId });
    onClose();
  };
  return (
    <Modal title={exists ? 'Modifier l’épreuve' : 'Nouvelle épreuve'} onClose={onClose} wide>
      <div className="form">
        <label>Intitulé / sujet <input value={f.title} onChange={(x) => set({ title: x.target.value })} /></label>
        <label>Type
          <select value={f.kind} onChange={(x) => { const kind = x.target.value as Exam['kind']; const syn = s.subjects.find((q) => q.kind === 'synthese')!; set({ kind, main: kind === 'juridique', subjectId: kind === 'synthese' ? syn.id : f.subjectId === syn.id ? s.subjects[0].id : f.subjectId, cycleId: kind === 'synthese' ? '' : f.cycleId }); }}>
            {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {!isSyn && <label>Matière <select value={f.subjectId} onChange={(x) => set({ subjectId: x.target.value, cycleId: '', themeIds: [] })}>{s.subjects.filter((q) => q.kind === 'juridique').map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}</select></label>}
        {!isSyn && <label>Cycle <select value={f.cycleId} onChange={(x) => set({ cycleId: x.target.value, themeIds: [] })}><option value="">—</option>{cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        {!isSyn && <label className="check"><input type="checkbox" checked={f.main} onChange={(x) => set({ main: x.target.checked })} /> Épreuve principale du cycle (porte sur tous ses thèmes)</label>}
        <label>Date <input type="date" value={f.date ?? ''} onChange={(x) => set({ date: x.target.value || undefined })} /></label>
        <label>Statut de la date <select value={f.dateStatus} onChange={(x) => set({ dateStatus: x.target.value as Exam['dateStatus'] })}><option value="indicatif">Indicative</option><option value="confirme">Confirmée</option></select></label>
        <label>Heure <input type="time" value={f.start ?? ''} onChange={(x) => set({ start: x.target.value || undefined })} /></label>
        <label>Durée (min) <input type="number" min={0} step={15} value={f.durationMin ?? ''} onChange={(x) => set({ durationMin: x.target.value ? +x.target.value : undefined })} /></label>
        <label>Note sur 20 <input type="number" min={0} max={20} step={0.25} value={f.grade ?? ''} onChange={(x) => set({ grade: x.target.value === '' ? null : Math.min(20, Math.max(0, +x.target.value)) })} /></label>
        <label className="check"><input type="checkbox" checked={f.done} onChange={(x) => set({ done: x.target.checked })} /> Épreuve réalisée</label>
        <label>Correction collective prévue le <input type="date" value={f.correctionDate ?? ''} onChange={(x) => set({ correctionDate: x.target.value || undefined })} /></label>
        <label>Statut de la date de correction <select value={f.correctionStatus} onChange={(x) => set({ correctionStatus: x.target.value as Exam['correctionStatus'] })}><option value="indicatif">Indicative</option><option value="confirme">Confirmée</option></select></label>
        <label className="check"><input type="checkbox" checked={f.correctionDone} onChange={(x) => set({ correctionDone: x.target.checked })} /> Correction effectuée</label>
        <label className="check"><input type="checkbox" checked={f.errorsReworked} onChange={(x) => set({ errorsReworked: x.target.checked })} /> Erreurs reprises</label>
        <label className="check"><input type="checkbox" checked={f.annotationsDone} onChange={(x) => set({ annotationsDone: x.target.checked })} /> Annotations du correcteur analysées</label>
        <label className="wide-field">{isSyn ? 'Erreurs méthodologiques' : 'Erreurs identifiées'} (une par ligne)<textarea rows={3} value={errs} onChange={(x) => setErrs(x.target.value)} /></label>
      </div>
      {!isSyn && pool.length > 0 && (
        <>
          {!(f.main && f.cycleId) && <><h4>Thèmes concernés</h4><div className="checklist">{pool.map((t) => <label key={t.id}><input type="checkbox" checked={f.themeIds.includes(t.id)} onChange={(x) => set({ themeIds: x.target.checked ? [...f.themeIds, t.id] : f.themeIds.filter((i) => i !== t.id) })} /> {t.title}</label>)}</div></>}
          <h4>Thèmes à retravailler</h4>
          <div className="checklist">{pool.map((t) => <label key={t.id}><input type="checkbox" checked={f.reworkThemeIds.includes(t.id)} onChange={(x) => set({ reworkThemeIds: x.target.checked ? [...f.reworkThemeIds, t.id] : f.reworkThemeIds.filter((i) => i !== t.id) })} /> {t.title}</label>)}</div>
        </>
      )}
      <div className="row end">
        {exists && <button className="btn danger" onClick={() => { deleteExam(e.id); onClose(); }}>Supprimer</button>}
        <button className="btn" onClick={onClose}>Annuler</button>
        <button className="btn primary" onClick={save}>Enregistrer</button>
      </div>
    </Modal>
  );
}
