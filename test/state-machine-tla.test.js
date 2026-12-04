/**
 * Regression tests derived from the TLA+ formal model (specs/HarnessKernel.tla).
 *
 * Every test here corresponds to a counterexample discovered by exhaustive
 * BFS state-space exploration of the original kernel, plus an assertion that
 * the fixed TLA+ model passes 100% of safety invariants.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_CONFIG } from '../src/config.js';
import { createState } from '../src/state.js';
import { applyEvaluation, nextAction } from '../src/orchestrate.js';
import { FEATURE_COMMANDS } from '../src/ux.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(HERE, '..', 'bin', 'harness.js');
const CHECKER = path.join(HERE, '..', 'specs', 'model-check.mjs');

function runCli(cwd, args, env = {}) {
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, HARNESS_ROLE: '', ...env },
  });
}

function makeClarifiedProject({ maxMacroCycles = 2, requiredStablePasses = 2, maxTaskRetries = 2, taskCheck = 'node -e "process.exit(0)"', gateCmd = 'node -e "process.exit(0)"' } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'harness-tla-'));
  assert.equal(runCli(dir, ['init', '--stack', 'node', '--host', 'generic']).status, 0);
  const cfgPath = path.join(dir, 'harness.config.json');
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
  cfg.budgets.maxMacroCycles = maxMacroCycles;
  cfg.budgets.maxTaskRetries = maxTaskRetries;
  cfg.autoStop.requiredStablePasses = requiredStablePasses;
  cfg.gateCommands = [gateCmd];
  writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));

  assert.equal(runCli(dir, ['new', 'feat']).status, 0);
  const fdir = path.join(dir, '.harness', 'tasks', 'feat');
  writeFileSync(path.join(fdir, 'vision.md'),
    'REF-1: real output.\nANTI-1: stub.\nRL-1: never empty. (check: command)\nRL-2: never placeholder. (check: command)\n');
  writeFileSync(path.join(fdir, 'rubric.json'), JSON.stringify({
    version: 1,
    feature: 'feat',
    requirements: [{ id: 'REQ-1', description: 'deliverable exists' }],
    qualityWaivers: [{ requirement: 'REQ-1', reason: 'tla test fixture' }],
    items: [
      { id: 'RB-1', requirement: 'REQ-1', level: 'essential', kind: 'file', path: 'out.txt', minBytes: 2, weight: 3 },
      { id: 'RB-2', requirement: 'REQ-1', level: 'pitfall', kind: 'grep', path: 'out.txt', pattern: 'STUB_NEVER', expect: 'absent', weight: 1 },
    ],
  }, null, 2));
  writeFileSync(path.join(fdir, 'tasks.json'), JSON.stringify([
    { id: 'TASK-1', title: 'first task', requirements: ['REQ-1'], checks: [taskCheck] },
  ], null, 2));
  const cd = runCli(dir, ['clarify-done', 'feat']);
  assert.equal(cd.status, 0, cd.stdout + cd.stderr);
  return dir;
}

test('TLA+ model checker: all 9 safety invariants pass on the fixed specification', () => {
  const r = spawnSync(process.execPath, [CHECKER, '--mode=fixed'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /PASS: All 9 safety invariants hold/);
});

test('Inv_DoneRequiresStablePasses: requiredStablePasses=3 does not terminate early at pass 2', () => {
  const ws = mkdtempSync(path.join(tmpdir(), 'harness-tla-passes-'));
  try {
    const cfg = structuredClone(DEFAULT_CONFIG);
    cfg.autoStop.requiredStablePasses = 3;
    const state = createState('f');
    state.phase = 'implement';
    state.clarificationComplete = true;
    state.macroCycle.max = 5;

    const passEval = { at: Date.now(), verdict: 'pass', score: 1, vetoed: [], unverified: [], results: [] };
    const okGate = { passed: true, failedAt: null, steps: [] };

    const r1 = applyEvaluation(ws, state, cfg, passEval, okGate);
    assert.equal(r1.routed, 'verify');
    assert.equal(state.phase, 'verify');
    assert.equal(state.consecutivePasses, 1);

    const r2 = applyEvaluation(ws, state, cfg, passEval, okGate);
    assert.equal(r2.routed, 'verify', 'must stay in verify until consecutivePasses reaches 3');
    assert.equal(state.phase, 'verify');
    assert.equal(state.consecutivePasses, 2);

    const r3 = applyEvaluation(ws, state, cfg, passEval, okGate);
    assert.equal(r3.routed, 'done');
    assert.equal(state.phase, 'done');
    assert.equal(state.consecutivePasses, 3);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('Inv_VerifyPassBounds: incomplete eval during verify leaves verify -> implement', () => {
  const ws = mkdtempSync(path.join(tmpdir(), 'harness-tla-verify-'));
  try {
    const cfg = structuredClone(DEFAULT_CONFIG);
    const state = createState('f');
    state.phase = 'verify';
    state.clarificationComplete = true;
    state.consecutivePasses = 1;
    state.macroCycle.max = 5;

    const incompleteEval = {
      at: Date.now(), verdict: 'incomplete', score: 1, vetoed: [], unverified: ['RB-2'],
      results: [{ id: 'RB-2', status: 'unverified', verify: 'static', score: null }],
    };
    const r = applyEvaluation(ws, state, cfg, incompleteEval, { passed: true, steps: [] });
    assert.equal(r.routed, 're-evaluate');
    assert.equal(state.consecutivePasses, 0);
    assert.equal(state.phase, 'implement', 'verify phase must never have consecutivePasses === 0');
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('Inv_MacroCycleBounded: delivery gate failure consumes macroCycle and pauses at budget', () => {
  const ws = mkdtempSync(path.join(tmpdir(), 'harness-tla-gate-'));
  try {
    const cfg = structuredClone(DEFAULT_CONFIG);
    cfg.autoStop.requiredStablePasses = 1;
    cfg.budgets.maxMacroCycles = 2;
    const state = createState('f');
    state.phase = 'implement';
    state.clarificationComplete = true;
    state.macroCycle = { current: 1, max: 2 };

    const passEval = { at: Date.now(), verdict: 'pass', score: 1, vetoed: [], unverified: [], results: [] };
    const badGate = { passed: false, failedAt: 'npm test', steps: [] };

    const r1 = applyEvaluation(ws, state, cfg, passEval, badGate);
    assert.equal(r1.routed, 'remediate');
    assert.equal(state.macroCycle.current, 2);
    assert.equal(state.phase, 'implement');

    const r2 = applyEvaluation(ws, state, cfg, passEval, badGate);
    assert.equal(r2.routed, 'paused');
    assert.equal(state.phase, 'paused');
    assert.deepEqual(state.remediation, ['gate:npm test']);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('judge-only unverified veto routes to re-evaluate without burning macroCycle', () => {
  const ws = mkdtempSync(path.join(tmpdir(), 'harness-tla-unver-'));
  try {
    const cfg = structuredClone(DEFAULT_CONFIG);
    const state = createState('f');
    state.phase = 'implement';
    state.clarificationComplete = true;
    state.macroCycle = { current: 1, max: 2 };

    const ev = {
      at: Date.now(), verdict: 'fail', score: 1,
      vetoed: [{ id: 'RB-2', reason: 'unverified' }],
      unverified: ['RB-2'],
      results: [
        { id: 'RB-1', status: 'pass', verify: 'static', score: 1 },
        { id: 'RB-2', status: 'unverified', verify: 'static', score: null },
      ],
    };
    const r = applyEvaluation(ws, state, cfg, ev, { passed: true, steps: [] });
    assert.equal(r.routed, 're-evaluate');
    assert.equal(state.macroCycle.current, 1, 'unverified judge evidence must not burn a macro cycle');
    assert.deepEqual(state.remediation, []);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('Inv_PausedPreservesWork & Inv_NoSilentBypassFromPaused: paused preserves openItems and blocks non-resume commands', () => {
  const dir = makeClarifiedProject({ maxMacroCycles: 1, requiredStablePasses: 1 });
  try {
    assert.equal(runCli(dir, ['task-done', 'feat', 'TASK-1']).status, 0);
    // out.txt missing -> RB-1 fails -> macroCycle 1 >= max 1 -> paused
    const ev = runCli(dir, ['eval', 'feat']);
    assert.equal(ev.status, 1);

    const statePath = path.join(dir, '.harness', 'tasks', 'feat', 'state.json');
    let state = JSON.parse(readFileSync(statePath, 'utf8'));
    assert.equal(state.phase, 'paused');
    assert.deepEqual(state.remediation, ['RB-1', 'RB-2']);

    // Bypass attempts from paused must all fail
    assert.notEqual(runCli(dir, ['eval', 'feat']).status, 0);
    assert.notEqual(runCli(dir, ['clarify-done', 'feat']).status, 0);
    assert.notEqual(runCli(dir, ['remediate-done', 'feat']).status, 0);

    // Resume restores implement with open remediation preserved
    assert.equal(runCli(dir, ['resume', 'feat']).status, 0);
    state = JSON.parse(readFileSync(statePath, 'utf8'));
    assert.equal(state.phase, 'implement');
    assert.deepEqual(state.remediation, ['RB-1', 'RB-2']);
    const next = nextAction(dir, state, DEFAULT_CONFIG);
    assert.equal(next.action, 'remediate');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Inv_TerminalDoneImmutable: commands cannot mutate a done feature', () => {
  const dir = makeClarifiedProject({ requiredStablePasses: 1 });
  try {
    writeFileSync(path.join(dir, 'out.txt'), 'real content');
    assert.equal(runCli(dir, ['task-done', 'feat', 'TASK-1']).status, 0);
    assert.equal(runCli(dir, ['eval', 'feat']).status, 0);

    const statePath = path.join(dir, '.harness', 'tasks', 'feat', 'state.json');
    assert.equal(JSON.parse(readFileSync(statePath, 'utf8')).phase, 'done');

    assert.notEqual(runCli(dir, ['clarify-done', 'feat']).status, 0);
    assert.notEqual(runCli(dir, ['eval', 'feat']).status, 0);
    assert.notEqual(runCli(dir, ['review-pack', 'feat']).status, 0);
    assert.notEqual(runCli(dir, ['review-merge', 'feat']).status, 0);
    assert.equal(JSON.parse(readFileSync(statePath, 'utf8')).phase, 'done');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Inv_TaskRetriesBounded: hitting maxTaskRetries pauses feature and resume resets attempts', () => {
  const dir = makeClarifiedProject({ maxTaskRetries: 2, taskCheck: 'node -e "process.exit(1)"' });
  try {
    const statePath = path.join(dir, '.harness', 'tasks', 'feat', 'state.json');
    assert.notEqual(runCli(dir, ['task-done', 'feat', 'TASK-1']).status, 0);
    assert.equal(JSON.parse(readFileSync(statePath, 'utf8')).phase, 'implement');

    assert.notEqual(runCli(dir, ['task-done', 'feat', 'TASK-1']).status, 0);
    const paused = JSON.parse(readFileSync(statePath, 'utf8'));
    assert.equal(paused.phase, 'paused');
    assert.equal(paused.tasks[0].attempts, 2);

    assert.equal(runCli(dir, ['resume', 'feat']).status, 0);
    const resumed = JSON.parse(readFileSync(statePath, 'utf8'));
    assert.equal(resumed.phase, 'implement');
    assert.equal(resumed.tasks[0].attempts, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ux: FEATURE_COMMANDS includes review-pack and review-merge', () => {
  assert.ok(FEATURE_COMMANDS.has('review-pack'));
  assert.ok(FEATURE_COMMANDS.has('review-merge'));
});
