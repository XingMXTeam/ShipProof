import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { loadRubric, coverageGaps, e2eCategoryGaps, purityGaps } from './rubric.js';
import { loadVision, visionProblems } from './vision.js';
import { featureDir } from './config.js';
import { record, appendFailureLog } from './state.js';

/**
 * Decide what happens next from state alone. This is the resume core:
 * kill the process at any point, run `harness next`, and you get the same
 * answer a fresh session would have derived — nothing lives in chat memory.
 */
export function nextAction(root, state, config) {
  const base = { feature: state.feature, phase: state.phase, macroCycle: state.macroCycle.current };
  switch (state.phase) {
    case 'clarify': {
      if (!state.clarificationComplete) {
        if (state.prd?.source === 'imported') {
          const p = state.prd;
          const numbering = p.numberingComplete
            ? `${p.requirements} requirement(s) numbered REQ-n with no gaps`
            : p.requirements > 0
              ? `numbering has gaps (missing: ${(p.missingNumbers ?? []).join(', ') || 'unknown'}) — add the missing REQ-n ids to prd.md in place, preserving the user's wording; never renumber existing ids`
              : 'no REQ-n numbering found — add REQ-n ids to the requirement lines in prd.md in place, preserving the user\'s wording';
          return { ...base, action: 'clarify', prdImported: true, instruction: `prd.md was imported from "${p.from}" (${numbering}). SHORTENED clarify: do NOT re-interview the whole feature and do NOT rewrite the PRD. Present the imported PRD to the user for confirmation and ask ONLY about gaps: decisions the PRD leaves open, plus the numbering state above. Record the confirmation in clarification/summary.md (confirmed-by-user, open-questions: 0), then write vision.md (REF/ANTI/RL quality anchors) + rubric.json (requirements lifted verbatim from prd.md's REQ ids) + tasks.json and run: harness clarify-done ${state.feature}` };
        }
        return { ...base, action: 'clarify', instruction: 'Run the clarify step with the user. Do NOT write formal plan/rubric files as final until the user confirms the summary and open questions are zero. Then write vision.md (REF/ANTI/RL quality anchors) + rubric.json + tasks and run: harness clarify-done ' + state.feature };
      }
      return { ...base, action: 'clarify-done', instruction: 'Clarification is marked complete; run harness clarify-done to re-check rubric coverage.' };
    }
    case 'implement': {
      // Rubric evolution comes first: suggestions the evaluator filed must
      // be answered by the planner before anyone fixes against the rubric.
      if (state.remediation?.length && state.pendingRefinements?.length) {
        return { ...base, action: 'replan', refinements: state.pendingRefinements.map((r) => r.id), items: state.remediation, instruction: `The last evaluation failed and filed ${state.pendingRefinements.length} rubric refinement suggestion(s). Planner: decide each one (accepted | rejected with a reason) in replan-decisions.json, apply the accepted ones to rubric.json (tighten only; loosening needs a human), add tasks for open items that need new work, then run: harness replan-done ${state.feature}` };
      }
      const pending = state.tasks.find((t) => t.status !== 'done');
      if (pending) {
        return { ...base, action: 'implement-task', task: pending, instruction: `Implement task ${pending.id} (${pending.title}). Small loop: implement -> run its checks -> precise git commit -> harness task-done ${state.feature} ${pending.id} --sha <sha>. Do not start the next task before this one is recorded done.` };
      }
      if (state.remediation?.length && !state.remediationFixedAt) {
        return { ...base, action: 'remediate', items: state.remediation, instruction: `Fix ONLY these open evaluation items, commit precisely, then run: harness remediate-done ${state.feature} --sha <sha>. Do not run harness eval yourself — a fresh evaluator judges the fix.` };
      }
      return { ...base, action: 'evaluate', instruction: (state.remediation?.length ? 'The remediation is recorded. ' : 'All tasks are recorded done. ') + 'Dispatch the evaluator (fresh context) to produce judge evidence, then run: harness eval ' + state.feature };
    }
    case 'review': {
      const pending = state.lastReview?.pending ?? [];
      return { ...base, action: 'review', items: pending, instruction: `The last evaluation left ${pending.length} item(s) unverified (interactive/human): ${pending.join(', ') || 'none recorded'}. If no fresh review package exists, run: harness review-pack ${state.feature}. Then dispatch the reviewer (fresh context, operating capability) with the package — it performs each item's assertion and writes the review report. Human items wait for a human's own report entries. Then run: harness review-merge ${state.feature}` };
    }
    case 'verify': {
      return { ...base, action: 'confirm-evaluation', instruction: 'A first full pass is recorded. Get a FRESH independent evaluation (new evaluator context; regenerate every judge evidence file — evidence older than the previous evaluation is unverified), then run: harness eval ' + state.feature };
    }
    case 'paused': {
      return { ...base, action: 'human-decision', reason: state.pauseReason ?? 'budget exhausted', instruction: 'The harness paused itself instead of burning more cycles. A human must review the last evaluation report, then either raise budgets in harness.config.json or run: harness resume ' + state.feature };
    }
    case 'done': {
      return { ...base, action: 'none', instruction: 'Feature is done: evaluation passed, delivery gate passed, stable-pass requirement met.' };
    }
    default:
      return { ...base, action: 'unknown', instruction: `Unknown phase ${state.phase}` };
  }
}

