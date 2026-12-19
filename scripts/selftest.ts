// Test des scénarios 1 à 7 du cahier des charges (§18) et de la règle F19.1 (import).
import assert from 'node:assert/strict';
import { getState, act, resetAll } from '../src/store';
import * as A from '../src/actions';
import { buildPlan, computeProposals, coverage, gradeStats, templateFor, blocksInTemplate } from '../src/engine';
import { addDays, todayISO, dow } from '../src/dates';
import { textToDoc, extract, analyze, defaultSelection, applyImport, detectStatus, findDate } from '../src/importer';

const ok = (m: string) => console.log('✓', m);
const today = todayISO();
const S = () => getState();

// ---------- F19.1 import ----------
const text = `Programme prévisionnel CRFPA 2027 - calendrier indicatif
Droit administratif
Cycle 1 : Les sources et la légalité
Cours n°1 - 28/01/2027 18h00 : Introduction
  - Les sources du droit administratif
  - Le principe de légalité
  1. La hiérarchie des normes
  - Le principe de légalité
Épreuve du cycle 1 : 12/02/2027
Correction collective : 19/02/2027
Cycle 2
  - La notion de service public
  - Les modes de gestion du service public
Droit des obligations
Cycle 1
  - La formation du contrat
  - Les vices du consentement
Cours n°2 - 12 mars
  - Le contenu du contrat
Procédure administrative contentieuse
Cycle 1
  - La compétence de la juridiction administrative
`;
const doc = textToDoc('prog.txt', text);
assert.equal(detectStatus(doc), 'indicatif');
let items = extract(doc, S().subjects, 'indicatif');
const themes = items.filter((i) => i.kind === 'theme');
console.log('  extrait :', items.map((i) => `${i.kind}:${i.subjectId}:${i.cycleLabel}:${i.title}:${i.date ?? i.dateRaw ?? ''}`).join('\n            '));
assert.equal(themes.length, 10, 'thèmes extraits (doublon « légalité » inclus)');
let an = analyze(items, S());
const dup = themes.filter((t) => an.flags.get(t.id)?.includes('doublon dans le fichier'));
assert.equal(dup.length, 1); ok('doublon dans le fichier détecté');
const noYear = items.find((i) => i.title.startsWith('Cours n°2'))!;
assert.equal(noYear.date, undefined); assert.ok(noYear.dateRaw); ok('date sans année : non inventée (' + noYear.dateRaw + ')');
assert.equal(items.find((i) => i.kind === 'exam')!.date, '2027-02-12');
assert.ok(items.find((i) => i.kind === 'correction')!.examLink); ok('épreuve + correction rattachées au cycle');
items = defaultSelection(items, S());
assert.ok(!items.find((i) => i.id === dup[0].id)!.selected);
const r1 = applyImport(items, 'prog.txt');
assert.equal(r1.themesAdded, 9); assert.equal(S().themes.length, 9); ok('import validé : 9 thèmes uniques, sans doublon');
const ids = S().themes.map((t) => t.id);
assert.equal(S().exams.length, 1); assert.equal(S().exams[0].correctionDate, '2027-02-19');
assert.equal(S().exams[0].themeIds.length, 3, 'épreuve principale = tout le cycle');
// progression existante puis réimport actualisé
const th0 = S().themes.find((t) => t.title.startsWith('Les sources'))!;
A.setFiche(th0.id, true, addDays(today, -3)); A.setMastery(th0.id, 'fragile');
const text2 = text.replace('Cycle 2\n', 'Cycle 2\n  - Les contrats administratifs (nouveau)\n').replace('La notion de service public', 'La notion de  service public');
items = defaultSelection(extract(textToDoc('prog-v2.txt', text2), S().subjects, 'indicatif'), S());
an = analyze(items, S());
const r2 = applyImport(items, 'prog-v2.txt');
assert.equal(r2.themesAdded, 1, 'réimport : seul le nouveau thème est ajouté');
assert.equal(S().themes.length, 10);
assert.deepEqual(ids, S().themes.slice(0, 9).map((t) => t.id)); ok('réimport : identifiants stables, aucun doublon');
const th0b = S().themes.find((t) => t.id === th0.id)!;
assert.ok(th0b.fiche && th0b.mastery === 'fragile' && th0b.reminders.length === 5); ok('réimport : progression conservée');
assert.equal(S().courses.length, 2);
assert.equal(findDate('le 5 mars')?.iso, undefined);
// importer fichier Excel/CSV via mode tableau
const csv = textToDoc('t.csv', 'Matière;Cycle;Thème;Date cours;Heure;Date épreuve;Date correction;Statut\nDroit administratif;Cycle 3;Le contentieux;04/03/2027;18:00;;;confirmé\nDroit administratif;Cycle 3;Les recours;04/03/2027;18:00;;;confirmé\nDroit administratif;Cycle 3;;;;26/03/2027;02/04/2027;confirmé');
const ci = extract(csv, S().subjects, 'indicatif');
assert.equal(ci.filter((i) => i.kind === 'theme').length, 2); assert.equal(ci.filter((i) => i.kind === 'course').length, 1);
assert.equal(ci.find((i) => i.kind === 'exam')!.date, '2027-03-26'); assert.equal(ci[0].dateStatus, 'confirme'); ok('mode tableau (CSV/Excel) : thèmes, cours groupés, épreuve, correction, statut');

