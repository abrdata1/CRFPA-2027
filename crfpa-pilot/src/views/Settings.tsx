import { useRef, useState } from 'react';
import { useAppState, exportJSON, importJSON, listBackups, resetAll, restoreBackup } from '../store';
import { setSettings, setSubject, resetDismissed } from '../actions';
import { act } from '../store';
import { uid, mondayOf, dow } from '../dates';

export default function Settings() {
  const s = useAppState();
  const st = s.settings;
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const [typeName, setTypeName] = useState('');
  const backups = listBackups();
  const dl = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([exportJSON()], { type: 'application/json' }));
    a.download = `crfpa-pilot-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  return (
    <div className="stack">
      <section className="card">
        <h3>Profil et calendrier</h3>
        <div className="form">
          <label>Prénom <input value={st.firstName} onChange={(e) => setSettings({ firstName: e.target.value })} /></label>
          <label>Début des révisions <input type="date" value={st.startDate} onChange={(e) => e.target.value && setSettings({ startDate: e.target.value })} /></label>
          <label>Date limite de première couverture <input type="date" value={st.deadlineP1} onChange={(e) => e.target.value && setSettings({ deadlineP1: e.target.value })} /></label>
          <label>Début de la préparation estivale <input type="date" value={st.summerStart} onChange={(e) => e.target.value && setSettings({ summerStart: e.target.value })} /></label>
          <label>Fin de la préparation estivale <input type="date" value={st.summerEnd} onChange={(e) => e.target.value && setSettings({ summerEnd: e.target.value })} /></label>
          <label>Date du concours <input type="date" value={st.examDate} onChange={(e) => e.target.value && setSettings({ examDate: e.target.value })} /></label>
        </div>
        <p className="muted small">Modifier une date recalcule le rythme nécessaire sans rien perdre de l’historique.</p>
      </section>

      <section className="card">
        <h3>Organisation des semaines</h3>
        <div className="form">
          <label>Phase 1 (acquisition) <select value={st.phase1Mode} onChange={(e) => setSettings({ phase1Mode: e.target.value as any })}><option value="AB">Alternance semaine A / semaine B</option><option value="constant">Semaine constante</option></select></label>
          <label>Phase 2 (préparation estivale) <select value={st.phase2Mode} onChange={(e) => setSettings({ phase2Mode: e.target.value as any })}><option value="constant">Semaine constante</option><option value="AB">Alternance semaine A / semaine B</option></select></label>
          <label>Lundi de la première semaine « A » <input type="date" value={st.weekAStart} onChange={(e) => e.target.value && setSettings({ weekAStart: mondayOf(e.target.value) })} /></label>
          <label>Durée d’une fiche (min) <input type="number" min={15} step={15} value={st.ficheMinutes} onChange={(e) => setSettings({ ficheMinutes: Math.max(15, +e.target.value) })} /></label>
          <label>Durée d’une lecture préparatoire (min) <input type="number" min={15} step={15} value={st.lectureMinutes} onChange={(e) => setSettings({ lectureMinutes: Math.max(15, +e.target.value) })} /></label>
          <label className="check"><input type="checkbox" checked={st.allowWeekend} onChange={(e) => setSettings({ allowWeekend: e.target.checked })} /> Autoriser le rattrapage le week-end (les blocs placés le samedi/dimanche seront alors utilisés)</label>
        </div>
        <p className="muted small">Les semaines types se modifient dans Planning → Semaines types. Le lundi {st.weekAStart} est une semaine A{dow(st.weekAStart) !== 0 ? ' (ajusté au lundi)' : ''}.</p>
      </section>

      <section className="card">
        <h3>Matières et coefficients</h3>
        <table className="tbl"><tbody>
          {s.subjects.map((x) => (
            <tr key={x.id}>
              <td><input type="color" value={x.color} onChange={(e) => setSubject(x.id, { color: e.target.value })} aria-label={'Couleur ' + x.name} /></td>
              <td><input value={x.name} onChange={(e) => setSubject(x.id, { name: e.target.value })} /></td>
              <td className="nowrap">coef. <input className="coef" type="number" min={0} step={0.5} value={x.coef} onChange={(e) => setSubject(x.id, { coef: Math.max(0, +e.target.value) })} /></td>
            </tr>
          ))}
        </tbody></table>
      </section>

      <section className="card">
        <h3>Types de blocs personnalisés</h3>
        <div className="row wrap">{st.customTypes.map((t) => <span key={t.id} className="badge">{t.label} <button className="icon" onClick={() => act('Type de bloc supprimé', (d) => { d.settings.customTypes = d.settings.customTypes.filter((x) => x.id !== t.id); })}>✕</button></span>)}</div>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (typeName.trim()) { act('Type de bloc ajouté', (d) => { d.settings.customTypes.push({ id: 'c_' + uid(), label: typeName.trim(), cat: 'Autres', fixed: false, custom: true }); }); setTypeName(''); } }}>
          <input placeholder="Nouveau type de bloc (ex. Oral blanc)" value={typeName} onChange={(e) => setTypeName(e.target.value)} />
          <button className="btn">Ajouter</button>
        </form>
      </section>

      <section className="card">
        <h3>Données, sauvegardes et appareils</h3>
        <p className="small">Vos données sont enregistrées automatiquement <strong>dans ce navigateur</strong>, avec une sauvegarde quotidienne et une sauvegarde avant chaque import ou restauration. Pour changer d’appareil ou garder une copie : exportez un fichier, puis restaurez-le sur l’autre appareil.</p>
        <div className="row wrap">
          <button className="btn primary" onClick={dl}>Exporter mes données (.json)</button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { if (confirm('Remplacer toutes les données actuelles par ce fichier ? (une sauvegarde de l’état actuel est conservée)')) { importJSON(await f.text()); setMsg('Données restaurées.'); } } catch (er: any) { setMsg('Erreur : ' + er.message); } e.target.value = ''; }} />
          <button className="btn" onClick={() => file.current?.click()}>Restaurer depuis un fichier…</button>
          <button className="btn" onClick={resetDismissed}>Réafficher les propositions refusées</button>
        </div>
        {msg && <p className="small">{msg}</p>}
        {backups.length > 0 && (
          <details className="small"><summary>Sauvegardes automatiques ({backups.length})</summary>
            <ul className="plain">{backups.map((b) => <li key={b.id} className="row between">{new Date(b.ts).toLocaleString('fr-FR')} — {b.label}<button className="btn small" onClick={() => confirm('Restaurer cette sauvegarde ?') && restoreBackup(b.id)}>Restaurer</button></li>)}</ul>
          </details>
        )}
        <details className="small"><summary>Historique des modifications ({s.history.length})</summary>
          <ul className="plain">{[...s.history].reverse().slice(0, 80).map((h, i) => <li key={i}>{new Date(h.ts).toLocaleString('fr-FR')} — {h.label}</li>)}</ul>
        </details>
        <button className="btn danger small" onClick={() => confirm('Tout effacer et repartir de zéro ? (une sauvegarde est conservée)') && resetAll()}>Réinitialiser l’application</button>
      </section>
    </div>
  );
}
