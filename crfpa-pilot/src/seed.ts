import type { BlockTemplate, BlockType, Cycle, Settings, State, Subject, TplId } from './types';
import { mondayOf, uid } from './dates';

export const BUILTIN_TYPES: BlockType[] = [
  { id: 'lecture', label: 'Lecture', cat: 'Apprentissage', fixed: false },
  { id: 'cours', label: 'Cours de prépa', cat: 'Apprentissage', fixed: true },
  { id: 'fichage', label: 'Fichage', cat: 'Apprentissage', fixed: false },
  { id: 'rappels', label: 'Rappels', cat: 'Apprentissage', fixed: false },
  { id: 'exercices', label: 'Exercices', cat: 'Apprentissage', fixed: false },
  { id: 'consolidation', label: 'Consolidation', cat: 'Apprentissage', fixed: false },
  { id: 'epreuve_juridique', label: 'Épreuve juridique', cat: 'Épreuves', fixed: true },
  { id: 'epreuve_synthese', label: 'Épreuve de note de synthèse', cat: 'Épreuves', fixed: true },
  { id: 'epreuve_supp', label: 'Épreuve supplémentaire', cat: 'Épreuves', fixed: false },
  { id: 'auto_correction', label: 'Auto-correction', cat: 'Corrections', fixed: false },
  { id: 'correction_collective', label: 'Correction collective', cat: 'Corrections', fixed: true },
  { id: 'reprise_erreurs', label: 'Reprise des erreurs', cat: 'Corrections', fixed: false },
  { id: 'annotations', label: 'Analyse des annotations du correcteur', cat: 'Corrections', fixed: false },
  { id: 'actualite', label: 'Actualité juridique', cat: 'Autres', fixed: false },
  { id: 'sport', label: 'Sport', cat: 'Autres', fixed: false },
  { id: 'pause', label: 'Pause', cat: 'Autres', fixed: false },
  { id: 'repos', label: 'Repos', cat: 'Autres', fixed: false },
  { id: 'perso', label: 'Bloc personnalisé', cat: 'Autres', fixed: false },
];

export const TYPE_COLORS: Record<string, string> = {
  lecture: '#8fb8de', cours: '#5b7db1', fichage: '#7fc8a9', rappels: '#f2c46d', exercices: '#c9a0dc', consolidation: '#e59866',
  epreuve_juridique: '#e57373', epreuve_synthese: '#ef9a9a', epreuve_supp: '#f4a6a6', auto_correction: '#a1887f',
  correction_collective: '#8d6e63', reprise_erreurs: '#bcaaa4', annotations: '#d7ccc8', actualite: '#90a4ae', sport: '#a5d6a7',
  pause: '#cfd8dc', repos: '#e0e0e0', perso: '#b0bec5',
};

export const DEFAULT_SUBJECTS: Subject[] = [
  { id: 'obl', name: 'Droit des obligations', short: 'Oblig.', color: '#3b82c4', coef: 2, kind: 'juridique' },
  { id: 'adm', name: 'Droit administratif', short: 'Admin.', color: '#2e9e6b', coef: 2, kind: 'juridique' },
  { id: 'pac', name: 'Procédure administrative contentieuse', short: 'PAC', color: '#d98324', coef: 2, kind: 'juridique' },
  { id: 'syn', name: 'Note de synthèse', short: 'Synthèse', color: '#8e5bb5', coef: 3, kind: 'synthese' },
];
const CYCLE_COUNTS: Record<string, number> = { obl: 8, adm: 7, pac: 7 };

export function defaultCycles(): Cycle[] {
  const out: Cycle[] = [];
  for (const [subjectId, n] of Object.entries(CYCLE_COUNTS))
    for (let i = 1; i <= n; i++) out.push({ id: `${subjectId}-c${i}`, subjectId, name: `Cycle ${i}`, order: i });
  return out;
}

function blk(day: number, start: string, duration: number, type: string, extra: Partial<BlockTemplate> = {}): BlockTemplate {
  const id = uid();
  const fixed = BUILTIN_TYPES.find((t) => t.id === type)?.fixed ?? false;
  return { id, baseId: id, day, start, duration, type, fixed, ...extra };
}

// Semaines types proposées par défaut : point de départ à adapter entièrement.
export function defaultTemplates(): Record<TplId, BlockTemplate[]> {
  const common = (): BlockTemplate[] => [
    blk(0, '09:00', 120, 'fichage'),
    blk(0, '14:00', 60, 'rappels'),
    blk(1, '09:00', 90, 'lecture'),
    blk(1, '14:00', 120, 'fichage'),
    blk(2, '09:00', 120, 'fichage'),
    blk(2, '14:00', 60, 'rappels'),
    blk(3, '09:00', 90, 'lecture'),
    blk(3, '18:00', 120, 'cours'),
    blk(4, '09:00', 60, 'rappels'),
    blk(4, '10:30', 120, 'consolidation'),
    blk(4, '14:00', 120, 'auto_correction'),
  ];
  return {
    A: common(),
    B: common(),
    C: [0, 1, 2, 3, 4].flatMap((d) => [
      blk(d, '09:00', 60, 'rappels'),
      blk(d, '10:15', 150, d % 2 === 0 ? 'epreuve_supp' : 'exercices'),
      blk(d, '14:00', 90, 'auto_correction'),
      blk(d, '15:45', 120, 'consolidation'),
    ]),
  };
}

export function defaultSettings(): Settings {
  return {
    firstName: '',
    startDate: '2027-01-28',
    deadlineP1: '2027-06-06',
    summerStart: '2027-06-07',
    summerEnd: '2027-08-31',
    examDate: '2027-09-01',
    phase1Mode: 'AB',
    phase2Mode: 'constant',
    weekAStart: mondayOf('2027-01-28'),
    allowWeekend: false,
    ficheMinutes: 60,
    lectureMinutes: 60,
    customTypes: [],
  };
}

export function initialState(): State {
  return {
    v: 1,
    settings: defaultSettings(),
    subjects: structuredClone(DEFAULT_SUBJECTS),
    cycles: defaultCycles(),
    themes: [],
    courses: [],
    exams: [],
    templates: defaultTemplates(),
    occ: {},
    dismissed: [],
    history: [],
    importLog: [],
  };
}
