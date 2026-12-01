#!/usr/bin/env node
// ShipProof Theater — event layer (read-only).
//
// Aggregates a feature's scattered records into ONE unified beat timeline
// (events.json) that the theater page plays, live or as a replay:
//
//   .harness/tasks/<f>/rubric.json          -> the contract cards
//   .harness/tasks/<f>/tasks.json           -> task titles
//   <state>/state.json history              -> the spine (stage beats)
//   <eval>/report-*.json                    -> expanded into per-item verdict beats
//
// Two layouts are supported:
//   live project : state at .harness/tasks/<f>/state.json,
//                  reports at .harness/tasks/<f>/evaluation/report-*.json
//   example replay: state at trajectory/state.json,
//                  reports at trajectory/evaluation/report-*.json
//
// The kernel is never modified and never writes for the theater; this script
// only reads. With --watch it regenerates events.json whenever a source file
// changes, and the page's live mode picks up the new beats by polling.
//
// Usage:
//   node theater/build-events.mjs <projectDir> <feature> [outFile] [--watch]

import { readFileSync, writeFileSync, readdirSync, existsSync, watch } from 'node:fs';
import path from 'node:path';

const [projectDir, feature, ...rest] = process.argv.slice(2);
if (!projectDir || !feature) {
  console.error('usage: node theater/build-events.mjs <projectDir> <feature> [outFile] [--watch]');
  process.exit(2);
}
const watchMode = rest.includes('--watch');
const outFile = rest.find((a) => !a.startsWith('--')) ?? path.join(path.dirname(new URL(import.meta.url).pathname), 'events.json');

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const tryJson = (p) => (existsSync(p) ? readJson(p) : null);

function locate(projectDir, feature) {
  const taskDir = path.join(projectDir, '.harness', 'tasks', feature);
  const live = { state: path.join(taskDir, 'state.json'), evalDir: path.join(taskDir, 'evaluation') };
  const replay = { state: path.join(projectDir, 'trajectory', 'state.json'), evalDir: path.join(projectDir, 'trajectory', 'evaluation') };
  const picked = existsSync(live.state) ? live : replay;
  return { taskDir, ...picked };
}

function build(projectDir, feature) {
  const { taskDir, state: statePath, evalDir } = locate(projectDir, feature);
  const state = tryJson(statePath);
  if (!state) throw new Error(`no state.json found for feature "${feature}" under ${projectDir}`);
  const rubric = tryJson(path.join(taskDir, 'rubric.json'));
  const tasks = tryJson(path.join(taskDir, 'tasks.json')) ?? [];
  const taskTitle = new Map((Array.isArray(tasks) ? tasks : []).map((t) => [t.id, t.title ?? '']));

  const reports = existsSync(evalDir)
    ? readdirSync(evalDir).filter((f) => /^report-\d+\.json$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((f) => tryJson(path.join(evalDir, f))).filter(Boolean)
    : [];
  let reportIdx = 0;

  const beats = [];
  const push = (beat) => beats.push({ seq: beats.length, ...beat });

  for (const h of state.history ?? []) {
    switch (h.event) {
      case 'clarify-done':
        push({
          type: 'contract', phase: 'clarify',
          items: (rubric?.items ?? []).map((it) => ({ id: it.id, requirement: it.requirement ?? null, level: it.level, kind: it.kind, origin: it.origin ?? 'unmarked', description: it.description ?? '' })),
          requirements: (rubric?.requirements ?? []).map((r) => ({ id: r.id, description: r.description ?? '' })),
        });
        break;
      case 'task-done':
        push({ type: 'task-done', phase: 'implement', task: h.task, title: taskTitle.get(h.task) ?? '', commitSha: h.commitSha ?? null });
        break;
      case 'evaluation-failed':
      case 'evaluation-passed': {
        const report = reports[reportIdx++];
        const phase = h.phaseAtEval === 'verify' ? 'verify' : 'evaluate';
        if (report) {
          for (const r of report.results ?? []) {
            push({ type: 'item-verdict', phase, id: r.id, requirement: r.requirement ?? null, level: r.level, kind: r.kind, layer: r.layer ?? null, score: r.score ?? null, status: r.status ?? null, detail: String(r.detail ?? '').slice(0, 220) });
          }
        }
        push({ type: 'eval-summary', phase, verdict: h.event === 'evaluation-failed' ? 'fail' : 'pass', score: h.score ?? report?.score ?? null, consecutivePasses: h.consecutivePasses ?? null });
        if (h.event === 'evaluation-failed' && (h.vetoed?.length || report?.vetoed?.length)) {
          push({ type: 'veto', phase, items: (h.vetoed ?? report.vetoed).map((v) => ({ id: v.id, reason: String(v.reason ?? '').slice(0, 300) })) });
        }
        break;
      }
      case 'rubric-refinements-recorded':
        push({ type: 'refinement', phase: 'evaluate', ids: h.ids ?? [] });
        break;
      case 'replanned':
        push({ type: 'replan', phase: 'implement', accepted: h.accepted ?? [], rejected: h.rejected ?? [], newTasks: h.newTasks ?? [] });
        break;
      case 'remediation-fixed':
        push({ type: 'remediation', phase: 'implement', items: h.items ?? [], commitSha: h.commitSha ?? null });
        break;
      case 'routed-to-review':
        push({ type: 'routed-to-review', phase: 'review', pending: h.pending ?? [] });
        break;
      case 'evaluation-incomplete':
        push({ type: 'incomplete', phase: 'evaluate', pending: h.pendingEvidence ?? [] });
        break;
      case 'gate-failed':
        push({ type: 'gate-failed', phase: state.phase ?? 'evaluate', failedAt: h.failedAt ?? null });
        break;
      case 'paused':
        push({ type: 'paused', phase: 'paused', reason: h.reason ?? '' });
        break;
      case 'done':
        push({ type: 'settle', phase: 'done', score: h.score ?? null, macroCycle: state.macroCycle?.current ?? null, vetoCount: beats.filter((b) => b.type === 'veto').reduce((n, b) => n + b.items.length, 0), evalCount: beats.filter((b) => b.type === 'eval-summary').length });
        break;
      default:
        push({ type: 'note', phase: state.phase ?? null, event: h.event });
    }
  }

  return { feature, generatedAt: new Date().toISOString(), finalPhase: state.phase, beats };
}

function generate() {
  const data = build(projectDir, feature);
  writeFileSync(outFile, JSON.stringify(data, null, 2));
  return data.beats.length;
}

const n = generate();
console.log(`theater: wrote ${n} beats for "${feature}" -> ${outFile}`);
if (watchMode) {
  const { taskDir, state: statePath, evalDir } = locate(projectDir, feature);
  let timer = null;
  const regen = () => { clearTimeout(timer); timer = setTimeout(() => { try { console.log(`theater: regenerated (${generate()} beats)`); } catch (e) { console.error('theater:', e.message); } }, 250); };
  for (const dir of [taskDir, path.dirname(statePath), evalDir]) if (existsSync(dir)) watch(dir, { recursive: true }, regen);
  console.log('theater: watching for changes…');
}
