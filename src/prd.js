/**
 * PRD import analysis.
 *
 * The kernel never parses PRD prose for verdicts — requirements reach
 * rubric.json through the planner, lifted from the PRD. But the one
 * structural contract all downstream machinery depends on can be checked
 * mechanically at import time: requirements numbered REQ-1, REQ-2, ...
 * with no gaps, each with its sentence on the same line, so the ids can
 * be lifted into rubric.json verbatim. This module checks exactly that,
 * plus one morphological lint on the lifted sentences themselves
 * (requirement purity, SPEC §6): design and test text smuggled into a
 * requirement is reported, never rewritten — the semantic judgment
 * stays with the planner and the user.
 */
/**
 * Requirement purity lint (SPEC §6, rules RQ-L1..L6; RQ-L7 lives in
 * rubric.js where the designRefs/items it cross-checks are validated).
 *
 * The numbering contract above checks that requirements *can* be lifted
 * into rubric.json; this lint checks that what is lifted is actually a
 * requirement and not the planner's own design written into the exam
 * paper. It is deliberately heuristic and morphological — the kernel
 * never judges semantics. Findings are reports with a suggested action;
 * nothing is rewritten or deleted automatically, and the human confirms
 * every sink/keep decision at clarify.
 *
 * Finding shape: { id, rule, severity, fragment, action }
 *   severity "sink"  — report at import/clarify; the text should move to
 *                      the design layer (DES-n) or into rubric items.
 *   severity "block" — the requirement claims an approved hard
 *                      constraint (SPEC §6.3) but the record is missing
 *                      or unapproved; clarify may not lock until a human
 *                      approves the constraint or the text is sunk.
 */
export const CONSTRAINT_CATEGORIES = ['security', 'cost', 'compatibility', 'compliance'];

/** A §6.3 constraint record is complete only with a known category, a
 * plain-language reason, and an explicit human approval marker. */
export function isApprovedConstraint(c) {
  return Boolean(c)
    && CONSTRAINT_CATEGORIES.includes(c.category ?? c.kind)
    && String(c.reason ?? '').trim().length > 0
    && (c.approved === true || String(c.approvedBy ?? '').trim().length > 0);
}

// Concrete library/framework names (RQ-L2). A project-level wordlist —
// deliberately small and boring; misses are fine (the lint advises, the
// human decides), false certainty is not.
const LIBRARY_NAMES = ['jszip', 'playwright', 'vitest', 'jest', 'cypress', 'pixelmatch', 'fast-check', 'esbuild', 'esbuild-wasm', 'tailwindcss', 'prisma', 'drizzle', 'zustand', 'redux'];
// Internal agent role names (RQ-L3): a requirement whose subject is one
// of these is describing the machine, not the user's world.
const ROLE_NAMES = ['Planner', 'Architect', 'Engineer', 'Evaluator', 'Developer', 'Reviewer'];
// Test-method markers (RQ-L4): these belong in rubric items, never in a
// requirement sentence.
const TEST_MARKERS = [/\bLLM_PROVIDER\b/, /\bmock(?:ed|s|ing)?\b/i, /\bE2E\b/, /断言/, /\bassert(?:ion|ions)?\b/i, /\bPlaywright test\b/i];
// User-observable outcome vocabulary (RQ-L5): if none of this appears,
// the sentence most likely describes internals only.
const OBSERVABLE = /用户|访客|所有者|管理员|显示|展示|呈现|看到|可见|界面|页面|列表|按钮|点击|打开|访问|下载|上传|收到|user|visitor|owner|admin|shows?|displays?|sees?|visible|screen|page|list|button|click|open|download|upload|receives?/i;

