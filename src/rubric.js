import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { featureDir } from './config.js';
import { ANCHOR_ID } from './vision.js';
import { lintRequirementPurity, CONSTRAINT_CATEGORIES } from './prd.js';

export const LEVELS = ['essential', 'important', 'optional', 'pitfall'];
export const KINDS = ['command', 'file', 'grep', 'judge', 'scan', 'verify'];
export const VERIFY_MODES = ['static', 'interactive', 'human'];
/**
 * Item provenance (SPEC §6.7): who this check came from. `user` — the
 * user asked for this check in so many words during clarification;
 * `planner` — the planner derived it from a requirement; `evaluator` —
 * it entered via an accepted refinement suggestion at replan; `human` —
 * a human added it by hand. Absent means unmarked (rubrics written
 * before v0.15 keep working); unmarked core items join the audit
 * surface, because unprovable provenance is what an audit is for.
 */
export const ORIGINS = ['user', 'planner', 'evaluator', 'human'];
export const SCAN_DIMENSIONS = ['structure', 'data', 'logic', 'ui', 'e2e'];

export const LAYERS = ['L1', 'L2', 'L3', 'L4'];
export const DEFAULT_LAYER_WEIGHTS = { L1: 0.4, L2: 0.25, L3: 0.2, L4: 0.15 };
// Default item weight inside a layer when the item gives none (layered mode only).
export const LEVEL_WEIGHTS = { essential: 1, important: 0.7, optional: 0.3, pitfall: 0.9 };

/** "L1", "L1-function", "l3-ui" -> "L1" / "L3"; anything else -> null. */
export function layerKey(layer) {
  const m = String(layer ?? '').match(/^L([1-4])(?![0-9])/i);
  return m ? `L${m[1]}` : null;
}

export function rubricPath(root, feature) {
  return path.join(featureDir(root, feature), 'rubric.json');
}

export function loadRubric(root, feature) {
  const file = rubricPath(root, feature);
  if (!existsSync(file)) {
    throw new Error(`No rubric.json for "${feature}" (${file}). The planner must write it before implementation starts.`);
  }
  const rubric = JSON.parse(readFileSync(file, 'utf8'));
  validateRubric(rubric);
  return rubric;
}

