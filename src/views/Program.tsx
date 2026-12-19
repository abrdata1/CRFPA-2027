import { useState } from 'react';
import type { Course, Cycle, Mastery, Theme } from '../types';
import { useAppState } from '../store';
import { activeThemes, MASTERY_LABEL } from '../engine';
import { addCycle, addTheme, archiveTheme, deleteCourse, deleteCycle, markPastCoursesDone, moveThemeOrder, newCourse, renameCycle, setFiche, setFicheDate, setMastery, updateTheme, upsertCourse } from '../actions';
import { fmtShort, todayISO } from '../dates';
import { MasteryBadge, Modal, Progress, SubjectChip, dateLabel } from '../ui';

export default function Program() {
  const [tab, setTab] = useState<'themes' | 'courses'>('themes');
  return (
    <div className="stack">
      <div className="seg"><button className={tab === 'themes' ? 'on' : ''} onClick={() => setTab('themes')}>Thèmes par matière et cycle</button><button className={tab === 'courses' ? 'on' : ''} onClick={() => setTab('courses')}>Cours de prépa</button></div>
      {tab === 'themes' ? <Themes /> : <Courses />}
    </div>
  );
}

function Themes() {
  const s = useAppState();
  const subs = s.subjects.filter((x) => x.kind === 'juridique');
  const [sid, setSid] = useState(subs[0]?.id);
  const [q, setQ] = useState('');
  const sub = subs.find((x) => x.id === sid) ?? subs[0];
  const themes = activeThemes(s).filter((t) => t.subjectId === sub.id);
  const cycles = s.cycles.filter((c) => c.subjectId === sub.id).sort((a, b) => a.order - b.order);
  const archived = s.themes.filter((t) => t.archived && t.subjectId === sub.id);
  const [newCyc, setNewCyc] = useState('');
  const all = activeThemes(s);
  return (
    <>
      <div className="row wrap between">
        <div className="seg">{subs.map((x) => <button key={x.id} className={x.id === sub.id ? 'on' : ''} onClick={() => setSid(x.id)} style={x.id === sub.id ? { background: x.color } : undefined}>{x.short} <small>{activeThemes(s).filter((t) => t.subjectId === x.id && t.fiche).length}/{activeThemes(s).filter((t) => t.subjectId === x.id).length}</small></button>)}</div>
        <input className="search" placeholder="Rechercher un thème…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="muted small">{all.length} thèmes au total · {all.filter((t) => t.lecture).length} lus · {all.filter((t) => t.cours).length} abordés en cours · {all.filter((t) => t.fiche).length} fichés · {all.filter((t) => t.mastery === 'maitrise').length} maîtrisés</p>
      {cycles.map((c) => <CycleBlock key={c.id} cycle={c} themes={themes.filter((t) => t.cycleId === c.id)} q={q} cycles={cycles} />)}
      <div className="row">
        <input placeholder="Nom du nouveau cycle (facultatif)" value={newCyc} onChange={(e) => setNewCyc(e.target.value)} />
        <button className="btn" onClick={() => { addCycle(sub.id, newCyc); setNewCyc(''); }}>+ Ajouter un cycle</button>
      </div>
      {archived.length > 0 && (
        <details className="card"><summary>Thèmes supprimés ({archived.length}) — historique conservé</summary>
          <ul className="plain">{archived.map((t) => <li key={t.id} className="row between">{t.title}<button className="btn small" onClick={() => archiveTheme(t.id, false)}>Restaurer</button></li>)}</ul>
        </details>
      )}
    </>
  );
}

function CycleBlock({ cycle, themes, q, cycles }: { cycle: Cycle; themes: Theme[]; q: string; cycles: Cycle[] }) {
  const s = useAppState();
  const [title, setTitle] = useState('');
  const [rename, setRename] = useState<string | null>(null);
  const shown = themes.filter((t) => !q || t.title.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.order - b.order);
  const fiched = themes.filter((t) => t.fiche).length;
  const sub = s.subjects.find((x) => x.id === cycle.subjectId)!;
  if (q && !shown.length) return null;
  return (
    <details className="card cycle" open={!!q || themes.length > 0 && fiched < themes.length}>
      <summary>
        {rename === null ? <strong>{cycle.name}</strong> : <input autoFocus value={rename} onClick={(e) => e.preventDefault()} onChange={(e) => setRename(e.target.value)} onBlur={() => { if (rename.trim()) renameCycle(cycle.id, rename.trim()); setRename(null); }} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />}
        <span className="muted small">{fiched}/{themes.length} fichés</span>
        <Progress value={fiched} max={themes.length} color={sub.color} />
        <span className="row-actions" onClick={(e) => e.preventDefault()}>
          <button className="icon" title="Renommer le cycle" onClick={() => setRename(cycle.name)}>✎</button>
          {themes.length === 0 && <button className="icon" title="Supprimer le cycle vide" onClick={() => deleteCycle(cycle.id)}>🗑</button>}
        </span>
      </summary>
      <div className="th-head"><span>Thème</span><span title="Lecture">L</span><span title="Cours suivi">C</span><span title="Fiche terminée">F</span><span>Maîtrise</span><span /></div>
      {shown.map((t) => <ThemeRow key={t.id} t={t} cycles={cycles} />)}
      <form className="row add" onSubmit={(e) => { e.preventDefault(); if (title.trim()) { addTheme(cycle.subjectId, cycle.id, title.trim()); setTitle(''); } }}>
        <input placeholder="Ajouter un thème à ce cycle…" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button className="btn small">Ajouter</button>
      </form>
    </details>
  );
}