// ---------- Scénario 1 : cours terminé -> fiches proposées ----------
resetAll();
A.loadDemo();
const adm1 = S().themes.filter((t) => t.subjectId === 'adm' && t.source === 'exemple' && S().cycles.find((c) => c.id === t.cycleId)!.name === 'Cycle 1');
const course = S().courses.find((c) => c.title.startsWith('Cours 1'))!;
assert.ok(course.themeIds.length === 3);
let plan = buildPlan(S(), today, addDays(today, 14));
const instCours = [...plan.days.values()].flat().find((i) => i.tasks.some((t) => t.key === 'cours:' + course.id));
assert.ok(instCours, 'le cours apparaît dans le bloc Cours de prépa'); assert.equal(instCours!.type, 'cours');
let props = computeProposals(S());
assert.ok(props.some((p) => p.kind === 'lecture' && p.courseId === course.id), 'lecture préparatoire proposée (une seule)');
assert.equal(props.filter((p) => p.kind === 'lecture' && p.courseId === course.id).length, 1);
A.setTaskDone({ key: 'cours:' + course.id, kind: 'cours', label: '', minutes: 0, courseId: course.id, done: false }, true, today, 'x@' + today, { themeIds: course.themeIds.slice(0, 2) });
props = computeProposals(S());
const fp = props.filter((p) => p.kind === 'fiche');
assert.equal(fp.length, 2 + 0, 'seuls les thèmes confirmés sont à ficher'); assert.ok(fp.every((p) => p.options[0] && !p.conflict));
ok('Scénario 1 : cours terminé → 2 fiches proposées dans des créneaux libres (' + fp.map((p) => p.options[0].label).join(' | ') + ')');
A.acceptProposals(fp);
plan = buildPlan(S(), today, addDays(today, 30));
const ficheTasks = [...plan.days.values()].flat().flatMap((i) => i.tasks).filter((t) => t.kind === 'fiche');
assert.equal(ficheTasks.length, 2); assert.equal(computeProposals(S()).filter((p) => p.kind === 'fiche').length, 0);

// ---------- Scénario 2 : fiche terminée -> 5 rappels ----------
const t1 = fp[0].themeId!;
A.setFiche(t1, true, today);
const th = S().themes.find((t) => t.id === t1)!;
assert.deepEqual(th.reminders.map((r) => r.offset), [1, 7, 14, 21, 30]);
assert.equal(th.reminders[1].due, addDays(today, 7));
plan = buildPlan(S(), today, addDays(today, 40));
const rap = [...plan.days.values()].flat().flatMap((i) => i.tasks).filter((t) => t.kind === 'rappel' && t.themeId === t1);
assert.equal(rap.length, 5); assert.equal(new Set(rap.map((t) => t.detail)).size, 5, 'exercices distincts par échéance');
ok('Scénario 2 : 5 rappels créés, intégrés aux blocs Rappels, exercices distincts : ' + rap.map((t) => t.label.split(' — ')[0]).join(', '));
const blocks = [...plan.days.entries()].flatMap(([d, is]) => is.filter((i) => i.type === 'rappels' && i.tasks.some((t) => t.themeId === t1)).map((i) => d));
assert.ok(blocks.every((d) => dow(d) < 5), 'jamais de week-end par défaut');

