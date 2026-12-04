#!/usr/bin/env node
/**
 * Exhaustive BFS State-Space Model Checker mirroring specs/HarnessKernel.tla.
 *
 * Explores 100% of reachable states under two models:
 *   --mode=buggy  Faithful model of the original codebase before fixes
 *                 (reproduces every logic bug with shortest counterexample trace).
 *   --mode=fixed  Model of the hardened TLA+-verified kernel
 *                 (proves 0 invariant violations across the entire reachable graph).
 */

const CONST = {
  MaxTasks: 1,
  MaxMacroCycles: 2,
  RequiredStablePasses: 3,
  MaxTaskRetries: 2,
};

const OUTCOMES = [
  'pass-gate-ok',
  'pass-gate-fail',
  'fail-open',
  'fail-unverified-judge',
  'review-needed',
  'incomplete-judge',
];

function nextAction(s) {
  if (s.phase === 'clarify') return s.clarificationComplete ? 'clarify-done' : 'clarify';
  if (s.phase === 'implement') {
    if (s.remediationOpen && s.pendingRefinements) return 'replan';
    if (s.tasksPending > 0) return 'implement-task';
    if (s.remediationOpen && !s.remediationFixed) return 'remediate';
    return 'evaluate';
  }
  if (s.phase === 'review') return 'review';
  if (s.phase === 'verify') return 'confirm-evaluation';
  if (s.phase === 'paused') return 'human-decision';
  return 'none';
}

function initState() {
  return {
    phase: 'clarify',
    clarificationComplete: false,
    tasksPending: 0,
    taskAttempts: 0,
    macroCycle: 1,
    consecutivePasses: 0,
    remediationOpen: false,
    remediationFixed: false,
    pendingRefinements: false,
    reviewPending: false,
    reviewPackageFresh: false,
    hadDone: false,
    gateFailLoopCount: 0, // tracks unbounded gate-fail cycling
  };
}

function keyOf(s) {
  return JSON.stringify([
    s.phase,
    s.clarificationComplete ? 1 : 0,
    s.tasksPending,
    s.taskAttempts,
    s.macroCycle,
    s.consecutivePasses,
    s.remediationOpen ? 1 : 0,
    s.remediationFixed ? 1 : 0,
    s.pendingRefinements ? 1 : 0,
    s.reviewPending ? 1 : 0,
    s.reviewPackageFresh ? 1 : 0,
    s.hadDone ? 1 : 0,
    s.gateFailLoopCount,
  ]);
}

function clone(s) {
  return { ...s };
}

