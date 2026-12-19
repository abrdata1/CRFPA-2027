import { useMemo, useState } from 'react';
import { useAppState } from '../store';
import { activeThemes, buildPlan, computeProposals, coverage, dayTaskCount, typeOf } from '../engine';
import { diffDays, endTime, fmtLong, fmtShort, greeting, todayISO } from '../dates';
import { loadDemo, setSettings } from '../actions';
import { Progress, Proposals, SubjectChip, TaskRow, useTaskActions } from '../ui';
import type { View } from '../App';

function NameEditor() {
  const s = useAppState();
  const [v, setV] = useState(s.settings.firstName);
  const [edit, setEdit] = useState(false);
  if (!edit) return <button className="link" onClick={() => setEdit(true)} title="Modifier le prénom">{s.settings.firstName || 'votre prénom'} ✎</button>;
  return (
    <input autoFocus className="inline-input" value={v} placeholder="Prénom" onChange={(e) => setV(e.target.value)}
      onBlur={() => { setSettings({ firstName: v.trim() }); setEdit(false); }} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
  );
}

export default function Home({ go }: { go: (v: View) => void }) {
  const s = useAppState();
  const today = todayISO();
  const plan = useMemo(() => buildPlan(s, today, today), [s, today]);
  const proposals = useMemo(() => computeProposals(s), [s]);
  const cov = useMemo(() => coverage(s), [s]);
  const { toggle, completeBlock, modals } = useTaskActions();
  const insts = plan.days.get(today) ?? [];
  const loose = plan.loose.get(today) ?? [];
  const { planned, done } = dayTaskCount(insts);
  const themes = activeThemes(s);
  const mastered = themes.filter((t) => t.mastery === 'maitrise').length;
  const days = diffDays(today, s.settings.examDate);

  return (
    <div className="stack">
      <h1>{greeting()} <NameEditor /></h1>
      <p className="muted" style={{ marginTop: -8 }}>{fmtLong(today)}</p>

      <div className="stats">
        <div className="stat"><span className="stat-n">{days >= 0 ? days : 0}</span><span className="stat-l">jour{days > 1 ? 's' : ''} avant le concours</span><span className="muted small">{fmtShort(s.settings.examDate)}</span></div>
        <div className="stat"><span className="stat-n">{mastered}<small> / {themes.length}</small></span><span className="stat-l">thèmes maîtrisés</span><Progress value={mastered} max={themes.length} /><span className="muted small">{cov.fiched} fichés</span></div>
        <div className="stat"><span className="stat-n">{done}<small> / {planned}</small></span><span className="stat-l">tâches du jour réalisées</span><Progress value={done} max={planned} /></div>
      </div>

      {themes.length === 0 && (
        <section className="card onboarding">
          <h3>Pour commencer</h3>
          <ol>
            <li><strong>Importez le programme de votre prépa</strong> (PDF ou Excel) : matières, cycles, thèmes, dates de cours et d’épreuves sont préremplis, vous vérifiez avant de valider.</li>
            <li><strong>Adaptez vos semaines types</strong> A et B (onglet Planning → Semaines types).</li>
            <li><strong>Suivez vos cours</strong> : à chaque cours terminé, l’application propose les fiches à faire dans vos créneaux libres.</li>
          </ol>
          <div className="row wrap">
            <button className="btn primary" onClick={() => go('import')}>Importer mon programme</button>
            <button className="btn" onClick={() => go('program')}>Saisir manuellement</button>
            <button className="btn" onClick={loadDemo}>Charger un exemple</button>
          </div>
        </section>
      )}

      {themes.length > 0 && cov.remaining > 0 && (
        <section className={'card cov ' + cov.status}>
          <header className="card-h"><h3>Première couverture du programme</h3><span className={'badge ' + (cov.status === 'ok' ? 'ok' : cov.status === 'tendu' ? 'warn' : 'bad')}>{cov.status === 'ok' ? 'Rythme tenable' : cov.status === 'tendu' ? 'Rythme tendu' : 'Retard probable'}</span></header>
          <p>
            <strong>{cov.remaining}</strong> thème{cov.remaining > 1 ? 's' : ''} restant{cov.remaining > 1 ? 's' : ''} à ficher avant le {fmtShort(s.settings.deadlineP1)} ({cov.daysLeft} j) : il faut environ <strong>{cov.perWeek.toFixed(1)}</strong> fiches par semaine
            (rythme actuel : {cov.recentPerWeek.toFixed(1)}).
          </p>
          {cov.status === 'retard' && <p className="small">Il manque environ {Math.round(cov.deficitMinutes / 60)} h de fichage : ajoutez ≈ {cov.extraBlocksPerWeek} bloc(s) de 2 h par semaine, avancez la date limite ou autorisez le rattrapage le week-end (Réglages).</p>}
        </section>
      )}

      <Proposals list={proposals} compact />

      <section className="card">
        <header className="card-h"><h3>Planning du jour</h3><button className="btn small" onClick={() => go('planning')}>Ouvrir le planning</button></header>
        {loose.length > 0 && (
          <div className="loose">
            {loose.map((t) => <div key={t.key}><span className="badge info">sans créneau</span> {t.label} {t.status === 'indicatif' && <span className="badge warn">indicatif</span>}</div>)}
          </div>
        )}
        {insts.length === 0 && loose.length === 0 && <p className="muted">Aucun bloc aujourd’hui (week-end libre par défaut). Profitez-en !</p>}
        <ul className="day-list">
          {insts.map((b) => {
            const sub = s.subjects.find((x) => x.id === b.subjectId);
            const empty = b.tasks.length === 0;
            const allDone = b.tasks.length > 0 && b.tasks.every((t) => t.done);
            return (
              <li key={b.key} className={'dl-block' + (allDone ? ' done' : '') + (b.type === 'pause' || b.type === 'repos' ? ' rest' : '')} style={{ borderLeftColor: sub?.color ?? 'var(--line)' }}>
                <div className="dl-time">{b.start}<br /><span className="muted">{endTime(b.start, b.duration)}</span></div>
                <div className="dl-body">
                  <div className="dl-head"><strong>{b.label || typeOf(s, b.type).label}</strong> <SubjectChip id={b.subjectId} />{b.fixed && <span className="badge" title="Bloc fixe">fixe</span>}</div>
                  {empty && <span className="muted small">Créneau libre</span>}
                  {b.tasks.map((t) => <TaskRow key={t.key} t={t} date={today} inst={b} toggle={toggle} />)}
                </div>
                {!empty && !allDone && <button className="btn small" onClick={() => completeBlock(b)}>Terminé</button>}
              </li>
            );
          })}
        </ul>
      </section>
      {modals}
    </div>
  );
}
