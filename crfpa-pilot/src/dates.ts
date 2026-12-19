import type { ISODate } from './types';

const p2 = (n: number) => String(n).padStart(2, '0');
export const iso = (d: Date): ISODate => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const parseISO = (s: ISODate): Date => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (s: ISODate, n: number): ISODate => {
  const d = parseISO(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};
export const dow = (s: ISODate) => (parseISO(s).getDay() + 6) % 7; // 0 = lundi
export const mondayOf = (s: ISODate) => addDays(s, -dow(s));
export const diffDays = (a: ISODate, b: ISODate) => Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 864e5);
export const todayISO = () => iso(new Date());
export const isValidISO = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(parseISO(s)) === s;

export const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};
export const fromMin = (n: number) => `${p2(Math.floor(n / 60))}:${p2(n % 60)}`;
export const endTime = (start: string, dur: number) => fromMin(toMin(start) + dur);

const longF = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const shortF = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dayF = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric' });
export const fmtLong = (s: ISODate) => longF.format(parseISO(s));
export const fmtShort = (s?: ISODate) => (s ? shortF.format(parseISO(s)) : '—');
export const fmtDay = (s: ISODate) => dayF.format(parseISO(s));
export const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

export function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir';
}
export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
