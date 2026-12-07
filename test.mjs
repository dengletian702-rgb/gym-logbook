// Checks lib.js. Run: node test.mjs (or npm test)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as L from './lib.js';

const plan = JSON.parse(fs.readFileSync(new URL('./plan.example.json', import.meta.url), 'utf8'));
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const S = (date, dayId, items = null, extra = {}) => ({ id: `${date}_${dayId}`, date, dayId, checkedInAt: 1, ...(items ? { summary: { items, cardio: [], feel: '', summary: '' } } : {}), ...extra });
const I = (planId, part, sets) => ({ planId, name: planId, part, sets: sets.map(([kg, reps]) => ({ kg, reps })), note: '' });

// schedule: fixed weekdays, no rollover
const kinds = (ss, today) => L.weekCalendar(plan, ss, today).map(c => c.kind + (c.ids[0] || ''));
t('before the start date: rest, A due on Monday 12-07', () => { const r = L.todayPlan(plan, [], '2026-12-05'); assert.equal(r.rest, true); assert.equal(r.dayId, 'A'); assert.equal(r.nextDate, '2026-12-07'); });
t('Monday: A due', () => assert.equal(L.todayPlan(plan, [], '2026-12-07').dayId, 'A'));
t('days follow Mon / Tue / Thu / Fri', () => assert.deepEqual(['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-11'].map(d => L.dayOnDate(plan, d).id), ['A', 'B', 'C', 'D']));
t('check in Monday → page moves on to B on Tuesday', () => { const r = L.todayPlan(plan, [S('2026-12-07', 'A')], '2026-12-07'); assert.equal(r.checkedIn, true); assert.equal(r.next, 'B'); assert.equal(r.nextDate, '2026-12-08'); });
t('check in Tuesday → next is C on Thursday', () => { const r = L.todayPlan(plan, [S('2026-12-07', 'A'), S('2026-12-08', 'B')], '2026-12-08'); assert.deepEqual([r.next, r.nextDate], ['C', '2026-12-10']); });
t('Monday not done, no tap → Tuesday shows B, not A again', () => { const r = L.todayPlan(plan, [], '2026-12-08'); assert.equal(r.dayId, 'B'); assert.equal(r.rest, false); });
t('week row: Monday missed, Tuesday today', () => assert.deepEqual(kinds([], '2026-12-08'), ['missedA', 'todayB', 'rest', 'planC', 'planD', 'rest', 'rest']));
t('week row: A done, B missed, Wednesday rest', () => assert.deepEqual(kinds([S('2026-12-07', 'A')], '2026-12-09'), ['doneA', 'missedB', 'rest', 'planC', 'planD', 'rest', 'rest']));
t('C trained early on Wednesday → Thursday is free, next is D Friday', () => { const ss = [S('2026-12-07', 'A'), S('2026-12-09', 'C')]; const r = L.todayPlan(plan, ss, '2026-12-10'); assert.equal(r.rest, true); assert.equal(r.doneEarly, 'C'); assert.deepEqual([r.next, r.nextDate], ['D', '2026-12-11']); assert.equal(kinds(ss, '2026-12-09')[3], 'rest'); });
t('rest day "今天也练" offers the next open session', () => assert.equal(L.todayPlan(plan, [S('2026-12-07', 'A'), S('2026-12-08', 'B')], '2026-12-09').dayId, 'C'));
t('Friday done → next is A next Monday', () => { const r = L.todayPlan(plan, [S('2026-12-11', 'D')], '2026-12-11'); assert.deepEqual([r.next, r.nextDate], ['A', '2026-12-14']); });
t('a practice session before the start date does not take Monday A', () => { const ss = [S('2026-12-05', 'A')]; const r = L.todayPlan(plan, ss, '2026-12-05'); assert.deepEqual([r.next, r.nextDate], ['A', '2026-12-07']); assert.equal(L.todayPlan(plan, ss, '2026-12-07').dayId, 'A'); });
t('nothing marked missed before the start date', () => assert.ok(L.weekCalendar(plan, [], '2026-12-05').every(c => c.kind !== 'missed')));

// 8 weeks
t('program week numbers', () => { assert.equal(L.programWeek(plan, '2026-12-05'), 0); assert.equal(L.programWeek(plan, '2026-12-07'), 1); assert.equal(L.programWeek(plan, '2026-12-14'), 2); assert.equal(L.programWeek(plan, '2027-01-31'), 8); });
t('weeks 5–7 add a set, week 8 halves', () => { const e = { sets: 4 }; assert.deepEqual([1, 5, 7, 8].map(k => L.setsFor(e, k)), [4, 5, 5, 2]); });
t('8 weekly goals', () => assert.equal(plan.weeks.length, 8));
t('every exercise has a video file and 3 steps', () => L.allExercises(plan).forEach(e => { assert.ok(e.video?.file, e.id); assert.equal(e.how.length, 3, e.id); }));