export function tryLoadRubric(root, feature) {
  try {
    return loadRubric(root, feature);
  } catch {
    return null;
  }
}

/** Apply an evaluation result to the state machine. Returns a routing summary. */
export function applyEvaluation(root, state, config, evaluation, gateResult) {
  state.remediationFixedAt = null;
  state.lastEvaluation = { at: evaluation.at, verdict: evaluation.verdict, score: evaluation.score, vetoed: evaluation.vetoed };

  if (evaluation.verdict !== 'pass') {
    const results = evaluation.results ?? [];
    const unverifiedIds = evaluation.unverified ?? results.filter((r) => r.status === 'unverified').map((r) => r.id);
    const pendingReview = results
      .filter((r) => r.status === 'unverified' && (r.verify === 'interactive' || r.verify === 'human'))
      .map((r) => r.id);
    // Unverified work is nobody's homework yet: it routes to the review
    // phase (interactive/human items) or back to the evaluator (judge
    // evidence only) — never to the developer. Sending an unverified
    // item into remediation is how teams burn cycles "fixing" code that
    // was never shown to be broken.
    if (pendingReview.length) {
      state.consecutivePasses = 0;
      state.remediation = [];
      state.lastReview = { at: evaluation.at, verdict: evaluation.verdict, pending: pendingReview, packageAt: state.lastReview?.packageAt ?? null };
      record(state, { event: 'routed-to-review', verdict: evaluation.verdict, pending: pendingReview });
      state.phase = 'review';
      return { routed: 'review', pendingReview, verdict: evaluation.verdict };
    }
    const openItems = results.filter((r) => r.status !== 'unverified' && r.score < 1).map((r) => r.id);
    if (evaluation.verdict === 'incomplete' || (openItems.length === 0 && unverifiedIds.length > 0)) {
      state.consecutivePasses = 0;
      state.remediation = [];
      // Leaving verify ensures Inv_VerifyPassBounds (verify => consecutivePasses >= 1).
      if (state.phase === 'verify') state.phase = 'implement';
      record(state, { event: 'evaluation-incomplete', pendingEvidence: unverifiedIds });
      return { routed: 're-evaluate', pendingEvidence: unverifiedIds, reason: 'only judge evidence is missing or unusable — a fresh evaluator produces it; nothing here is the developer\'s to fix' };
    }
    // Genuine failure. Unverified items (judge evidence only — the
    // interactive/human ones routed to review above) are not open
    // items: the developer cannot fix a judgment nobody has made.
    state.consecutivePasses = 0;
    state.lastFailure = { at: evaluation.at, kind: 'evaluation', vetoed: evaluation.vetoed, openItems };
    appendFailureLog(root, state.feature, `evaluation failed score=${evaluation.score} vetoed=${evaluation.vetoed.map((v) => v.id).join(',') || 'none'} open=${openItems.join(',')}`);
    // Preserve openItems even when pausing so `harness resume` routes straight to remediation/replan.
    state.remediation = openItems;
    if (state.macroCycle.current >= (state.macroCycle.max ?? config.budgets.maxMacroCycles)) {
      state.phase = 'paused';
      state.pauseReason = `macro cycle budget exhausted (${state.macroCycle.current} cycles) with evaluation still failing`;
      record(state, { event: 'paused', reason: state.pauseReason });
      return { routed: 'paused', reason: state.pauseReason };
    }
    state.macroCycle.current += 1;
    state.phase = 'implement';
    record(state, { event: 'evaluation-failed', score: evaluation.score, vetoed: evaluation.vetoed, nextMacroCycle: state.macroCycle.current });
    const replan = Boolean(state.pendingRefinements?.length);
    return { routed: replan ? 'replan' : 'remediate', openItems, macroCycle: state.macroCycle.current, ...(replan ? { reason: 'the planner answers the rubric refinement suggestions before the developer fixes the open items' } : {}) };
  }

  // Pass path.
  state.remediation = [];
  state.consecutivePasses += 1;
  record(state, { event: 'evaluation-passed', score: evaluation.score, consecutivePasses: state.consecutivePasses, phaseAtEval: state.phase });

  const needed = config.autoStop.requiredStablePasses;
  if (state.consecutivePasses < needed) {
    state.phase = 'verify';
    return { routed: 'verify', reason: `needs ${needed} stable passes, has ${state.consecutivePasses}; a fresh confirmation evaluation is required` };
  }

  if (!gateResult.passed) {
    state.consecutivePasses = 0;
    state.lastFailure = { at: Date.now(), kind: 'gate', failedAt: gateResult.failedAt };
    appendFailureLog(root, state.feature, `delivery gate failed at: ${gateResult.failedAt}`);
    state.remediation = ['gate:' + gateResult.failedAt];
    if (state.macroCycle.current >= (state.macroCycle.max ?? config.budgets.maxMacroCycles)) {
      state.phase = 'paused';
      state.pauseReason = `macro cycle budget exhausted (${state.macroCycle.current} cycles) with delivery gate failing at ${gateResult.failedAt}`;
      record(state, { event: 'paused', reason: state.pauseReason });
      return { routed: 'paused', reason: state.pauseReason };
    }
    state.macroCycle.current += 1;
    state.phase = 'implement';
    record(state, { event: 'gate-failed', failedAt: gateResult.failedAt, nextMacroCycle: state.macroCycle.current });
    return { routed: 'remediate', openItems: state.remediation, reason: 'delivery gate failed', macroCycle: state.macroCycle.current };
  }

  state.phase = 'done';
  record(state, { event: 'done', score: evaluation.score });
  return { routed: 'done' };
}

