// 训练台: everything the page computes. No DOM here, so node can test it (test.mjs).
//
// One check-in per training day: workouts/<date>_<dayId> = {date, week, dayId, dayName, checkedInAt,
//   text (what the user wrote about today's training), summary (Claude's reading of that text, cleaned by cleanSummary)}.
// Claude only reads the text; every number shown (sets per body part, progress, next targets,
// the weekly goal) is computed here from the cleaned summary.

const pad = n => String(n).padStart(2, '0');
const fin = v => v !== null && v !== '' && v !== undefined && Number.isFinite(+v);

// ---------- dates ----------
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function parseDate(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function addDays(d, n) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
}
// ISO week key, e.g. "2026-W49". Weeks start on Monday.
export function isoWeek(d = new Date()) {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  t.setDate(t.getDate() - ((t.getDay() + 6) % 7) + 3);
  const y = t.getFullYear();
  const jan4 = new Date(y, 0, 4);
  const w = 1 + Math.round(((t - jan4) / 864e5 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
  return `${y}-W${pad(w)}`;
}
export const mondayOf = d => addDays(d, -((d.getDay() + 6) % 7));
export const shiftDate = (s, n) => localDate(addDays(parseDate(s), n));
export const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);

// ---------- schedule: a fixed week ----------
// Each plan day has a weekday `dow` (1 = Monday ... 7 = Sunday): A Mon, B Tue, C Thu, D Fri.
// The calendar decides what is due, not the last check-in:
//   - today's session is the one set for today's weekday;
//   - a day that passes without a check-in is missed, and the next day shows its own session;
//   - after a check-in the page moves on to the next session;
//   - a session already done earlier in the same week (trained on a rest day) is not due again that week.
export function planSessions(plan, sessions) {
  const ids = new Set((plan?.days || []).map(d => d.id));
  return (sessions || []).filter(s => ids.has(s.dayId))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.checkedInAt || 0) - (b.checkedInAt || 0)));
}
const dowOf = date => ((parseDate(date).getDay() + 6) % 7) + 1;
export const dayOnDate = (plan, date) => (plan?.startDate && date < plan.startDate ? null : (plan?.days || []).find(d => d.dow === dowOf(date)) || null);
// Was this session checked in between the Monday of `date`'s week and `upTo` (inclusive)?
function doneThisWeek(plan, sessions, dayId, date, upTo) {
  const mon = localDate(mondayOf(parseDate(date)));
  return planSessions(plan, sessions).some(s => s.dayId === dayId && s.date >= mon && s.date <= upTo);
}
// The first session after `date` that is still open.
export function nextSession(plan, sessions, date) {
  for (let k = 1; k <= 14; k++) {
    const d = shiftDate(date, k), day = dayOnDate(plan, d);
    if (day && !doneThisWeek(plan, sessions, day.id, d, date)) return { dayId: day.id, date: d };
  }
  return { dayId: plan?.days?.[0]?.id, date: plan?.startDate > date ? plan.startDate : shiftDate(date, 1) };
}
//   checked in → {checkedIn: true, ids, next, nextDate}
//   train day  → {checkedIn: false, rest: false, dayId, next, nextDate}
//   rest day   → {checkedIn: false, rest: true, dayId (= the next open session, for "今天也练"), next, nextDate, doneEarly}
export function todayPlan(plan, sessions, today) {
  const mine = planSessions(plan, sessions).filter(s => s.date === today);
  const nx = nextSession(plan, sessions, today);
  const base = { next: nx.dayId, nextDate: nx.date };
  if (mine.length) return { checkedIn: true, ids: mine.map(s => s.dayId), ...base };
  const day = dayOnDate(plan, today);
  if (day && !doneThisWeek(plan, sessions, day.id, today, shiftDate(today, -1))) return { checkedIn: false, rest: false, dayId: day.id, ...base };
  return { checkedIn: false, rest: true, dayId: nx.dayId, doneEarly: day ? day.id : null, ...base };
}
// Monday to Sunday of today's week. kind: done | missed | rest | today | plan
export function weekCalendar(plan, sessions, today) {
  const mon = localDate(mondayOf(parseDate(today)));
  const tp = todayPlan(plan, sessions, today);
  const all = planSessions(plan, sessions);
  return Array.from({ length: 7 }, (_, k) => {
    const date = shiftDate(mon, k), day = dayOnDate(plan, date);
    const ss = all.filter(s => s.date === date);
    if (date < today) {
      if (ss.length) return { date, kind: 'done', ids: ss.map(s => s.dayId) };
      return day && !doneThisWeek(plan, sessions, day.id, date, date) ? { date, kind: 'missed', ids: [day.id] } : { date, kind: 'rest', ids: [] };
    }
    if (date === today) {
      if (tp.checkedIn) return { date, kind: 'done', ids: tp.ids };
      return tp.rest ? { date, kind: 'rest', ids: [] } : { date, kind: 'today', ids: [tp.dayId] };
    }
    return day && !doneThisWeek(plan, sessions, day.id, date, today) ? { date, kind: 'plan', ids: [day.id] } : { date, kind: 'rest', ids: [] };
  });
}