export function validateRubric(rubric) {
  if (!Array.isArray(rubric.requirements) || rubric.requirements.length === 0) {
    throw new Error('rubric.requirements must be a non-empty array.');
  }
  if (!Array.isArray(rubric.items) || rubric.items.length === 0) {
    throw new Error('rubric.items must be a non-empty array.');
  }
  if (rubric.layerWeights !== undefined && rubric.layerWeights !== null) {
    if (rubric.layerWeights === true) rubric.layerWeights = { ...DEFAULT_LAYER_WEIGHTS };
    if (typeof rubric.layerWeights !== 'object') throw new Error('rubric.layerWeights must be true or an object {L1..L4: weight}.');
    for (const [k, v] of Object.entries(rubric.layerWeights)) {
      if (!LAYERS.includes(k)) throw new Error(`rubric.layerWeights: unknown layer "${k}" (L1|L2|L3|L4).`);
      if (typeof v !== 'number' || v <= 0) throw new Error(`rubric.layerWeights.${k} must be a positive number.`);
    }
  }
  const layered = Boolean(rubric.layerWeights);
  const reqIds = new Set();
  for (const r of rubric.requirements) {
    if (!r.id) throw new Error('Every requirement needs an id.');
    if (reqIds.has(r.id)) throw new Error(`Duplicate requirement id: ${r.id}`);
    reqIds.add(r.id);
    // Hard constraints (SPEC §6.3): the record's *shape* is validated
    // here like everything else in the rubric; whether a human actually
    // approved it is a gate question (purityGaps), not a shape question.
    if (r.constraints !== undefined) {
      if (!Array.isArray(r.constraints)) throw new Error(`Requirement ${r.id}: constraints must be an array.`);
      for (const c of r.constraints) {
        if (!CONSTRAINT_CATEGORIES.includes(c.category ?? c.kind)) throw new Error(`Requirement ${r.id}: constraint category must be one of ${CONSTRAINT_CATEGORIES.join('/')}.`);
        if (!String(c.reason ?? '').trim()) throw new Error(`Requirement ${r.id}: a constraint without a plain-language reason is just a technicality in disguise.`);
      }
    }
  }
  // Design layer (SPEC §6.1): DES-n refs carry the implementation detail
  // that purity keeps out of requirements. Each must say which
  // requirement(s) it serves — an orphan design ref is untraceable
  // detail (RQ-L7).
  const desIds = new Set();
  if (rubric.designRefs !== undefined) {
    if (!Array.isArray(rubric.designRefs)) throw new Error('rubric.designRefs must be an array.');
    for (const d of rubric.designRefs) {
      if (!d.id) throw new Error('Every design ref needs an id.');
      if (desIds.has(d.id)) throw new Error(`Duplicate design ref id: ${d.id}`);
      desIds.add(d.id);
      if (!Array.isArray(d.serves) || d.serves.length === 0) throw new Error(`Design ref ${d.id}: serves must name at least one requirement it implements (RQ-L7).`);
      for (const s of d.serves) if (!reqIds.has(s)) throw new Error(`Design ref ${d.id}: serves unknown requirement "${s}".`);
      if (!String(d.description ?? '').trim()) throw new Error(`Design ref ${d.id}: needs a description.`);
    }
  }
  const itemIds = new Set();
  for (const it of rubric.items) {
    if (!it.id) throw new Error('Every rubric item needs an id.');
    if (itemIds.has(it.id)) throw new Error(`Duplicate rubric item id: ${it.id}`);
    itemIds.add(it.id);
    if (!LEVELS.includes(it.level)) throw new Error(`Item ${it.id}: level must be one of ${LEVELS.join('/')}.`);
    if (!KINDS.includes(it.kind)) throw new Error(`Item ${it.id}: kind must be one of ${KINDS.join('/')}.`);
    // Verification mode: how this item's verdict is earned. Absent means
    // static (the kernel decides it, or reads judge evidence) — rubrics
    // written before v0.12 keep working unchanged. interactive/human
    // items are decided in the review phase, never by the static pass.
    if (it.verify !== undefined && !VERIFY_MODES.includes(it.verify)) {
      throw new Error(`Item ${it.id}: verify must be one of ${VERIFY_MODES.join('/')} (got "${it.verify}").`);
    }
    if (it.origin !== undefined && !ORIGINS.includes(it.origin)) {
      throw new Error(`Item ${it.id}: origin must be one of ${ORIGINS.join('/')} (got "${it.origin}") — who this check came from (SPEC §6.7).`);
    }
    if (it.verify === 'interactive') {
      // An interactive item without an executable assertion is a review
      // nobody can perform — the same denominator discipline as the e2e
      // category gate: name the actions and the expected state, or the
      // item does not count as a check at all.
      const a = it.assert;
      if (!a || typeof a !== 'object' || !Array.isArray(a.steps) || a.steps.length === 0 || !a.steps.every((s) => typeof s === 'string' && s.trim())) {
        throw new Error(`Item ${it.id}: verify=interactive needs assert.steps — a non-empty list of actions the reviewer performs (e.g. ["click #start", "wait 3s"]).`);
      }
      if (typeof a.expect !== 'string' || !a.expect.trim()) {
        throw new Error(`Item ${it.id}: verify=interactive needs assert.expect — the observable state that must hold after the steps (e.g. "the timer display shows a smaller number than at start").`);
      }
    }
    if (it.requirement && !reqIds.has(it.requirement)) {
      throw new Error(`Item ${it.id}: maps to unknown requirement "${it.requirement}".`);
    }
    if (it.designRef !== undefined) {
      if (!desIds.has(it.designRef)) throw new Error(`Item ${it.id}: cites unknown design ref "${it.designRef}".`);
      // RQ-L7: an essential verdict must be earned against a requirement,
      // never against a design decision alone — otherwise the gate is
      // grading fidelity to the planner's own blueprint.
      if (it.level === 'essential' && !it.requirement) {
        throw new Error(`Item ${it.id}: essential items must map to a requirement; a designRef alone cannot carry an essential check (RQ-L7).`);
      }
    }
    if (it.kind === 'command' && !it.command) throw new Error(`Item ${it.id}: kind=command needs a command.`);
    if (it.kind === 'verify' && !it.check) throw new Error(`Item ${it.id}: kind=verify needs a check id from .harness/verify.json.`);
    if (it.kind === 'file' && !it.path) throw new Error(`Item ${it.id}: kind=file needs a path.`);
    if (it.kind === 'grep' && (!it.path || !it.pattern)) throw new Error(`Item ${it.id}: kind=grep needs path and pattern.`);
    if (it.kind === 'judge') {
      if (!it.evidence) throw new Error(`Item ${it.id}: kind=judge needs an evidence file path (the evaluator writes {score, note} there).`);
      if (!it.anchor || !ANCHOR_ID.test(it.anchor)) throw new Error(`Item ${it.id}: kind=judge needs an anchor citing vision.md (REF-n | ANTI-n | RL-n). A quality judgment without an anchor is a vibe, not a check.`);
    }
    if (it.kind === 'scan') {
      if (!SCAN_DIMENSIONS.includes(it.dimension)) throw new Error(`Item ${it.id}: kind=scan needs dimension one of ${SCAN_DIMENSIONS.join('/')}.`);
      if (typeof it.minScore !== 'number') throw new Error(`Item ${it.id}: kind=scan needs a numeric minScore.`);
    }
    if (layered) {
      const k = layerKey(it.layer);
      if (!k) throw new Error(`Item ${it.id}: layered rubric (layerWeights set) — every item needs layer L1|L2|L3|L4 (got "${it.layer ?? ''}").`);
      if (!(k in rubric.layerWeights)) throw new Error(`Item ${it.id}: layer ${k} has no weight in rubric.layerWeights.`);
    }
    it.weight = typeof it.weight === 'number' && it.weight > 0 ? it.weight : layered ? LEVEL_WEIGHTS[it.level] : 1;
  }
  for (const w of rubric.qualityWaivers ?? []) {
    if (!w.requirement || !reqIds.has(w.requirement)) throw new Error(`qualityWaivers: unknown requirement "${w.requirement}".`);
    if (!w.reason || !String(w.reason).trim()) throw new Error(`qualityWaivers for ${w.requirement}: a waiver without a reason is just a hole.`);
  }
  return rubric;
}