// ---------- Scénario 3 : retard ----------
const pastDate = addDays(today, -2);
const fixedBefore = JSON.stringify(S().courses);
const blockKey = Object.keys(S().occ).find((k) => S().occ[k].assigned?.length)!;
const t2 = fp[1].themeId!;
act('test retard', (d) => { d.occ[`late@${pastDate}`] = { assigned: [{ id: 'z1', kind: 'fiche', themeId: t2 }] }; d.occ[blockKey].assigned = d.occ[blockKey].assigned!.filter((a) => a.themeId !== t2); });
props = computeProposals(S());
const mv = props.find((p) => p.kind === 'move' && p.themeId === t2)!;
assert.ok(mv && mv.options.length); assert.ok(mv.options[0].date >= today);
assert.equal(JSON.stringify(S().courses), fixedBefore); assert.ok(!mv.options.some((o) => o.key.startsWith('cours')));
A.acceptProposal(mv, mv.options[0]);
assert.ok(!S().occ[`late@${pastDate}`].assigned!.length); ok('Scénario 3 : retard → réorganisation proposée puis appliquée uniquement après acceptation, cours fixes intacts');
// rappel en retard : date initiale conservée
act('retard rappel', (d) => { const x = d.themes.find((q) => q.id === t1)!; x.ficheDate = addDays(today, -10); x.reminders = x.reminders.map((r) => ({ ...r, due: addDays(today, -10 + r.offset) })); });
props = computeProposals(S());
const rp = props.filter((p) => p.kind === 'rappel' && p.themeId === t1);
assert.ok(rp.length >= 1); A.acceptProposal(rp[0], rp[0].options[0]);
const r = S().themes.find((q) => q.id === t1)!.reminders.find((q) => q.offset === rp[0].offset)!;
assert.equal(r.due, addDays(today, -10 + r.offset)); assert.ok(r.planned && r.planned >= today);
const others = S().themes.find((q) => q.id === t1)!.reminders.filter((q) => q.offset !== r.offset);
assert.ok(others.every((q) => !q.planned)); ok('rappel en retard : date initiale conservée, suivants non décalés');

// ---------- Scénario 4 : nouvelle épreuve ----------
const c4 = S().cycles.find((c) => c.subjectId === 'obl' && c.name === 'Cycle 4')!;
A.upsertExam(A.newExam({ kind: 'supp', subjectId: 'obl', cycleId: c4.id, title: 'Épreuve supp. obligations', date: addDays(today, 5), grade: 12, done: true, correctionDone: true, errors: ['Qualification'] }));
A.upsertExam(A.newExam({ kind: 'synthese', subjectId: 'syn', title: 'NS 1', grade: 9, done: true, errors: ['Qualification'] }));
const gs = gradeStats(S());
assert.equal(gs.bySubject.find((b) => b.id === 'obl')!.avg, 12); assert.ok(gs.provisional);
assert.equal(gs.errors[0].n, 2); ok('Scénario 4 : épreuve enregistrée, moyenne par matière, moyenne générale provisoire, erreurs récurrentes');

// ---------- Scénario 5 : semaine type ----------
const fichage = S().templates.A.find((b) => b.type === 'fichage')!;
const future = (() => { let d = addDays(today, 1); while (dow(d) !== fichage.day || templateFor(S(), d) !== 'A') d = addDays(d, 1); return d; })();
const past = addDays(future, -14);
A.saveBlock({ key: `${fichage.baseId}@${future}`, baseId: fichage.baseId }, { start: '10:00', duration: 90 }, 'future', future);
const bl = (d: string) => blocksInTemplate(S(), 'A', d).find((b) => b.baseId === fichage.baseId)!;
assert.equal(bl(future).start, '10:00'); assert.equal(bl(past).start, fichage.start);
ok('Scénario 5 : modification des occurrences futures, passé inchangé (' + fichage.start + ' → 10:00)');

// ---------- Scénario 6 : date limite ----------
const c0 = coverage(S());
A.setSettings({ deadlineP1: addDays(today, 10) });
const c1 = coverage(S());
assert.ok(c1.perWeek > c0.perWeek); assert.ok(c1.status !== 'ok' || c1.remaining === 0);
ok(`Scénario 6 : date limite avancée → cadence ${c0.perWeek.toFixed(1)} → ${c1.perWeek.toFixed(1)} thèmes/sem, statut ${c1.status}`);
A.setSettings({ deadlineP1: '2027-06-06' });

// ---------- Scénario 7 : préparation estivale ----------
A.setSettings({ summerStart: addDays(today, 1) });
const sd = addDays(today, 3);
assert.equal(templateFor(S(), sd), 'C');
A.setMastery(t1, 'fragile');
plan = buildPlan(S(), today, addDays(today, 20));
const conso = [...plan.days.values()].flat().flatMap((i) => i.tasks).filter((t) => t.kind === 'conso');
assert.ok(conso.some((t) => t.themeId === t1)); assert.ok(S().themes.find((q) => q.id === t1)!.reminders.length === 5);
ok('Scénario 7 : semaine constante, consolidation des thèmes fragiles, rappels conservés');
console.log('\nTous les tests passent.');