// ---------- the 8 weeks ----------
// Week 1 starts on plan.startDate (a Monday). 0 = before it starts, 9+ = after the 8 weeks.
export function programWeek(plan, date) {
  if (!plan?.startDate) return null;
  const d = daysBetween(plan.startDate, date);
  return d < 0 ? 0 : Math.floor(d / 7) + 1;
}
export const weekInfo = (plan, n) => (plan?.weeks || []).find(w => w.n === n) || null;
// Weeks 5–7 add a set to every exercise; week 8 halves them.
export function setsFor(ex, n) {
  if (n >= 5 && n <= 7) return ex.sets + 1;
  if (n === 8) return Math.ceil(ex.sets / 2);
  return ex.sets;
}
export const allExercises = plan => (plan?.days || []).flatMap(d => d.ex.map(e => ({ ...e, dayId: d.id })));

// ---------- reading the description ----------
export const PARTS = ['胸', '背', '腿', '肩', '手臂', '核心', '有氧', '其他'];

// What Claude is asked. It reads; it does not judge progress (code does that from the result).
export function summaryPrompt(plan, day, text) {
  const list = allExercises(plan).map(e => `${e.id} | ${e.name} | ${e.part}${e.dayId === day?.id ? ' | 今天计划内' : ''}`).join('\n');
  return `You read a gym-goer's own description of the workout he just did (Chinese, often short and informal, maybe from voice input) and turn it into JSON. Do not add anything he did not say.

His plan's exercises (id | name | body part | marked if planned today):
${list}

Rules:
- One item per exercise he mentions. If it is the same movement as a plan exercise (other names for it count: 推胸 or 器械推胸 = 器械平推, 下拉 = 高位下拉, 夹胸 = 坐姿绳索夹胸, 腿举 = 倒蹬, 提踵 = 站姿提踵, and so on), set planId to that id and name to the plan name. Otherwise planId is null, name is his name for it, and part is one of: ${PARTS.join(', ')}.
- sets: one object per set, {"kg": number or null, "reps": number or null}. "60kg 10 10 9" is three sets at 60 kg of 10, 10 and 9. "40kg 3组12个" is three sets of 12 at 40 kg. "4 组" with no reps gives four sets with reps null. Pounds: convert to kg (× 0.4536, one decimal). If he gives a weight per side or per hand, keep the number and say so in note.
- cardio: treadmill, bike, rowing, stairs and similar go here as {"name", "min"}, not in items.
- note: anything he says about that exercise (pain, too light, changed machine), in his words, else "".
- feel: what he says about how he felt overall (sleep, tired, pain, good), in his words, else "".
- summary: two or three short, plain Chinese sentences saying what he trained today and anything notable he mentioned. No praise, no advice, no numbers that he did not give.

Answer with JSON only, in this shape:
{"items":[{"planId":"chest-press","name":"器械平推","part":"胸","sets":[{"kg":60,"reps":10}],"note":""}],"cardio":[{"name":"跑步机","min":15}],"feel":"","summary":""}

His description:
"""${String(text || '').slice(0, 4000)}"""`;
}