/**
 * Coverage gate: implementation may not start until every requirement is
 * mapped by at least one scoring item AND at least one essential item.
 * This is what stops the denominator of the score being gamed by simply
 * not writing checks for the hard requirements.
 */
export function coverageGaps(rubric) {
  const gaps = [];
  // An interactive item whose assertion is missing cannot be reviewed —
  // validateRubric throws on it, but coverage re-checks so a rubric that
  // reached this gate unvalidated still cannot smuggle one through.
  for (const it of rubric.items) {
    if (it.verify === 'interactive') {
      const a = it.assert;
      if (!a || !Array.isArray(a.steps) || a.steps.length === 0 || typeof a.expect !== 'string' || !a.expect.trim()) {
        gaps.push({ requirement: it.requirement ?? '*', problem: `item ${it.id}: verify=interactive without an executable assert (steps + expect) — a review item nobody can perform is a hole in the denominator` });
      }
    }
  }
  const minPitfalls = rubric.policy?.minPitfallsPerRequirement ?? 0;
  for (const req of rubric.requirements) {
    const mapped = rubric.items.filter((i) => i.requirement === req.id && i.level !== 'pitfall');
    if (mapped.length === 0) gaps.push({ requirement: req.id, problem: 'no rubric item maps to this requirement' });
    else if (!mapped.some((i) => i.level === 'essential')) gaps.push({ requirement: req.id, problem: 'no essential item maps to this requirement' });
    if (minPitfalls > 0) {
      const pitfalls = rubric.items.filter((i) => i.requirement === req.id && i.level === 'pitfall').length;
      if (pitfalls < minPitfalls) gaps.push({ requirement: req.id, problem: `policy requires ${minPitfalls} pitfall item(s) per requirement, found ${pitfalls} — the fatal flaws must be named in advance, not discovered later` });
    }
  }
  // Per-layer quotas (layered rubrics only): a layer with too few
  // essentials or no pitfall is a layer whose failure modes were not
  // named in advance. A layer that genuinely does not apply (no UI) is
  // excused with policy.layerNA.<L> and a reason.
  const minEss = rubric.policy?.minEssentialPerLayer ?? 0;
  const minPit = rubric.policy?.minPitfallsPerLayer ?? 0;
  if (rubric.layerWeights && (minEss > 0 || minPit > 0)) {
    for (const L of Object.keys(rubric.layerWeights)) {
      if (String(rubric.policy?.layerNA?.[L] ?? '').trim()) continue;
      const inLayer = rubric.items.filter((i) => layerKey(i.layer) === L);
      const ess = inLayer.filter((i) => i.level === 'essential').length;
      const pit = inLayer.filter((i) => i.level === 'pitfall').length;
      if (ess < minEss) gaps.push({ requirement: '*', problem: `layer ${L}: ${ess}/${minEss} essential items — add items or declare policy.layerNA.${L} with a reason` });
      if (pit < minPit) gaps.push({ requirement: '*', problem: `layer ${L}: ${pit}/${minPit} pitfall items — name this layer's fatal flaws, or declare policy.layerNA.${L} with a reason` });
    }
  }
  return gaps;
}

