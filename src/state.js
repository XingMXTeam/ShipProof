import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, appendFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { featureDir } from './config.js';

export const PHASES = ['clarify', 'implement', 'evaluate', 'review', 'verify', 'done', 'paused'];

export function statePath(root, feature) {
  return path.join(featureDir(root, feature), 'state.json');
}

export function createState(feature, title = '') {
  const now = Date.now();
  return {
    version: 2,
    feature,
    title,
    phase: 'clarify',
    createdAt: now,
    updatedAt: now,
    macroCycle: { current: 1, max: null }, // max copied from config budgets at creation time
    consecutivePasses: 0,
    clarificationComplete: false,
    tasks: [], // { id, title, requirements: [], status: pending|done|failed, attempts, commitSha }
    history: [], // append-only phase/event records
    lastEvaluation: null, // { at, verdict, score, vetoed: [], reportPath }
    lastReview: null, // { at, verdict, pending: [itemIds], packageAt } — the review phase's record (v2)
    lastFailure: null,
  };
}

/**
 * v1 -> v2 (the review phase). In-memory on load; the migrated shape is
 * persisted by whichever command next saves state. Nothing else changes:
 * a v1 feature mid-flight resumes exactly where it was.
 */
export function migrateState(state) {
  if (!state || typeof state !== 'object') return state;
  if ((state.version ?? 1) < 2) {
    state.version = 2;
    state.lastReview ??= null;
  }
  return state;
}

export function loadState(root, feature) {
  const file = statePath(root, feature);
  if (!existsSync(file)) {
    throw new Error(`No state for feature "${feature}". Run "harness new ${feature}" first.`);
  }
  return migrateState(JSON.parse(readFileSync(file, 'utf8')));
}

export function saveState(root, state) {
  state.updatedAt = Date.now();
  const file = statePath(root, state.feature);
  mkdirSync(path.dirname(file), { recursive: true });
  // Atomic write-then-rename keeps a crash mid-write from corrupting the only resume record.
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(tmp, file);
}

export function record(state, event) {
  state.history.push({ at: Date.now(), ...event });
}

export function appendFailureLog(root, feature, line) {
  const file = path.join(featureDir(root, feature), 'failure-log.md');
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, `- ${new Date().toISOString()} ${line}\n`);
}

/** Simple advisory lock so two CLI invocations never interleave state writes. */
export function acquireLock(root, feature) {
  const lockFile = path.join(featureDir(root, feature), '.lock');
  mkdirSync(path.dirname(lockFile), { recursive: true });
  const payload = JSON.stringify({ pid: process.pid, at: Date.now() });
  try {
    writeFileSync(lockFile, payload, { flag: 'wx' });
  } catch (err) {
    if (err?.code !== 'EEXIST') throw err;
    let info = null;
    try { info = JSON.parse(readFileSync(lockFile, 'utf8')); } catch { /* corrupt/half-written lock */ }
    const stale = !info || (Date.now() - info.at > 10 * 60 * 1000);
    if (!stale) {
      throw new Error(`Feature "${feature}" is locked by pid ${info.pid} (lock is ${Math.round((Date.now() - info.at) / 1000)}s old). If that process is gone, delete ${lockFile}.`);
    }
    rmSync(lockFile, { force: true });
    writeFileSync(lockFile, payload, { flag: 'wx' });
  }
  return () => rmSync(lockFile, { force: true });
}

export async function withLock(root, feature, fn) {
  const release = acquireLock(root, feature);
  try {
    return await fn();
  } finally {
    release();
  }
}