/** Faithful model of the ORIGINAL codebase before fixes. */
function transitionsBuggy(s) {
  const out = [];
  const push = (label, ns) => out.push({ label, state: ns });

  // BUG-1: cmdClarifyDone has NO phase guard — callable in ANY phase!
  {
    const ns = clone(s);
    ns.phase = 'implement';
    ns.clarificationComplete = true;
    ns.tasksPending = CONST.MaxTasks;
    ns.taskAttempts = 0;
    push('clarify-done', ns);
  }

  // BUG-1 & BUG-7: cmdTaskDone has NO phase guard & NEVER pauses on MaxTaskRetries
  if (s.tasksPending > 0) {
    const pass = clone(s);
    pass.tasksPending -= 1;
    pass.taskAttempts = 0;
    push('task-done(pass)', pass);

    if (s.taskAttempts <= CONST.MaxTaskRetries) {
      const fail = clone(s);
      fail.taskAttempts += 1; // exceeds MaxTaskRetries!
      push('task-done(fail)', fail);
    }
  }

  // BUG-1: cmdReplanDone has NO phase guard
  if (s.pendingRefinements) {
    for (const addsTask of [false, true]) {
      const ns = clone(s);
      ns.pendingRefinements = false;
      if (addsTask && ns.tasksPending < CONST.MaxTasks) ns.tasksPending += 1;
      push(`replan-done(addsTask=${addsTask})`, ns);
    }
  }

  // BUG-1: cmdRemediateDone has NO phase guard & NO pendingRefinements guard
  if (s.remediationOpen) {
    const ns = clone(s);
    ns.remediationFixed = true;
    push('remediate-done', ns);
  }

  // BUG-1: cmdReviewPack has NO phase guard
  if (s.clarificationComplete) {
    const ns = clone(s);
    ns.reviewPackageFresh = true;
    push('review-pack', ns);
  }

  // Shared buggy applyEvaluation
  const applyBuggy = (base, outcome, ref, label) => {
    const ns = clone(base);
    ns.remediationFixed = false;
    if (ref) ns.pendingRefinements = true;

    if (outcome === 'review-needed') {
      ns.consecutivePasses = 0;
      ns.remediationOpen = false;
      ns.reviewPending = true;
      ns.phase = 'review';
      push(label, ns);
      return;
    }
    if (outcome === 'incomplete-judge') {
      // BUG-3: resets consecutivePasses = 0 but leaves phase = 'verify'!
      ns.consecutivePasses = 0;
      ns.remediationOpen = false;
      push(label, ns);
      return;
    }
    if (outcome === 'fail-unverified-judge') {
      // BUG-5: burns macroCycle with empty openItems!
      ns.consecutivePasses = 0;
      if (ns.macroCycle >= CONST.MaxMacroCycles) {
        ns.phase = 'paused';
      } else {
        ns.macroCycle += 1;
        ns.phase = 'implement';
        ns.remediationOpen = false; // openItems was []!
      }
      push(label, ns);
      return;
    }
    if (outcome === 'fail-open') {
      ns.consecutivePasses = 0;
      if (ns.macroCycle >= CONST.MaxMacroCycles) {
        // BUG-6: pauses WITHOUT setting remediationOpen = true!
        ns.phase = 'paused';
      } else {
        ns.macroCycle += 1;
        ns.phase = 'implement';
        ns.remediationOpen = true;
      }
      push(label, ns);
      return;
    }
    if (outcome === 'pass-gate-ok') {
      ns.remediationOpen = false;
      ns.consecutivePasses = Math.min(ns.consecutivePasses + 1, CONST.RequiredStablePasses);
      // BUG-2: `phase !== 'verify' && consecutivePasses < needed` skips verify on 2nd pass when needed=3!
      if (ns.phase !== 'verify' && ns.consecutivePasses < CONST.RequiredStablePasses) {
        ns.phase = 'verify';
      } else {
        ns.phase = 'done';
        ns.hadDone = true;
      }
      push(label, ns);
      return;
    }
    if (outcome === 'pass-gate-fail') {
      // BUG-4: gate failure NEVER increments macroCycle or pauses!
      ns.consecutivePasses = 0;
      ns.phase = 'implement';
      ns.remediationOpen = true;
      ns.gateFailLoopCount = Math.min(ns.gateFailLoopCount + 1, CONST.MaxMacroCycles + 1);
      push(label, ns);
    }
  };

  // BUG-1: cmdEval only checks clarificationComplete, tasksPending===0, !(pendingRefinements && remediationOpen)
  // Does NOT check phase (can run in paused/done/review or skip remediation!)
  if (s.clarificationComplete && s.tasksPending === 0 && !(s.pendingRefinements && s.remediationOpen)) {
    for (const o of OUTCOMES) {
      const willFinish = s.phase === 'verify' || s.consecutivePasses + 1 >= CONST.RequiredStablePasses;
      if (o === 'pass-gate-fail' && !willFinish) continue;
      for (const ref of [false, true]) {
        applyBuggy(s, o, ref, `eval(${o},ref=${ref})`);
      }
    }
  }

  // BUG-1: cmdReviewMerge only checks clarificationComplete and reviewPackageFresh (NOT phase, NOT tasksPending!)
  if (s.clarificationComplete && s.reviewPackageFresh) {
    for (const o of OUTCOMES) {
      const willFinish = s.phase === 'verify' || s.consecutivePasses + 1 >= CONST.RequiredStablePasses;
      if (o === 'pass-gate-fail' && !willFinish) continue;
      applyBuggy(s, o, false, `review-merge(${o})`);
    }
  }

  if (s.phase === 'paused') {
    const ns = clone(s);
    ns.phase = 'implement';
    ns.macroCycle = 1;
    push('resume', ns);
  }

  return out;
}