export function checkCoverage(root, state) {
  const rubric = tryLoadRubric(root, state.feature);
  if (!rubric) return { ok: false, gaps: [{ requirement: '*', problem: 'rubric.json missing or invalid' }] };
  const gaps = coverageGaps(rubric);

  // Purity gate (SPEC §6.5): only the blocking half of the requirement
  // purity lint joins this gate — a claimed hard constraint with no
  // human approval on record. Sink suggestions stay reports (see
  // purityFindings); a heuristic never blocks a contract on its own.
  gaps.push(...purityGaps(rubric));

  // Quality anchoring: vision.md must exist and be structurally sound,
  // judge items must cite anchors that exist, and every requirement needs
  // a quality (judge) item — or an explicit, reasoned waiver. "We didn't
  // think about quality for this one" must be said out loud, in writing.
  const vision = loadVision(root, state.feature);
  if (!vision) {
    gaps.push({ requirement: '*', problem: 'vision.md missing — quality anchors (REF/ANTI/RL) are written during clarify, before code' });
  } else {
    for (const p of visionProblems(vision)) gaps.push({ requirement: '*', problem: p });
    for (const it of rubric.items) {
      if (it.kind === 'judge' && it.anchor && !vision.has(it.anchor)) {
        gaps.push({ requirement: it.requirement ?? '*', problem: `item ${it.id}: cites vision anchor ${it.anchor}, which does not exist in vision.md` });
      }
    }
    const waivers = new Set((rubric.qualityWaivers ?? []).map((w) => w.requirement));
    for (const req of rubric.requirements) {
      const hasQuality = rubric.items.some((i) => i.requirement === req.id && i.kind === 'judge');
      if (!hasQuality && !waivers.has(req.id)) {
        gaps.push({ requirement: req.id, problem: 'no judge (quality) item maps to this requirement and no qualityWaivers entry excuses it — add an anchored judge item or a reasoned waiver' });
      }
    }
  }

  // E2E category quotas (only when the rubric declares them).
  if (rubric.e2eCategories) {
    const casesFile = path.join(featureDir(root, state.feature), 'e2e-cases.json');
    let cases = null;
    if (existsSync(casesFile)) { try { cases = JSON.parse(readFileSync(casesFile, 'utf8')); } catch { cases = null; } }
    gaps.push(...e2eCategoryGaps(rubric, cases));
  }

  // UI journeys must visit pages the capture step will screenshot.
  const casesPath = path.join(featureDir(root, state.feature), 'e2e-cases.json');
  const pagesPath = path.join(featureDir(root, state.feature), 'pages.json');
  if (existsSync(casesPath) && existsSync(pagesPath)) {
    let cases = null;
    let pages = null;
    try { cases = JSON.parse(readFileSync(casesPath, 'utf8')); } catch { /* reported above when quotas are declared */ }
    try { const raw = JSON.parse(readFileSync(pagesPath, 'utf8')); pages = Array.isArray(raw) ? raw : raw.pages; } catch { gaps.push({ requirement: '*', problem: 'pages.json is not valid JSON' }); }
    if (Array.isArray(cases) && Array.isArray(pages)) {
      const pathname = (r) => String(r ?? '').split(/[?#]/)[0];
      const known = new Set(pages.map((p) => pathname(p.route)));
      for (const c of cases) {
        if (c.category === 'uiJourney' && c.route && !known.has(pathname(c.route))) {
          gaps.push({ requirement: c.mapsTo ?? '*', problem: `e2e case ${c.id}: uiJourney route ${c.route} is not in pages.json — evidence capture would never screenshot it` });
        }
      }
    }
  }

  return { ok: gaps.length === 0, gaps, rubric };
}

/**
 * The fixed verdict -> next-step table. Every host reads the same table
 * (hook context, protocol skill, docs/orchestration.md); nobody improvises
 * a different route, and nobody stops at a summary between two rows.
 */
export const VERDICT_ROUTES = [
  { when: 'eval pass, stable passes still needed', phase: 'verify', next: 'confirm-evaluation', who: 'evaluator (fresh context)' },
  { when: 'eval pass, stable passes met, delivery gate green', phase: 'done', next: 'none', who: 'report to the user' },
  { when: 'eval pass, delivery gate red', phase: 'implement', next: 'remediate', who: 'developer' },
  { when: 'eval incomplete or vetoed only by unverified interactive/human items', phase: 'review', next: 'review', who: 'reviewer (fresh context); human items wait for a human' },
  { when: 'review merge pass', phase: 'verify', next: 'confirm-evaluation', who: 'evaluator (fresh context)' },
  { when: 'review merge fail (a reviewed item failed, or a veto stands)', phase: 'implement', next: 'remediate', who: 'developer' },
  { when: 'review merge still incomplete (items remain unverified)', phase: 'review', next: 'review', who: 'reviewer; human items wait for a human' },
  { when: 'eval incomplete, judge evidence only (missing, stale or unusable)', phase: 'implement', next: 'evaluate', who: 'evaluator (fresh context)' },
  { when: 'eval fail (veto or below passScore), refinement suggestions filed', phase: 'implement', next: 'replan', who: 'planner' },
  { when: 'eval fail (veto or below passScore), no suggestions', phase: 'implement', next: 'remediate', who: 'developer' },
  { when: 'eval fail, macro-cycle budget exhausted', phase: 'paused', next: 'human-decision', who: 'the user' },
];