// Claude's answer, checked and normalised; anything malformed is dropped rather than guessed.
export function cleanSummary(raw, plan) {
  const ex = new Map(allExercises(plan).map(e => [e.id, e]));
  const num = v => (fin(v) ? Math.round(+v * 10) / 10 : null);
  const str = v => (typeof v === 'string' ? v.trim().slice(0, 400) : '');
  const items = (Array.isArray(raw?.items) ? raw.items : []).map(it => {
    const p = ex.get(it?.planId) || null;
    const sets = (Array.isArray(it?.sets) ? it.sets : []).slice(0, 20)
      .map(s => ({ kg: num(s?.kg), reps: num(s?.reps) })).filter(s => s.kg != null || s.reps != null);
    const part = p ? p.part : PARTS.includes(it?.part) ? it.part : '其他';
    return { planId: p ? p.id : null, name: p ? p.name : str(it?.name) || '没写名字的动作', part, sets, note: str(it?.note) };
  }).filter(it => it.sets.length || it.note || it.planId);
  const cardio = (Array.isArray(raw?.cardio) ? raw.cardio : []).map(c => ({ name: str(c?.name) || '有氧', min: num(c?.min) })).filter(c => c.min != null);
  return { items, cardio, feel: str(raw?.feel), summary: str(raw?.summary) };
}

// ---------- records and progress ----------
// Every logged set of one exercise, per session, oldest first, from sessions before `beforeDate`.
export function records(sessions, exId, beforeDate = '9999-12-31') {
  return (sessions || []).filter(s => s.date < beforeDate && s.summary)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map(s => ({ date: s.date, sets: s.summary.items.filter(i => i.planId === exId).flatMap(i => i.sets) }))
    .filter(r => r.sets.length);
}
export const lastRecord = (sessions, exId, beforeDate) => records(sessions, exId, beforeDate).at(-1) || null;

// The working weight of a set list: the heaviest weight used for at least one set.
export function workKg(sets) {
  const kgs = (sets || []).map(s => s.kg).filter(fin).map(Number);
  return kgs.length ? Math.max(...kgs) : null;
}
// Best set: heaviest, then most reps.
export function bestSet(sets) {
  return (sets || []).filter(s => fin(s.reps) || fin(s.kg))
    .sort((a, b) => (+b.kg || 0) - (+a.kg || 0) || (+b.reps || 0) - (+a.reps || 0))[0] || null;
}
export const fmtSet = s => (s ? `${fin(s.kg) ? `${+s.kg}kg` : ''}${fin(s.kg) && fin(s.reps) ? ' × ' : ''}${fin(s.reps) ? `${+s.reps}` : ''}` || '—' : '—');
export const fmtSets = sets => {
  const kg = workKg(sets);
  const same = kg != null && sets.every(s => s.kg === kg);
  return same ? `${kg}kg × ${sets.map(s => (fin(s.reps) ? +s.reps : '?')).join(' / ')}` : sets.map(fmtSet).join('，');
};

