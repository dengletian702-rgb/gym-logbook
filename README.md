# gym-logbook · 训练台

**中文简介**：手机上用的健身记录页，作为 Claude artifact 运行。一周固定 4 节（周一胸三头、周二背二头、周四腿、周五肩核心），每个动作下面有几秒的示范视频。练完用一句话写下做了什么（打字或语音），Claude 把它整理成每个动作的重量和次数，页面再按固定规则算出下次是加重还是加次数。8 周计划，每周一个目标。点“打卡”后页面换到下一节；哪天没练也不用点，过了这天自动换。界面是中文。代码 MIT，示范视频 CC BY-SA 4.0（见 `videos/SOURCES.md`）。

---

A phone-first gym log that runs as a [Claude artifact](https://claude.ai). The interface is in Chinese.

You train a fixed weekly split. Each exercise shows a short demo video. After training you describe the session in plain words, by typing or dictating, and Claude turns that text into sets, weights and reps. All the numbers on the page (sets per body part, progress against the plan, next session's target) are worked out in `lib.js` with fixed rules, so they can be tested.

## What's on the page

- **Today.** The session set for today's weekday, its exercises (sets × rep range, how-to steps, a looping demo video) and a check-in button. Once you check in, the page moves to the next session. If you skip a day and don't tap anything, that day is marked 没练 (missed) and the page moves on by itself.
- **Describe the session.** Free text such as `平推 60kg 10 10 9 8，下压 25kg 三组 12`. Tap 生成总结 (summarise) and Claude returns JSON. `cleanSummary` checks it, and the page shows what was done next to what was planned.
- **This week.** Check-ins per day, sets per body part, and each planned exercise's done-versus-target count.
- **Plan.** The 8 weekly goals, all four sessions, and a rough calorie estimate (MET × bodyweight × time).

## The rules in `lib.js`

- **Schedule.** Each session has a weekday (`dow`, 1 = Monday). A session done early in the week is not due again that week. Days before `startDate` don't count.
- **Progression** (double progression). If every working set reached the top of the rep range, the next target adds one weight step (`step` kg) and drops back to the bottom of the range. Otherwise the target keeps the same weight and asks for one rep more than your weakest set.
- **Weeks.** Weeks 1–4 use the plan's set counts. Weeks 5–7 add one set per exercise. Week 8 halves the sets (deload).
- **Claude's part.** Claude only reads your text and fills a fixed JSON shape (`summaryPrompt`). Everything else is computed in code.

## Try it locally

You need Node 18 or newer. The demo needs no Claude account.

```bash
node tools/build-demo.cjs
node tools/serve.mjs
```

Then open http://127.0.0.1:8795/. The demo keeps records in memory only, and its summary button always returns the same example. Options you can add to the URL:

| Option | Effect |
|---|---|
| `?d=2027-01-12` | pretend today is that date |
| `?blank=1` | start with no records (by default last Monday and Tuesday are filled in) |
| `?empty=1` | start with no plan, to try the 用示例计划 (use example plan) button |
| `?nosample=1` | run as if summaries were unavailable |

Run the tests with `node test.mjs` (or `npm test`).

## Run it as a Claude artifact

The page uses three artifact capabilities through `window.claude.use()`:

- `db` stores the plan and your check-ins. Give read and write access to the owner only.
- `sample` lets Claude read your description (`sample.json`).
- `dictation` is optional and adds a 🎤 button.

Steps:

1. Give Claude `index.html`, `lib.js`, `plan.example.json` and the `videos/` folder. Ask it to publish them as one artifact with a database (owner-only) plus sampling and dictation.
2. Open the artifact and tap 用示例计划 (use example plan). Week 1 starts on the next Monday, or today if today is a Monday.
3. Check in after each session and write what you did.

Data layout:

| Path | Contents |
|---|---|
| `plan/current` | the plan (same shape as `plan.example.json`) |
| `workouts/<date>_<dayId>` | one check-in: date, session, the text you wrote, Claude's cleaned summary |
| `profile/me` | bodyweight, used only for the calorie estimate |

## Change the plan

Edit `plan.example.json`, or ask Claude to write a new one in the same shape:

- `days[]`: `id`, `name`, `dow` (weekday 1–7), `warmup`, and `ex[]`.
- `ex[]`: `sets`, `range` (reps, e.g. `[8, 12]`), `step` (kg added when you move up), `how` (steps), `tip`, `met` (for calories), and `video` (`src` and `source`).
- `weeks[]`: the title and goal shown for each of the 8 weeks.

## Files

| File | What it is |
|---|---|
| `index.html` | the page (views, check-in, saving) |
| `lib.js` | schedule, progression, summary prompt and cleaning; no DOM |
| `test.mjs` | tests for `lib.js` |
| `plan.example.json` | the example 8-week plan |
| `videos/` | 21 demo clips and `SOURCES.md` |
| `tools/build-demo.cjs`, `tools/serve.mjs` | local demo with a fake database |

## Licence

The code is MIT (see `LICENSE`). The videos are not covered by MIT. 19 clips are from [wger.de](https://wger.de) by Goulart under CC BY-SA 4.0, edited, and shared under the same licence. 2 clips are made from [free-exercise-db](https://github.com/yuhonas/free-exercise-db) photos, which are public domain. Details are in `videos/SOURCES.md`.

This is a training log, not medical advice. If you have an injury, check with a doctor or coach before following the plan.