// reading Claude's answer
t('clean: plan id wins, unknown part → 其他, empty sets dropped, cardio kept', () => {
  const c = L.cleanSummary({ items: [{ planId: 'chest-press', name: '推胸', part: '腿', sets: [{ kg: '60', reps: 10 }, { kg: null, reps: null }] }, { planId: 'nope', name: '俯卧撑', part: '奇怪', sets: [{ reps: 20 }] }], cardio: [{ name: '跑步机', min: 15 }, { name: 'x' }], summary: ' 练了胸 ' }, plan);
  assert.deepEqual(c.items[0], { planId: 'chest-press', name: '器械平推', part: '胸', sets: [{ kg: 60, reps: 10 }], note: '' });
  assert.equal(c.items[1].planId, null); assert.equal(c.items[1].part, '其他');
  assert.equal(c.cardio.length, 1); assert.equal(c.summary, '练了胸');
});
t('clean: garbage → empty', () => assert.deepEqual(L.cleanSummary('oops', plan), { items: [], cardio: [], feel: '', summary: '' }));
t('prompt lists every plan exercise and the text', () => { const p = L.summaryPrompt(plan, plan.days[0], '平推 60kg 10 10 9'); assert.match(p, /chest-press \| 器械平推 \| 胸 \| 今天计划内/); assert.match(p, /平推 60kg 10 10 9/); });

// progress
const cp = plan.days[0].ex[0]; // 器械平推 4 × 8–12, step 5
t('first time → use your usual weight', () => assert.equal(L.nextTarget(cp, null).kind, 'first'));
t('not all sets at 12 → same weight, one more rep on the weakest set', () => { const r = L.nextTarget(cp, { sets: [[60, 12], [60, 11], [60, 10], [60, 9]].map(([kg, reps]) => ({ kg, reps })) }); assert.equal(r.kind, 'reps'); assert.equal(r.kg, 60); assert.equal(r.reps, 10); });
t('all 4 sets at 12 → add a step, back to 8', () => { const r = L.nextTarget(cp, { sets: Array(4).fill({ kg: 60, reps: 12 }) }); assert.deepEqual([r.kind, r.kg, r.reps], ['load', 65, 8]); });
t('compare: heavier, more reps, first', () => {
  const last = { sets: [{ kg: 60, reps: 10 }, { kg: 60, reps: 9 }] };
  assert.equal(L.compare([{ kg: 65, reps: 8 }], last).kind, 'up');
  assert.match(L.compare([{ kg: 60, reps: 10 }, { kg: 60, reps: 10 }], last).text, /多做了 1 个/);
  assert.equal(L.compare([{ kg: 60, reps: 10 }], null).kind, 'first');
});
t('fmtSets: same weight shows reps per set', () => assert.equal(L.fmtSets([{ kg: 60, reps: 10 }, { kg: 60, reps: 9 }]), '60kg × 10 / 9'));

const week1 = [
  S('2026-12-07', 'A', [I('chest-press', '胸', [[60, 10], [60, 10], [60, 9], [60, 8]]), I('rope-pushdown', '手臂', [[25, 12], [25, 12], [25, 11]]), I(null, '其他', [[null, 20]])]),
  S('2026-12-08', 'B', [I('lat-pulldown', '背', [[55, 10], [55, 10], [55, 9], [55, 9]])]),
];
t('day analysis: done / partial / missed, sets per part', () => {
  const a = L.analyzeDay(plan, week1[0], week1);
  assert.equal(a.planned[0].status, 'done'); assert.equal(a.planned[3].status, 'done'); assert.equal(a.planned[1].status, 'missed');
  assert.equal(a.byPart['胸'], 4); assert.equal(a.byPart['手臂'], 3); assert.equal(a.extra.length, 1);
  assert.equal(a.planned[0].next.kind, 'reps');
});
t('week 1 goal counts exercises with a baseline', () => { const w = L.weekProgress(plan, week1, '2026-12-07'); assert.equal(w.n, 1); assert.equal(w.checkins, 2); assert.equal(w.hit, 3); assert.equal(w.total, 21); });
t('week 2 goal counts exercises that went up', () => {
  const s = [...week1, S('2026-12-14', 'A', [I('chest-press', '胸', [[60, 11], [60, 10], [60, 10], [60, 9]]), I('rope-pushdown', '手臂', [[25, 12], [25, 11], [25, 11]])])];
  const w = L.weekProgress(plan, s, '2026-12-14'); assert.equal(w.n, 2); assert.equal(w.hit, 1);
});
t('tally: sets and total reps, a set without reps still counts', () => { assert.deepEqual(L.tally([{ kg: 60, reps: 10 }, { kg: 60, reps: 9 }, { kg: null, reps: null }]), { sets: 3, reps: 19, unknown: true, kg: 60 }); assert.equal(L.fmtTally(L.tally([{ kg: 60, reps: 10 }, { kg: 60, reps: 9 }])), '2 组 · 共 19 次'); });
t('day analysis carries sets and reps per exercise', () => { const a = L.analyzeDay(plan, week1[0], week1); assert.equal(a.planned[0].tally.reps, 37); assert.equal(a.planned[0].tally.sets, 4); assert.equal(a.extra[0].tally.reps, 20); });
t('week by exercise: every plan move with done / target sets and reps, extras grouped', () => {
  const w = L.weekByExercise(plan, week1, '2026-12-07');
  assert.equal(w.rows.length, 21);
  const cp = w.rows.find(r => r.id === 'chest-press'); assert.deepEqual([cp.sets, cp.target, cp.reps], [4, 4, 37]);
  const lp = w.rows.find(r => r.id === 'lat-pulldown'); assert.deepEqual([lp.sets, lp.reps], [4, 38]);
  assert.equal(w.rows.find(r => r.id === 'leg-press').sets, 0);
  assert.equal(w.extra.length, 1); assert.equal(w.extra[0].reps, 20);
});
t('day estimate is about an hour', () => plan.days.forEach(d => { const m = L.dayLoad(d).min; assert.ok(m >= 40 && m <= 70, d.id + ' ' + m); }));

console.log(`\n${n} 项全部通过`);
