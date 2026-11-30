import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { analyzePrd, lintRequirementPurity } from '../src/prd.js';
import { validateRubric, purityGaps } from '../src/rubric.js';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'harness.js');

function run(cwd, args, expectOk = true) {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' });
  if (expectOk && r.status !== 0) throw new Error(`harness ${args.join(' ')} failed (${r.status}):\n${r.stdout}\n${r.stderr}`);
  return r;
}

// The Atoms F3 requirements that triggered SPEC decision 11, verbatim in
// spirit: every one mixes design or test text into the requirement.
const ATOMS_F3 = [
  { id: 'REQ-1', description: 'Follow-up messages start a new `run`; current files go to the Engineer, who returns only changed files; a new `versions` row is created with `parent_id` pointing at the previous version.' },
  { id: 'REQ-4', description: 'Download zip exports the current version\u2019s files as a `.zip` (jszip) from the browser or a route handler.' },
  { id: 'REQ-6', description: 'E2E (`LLM_PROVIDER=mock`): iterate with a follow-up, a new version appears, rollback restores the prior preview.' },
];
const PURE = { id: 'REQ-1', description: '用户在已有项目上发送后续消息，系统基于当前版本生成一个新版本；旧版本保留，可查看、可回滚。' };

test('purity lint: Atoms F3 style requirements are flagged, a pure requirement is clean', () => {
  const findings = lintRequirementPurity(ATOMS_F3);
  const rulesFor = (id) => findings.filter((f) => f.id === id).map((f) => f.rule);
  assert.ok(rulesFor('REQ-1').includes('RQ-L1'), 'parent_id / versions-row schema names are RQ-L1');
  assert.ok(rulesFor('REQ-1').includes('RQ-L3'), 'Engineer as actor is RQ-L3');
  assert.ok(rulesFor('REQ-4').includes('RQ-L2'), 'jszip is RQ-L2');
  assert.ok(rulesFor('REQ-6').includes('RQ-L4'), 'LLM_PROVIDER=mock is RQ-L4');
  assert.ok(findings.every((f) => f.severity === 'sink'), 'plain design/test text is a sink report, never a block');
  assert.deepEqual(lintRequirementPurity([PURE]), []);
});

test('analyzePrd: purity findings ride along with the numbering contract', () => {
  const a = analyzePrd('REQ-1: clicking a notice marks it read\nREQ-2: export the project with jszip as a route handler download\n');
  assert.equal(a.numberingComplete, true);
  assert.equal(a.purityClean, false);
  assert.ok(a.purity.some((f) => f.id === 'REQ-2' && f.rule === 'RQ-L2'));
});

test('purity lint: an approved hard constraint legitimizes technical text; an unapproved one blocks', () => {
  const techText = 'The workbench preview reads `projects.current_version_id` and its iframe sandbox is allow-scripts only.';
  const approved = { id: 'REQ-1', description: techText, constraints: [{ category: 'security', reason: 'generated code must not read the host page\u2019s cookies', approved: true }] };
  assert.deepEqual(lintRequirementPurity([approved]).filter((f) => f.rule === 'RQ-L1' || f.rule === 'RQ-L2'), []);
  const unapproved = { id: 'REQ-1', description: techText, constraints: [{ category: 'security', reason: 'generated code must not read cookies' }] };
  const findings = lintRequirementPurity([unapproved]);
  assert.ok(findings.some((f) => f.rule === 'RQ-L6' && f.severity === 'block'));
});

function baseRubric(extra = {}) {
  return {
    version: 1,
    feature: 'purity-demo',
    requirements: [{ id: 'REQ-1', description: 'Users see their projects listed on the home page.' }],
    items: [{ id: 'RB-1', requirement: 'REQ-1', level: 'essential', kind: 'file', path: 'src/home.js' }],
    ...extra,
  };
}

test('validateRubric: designRefs are traced, orphans and essential-on-design-only are rejected (RQ-L7)', () => {
  const ok = baseRubric({ designRefs: [{ id: 'DES-1', serves: ['REQ-1'], description: 'projects table gains a share_slug column' }] });
  ok.items.push({ id: 'RB-2', requirement: 'REQ-1', designRef: 'DES-1', level: 'important', kind: 'grep', path: 'src', pattern: 'share_slug' });
  assert.doesNotThrow(() => validateRubric(ok));

  const orphan = baseRubric({ designRefs: [{ id: 'DES-1', description: 'no serves' }] });
  assert.throws(() => validateRubric(orphan), /serves/);
  const unknownServe = baseRubric({ designRefs: [{ id: 'DES-1', serves: ['REQ-9'], description: 'x' }] });
  assert.throws(() => validateRubric(unknownServe), /unknown requirement/);
  const unknownRef = baseRubric({ designRefs: [{ id: 'DES-1', serves: ['REQ-1'], description: 'x' }] });
  unknownRef.items.push({ id: 'RB-2', designRef: 'DES-9', level: 'important', kind: 'grep', path: 'src', pattern: 'x' });
  assert.throws(() => validateRubric(unknownRef), /unknown design ref/);
  const essentialOnDesign = baseRubric({ designRefs: [{ id: 'DES-1', serves: ['REQ-1'], description: 'x' }] });
  essentialOnDesign.items.push({ id: 'RB-2', designRef: 'DES-1', level: 'essential', kind: 'grep', path: 'src', pattern: 'x' });
  assert.throws(() => validateRubric(essentialOnDesign), /RQ-L7/);
});

test('validateRubric: constraint records need a known category and a reason', () => {
  const badCategory = baseRubric();
  badCategory.requirements[0].constraints = [{ category: 'vibes', reason: 'because', approved: true }];
  assert.throws(() => validateRubric(badCategory), /category/);
  const noReason = baseRubric();
  noReason.requirements[0].constraints = [{ category: 'security', approved: true }];
  assert.throws(() => validateRubric(noReason), /reason/);
});

test('purityGaps: only the unapproved-constraint case blocks the gate', () => {
  const sinkOnly = baseRubric();
  sinkOnly.requirements[0].description = 'The Engineer returns changed files and writes a `versions` row with `parent_id`.';
  assert.deepEqual(purityGaps(sinkOnly), []);
  const blocked = baseRubric();
  blocked.requirements[0].constraints = [{ category: 'security', reason: 'sandbox isolation' }];
  const gaps = purityGaps(blocked);
  assert.equal(gaps.length, 1);
  assert.match(gaps[0].problem, /RQ-L6/);
});

test('new --prd: purity findings are reported and stored, wording untouched', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'harness-purity-test-'));
  run(dir, ['init', '--stack', 'node', '--host', 'generic']);
  const prd = '# Demo\n\n- REQ-1: users can click a project to open it\n- REQ-2: export current files as a zip with jszip from a route handler\n';
  writeFileSync(path.join(dir, 'my-prd.md'), prd);
  const r = run(dir, ['new', 'demo', '--prd', 'my-prd.md', '--json']);
  const out = JSON.parse(r.stdout);
  assert.ok(out.prd.purityFindings.some((f) => f.rule === 'RQ-L2' && f.id === 'REQ-2'));
  const fdir = path.join(dir, '.harness', 'tasks', 'demo');
  assert.equal(readFileSync(path.join(fdir, 'prd.md'), 'utf8'), prd, 'import stays verbatim — the lint reports, it never rewrites');
  const rubric = JSON.parse(readFileSync(path.join(fdir, 'rubric.json'), 'utf8'));
  assert.match(rubric.requirements[1].description, /jszip/, 'seeded requirement keeps the user\u2019s wording; sinking is a human clarify decision');
});