function ThemeRow({ t, cycles }: { t: Theme; cycles: Cycle[] }) {
  const s = useAppState();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(t.title);
  const [errs, setErrs] = useState(t.errors.join('\n'));
  const lateRem = t.reminders.filter((r) => !r.done && (r.planned ?? r.due) < todayISO()).length;
  return (
    <div className={'th' + (open ? ' open' : '')}>
      <div className="th-row">
        <button className="link left" onClick={() => setOpen(!open)}>{t.title}{lateRem > 0 && <span className="badge bad" title="Rappels en retard">{lateRem} en retard</span>}</button>
        <input type="checkbox" checked={t.lecture} onChange={(e) => updateTheme(t.id, { lecture: e.target.checked }, 'Lecture modifiée')} aria-label="Lecture effectuée" />
        <input type="checkbox" checked={t.cours} onChange={(e) => updateTheme(t.id, { cours: e.target.checked }, 'Cours modifié')} aria-label="Cours suivi" />
        <input type="checkbox" checked={t.fiche} onChange={(e) => setFiche(t.id, e.target.checked)} aria-label="Fiche terminée" />
        <select value={t.mastery} onChange={(e) => setMastery(t.id, e.target.value as Mastery)} className={'m-' + t.mastery}>{(Object.keys(MASTERY_LABEL) as Mastery[]).map((m) => <option key={m} value={m}>{MASTERY_LABEL[m]}</option>)}</select>
        <span />
      </div>
      {open && (
        <div className="th-detail">
          <div className="form">
            <label>Intitulé <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== t.title && updateTheme(t.id, { title: name.trim() }, 'Thème renommé')} /></label>
            <label>Cycle (le changement conserve tout l’historique)
              <select value={t.cycleId} onChange={(e) => updateTheme(t.id, { cycleId: e.target.value }, 'Thème déplacé de cycle')}>{cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </label>
            {t.fiche && <label>Date réelle du fichage <input type="date" value={t.ficheDate ?? ''} onChange={(e) => e.target.value && setFicheDate(t.id, e.target.value)} /></label>}
            <label>Erreurs identifiées (une par ligne) <textarea rows={3} value={errs} onChange={(e) => setErrs(e.target.value)} onBlur={() => updateTheme(t.id, { errors: errs.split('\n').map((x) => x.trim()).filter(Boolean) }, 'Erreurs modifiées')} /></label>
          </div>
          {t.reminders.length > 0 ? (
            <div className="rems">
              {t.reminders.map((r) => (
                <span key={r.offset} className={'rem ' + (r.done ? 'done' : (r.planned ?? r.due) < todayISO() ? 'late' : '')} title={r.rating ? MASTERY_LABEL[r.rating] : ''}>
                  J+{r.offset} · {fmtShort(r.due)}{r.planned && r.planned !== r.due ? ` → ${fmtShort(r.planned)}` : ''} {r.done ? '✓ ' + (r.rating ? MASTERY_LABEL[r.rating] : '') : ''}
                </span>
              ))}
            </div>
          ) : <p className="muted small">Les 5 rappels (J+1, J+7, J+14, J+21, J+30) sont créés dès que la fiche est terminée.</p>}
          <div className="row wrap">
            <button className="btn small" onClick={() => moveThemeOrder(t.id, -1)}>↑ Monter</button>
            <button className="btn small" onClick={() => moveThemeOrder(t.id, 1)}>↓ Descendre</button>
            <button className="btn small danger" onClick={() => confirm('Supprimer ce thème ? Son historique est conservé et il pourra être restauré.') && archiveTheme(t.id)}>Supprimer</button>
            <span className="muted small">Identifiant stable : {t.id}{s.v ? '' : ''}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ cours de prépa */
function Courses() {
  const s = useAppState();
  const [edit, setEdit] = useState<Course | null>(null);
  const list = [...s.courses].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
  const past = s.courses.filter((c) => c.date && c.date < todayISO() && !c.done).length;
  return (
    <>
      <div className="row wrap">
        <button className="btn primary" onClick={() => setEdit(newCourse({ subjectId: s.subjects[0].id, title: '' }))}>+ Ajouter un cours</button>
        {past > 0 && <button className="btn" onClick={() => confirm(`Marquer ${past} cours passé(s) comme suivis (leurs thèmes seront proposés au fichage) ?`) && markPastCoursesDone()}>Marquer les {past} cours passés comme suivis</button>}
      </div>
      <p className="muted small">Chaque cours est associé à une matière, un cycle et des thèmes. Date <span className="badge warn">indicative</span> = issue d’un programme prévisionnel ; confirmée = calendrier officiel.</p>
      <div className="card">
        {list.length === 0 && <p className="muted">Aucun cours. Importez le calendrier de votre prépa ou ajoutez-les à la main.</p>}
        <table className="tbl"><tbody>
          {list.map((c) => (
            <tr key={c.id} className={c.done ? 'done' : ''}>
              <td className="nowrap">{dateLabel(c.date, c.dateStatus)}{c.start && <><br /><span className="muted small">{c.start}{c.end ? '–' + c.end : ''}</span></>}</td>
              <td><SubjectChip id={c.subjectId} /> {c.title}<br /><span className="muted small">{s.cycles.find((x) => x.id === c.cycleId)?.name ?? 'cycle ?'} · {c.themeIds.length} thème(s){c.done ? ' · terminé' : ''}</span></td>
              <td className="right"><button className="btn small" onClick={() => setEdit(c)}>Modifier</button></td>
            </tr>
          ))}
        </tbody></table>
      </div>
      {edit && <CourseEditor c={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function CourseEditor({ c, onClose }: { c: Course; onClose: () => void }) {
  const s = useAppState();
  const [f, setF] = useState<Course>(c);
  const cyc = s.cycles.filter((x) => x.subjectId === f.subjectId);
  const pool = activeThemes(s).filter((t) => t.subjectId === f.subjectId && (!f.cycleId || t.cycleId === f.cycleId));
  const set = (p: Partial<Course>) => setF({ ...f, ...p });
  const exists = s.courses.some((x) => x.id === c.id);
  return (
    <Modal title={exists ? 'Modifier le cours' : 'Nouveau cours'} onClose={onClose} wide>
      <div className="form">
        <label>Intitulé <input value={f.title} onChange={(e) => set({ title: e.target.value })} /></label>
        <label>Matière <select value={f.subjectId} onChange={(e) => set({ subjectId: e.target.value, cycleId: '', themeIds: [] })}>{s.subjects.filter((x) => x.kind === 'juridique').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>Cycle <select value={f.cycleId} onChange={(e) => set({ cycleId: e.target.value })}><option value="">—</option>{cyc.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>Date <input type="date" value={f.date ?? ''} onChange={(e) => set({ date: e.target.value || undefined })} /></label>
        <label>Statut de la date <select value={f.dateStatus} onChange={(e) => set({ dateStatus: e.target.value as Course['dateStatus'] })}><option value="indicatif">Indicative (programme prévisionnel)</option><option value="confirme">Confirmée</option></select></label>
        <label>Début <input type="time" value={f.start ?? ''} onChange={(e) => set({ start: e.target.value || undefined })} /></label>
        <label>Fin <input type="time" value={f.end ?? ''} onChange={(e) => set({ end: e.target.value || undefined })} /></label>
      </div>
      <h4>Thèmes abordés</h4>
      <div className="checklist">
        {pool.map((t) => <label key={t.id}><input type="checkbox" checked={f.themeIds.includes(t.id)} onChange={(e) => set({ themeIds: e.target.checked ? [...f.themeIds, t.id] : f.themeIds.filter((i) => i !== t.id) })} /> {t.title}</label>)}
        {!pool.length && <p className="muted">Choisissez un cycle contenant des thèmes.</p>}
      </div>
      <div className="row end">
        {exists && <button className="btn danger" onClick={() => { deleteCourse(c.id); onClose(); }}>Supprimer</button>}
        <button className="btn" onClick={onClose}>Annuler</button>
        <button className="btn primary" disabled={!f.title.trim()} onClick={() => { upsertCourse({ ...f, title: f.title.trim() }); onClose(); }}>Enregistrer</button>
      </div>
    </Modal>
  );
}
