import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateRubric, originAuditSurface, ORIGINS } from '../src/rubric.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(HERE, '..', 'bin', 'harness.js');
const run = (cwd, args, env = {}) => spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, HARNESS_BIN: BIN, HARNESS_ROLE: '', ...env } });
const writeJson = (file, v) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(v, null, 2)); };

const baseItem = { id: 'RB-1', requirement: 'REQ-1', level: 'essential', kind: 'file', path: 'out.txt' };
const rubricWith = (items) => ({ version: 1, feature: 'f', requirements: [{ id: 'REQ-1', description: 'a deliverable exists' }], items });

test('origin: every documented value validates', () => {
  for (const origin of ORIGINS) {
    assert.doesNotThrow(() => validateRubric(rubricWith([{ ...baseItem, origin }])));
  }
  assert.doesNotThrow(() => validateRubric(rubricWith([{ ...baseItem }])), 'absent origin stays valid (pre-v0.15 rubrics)');
});

test('origin: an unknown value is a shape error', () => {
  assert.throws(() => validateRubric(rubricWith([{ ...baseItem, origin: 'developer' }])), /origin must be one of/);
  assert.throws(() => validateRubric(rubricWith([{ ...baseItem, origin: 'ai' }])), /origin must be one of/);
});

test('originAuditSurface: planner-derived and unmarked core items are the audit surface', () => {
  const rubric = rubricWith([
    { ...baseItem, id: 'RB-1', origin: 'planner' },
    { ...baseItem, id: 'RB-2', level: 'pitfall', kind: 'grep', pattern: 'x', expect: 'absent', origin: 'planner' },
    { ...baseItem, id: 'RB-3' },
    { ...baseItem, id: 'RB-4', origin: 'user' },
    { ...baseItem, id: 'RB-5', level: 'pitfall', kind: 'grep', pattern: 'x', expect: 'absent', origin: 'human' },
    { ...baseItem, id: 'RB-6', origin: 'evaluator' },
    { ...baseItem, id: 'RB-7', level: 'important', origin: 'planner' },
    { ...baseItem, id: 'RB-8', level: 'optional' },
  ]);
  const surface = originAuditSurface(rubric);
  assert.deepEqual(surface.map((s) => s.id), ['RB-1', 'RB-2', 'RB-3']);
  assert.equal(surface.find((s) => s.id === 'RB-3').origin, 'unmarked');
  assert.equal(surface.find((s) => s.id === 'RB-1').origin, 'planner');
});

test('clarify-done prints the origin audit list (and still locks when it is non-empty)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'harness-origin-'));
  assert.equal(run(dir, ['init', '--stack', 'node', '--host', 'generic']).status, 0);
  assert.equal(run(dir, ['new', 'feat']).status, 0);
  const fdir = path.join(dir, '.harness', 'tasks', 'feat');
  writeFileSync(path.join(fdir, 'vision.md'), 'REF-1: rows read like the reference inbox.\nANTI-1: placeholder text as content.\nRL-1: no stub wording ships. (check: command)\nRL-2: no clipped titles at 1280px. (check: screenshot)\n');
  writeJson(path.join(fdir, 'tasks.json'), [{ id: 'TASK-1', title: 'write it', requirements: ['REQ-1'], checks: ['node -e "process.exit(0)"'] }]);
  writeJson(path.join(fdir, 'rubric.json'), {
    version: 1, feature: 'feat',
    requirements: [{ id: 'REQ-1', description: 'a real deliverable' }],
    items: [
      { id: 'RB-1', requirement: 'REQ-1', level: 'essential', kind: 'file', path: 'out.txt', minBytes: 5, origin: 'planner', description: 'deliverable exists' },
      { id: 'RB-2', requirement: 'REQ-1', level: 'pitfall', kind: 'grep', path: 'out.txt', pattern: 'stub', expect: 'absent', origin: 'user', description: 'no stub wording' },
      { id: 'RB-3', requirement: 'REQ-1', level: 'important', kind: 'judge', anchor: 'REF-1', evidence: '.harness/tasks/feat/evaluation/judge-rb-3.json', origin: 'planner' },
    ],
  });
  const r = run(dir, ['clarify-done', 'feat']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Origin audit/);
  assert.match(r.stdout, /RB-1 \(essential, origin: planner\)/);
  assert.doesNotMatch(r.stdout, /RB-2 \(pitfall/, 'user-asked pitfalls are not on the audit surface');
});
