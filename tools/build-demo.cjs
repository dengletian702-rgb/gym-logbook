// Builds demo.html: index.html wired to an in-memory database and a fixed "Claude summary",
// so the page runs in any browser without a Claude account. Nothing is saved; reload clears it.
//
//   node tools/build-demo.cjs && node tools/serve.mjs   →  http://127.0.0.1:8795/
//
// URL options:
//   ?d=2027-01-12   pretend today is this date
//   ?blank=1        no earlier records (by default last week's Monday and Tuesday are filled in)
//   ?empty=1        start with no plan, to try the "用示例计划" button
//   ?nosample=1     run as if summaries were unavailable
//   ?fail=CODE      make "生成总结" fail with this error code (e.g. not_granted)
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const lib = fs.readFileSync(path.join(root, 'lib.js'), 'utf8');
const plan = JSON.parse(fs.readFileSync(path.join(root, 'plan.example.json'), 'utf8'));
const dataUrl = 'data:text/javascript;base64,' + Buffer.from(lib).toString('base64');
const I = (planId, name, part, sets, note = '') => ({ planId, name, part, sets: sets.map(([kg, reps]) => ({ kg, reps })), note });

// Two check-ins from last week. Dates are filled in by the page, relative to "today".
const textA = '平推 60kg 10 10 9 8；上斜 20kg 12 12 11；夹胸 15kg 15 14 13；下压 25kg 12 12 11；过头臂屈伸没做，最后跑步机 15 分钟。右肩有点紧。';
const seedA = { dayId: 'A', dayName: '胸 + 三头', text: textA, summaryOf: textA, summaryAt: 1,
  summary: { items: [I('chest-press', '器械平推', '胸', [[60, 10], [60, 10], [60, 9], [60, 8]], '右肩有点紧'), I('incline-cable-press', '绳索上斜推', '胸', [[20, 12], [20, 12], [20, 11]]), I('cable-fly', '绳索夹胸', '胸', [[15, 15], [15, 14], [15, 13]]), I('rope-pushdown', '绳索下压', '手臂', [[25, 12], [25, 12], [25, 11]])],
    cardio: [{ name: '跑步机', min: 15 }], feel: '右肩有点紧', summary: '胸和三头练了 4 个动作 14 组，过头臂屈伸没做。平推 60kg 是第一次记录，当作基准。' } };
const seedB = { dayId: 'B', dayName: '背 + 二头', text: '下拉 55kg 10 10 9 9，坐姿划船 50kg 4组12' };

// What the fake Claude returns for any description.
const canned = { items: [
  { planId: 'chest-press', name: '平推', part: '胸', sets: [{ kg: 60, reps: 11 }, { kg: 60, reps: 10 }, { kg: 60, reps: 10 }, { kg: 60, reps: 9 }], note: '' },
  { planId: 'incline-cable-press', name: '上斜', part: '胸', sets: [{ kg: 20, reps: 12 }, { kg: 20, reps: 12 }, { kg: 20, reps: 12 }], note: '' },
  { planId: 'rope-pushdown', name: '下压', part: '手臂', sets: [{ kg: 25, reps: 12 }, { kg: 25, reps: 11 }], note: '最后一组手肘有点酸' },
  { planId: null, name: '俯卧撑', part: '胸', sets: [{ kg: null, reps: 20 }, { kg: null, reps: 18 }], note: '' }],
  cardio: [{ name: '单车', min: 10 }], feel: '状态不错', summary: '练了胸和三头，4 个动作 11 组，夹胸和过头臂屈伸没做，加了两组俯卧撑。' };

