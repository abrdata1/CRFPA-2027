import { useMemo, useRef, useState } from 'react';
import { useAppState } from '../store';
import { CSV_TEMPLATE, analyze, applyImport, applyWeeks, parseWeeks, type WeekBlock, defaultSelection, detectStatus, extract, findCycle, readFile, textToDoc, type ApplyResult, type ImportItem, type RawDoc } from '../importer';
import { loadDemo } from '../actions';
import { computeProposals } from '../engine';
import type { DateStatus } from '../types';
import type { View } from '../App';

const KIND_LABEL: Record<string, string> = { theme: 'Thème', course: 'Cours', exam: 'Épreuve', correction: 'Correction' };

export default function ImportView({ go }: { go: (v: View) => void }) {
  const s = useAppState();
  const [items, setItems] = useState<ImportItem[]>([]);
  const [names, setNames] = useState<string[]>([]);
  const [mode, setMode] = useState<'auto' | DateStatus>('auto');
  const [filter, setFilter] = useState<'all' | 'check' | 'new' | 'existing'>('all');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [paste, setPaste] = useState('');
  const [result, setResult] = useState<ApplyResult | null>(null);
  const [docs, setDocs] = useState<RawDoc[]>([]);
  const inp = useRef<HTMLInputElement>(null);
  const [weeks, setWeeks] = useState<WeekBlock[]>([]);
  const [applyW, setApplyW] = useState(true);
  const [weeksApplied, setWeeksApplied] = useState(0);

  const an = useMemo(() => analyze(items, s), [items, s]);

  const build = (ds: RawDoc[], m: 'auto' | DateStatus) => {
    const all = ds.flatMap((d) => extract(d, s.subjects, m === 'auto' ? detectStatus(d) : m));
    setItems(defaultSelection(all, s));
  };
  const addDocs = (nd: RawDoc[]) => {
    const ds = [...docs, ...nd];
    setDocs(ds); setNames(ds.map((d) => d.name)); build(ds, mode); setResult(null);
    setWeeks(ds.flatMap((d) => parseWeeks(d, s)));
  };
  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(''); setBusy('Lecture des fichiers…');
    try {
      const nd: RawDoc[] = [];
      for (const f of Array.from(files)) nd.push(await readFile(f));
      addDocs(nd);
    } catch (e: any) { setError('Lecture impossible : ' + (e?.message ?? e)); }
    setBusy('');
    if (inp.current) inp.current.value = '';
  };
  const upd = (id: string, p: Partial<ImportItem>) => setItems((l) => l.map((i) => (i.id === id ? { ...i, ...p } : i)));
  const reset = () => { setItems([]); setDocs([]); setNames([]); setResult(null); setWeeks([]); };

  const cycleNames = useMemo(() => [...new Set(s.cycles.map((c) => c.name))], [s.cycles]);
  const rows = items.filter((i) => {
    const f = an.flags.get(i.id) ?? [];
    const isEx = an.existing.has(i.id);
    if (filter === 'check') return f.some((x) => !x.startsWith('existant')) ;
    if (filter === 'new') return !isEx;
    if (filter === 'existing') return isEx;
    return true;
  });
  const sel = items.filter((i) => i.selected && i.subjectId);
  const counts = {
    themesNew: sel.filter((i) => i.kind === 'theme' && !an.existing.has(i.id)).length,
    themesEx: sel.filter((i) => i.kind === 'theme' && an.existing.has(i.id)).length,
    courses: sel.filter((i) => i.kind === 'course').length,
    exams: sel.filter((i) => i.kind === 'exam').length,
    check: items.filter((i) => (an.flags.get(i.id) ?? []).some((x) => !x.startsWith('existant'))).length,
  };

  const validate = () => {
    const r = applyImport(items, names.join(', '));
    const okW = weeks.filter((b) => !b.error);
    if (applyW && okW.length) applyWeeks(okW);
    setWeeksApplied(applyW ? okW.length : 0);
    setResult(r); setItems([]); setDocs([]); setWeeks([]);
  };

  if (result) {
    const nProps = computeProposals(s).length;
    return (
      <div className="stack">
        <section className="card ok-card">
          <h2>Programme importé et validé</h2>
          <p><strong>{result.themesAdded}</strong> nouveau(x) thème(s) · <strong>{result.themesKept}</strong> thème(s) déjà connu(s) (identifiants et progression conservés) · {result.courses} cours · {result.exams} épreuve(s).{weeksApplied > 0 && <> Semaines types A/B/constante mises à jour ({weeksApplied} blocs).</>}</p>
          <p>{nProps > 0 ? `${nProps} proposition(s) de séances vous attendent dans le planning (rien n’est appliqué sans votre accord).` : 'Le planning proposera les fiches dès que vos cours seront marqués comme terminés.'}</p>
          <div className="row wrap">
            <button className="btn primary" onClick={() => go('planning')}>Voir le planning et les propositions</button>
            <button className="btn" onClick={() => go('program')}>Vérifier le programme</button>
            <button className="btn" onClick={() => setResult(null)}>Importer un autre fichier</button>
          </div>
          <p className="muted small">Astuce : si vous commencez en cours d’année, l’onglet Programme → Cours de prépa permet de marquer d’un coup les cours déjà passés comme suivis.</p>
        </section>
      </div>
    );
  }

  return (
    <div className="stack">
      <section className="card">
        <h2>Importer mon programme</h2>
        <ol className="steps small">
          <li>Importez vos fichiers (PDF ou Excel/CSV) — ils sont lus dans votre navigateur, rien n’est envoyé.</li>
          <li>Les matières, cycles, thèmes et dates sont extraits automatiquement.</li>
          <li>Vérifiez, corrigez, complétez : <strong>rien n’est intégré sans votre validation</strong>.</li>
        </ol>
        <div className="row wrap">
          <input ref={inp} type="file" multiple accept=".pdf,.xlsx,.xls,.xlsm,.csv,.ods,.txt" hidden onChange={(e) => onFiles(e.target.files)} />
          <button className="btn primary" onClick={() => inp.current?.click()}>Choisir des fichiers PDF / Excel…</button>
          <label className="inline">Les dates des fichiers sont
            <select value={mode} onChange={(e) => { const m = e.target.value as any; setMode(m); if (docs.length) build(docs, m); }}>
              <option value="auto">détectées automatiquement</option><option value="indicatif">indicatives (programme prévisionnel)</option><option value="confirme">confirmées (calendrier officiel)</option>
            </select>
          </label>
        </div>
        <details className="small"><summary>Coller du texte, ou utiliser un modèle Excel/CSV</summary>
          <textarea rows={6} placeholder="Collez ici le texte de votre programme (une ligne par thème, titres « Droit administratif », « Cycle 2 »…)" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <div className="row wrap">
            <button className="btn small" disabled={!paste.trim()} onClick={() => { addDocs([textToDoc('texte collé', paste)]); setPaste(''); }}>Analyser le texte</button>
            <button className="btn small" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + CSV_TEMPLATE], { type: 'text/csv' })); a.download = 'modele-programme.csv'; a.click(); }}>Télécharger le modèle CSV</button>
            <button className="btn small" onClick={loadDemo}>Charger un exemple de programme</button>
          </div>
        </details>
        {busy && <p className="muted">{busy}</p>}
        {error && <p className="error">{error}</p>}
      </section>

      {weeks.length > 0 && (
        <section className="card">
          <h3>Semaines types détectées</h3>
          {(['A', 'B', 'C'] as const).map((t) => { const l = weeks.filter((b) => b.tpl === t); return l.length ? <p key={t} className="small"><strong>{t === 'C' ? 'Semaine constante' : 'Semaine ' + t}</strong> : {l.filter((b) => !b.error).length} bloc(s) valides{l.some((b) => b.error) ? `, ${l.filter((b) => b.error).length} à corriger dans le fichier` : ''}</p> : null; })}
          {weeks.filter((b) => b.error).map((b, i) => <p key={i} className="small"><span className="badge bad">ignoré</span> {b.line} — {b.error}</p>)}
          <label className="check"><input type="checkbox" checked={applyW} onChange={(e) => setApplyW(e.target.checked)} /> Remplacer mes semaines types à la validation (à partir d’aujourd’hui ; le passé et les tâches réalisées sont conservés, sauvegarde automatique avant)</label>
          {items.length === 0 && <div className="row end"><button className="btn primary" disabled={!applyW || !weeks.some((b) => !b.error)} onClick={() => { const ok = weeks.filter((b) => !b.error); applyWeeks(ok); setWeeksApplied(ok.length); setWeeks([]); setResult({ themesAdded: 0, themesKept: 0, courses: 0, exams: 0 }); }}>Remplacer mes semaines types</button></div>}
        </section>
      )}

      {items.length > 0 && (
        <section className="card">
          <header className="card-h">
            <h3>Vérification des données extraites</h3>
            <button className="btn small" onClick={reset}>Annuler l’import</button>
          </header>
          <p className="muted small">Source : {names.join(', ')}. L’extraction automatique est une aide : relisez-la. Les dates absentes ne sont <strong>jamais</strong> inventées ; les lignes douteuses sont décochées.</p>
          <div className="summary">
            <span className="badge ok">{counts.themesNew} nouveau(x) thème(s)</span>
            <span className="badge">{counts.themesEx} déjà connu(s)</span>
            <span className="badge">{counts.courses} cours</span>
            <span className="badge">{counts.exams} épreuve(s)</span>
            {counts.check > 0 && <span className="badge warn">{counts.check} à vérifier</span>}
          </div>
          <div className="row wrap between">
            <div className="seg">{(['all', 'check', 'new', 'existing'] as const).map((f) => <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{{ all: 'Tout', check: 'À vérifier', new: 'Nouveaux', existing: 'Déjà connus' }[f]}</button>)}</div>
            <div className="row">
              <button className="btn small" onClick={() => setItems((l) => l.map((i) => ({ ...i, selected: i.subjectId !== '' && !an.blocking.has(i.id) })))}>Cocher tout ce qui est propre</button>
              <button className="btn small" onClick={() => setItems((l) => l.map((i) => ({ ...i, selected: false })))}>Tout décocher</button>
            </div>
          </div>
          <datalist id="cycle-names">{cycleNames.map((c) => <option key={c} value={c} />)}</datalist>
          <div className="tbl-wrap">
            <table className="tbl imp">
              <thead><tr><th /><th>Type</th><th>Matière</th><th>Cycle</th><th>Intitulé</th><th>Date</th><th>Contrôle</th></tr></thead>
              <tbody>
                {rows.map((i) => {
                  const flags = an.flags.get(i.id) ?? [];
                  const bad = an.blocking.has(i.id);
                  const diffCycle = flags.includes('cycle différent de l’existant');
                  return (
                    <tr key={i.id} className={(i.selected ? '' : 'off ') + (bad ? 'bad' : '')}>
                      <td><input type="checkbox" checked={i.selected} disabled={!i.subjectId} onChange={(e) => upd(i.id, { selected: e.target.checked })} /></td>
                      <td><select value={i.kind} onChange={(e) => upd(i.id, { kind: e.target.value as any })}>{Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                      <td><select value={i.subjectId} onChange={(e) => upd(i.id, { subjectId: e.target.value, selected: !!e.target.value })}><option value="">— ?</option>{s.subjects.map((x) => <option key={x.id} value={x.id}>{x.short}</option>)}</select></td>
                      <td><input list="cycle-names" value={i.cycleLabel} onChange={(e) => upd(i.id, { cycleLabel: e.target.value })} placeholder="Cycle ?" /></td>
                      <td><input value={i.title} onChange={(e) => upd(i.id, { title: e.target.value })} /></td>
                      <td className="nowrap">
                        {i.kind !== 'theme' && (
                          <>
                            <input type="date" value={i.date ?? ''} onChange={(e) => upd(i.id, { date: e.target.value || undefined, dateRaw: e.target.value ? undefined : i.dateRaw })} />
                            <select value={i.dateStatus} onChange={(e) => upd(i.id, { dateStatus: e.target.value as DateStatus })} title="Programme indicatif ou calendrier confirmé"><option value="indicatif">indicatif</option><option value="confirme">confirmé</option></select>
                          </>
                        )}
                      </td>
                      <td className="flags">
                        {flags.map((f) => <span key={f} className={'badge ' + (f.startsWith('existant') ? '' : bad ? 'bad' : 'warn')}>{f}</span>)}
                        {diffCycle && <label className="small"><input type="checkbox" checked={!!i.moveCycle} onChange={(e) => upd(i.id, { moveCycle: e.target.checked })} /> déplacer vers « {i.cycleLabel} »{findCycle(s, i.subjectId, i.cycleLabel) ? '' : ' (nouveau)'}</label>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {an.absent.length > 0 && (
            <details className="small"><summary>{an.absent.length} thème(s) déjà enregistrés ne figurent pas dans ce fichier : ils sont <strong>conservés</strong> avec leur progression</summary>
              <ul className="plain">{an.absent.map((a) => <li key={a.id}>{a.title}</li>)}</ul>
            </details>
          )}
          <div className="row end sticky-actions">
            <button className="btn" onClick={reset}>Annuler</button>
            <button className="btn primary" disabled={!sel.length} onClick={validate}>Valider et intégrer {sel.length} élément(s)</button>
          </div>
        </section>
      )}

      {s.importLog.length > 0 && (
        <details className="card small"><summary>Historique des imports ({s.importLog.length})</summary>
          <ul className="plain">{[...s.importLog].reverse().map((l) => <li key={l.ts}>{new Date(l.ts).toLocaleString('fr-FR')} — {l.name} : {l.added} ajouté(s), {l.existing} déjà connu(s)</li>)}</ul>
        </details>
      )}
    </div>
  );
}