/** Faithful model of the FIXED / HARDENED TLA+ specification. */
function transitionsFixed(s) {
  const out = [];
  const push = (label, ns) => out.push({ label, state: ns });

  if (s.phase === 'clarify') {
    const ns = clone(s);
    ns.phase = 'implement';
    ns.clarificationComplete = true;
    ns.tasksPending = CONST.MaxTasks;
    ns.taskAttempts = 0;
    push('clarify-done', ns);
  }

  if (s.phase === 'implement' && !(s.remediationOpen && s.pendingRefinements) && s.tasksPending > 0) {
    const pass = clone(s);
    pass.tasksPending -= 1;
    pass.taskAttempts = 0;
    push('task-done(pass)', pass);

    const fail = clone(s);
    if (s.taskAttempts + 1 >= CONST.MaxTaskRetries) {
      fail.taskAttempts = CONST.MaxTaskRetries;
      fail.phase = 'paused';
    } else {
      fail.taskAttempts += 1;
    }
    push('task-done(fail)', fail);
  }

  if (s.phase === 'implement' && s.pendingRefinements) {
    for (const addsTask of [false, true]) {
      const ns = clone(s);
      ns.pendingRefinements = false;
      if (addsTask && ns.tasksPending < CONST.MaxTasks) ns.tasksPending += 1;
      push(`replan-done(addsTask=${addsTask})`, ns);
    }
  }

  if (s.phase === 'implement' && s.remediationOpen && !s.remediationFixed && !s.pendingRefinements && s.tasksPending === 0) {
    const ns = clone(s);
    ns.remediationFixed = true;
    push('remediate-done', ns);
  }

  if (s.phase === 'review' && s.reviewPending) {
    const ns = clone(s);
    ns.reviewPackageFresh = true;
    push('review-pack', ns);
  }

  const applyFixed = (base, outcome, ref, label) => {
    const ns = clone(base);
    ns.remediationFixed = false;
    if (outcome === 'review-needed') {
      ns.consecutivePasses = 0;
      ns.remediationOpen = false;
      ns.reviewPending = true;
      ns.reviewPackageFresh = false;
      ns.phase = 'review';
      if (ref) ns.pendingRefinements = true;
      push(label, ns);
      return;
    }
    if (outcome === 'incomplete-judge' || outcome === 'fail-unverified-judge') {
      ns.consecutivePasses = 0;
      ns.remediationOpen = false;
      ns.reviewPending = false;
      ns.reviewPackageFresh = false;
      ns.phase = 'implement';
      if (ref) ns.pendingRefinements = true;
      push(label, ns);
      return;
    }
    if (outcome === 'fail-open') {
      ns.consecutivePasses = 0;
      ns.reviewPending = false;
      ns.reviewPackageFresh = false;
      ns.remediationOpen = true;
      if (ref) ns.pendingRefinements = true;
      if (ns.macroCycle >= CONST.MaxMacroCycles) {
        ns.phase = 'paused';
      } else {
        ns.macroCycle += 1;
        ns.phase = 'implement';
      }
      push(label, ns);
      return;
    }
    if (outcome === 'pass-gate-ok') {
      ns.remediationOpen = false;
      ns.reviewPending = false;
      ns.reviewPackageFresh = false;
      ns.pendingRefinements = false;
      ns.consecutivePasses += 1;
      if (ns.consecutivePasses < CONST.RequiredStablePasses) {
        ns.phase = 'verify';
      } else {
        ns.phase = 'done';
        ns.hadDone = true;
      }
      push(label, ns);
      return;
    }
    if (outcome === 'pass-gate-fail') {
      ns.consecutivePasses = 0;
      ns.reviewPending = false;
      ns.reviewPackageFresh = false;
      ns.remediationOpen = true;
      ns.pendingRefinements = false;
      if (ns.macroCycle >= CONST.MaxMacroCycles) {
        ns.phase = 'paused';
      } else {
        ns.macroCycle += 1;
        ns.phase = 'implement';
      }
      push(label, ns);
    }
  };

  if (s.clarificationComplete && (s.phase === 'verify' || (s.phase === 'implement' && nextAction(s) === 'evaluate'))) {
    for (const o of OUTCOMES) {
      if (o === 'pass-gate-fail' && s.consecutivePasses + 1 < CONST.RequiredStablePasses) continue;
      for (const ref of [false, true]) {
        applyFixed(s, o, ref, `eval(${o},ref=${ref})`);
      }
    }
  }

  if (s.phase === 'review' && s.reviewPackageFresh) {
    for (const o of OUTCOMES) {
      if (o === 'pass-gate-fail' && s.consecutivePasses + 1 < CONST.RequiredStablePasses) continue;
      for (const ref of [false, true]) {
        applyFixed(s, o, ref, `review-merge(${o},ref=${ref})`);
      }
    }
  }

  if (s.phase === 'paused') {
    const ns = clone(s);
    ns.phase = 'implement';
    ns.macroCycle = 1;
    ns.taskAttempts = 0;
    ns.gateFailLoopCount = 0;
    push('resume', ns);
  }

  return out;
}