export function lintRequirementPurity(requirements) {
  const findings = [];
  for (const req of requirements ?? []) {
    const text = String(req.description ?? '');
    const id = req.id ?? '?';
    const constraints = Array.isArray(req.constraints) ? req.constraints : [];
    const hasApproved = constraints.some(isApprovedConstraint);
    const push = (rule, severity, fragment, action) => findings.push({ id, rule, severity, fragment, action });

    // RQ-L1: schema identifiers — backticked tokens carrying "_" or "."
    // (parent_id, projects.current_version_id, share_slug) and bare
    // snake_case / camelCase identifiers in prose.
    const schemaTokens = new Set();
    for (const m of text.matchAll(/`([^`]+)`/g)) {
      const tok = m[1].trim();
      if (/^[A-Za-z][\w-]*[._][\w.-]*$/.test(tok) || /^[a-z]+[A-Z][a-zA-Z]*$/.test(tok)) schemaTokens.add(tok);
    }
    for (const m of text.matchAll(/\b[a-z][a-z0-9]*_[a-z0-9_]+\b/g)) schemaTokens.add(m[0]);
    if (schemaTokens.size && !hasApproved) {
      push('RQ-L1', 'sink', [...schemaTokens].join(', '), 'schema/table/field names belong in a DES design ref, not in the requirement text');
    }
    // RQ-L2: concrete library/framework choices.
    const libs = LIBRARY_NAMES.filter((n) => new RegExp(`\\b${n.replace(/[.*+?^${'{}'}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));
    if (libs.length && !hasApproved) {
      push('RQ-L2', 'sink', libs.join(', '), 'a library choice is a design decision — sink it to a DES design ref (or into rubric items if it names a test tool)');
    }
    // RQ-L3: internal role as subject/actor.
    const roles = ROLE_NAMES.filter((n) => new RegExp(`\\b${n}\\b`).test(text));
    if (roles.length) {
      push('RQ-L3', 'sink', roles.join(', '), 'internal agent roles are not the requirement\u2019s subject — rewrite with the user as subject, or sink to a DES design ref');
    }
    // RQ-L4: test method written as a requirement.
    const marker = TEST_MARKERS.find((re) => re.test(text));
    if (marker) {
      push('RQ-L4', 'sink', String(text.match(marker)?.[0] ?? 'test marker'), 'test methods and mock conditions belong in rubric items / e2eCategories, never in requirements');
    }
    // RQ-L5: no user-observable outcome vocabulary at all.
    if (text.trim() && !OBSERVABLE.test(text)) {
      push('RQ-L5', 'sink', text.slice(0, 60), 'no user-observable outcome in this sentence — it likely describes internals; rewrite around what the user sees, or sink to a DES design ref');
    }
    // RQ-L6: a constraint was claimed (constraints array present) but no
    // entry is a complete, approved §6.3 record.
    if (constraints.length > 0 && !hasApproved) {
      push('RQ-L6', 'block', `${constraints.length} constraint(s) recorded, none approved`, 'a hard constraint needs category (security|cost|compatibility|compliance), a plain-language reason, and human approval — complete the record, or sink the technical text to a DES design ref');
    }
  }
  return findings;
}

export function analyzePrd(markdown) {
  const byId = new Map();
  String(markdown).split(/\r?\n/).forEach((line, idx) => {
    const m = line.match(/\bREQ-(\d+)\b/);
    if (!m) return;
    const n = Number(m[1]);
    const id = `REQ-${n}`;
    const description = line
      .slice(m.index + m[0].length)
      .replace(/^[\s:：、.．)）\]】\-—–·|]+/, '')
      .replace(/\*+/g, '')
      .trim()
      .slice(0, 240);
    const prev = byId.get(id);
    // A PRD may mention an id several times (prose references, a summary
    // table). Keep the mention that actually describes the requirement:
    // the longest same-line text wins.
    if (!prev || description.length > prev.description.length) {
      byId.set(id, { id, n, description, line: idx + 1 });
    }
  });
  const found = [...byId.values()].sort((a, b) => a.n - b.n);
  const missing = [];
  if (found.length) {
    const have = new Set(found.map((r) => r.n));
    for (let i = 1; i <= found[found.length - 1].n; i += 1) {
      if (!have.has(i)) missing.push(`REQ-${i}`);
    }
  }
  const requirements = found.map(({ id, description, line }) => ({ id, description, line }));
  const purity = lintRequirementPurity(requirements);
  return {
    requirements,
    numberingComplete: found.length > 0 && missing.length === 0,
    missing,
    purity,
    purityClean: purity.length === 0,
  };
}
