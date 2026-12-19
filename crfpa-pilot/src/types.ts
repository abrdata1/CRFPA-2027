export type ISODate = string; // YYYY-MM-DD
export type Mastery = 'none' | 'fragile' | 'partiel' | 'maitrise';
export type DateStatus = 'indicatif' | 'confirme';
export type TplId = 'A' | 'B' | 'C';

export interface Subject {
  id: string;
  name: string;
  short: string;
  color: string;
  coef: number;
  kind: 'juridique' | 'synthese';
}
export interface Cycle { id: string; subjectId: string; name: string; order: number }

export interface Reminder {
  offset: number; // 1, 7, 14, 21, 30
  due: ISODate; // date initiale (jamais décalée automatiquement)
  planned?: ISODate; // nouvelle date de réalisation acceptée par l'utilisateur
  done: boolean;
  doneDate?: ISODate;
  rating?: Exclude<Mastery, 'none'>;
}
export interface Theme {
  id: string; // identifiant stable
  subjectId: string;
  cycleId: string;
  title: string;
  order: number;
  archived?: boolean;
  lecture: boolean;
  cours: boolean;
  fiche: boolean;
  ficheDate?: ISODate;
  mastery: Mastery;
  reminders: Reminder[];
  errors: string[];
  source?: string;
}
export interface Course {
  id: string;
  subjectId: string;
  cycleId: string;
  title: string;
  date?: ISODate;
  start?: string;
  end?: string;
  dateStatus: DateStatus;
  themeIds: string[];
  done: boolean;
  lectureDone: boolean;
}
export type ExamKind = 'juridique' | 'synthese' | 'supp';
export interface Exam {
  id: string;
  kind: ExamKind;
  subjectId: string;
  cycleId: string; // vide pour la note de synthèse
  main: boolean; // épreuve principale du cycle
  title: string;
  date?: ISODate;
  dateStatus: DateStatus;
  start?: string;
  durationMin?: number;
  grade?: number | null;
  themeIds: string[];
  done: boolean;
  correctionDate?: ISODate;
  correctionStatus: DateStatus;
  correctionDone: boolean;
  errors: string[];
  reworkThemeIds: string[];
  errorsReworked: boolean;
  annotationsDone: boolean;
}

export interface BlockType { id: string; label: string; cat: string; fixed: boolean; custom?: boolean }
export interface BlockTemplate {
  id: string;
  baseId: string; // identifiant commun à toutes les versions d'un même bloc
  day: number; // 0 = lundi
  start: string; // HH:MM
  duration: number; // minutes
  type: string;
  subjectId?: string;
  fixed: boolean;
  label?: string;
  from?: ISODate; // validité
  to?: ISODate;
}
export interface AssignedTask { id: string; kind: 'fiche' | 'lecture'; themeId?: string; courseId?: string }
export interface TaskSnap { key: string; kind: TaskKind; label: string; detail?: string; minutes: number; themeId?: string; courseId?: string; examId?: string; offset?: number; subjectId?: string }
export interface Occ {
  deleted?: boolean;
  patch?: Partial<Pick<BlockTemplate, 'start' | 'duration' | 'type' | 'subjectId' | 'fixed' | 'label'>>;
  movedTo?: { date: ISODate; start: string };
  assigned?: AssignedTask[];
  taskDone?: Record<string, ISODate>;
  snap?: TaskSnap[];
}

export interface Settings {
  firstName: string;
  startDate: ISODate;
  deadlineP1: ISODate;
  summerStart: ISODate;
  summerEnd: ISODate;
  examDate: ISODate;
  phase1Mode: 'AB' | 'constant';
  phase2Mode: 'AB' | 'constant';
  weekAStart: ISODate; // lundi de la première semaine « A »
  allowWeekend: boolean;
  ficheMinutes: number;
  lectureMinutes: number;
  customTypes: BlockType[];
}

export interface ImportLogEntry { ts: number; name: string; added: number; existing: number }
export interface State {
  v: 1;
  settings: Settings;
  subjects: Subject[];
  cycles: Cycle[];
  themes: Theme[];
  courses: Course[];
  exams: Exam[];
  templates: Record<TplId, BlockTemplate[]>;
  occ: Record<string, Occ>;
  dismissed: string[];
  history: { ts: number; label: string }[];
  importLog: ImportLogEntry[];
}

export type TaskKind = 'lecture' | 'cours' | 'fiche' | 'rappel' | 'conso' | 'epreuve' | 'correction' | 'reprise' | 'annot' | 'generic';
export interface Task extends TaskSnap {
  done: boolean;
  suggested?: boolean; // contenu proposé automatiquement
  status?: DateStatus;
}
export interface BlockInstance {
  key: string; // baseId@date d'origine
  baseId: string;
  date: ISODate;
  start: string;
  duration: number;
  type: string;
  subjectId?: string;
  fixed: boolean;
  label?: string;
  tasks: Task[];
  used: number; // minutes déjà occupées
  virtual?: boolean;
}
export interface Plan {
  days: Map<ISODate, BlockInstance[]>;
  loose: Map<ISODate, Task[]>; // événements sans créneau
}
export interface Target { date: ISODate; key: string; start: string; label: string }
export interface Proposal {
  id: string;
  kind: 'fiche' | 'lecture' | 'move' | 'rappel';
  title: string;
  detail: string;
  subjectId?: string;
  themeId?: string;
  courseId?: string;
  offset?: number;
  fromKey?: string;
  assignedId?: string;
  options: Target[];
  conflict?: string;
}
