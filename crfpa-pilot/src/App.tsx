import { useState } from 'react';
import { useAppState } from './store';
import Home from './views/Home';
import Planning from './views/Planning';
import Program from './views/Program';
import Exams from './views/Exams';
import ImportView from './views/Import';
import Settings from './views/Settings';

export type View = 'home' | 'planning' | 'program' | 'exams' | 'import' | 'settings';
const NAV: { id: View; label: string; icon: string }[] = [
  { id: 'home', label: 'Accueil', icon: '🏠' },
  { id: 'planning', label: 'Planning', icon: '📅' },
  { id: 'program', label: 'Programme', icon: '📚' },
  { id: 'exams', label: 'Épreuves', icon: '📝' },
  { id: 'import', label: 'Import', icon: '⬆️' },
  { id: 'settings', label: 'Réglages', icon: '⚙️' },
];

export default function App() {
  const [view, setView] = useState<View>('home');
  const s = useAppState();
  return (
    <div className="app">
      <nav className="nav" aria-label="Navigation principale">
        <div className="brand">⚖️ <span>CRFPA Pilot</span><small>2027</small></div>
        {NAV.map((n) => (
          <button key={n.id} className={view === n.id ? 'on' : ''} onClick={() => setView(n.id)} aria-current={view === n.id ? 'page' : undefined}>
            <span className="ic">{n.icon}</span><span>{n.label}</span>
          </button>
        ))}
        <div className="nav-foot">{s.themes.filter((t) => !t.archived).length} thèmes · données enregistrées sur cet appareil</div>
      </nav>
      <main>
        {view === 'home' && <Home go={setView} />}
        {view === 'planning' && <Planning />}
        {view === 'program' && <Program />}
        {view === 'exams' && <Exams />}
        {view === 'import' && <ImportView go={setView} />}
        {view === 'settings' && <Settings />}
      </main>
    </div>
  );
}
