import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const SCRIPT = path.join(ROOT, 'theater', 'build-events.mjs');

test('theater event layer: notice-list aggregates into one beat timeline with the full fail->replan->pass arc', () => {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'harness-theater-')), 'events.json');
  const r = spawnSync(process.execPath, [SCRIPT, path.join(ROOT, 'examples', 'notice-list'), 'notice-list', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const data = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(data.feature, 'notice-list');
  const types = data.beats.map((b) => b.type);
  assert.equal(types[0], 'contract');
  assert.equal(data.beats[0].items.length, 13);
  assert.equal(types.at(-1), 'settle');
  assert.equal(data.beats.at(-1).score, 1);
  const veto = data.beats.find((b) => b.type === 'veto');
  assert.ok(veto, 'the cycle-1 veto survives aggregation');
  assert.equal(veto.items[0].id, 'RB-6');
  const summaries = data.beats.filter((b) => b.type === 'eval-summary');
  assert.deepEqual(summaries.map((s) => s.verdict), ['fail', 'pass', 'pass']);
  assert.ok(types.indexOf('replan') > types.indexOf('veto'), 'replan follows the veto');
  assert.equal(data.beats.filter((b) => b.type === 'item-verdict').length, 39); // 13 results x 3 reports
  assert.ok(data.beats.every((b, i) => b.seq === i), 'beats are sequentially numbered');
});