// Double progression: all sets at the top of the range → add a step of weight, reps back to the bottom;
// otherwise the same weight and one more rep on the weakest set.
// How many sets and how many reps in total. A set with no rep count still counts as a set.
export function tally(sets) {
  const list = sets || [];
  return { sets: list.length, reps: list.reduce((a, x) => a + (fin(x.reps) ? +x.reps : 0), 0), unknown: list.some(x => !fin(x.reps)), kg: workKg(list) };
}
export const fmtTally = t => `${t.sets} 组 · 共 ${t.reps}${t.unknown ? '+' : ''} 次`;
// Every plan exercise this week: sets done against the week's target, total reps. Plus what was done outside the plan.
export function weekByExercise(plan, sessions, mon) {
  const sun = shiftDate(mon, 6), n = Math.max(1, Math.min(8, programWeek(plan, mon) || 1));
  const items = (sessions || []).filter(s => s.date >= mon && s.date <= sun && s.summary).flatMap(s => s.summary.items);
  const ids = new Set(allExercises(plan).map(e => e.id));
  const rows = allExercises(plan).map(e => {
    const sets = items.filter(i => i.planId === e.id).flatMap(i => i.sets);
    return { id: e.id, name: e.name, dayId: e.dayId, part: e.part, target: setsFor(e, n), setsList: sets, ...tally(sets) };
  });
  const byName = new Map();
  for (const i of items.filter(i => !ids.has(i.planId))) {
    const k = i.name, g = byName.get(k) || { name: i.name, part: i.part, setsList: [] };
    g.setsList.push(...i.sets); byName.set(k, g);
  }
  const extra = [...byName.values()].map(g => ({ ...g, ...tally(g.setsList) }));
  return { rows, extra };
}
export function nextTarget(ex, last, n = 1) {
  const [lo, hi] = ex.range || [8, 12], want = setsFor(ex, n);
  if (!last || !last.sets.length) return { kind: 'first', text: `用你平时的重量，每组做 ${lo}–${hi} 个，离力竭留 2 个` };
  const kg = workKg(last.sets);
  const at = kg == null ? last.sets : last.sets.filter(s => s.kg === kg);
  const reps = at.map(s => +s.reps).filter(Number.isFinite);
  if (!reps.length) return { kind: 'same', kg, text: `${kg}kg，每组做 ${lo}–${hi} 个` };
  const low = Math.min(...reps);
  if (kg != null && at.length >= Math.min(want, ex.sets) && low >= hi) {
    const up = Math.round((kg + (ex.step || 2.5)) * 10) / 10;
    return { kind: 'load', kg: up, reps: lo, text: `${up}kg × ${lo}（上次每组都做到 ${hi}，加一档）` };
  }
  const r = Math.min(hi, low + 1);
  return { kind: 'reps', kg, reps: r, text: `${kg != null ? `${kg}kg` : '同样重量'} × ${r}（上次最少一组 ${low} 个，每组多 1 个）` };
}

// How one exercise went compared with its last record.
export function compare(sets, last) {
  if (!sets.length) return { kind: 'none', text: '' };
  if (!last) return { kind: 'first', text: '第一次记录，这就是基准' };
  const a = workKg(sets), b = workKg(last.sets);
  if (a != null && b != null && a > b) return { kind: 'up', text: `加重了：${b} → ${a}kg` };
  if (a != null && b != null && a < b) return { kind: 'down', text: `比上次轻：${b} → ${a}kg` };
  const ra = sets.filter(s => s.kg === a).reduce((n, s) => n + (+s.reps || 0), 0);
  const rb = last.sets.filter(s => s.kg === b).reduce((n, s) => n + (+s.reps || 0), 0);
  if (ra > rb) return { kind: 'up', text: `同样重量多做了 ${ra - rb} 个` };
  if (ra < rb) return { kind: 'down', text: `同样重量少了 ${rb - ra} 个` };
  return { kind: 'same', text: '和上次一样' };
}