/**
 * Purity gate (SPEC §6.5): the blocking half of the requirement purity
 * lint. Sink suggestions (RQ-L1..L5) are reports for the human at
 * clarify — they never block, because a heuristic must not hold a
 * contract hostage. What blocks is a claimed hard constraint whose
 * approval record is incomplete (RQ-L6): technical text may stay in a
 * requirement only when a human has actually approved it as a
 * constraint, and "we meant to get approval" is exactly the gap this
 * gate exists to close.
 */
export function purityGaps(rubric) {
  const gaps = [];
  for (const f of lintRequirementPurity(rubric.requirements)) {
    if (f.severity === 'block') gaps.push({ requirement: f.id, problem: `${f.rule}: ${f.action} (${f.fragment})` });
  }
  for (const it of rubric.items ?? []) {
    if (it.designRef && it.level === 'essential' && !it.requirement) {
      gaps.push({ requirement: '*', problem: `item ${it.id}: essential check hangs on ${it.designRef} alone — essential verdicts are earned against requirements, not design decisions (RQ-L7)` });
    }
  }
  return gaps;
}

/** All purity findings (sink suggestions + blocks) for reporting. */
export function purityFindings(rubric) {
  return lintRequirementPurity(rubric.requirements);
}

/**
 * The human audit surface for the standard itself (SPEC §6.7). The
 * rubric is mostly model-written: the user confirms requirements, the
 * planner derives the checks. Nobody can re-read every item, so the
 * kernel names the few a human should actually eyeball before the
 * contract freezes: core items (essential / pitfall — the ones that can
 * veto a delivery) whose provenance is the planner's own derivation
 * (`origin: "planner"`) or unprovable (no origin recorded). Core items
 * the user asked for (`user`), a human added (`human`), or the
 * evaluator proposed and the planner answered for in replan-decisions
 * (`evaluator`) are excluded — each already passed a human checkpoint.
 * Reporting only: like the purity sink suggestions, this list informs
 * the clarify confirmation; it never blocks it.
 */
export function originAuditSurface(rubric) {
  const out = [];
  for (const it of rubric.items ?? []) {
    if (it.level !== 'essential' && it.level !== 'pitfall') continue;
    if (it.origin === 'planner' || it.origin === undefined) {
      out.push({ id: it.id, level: it.level, origin: it.origin ?? 'unmarked', requirement: it.requirement ?? null, description: it.description ?? '' });
    }
  }
  return out;
}

export const E2E_CATEGORIES = ['core', 'negative', 'boundary', 'crossFeature', 'persistence', 'uiJourney'];

/**
 * E2E category gate: a pass rate is only as honest as its denominator.
 * When rubric.e2eCategories declares per-category minimums, the cases in
 * e2e-cases.json must actually fill them — or declare N/A with a reason.
 * Core and negative categories additionally need at least one blocking
 * case: the paths that must never fail silently.
 */
export function e2eCategoryGaps(rubric, cases) {
  const spec = rubric.e2eCategories;
  if (!spec) return [];
  if (!Array.isArray(cases)) {
    return [{ requirement: '*', problem: 'rubric.e2eCategories is declared but e2e-cases.json is missing or invalid — the case denominator is uncontrolled' }];
  }
  const gaps = [];
  const reqIds = new Set(rubric.requirements.map((r) => r.id));
  for (const c of cases) {
    if (!E2E_CATEGORIES.includes(c.category)) gaps.push({ requirement: '*', problem: `e2e case ${c.id ?? '?'}: unknown category "${c.category}" (one of ${E2E_CATEGORIES.join('/')})` });
    if (c.mapsTo && !reqIds.has(c.mapsTo)) gaps.push({ requirement: '*', problem: `e2e case ${c.id ?? '?'}: mapsTo unknown requirement "${c.mapsTo}"` });
  }
  for (const cat of E2E_CATEGORIES) {
    const min = spec[cat];
    if (typeof min !== 'number' || min <= 0) continue;
    const inCat = cases.filter((c) => c.category === cat);
    if (inCat.length < min) {
      const na = spec.na?.[cat];
      if (na && String(na).trim()) continue; // explicitly not applicable, with a reason
      gaps.push({ requirement: '*', problem: `e2e category "${cat}": ${inCat.length}/${min} cases — add cases or declare e2eCategories.na.${cat} with a reason` });
      continue;
    }
    if ((cat === 'core' || cat === 'negative') && !inCat.some((c) => c.blocking)) {
      gaps.push({ requirement: '*', problem: `e2e category "${cat}": at least one case must be blocking (its failure alone fails the run)` });
    }
  }
  return gaps;
}