const INVARIANTS = [
  ['Inv_TerminalDoneImmutable', (s) => !s.hadDone || s.phase === 'done'],
  ['Inv_DoneRequiresStablePasses', (s) => s.phase !== 'done' || (s.consecutivePasses >= CONST.RequiredStablePasses && s.tasksPending === 0 && !s.remediationOpen)],
  ['Inv_VerifyPassBounds', (s) => s.phase !== 'verify' || (s.consecutivePasses >= 1 && s.consecutivePasses < CONST.RequiredStablePasses)],
  ['Inv_MacroCycleBounded', (s) => s.macroCycle <= CONST.MaxMacroCycles && s.gateFailLoopCount <= CONST.MaxMacroCycles],
  ['Inv_TaskRetriesBounded', (s) => s.taskAttempts <= CONST.MaxTaskRetries],
  ['Inv_ReviewHasPending', (s) => s.phase !== 'review' || s.reviewPending],
  ['Inv_ClarifyBeforeWork', (s) => s.phase === 'clarify' || s.clarificationComplete],
  ['Inv_PausedPreservesWork', (s) => s.phase !== 'paused' || (s.tasksPending > 0 || s.remediationOpen)],
  ['Inv_NoSilentBypassFromPaused', (_s, prev, label) => !prev || prev.phase !== 'paused' || label === 'resume'],
];

function checkModel(mode) {
  const stepFn = mode === 'buggy' ? transitionsBuggy : transitionsFixed;
  const start = initState();
  const visited = new Set([keyOf(start)]);
  const queue = [{ state: start, trace: [] }];
  const violations = new Map();
  let transitions = 0;

  while (queue.length) {
    const { state, trace } = queue.shift();
    for (const { label, state: next } of stepFn(state)) {
      transitions += 1;
      for (const [name, pred] of INVARIANTS) {
        if (!violations.has(name) && !pred(next, state, label)) {
          violations.set(name, { trace: [...trace, label], state: next });
        }
      }
      const k = keyOf(next);
      if (!visited.has(k)) {
        visited.add(k);
        queue.push({ state: next, trace: [...trace, label] });
      }
    }
  }

  console.log(`\n=== TLA+ Exhaustive Model Check (${mode.toUpperCase()}) ===`);
  console.log(`States explored: ${visited.size} | Transitions checked: ${transitions}`);
  if (violations.size === 0) {
    console.log(`PASS: All ${INVARIANTS.length} safety invariants hold across 100% of reachable states.`);
    return 0;
  }
  console.log(`FAIL: ${violations.size} invariant violation(s) found:\n`);
  for (const [name, v] of violations.entries()) {
    console.log(`  ✗ ${name}`);
    console.log(`    Shortest counterexample: ${v.trace.join(' -> ')}`);
    console.log(`    Violating state: phase=${v.state.phase} passes=${v.state.consecutivePasses} macro=${v.state.macroCycle} tasks=${v.state.tasksPending} attempts=${v.state.taskAttempts} remOpen=${v.state.remediationOpen} hadDone=${v.state.hadDone} gateLoops=${v.state.gateFailLoopCount}`);
  }
  return 1;
}

const modeArg = process.argv.find((a) => a.startsWith('--mode='))?.split('=')[1] ?? 'both';
let code = 0;
if (modeArg === 'both') {
  checkModel('buggy');
  code = checkModel('fixed');
} else {
  code = checkModel(modeArg);
}
process.exit(code);