const mock = `<script>
(() => {
  const q = new URLSearchParams(location.search);
  if (q.get('d')) { const RD = Date, off = new RD(q.get('d') + 'T18:00:00') - RD.now();
    class FD extends RD { constructor(...a) { if (a.length) super(...a); else super(RD.now() + off); } static now() { return RD.now() + off; } }
    window.Date = FD; }
  const ld = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const now = new Date(), day = (now.getDay() + 6) % 7;
  const lastMon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day - 7);
  const lastTue = new Date(lastMon.getFullYear(), lastMon.getMonth(), lastMon.getDate() + 1);
  const deepFreeze = o => { if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
  const store = new Map();
  if (!q.get('empty')) store.set('plan/current', Object.assign(${JSON.stringify(plan)}, { startDate: ld(lastMon) }));
  if (!q.get('blank') && !q.get('empty')) {
    const at = (d, h) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, 5).getTime();
    store.set('workouts/' + ld(lastMon) + '_A', Object.assign(${JSON.stringify(seedA)}, { date: ld(lastMon), checkedInAt: at(lastMon, 18) }));
    store.set('workouts/' + ld(lastTue) + '_B', Object.assign(${JSON.stringify(seedB)}, { date: ld(lastTue), checkedInAt: at(lastTue, 18) }));
  }
  const ls = new Set();
  const snapDoc = (p, d) => ({ id: p.split('/').pop(), exists: !!d, data: () => d ? deepFreeze(JSON.parse(JSON.stringify(d))) : undefined });
  const fire = l => {
    if (l.kind === 'doc') return l.cb(snapDoc(l.path, store.get(l.path)));
    const n = l.path.split('/').length + 1;
    let docs = [...store.entries()].filter(([p]) => p.startsWith(l.path + '/') && p.split('/').length === n).map(([p, d]) => snapDoc(p, d));
    if (l.order) { const [f, dir] = l.order; docs.sort((a, b) => { const x = a.data()[f], y = b.data()[f]; return (x < y ? -1 : x > y ? 1 : 0) * (dir === 'desc' ? -1 : 1); }); }
    l.cb({ docs, size: docs.length, empty: !docs.length });
  };
  const notify = () => ls.forEach(fire);
  window.__store = store; window.__prompts = [];
  const db = {
    doc: path => ({ path,
      set: async d => { await new Promise(r => setTimeout(r, 40)); store.set(path, JSON.parse(JSON.stringify(d))); setTimeout(notify, 0); },
      delete: async () => { store.delete(path); setTimeout(notify, 0); },
      onSnapshot: cb => { const l = { kind: 'doc', path, cb }; ls.add(l); setTimeout(() => fire(l), 30); return () => ls.delete(l); } }),
    collection: path => { const s = { order: null }; const api = { orderBy: (f, d) => { s.order = [f, d]; return api; }, limit: () => api,
      onSnapshot: cb => { const l = { kind: 'col', path, cb, order: s.order }; ls.add(l); setTimeout(() => fire(l), 30); return () => ls.delete(l); } }; return api; }
  };
  const sample = async () => { throw Object.assign(new Error('use json'), { code: 'bad' }); };
  sample.json = async prompt => { window.__prompts.push(prompt); await new Promise(r => setTimeout(r, 700)); if (q.get('fail')) throw Object.assign(new Error('x'), { code: q.get('fail') }); return JSON.parse(JSON.stringify(${JSON.stringify(canned)})); };
  window.claude = { use: async n => n === 'db' ? db : n === 'sample' && !q.get('nosample') ? sample : null };
})();
<\/script>`;
const banner = '<div style="font:13px/1.5 system-ui,sans-serif;padding:8px 14px;background:#fff4d6;color:#5a4300;text-align:center">演示：记录只在这个标签页里，刷新就清空；“生成总结”返回固定的示例。 Demo: data lives in this tab only; the summary is a fixed example.</div>';
let out = html.replace("from './lib.js'", "from '" + dataUrl + "'");
out = out.replace('<script type="module">', mock + '\n<script type="module">');
out = out.replace('<body>', '<body>\n' + banner);
fs.writeFileSync(path.join(root, 'demo.html'), out);
console.log('demo.html written,', out.length, 'bytes');
