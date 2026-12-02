/* global process, console */
// Draw-call report for a PR: Low tier at the perf spawn, from perf-results/client.json (perf/slice.spec.ts),
// compared with main's last report when there is one. Writes Markdown to $GITHUB_STEP_SUMMARY (or stdout),
// annotates the run with the totals, and exits 1 only when Low is over its budget.
//
//   node perf/draw-report.mjs perf-results/client.json [baseline/client.json]
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

/** Low's draw-call budget (BUDGETS.low in perf/slice.spec.ts). */
const BUDGET = 300;
/** Above this, the report warns: the margin every lane shares for new content. */
const HEADROOM = 270;

const [current, baseline] = process.argv.slice(2).map((p) => (p && existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null));
if (!current?.low) {
  console.log('::error::no Low-tier result in the perf output');
  process.exit(1);
}
const base = baseline?.low ?? null;

const hours = ['noon', 'night'];
const total = (r, h) => r?.[h]?.drawCalls ?? null;
const worst = (r) => Math.max(...hours.map((h) => total(r, h) ?? 0));
const delta = (a, b) => (b === null || b === undefined ? '' : a - b === 0 ? '±0' : a - b > 0 ? `+${a - b}` : `${a - b}`);

const lines = ['## Draw calls, Low tier at the perf spawn', ''];
const world = (r) => r?.worldDraws ?? null;
const cell = (v) => (v === null || v === undefined ? '–' : v);
lines.push(`| | noon | night | worst | without traffic |`, `|---|---:|---:|---:|---:|`);
lines.push(`| this PR | ${total(current.low, 'noon')} | ${total(current.low, 'night')} | **${worst(current.low)}** | ${cell(world(current.low))} |`);
if (base) {
  lines.push(`| main | ${total(base, 'noon')} | ${total(base, 'night')} | ${worst(base)} | ${cell(world(base))} |`);
  const wd = world(current.low) !== null && world(base) !== null ? delta(world(current.low), world(base)) : '';
  lines.push(`| change | ${delta(total(current.low, 'noon'), total(base, 'noon'))} | ${delta(total(current.low, 'night'), total(base, 'night'))} | ${delta(worst(current.low), worst(base))} | ${wd} |`);
}
lines.push('', `Budget ${BUDGET}; keep under ${HEADROOM} so there is room for the next feature. Counted once everything has loaded. Traffic and pedestrians move, so the totals vary by about ±10 between runs; "without traffic" (cars and people hidden) is the same every run, so its change is this PR's own. The groups below say where draws went.`, '');

// Per-group view + shadow draws at night (street lights on, the busier look), with main's for comparison.
const groups = (r) => r?.groups?.night ?? {};
const cur = groups(current.low);
const old = groups(base);
const names = [...new Set([...Object.keys(cur), ...Object.keys(old)])];
const sum = (g) => (g ? g.main + g.shadow : 0);
names.sort((a, b) => sum(cur[b]) - sum(cur[a]) || a.localeCompare(b));
lines.push('<details><summary>Draws by scene group (night)</summary>', '', '| group | view | shadow | total | vs main |', '|---|---:|---:|---:|---:|');
for (const n of names) {
  const g = cur[n] ?? { main: 0, shadow: 0 };
  lines.push(`| ${n} | ${g.main} | ${g.shadow} | ${sum(g)} | ${base ? delta(sum(g), sum(old[n])) : ''} |`);
}
lines.push('', '</details>', '');

const md = lines.join('\n');
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
else console.log(md);

const w = worst(current.low);
const wd = world(current.low);
const msg = `Low draw calls ${w}${base ? ` (main ${worst(base)}, ${delta(w, worst(base))})` : ''}${wd !== null ? `, ${wd} without traffic${world(base) !== null && base ? ` (${delta(wd, world(base))})` : ''}` : ''}; budget ${BUDGET}, headroom line ${HEADROOM}`;
if (w >= BUDGET) {
  console.log(`::error title=Draw calls over budget::${msg}`);
  process.exit(1);
}
console.log(`${w > HEADROOM ? '::warning' : '::notice'} title=Draw calls::${msg}`);