// One day: what was done against the plan, sets per body part, what changed.
export function analyzeDay(plan, session, sessions) {
  const day = (plan?.days || []).find(d => d.id === session.dayId);
  const n = programWeek(plan, session.date) || 1;
  const sm = session.summary || { items: [], cardio: [] };
  const byPart = Object.fromEntries(PARTS.map(p => [p, 0]));
  for (const it of sm.items) byPart[it.part] = (byPart[it.part] || 0) + it.sets.length;
  const cardioMin = sm.cardio.reduce((a, c) => a + (+c.min || 0), 0);
  if (cardioMin) byPart['有氧'] = cardioMin;
  const planned = (day?.ex || []).map(e => {
    const sets = sm.items.filter(i => i.planId === e.id).flatMap(i => i.sets);
    const target = setsFor(e, n), last = lastRecord(sessions, e.id, session.date);
    return { id: e.id, name: e.name, target, sets, tally: tally(sets), status: !sets.length ? 'missed' : sets.length >= target ? 'done' : 'partial', change: compare(sets, last), next: nextTarget(e, sets.length ? { sets } : last, n + 1) };
  });
  const dayIds = new Set((day?.ex || []).map(e => e.id));
  const extra = sm.items.filter(i => !dayIds.has(i.planId)).map(i => ({ ...i, tally: tally(i.sets) }));
  return { week: n, byPart, cardioMin, planned, extra, setsTotal: sm.items.reduce((a, i) => a + i.sets.length, 0) };
}

// The week's goal, measured. mon = that week's Monday (YYYY-MM-DD).
export function weekProgress(plan, sessions, mon) {
  const sun = shiftDate(mon, 6), n = programWeek(plan, mon);
  const inWeek = (sessions || []).filter(s => s.date >= mon && s.date <= sun);
  const perWeek = plan?.profile?.perWeek || plan?.days?.length || 4;
  const checkins = planSessions(plan, inWeek).length;
  const byPart = Object.fromEntries(PARTS.map(p => [p, 0]));
  for (const s of inWeek) for (const it of s.summary?.items || []) byPart[it.part] += it.sets.length;
  const exs = allExercises(plan);
  const thisWeek = id => inWeek.filter(s => s.summary).flatMap(s => s.summary.items.filter(i => i.planId === id).flatMap(i => i.sets));
  const before = id => lastRecord(sessions, id, mon);
  const w = weekInfo(plan, n);
  let hit = 0, label = '';
  for (const e of exs) {
    const sets = thisWeek(e.id), prev = before(e.id), [, hi] = e.range || [8, 12];
    const kg = workKg(sets), at = sets.filter(s => s.kg === kg);
    switch (w?.check) {
      case 'baseline': if (sets.length || prev) hit++; label = '已记下基准的动作'; break;
      case 'reps': if (sets.length && prev && compare(sets, prev).kind === 'up') hit++; label = '比上次多做了次数（或加了重）的动作'; break;
      case 'top': if (at.length && at.every(s => +s.reps >= hi)) hit++; label = '每组都做到区间上限的动作'; break;
      case 'load': if (kg != null && prev && workKg(prev.sets) != null && kg > workKg(prev.sets)) hit++; label = '加了重量的动作'; break;
      case 'sets': if (sets.length >= setsFor(e, n)) hit++; label = `做满 ${n} 周组数（每个动作多 1 组）的动作`; break;
      case 'deload': if (sets.length && sets.length <= setsFor(e, 8)) hit++; label = '按一半组数做了的动作'; break;
    }
  }
  return { n, week: w, checkins, perWeek, byPart, hit, total: exs.length, label, sessions: inWeek };
}

// ---------- calories (rough) ----------
// kcal ≈ MET × kg × hours, MET from the 2024 Adult Compendium (resistance training 3.5–5.0).
export const DEFAULT_KG = 70;
export const kcal = (metMin, kg) => Math.round((metMin * (kg || DEFAULT_KG)) / 60);
export function dayLoad(day, n = 1) {
  const w = day.warmup || { min: 6, met: 3.5 };
  let min = w.min, metMin = w.min * w.met;
  for (const e of day.ex || []) { const m = (e.minPerSet || 3) * setsFor(e, n); min += m; metMin += m * (e.met || 3.5); }
  return { min: Math.round(min), metMin };
}
