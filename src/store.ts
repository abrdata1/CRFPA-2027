import { useSyncExternalStore } from 'react';
import type { State } from './types';
import { initialState } from './seed';
import { todayISO } from './dates';

const KEY = 'crfpa-pilot-v1';
const BK = 'crfpa-pilot-backups';

export interface Backup { id: string; ts: number; label: string; json: string }

function migrate(raw: any): State {
  const base = initialState();
  const s: State = { ...base, ...raw, settings: { ...base.settings, ...(raw.settings ?? {}) } };
  s.templates = { ...base.templates, ...(raw.templates ?? {}) };
  return s;
}
function load(): State {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (raw) return migrate(JSON.parse(raw));
  } catch { /* données illisibles : on repart d'un état neuf (les sauvegardes restent disponibles) */ }
  return initialState();
}

let state: State = load();
const subs = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

export const getState = () => state;
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useAppState = () => useSyncExternalStore(subscribe, getState);

function persist() {
  clearTimeout(timer);
  timer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* quota */ } }, 150);
}
export function flush() { clearTimeout(timer); try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* quota */ } }
function emit() { subs.forEach((f) => f()); }

/** Applique une modification sur une copie de l'état, journalise et sauvegarde. */
export function act(label: string, fn: (d: State) => void) {
  const d = structuredClone(state);
  fn(d);
  d.history.push({ ts: Date.now(), label });
  if (d.history.length > 300) d.history.splice(0, d.history.length - 300);
  state = d;
  persist();
  emit();
}

/* ---------------------------------------------------------------- sauvegardes */
export function listBackups(): Backup[] {
  try { return JSON.parse(localStorage.getItem(BK) ?? '[]'); } catch { return []; }
}
export function pushBackup(label: string, s: State = state) {
  try {
    const list = listBackups();
    list.unshift({ id: String(Date.now()), ts: Date.now(), label, json: JSON.stringify(s) });
    localStorage.setItem(BK, JSON.stringify(list.slice(0, 8)));
  } catch { /* quota */ }
}
function dailyBackup() {
  const day = todayISO();
  const list = listBackups();
  if (state.themes.length + state.exams.length === 0) return;
  if (!list.some((b) => b.label === 'Sauvegarde automatique' && new Date(b.ts).toDateString() === new Date(day + 'T12:00:00').toDateString())) pushBackup('Sauvegarde automatique');
}
if (typeof localStorage !== 'undefined') dailyBackup();

export function replaceState(next: State, label: string) {
  pushBackup('Avant : ' + label);
  next.history = [...(next.history ?? []), { ts: Date.now(), label }];
  state = migrate(next);
  flush();
  emit();
}
export const exportJSON = () => JSON.stringify(state, null, 2);
export function importJSON(text: string) {
  const raw = JSON.parse(text);
  if (!raw || raw.v !== 1 || !Array.isArray(raw.themes) || !Array.isArray(raw.subjects)) throw new Error('Fichier de sauvegarde non reconnu.');
  replaceState(raw, 'Restauration depuis un fichier');
}
export function restoreBackup(id: string) {
  const b = listBackups().find((x) => x.id === id);
  if (b) replaceState(JSON.parse(b.json), 'Restauration de la sauvegarde du ' + new Date(b.ts).toLocaleString('fr-FR'));
}
export function resetAll() { replaceState(initialState(), 'Réinitialisation complète'); }
