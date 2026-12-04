--------------------------- MODULE HarnessKernel ---------------------------
(*
 * Formal TLA+ Specification of frontend-harness-cli (ShipProof) Kernel
 *
 * Models every explicit and implicit state machine across:
 *   - Primary lifecycle phase: clarify | implement | review | verify | paused | done
 *   - Implicit `implement` sub-states: replan | implement-task | remediate | evaluate
 *   - Stable-pass confirmation counter (consecutivePasses vs RequiredStablePasses)
 *   - Macro-cycle & task-retry budget enforcement (paused / human resume)
 *   - Review package & merge sub-protocol (interactive/human items)
 *   - Rubric refinement (replan) sub-protocol
 *   - Command-level phase & precondition guards (CLI commands)
 *
 * Designed for TLC model checking (see HarnessKernel.cfg) and mirrored 1:1
 * by the exhaustive BFS verifier in specs/model-check.mjs.
 *)

EXTENDS Naturals, Sequences

CONSTANTS
    MaxTasks,              \* e.g. 1
    MaxMacroCycles,        \* e.g. 2
    RequiredStablePasses,  \* e.g. 3 (exposes the phase /= "verify" bug!)
    MaxTaskRetries         \* e.g. 2

VARIABLES
    phase,                 \* {"clarify", "implement", "review", "verify", "paused", "done"}
    clarificationComplete, \* BOOLEAN
    tasksPending,          \* 0..MaxTasks
    taskAttempts,          \* 0..MaxTaskRetries
    macroCycle,            \* 1..MaxMacroCycles
    consecutivePasses,     \* 0..RequiredStablePasses
    remediationOpen,       \* BOOLEAN (whether open remediation items exist)
    remediationFixed,      \* BOOLEAN (remediationFixedAt /= null)
    pendingRefinements,    \* BOOLEAN (evaluator filed rubric refinement suggestions)
    reviewPending,         \* BOOLEAN (interactive/human unverified items pending)
    reviewPackageFresh,    \* BOOLEAN (review/package.json generated for current review round)
    hadDone,               \* Ghost variable: TRUE once phase ever reached "done"
    lastAction             \* Ghost variable: last CLI command executed

vars == <<
    phase, clarificationComplete, tasksPending, taskAttempts,
    macroCycle, consecutivePasses, remediationOpen, remediationFixed,
    pendingRefinements, reviewPending, reviewPackageFresh, hadDone, lastAction
>>

Phases == {"clarify", "implement", "review", "verify", "paused", "done"}

\* Derived pure function mirroring src/orchestrate.js :: nextAction
NextAction ==
    IF phase = "clarify" THEN
        IF ~clarificationComplete THEN "clarify" ELSE "clarify-done"
    ELSE IF phase = "implement" THEN
        IF remediationOpen /\ pendingRefinements THEN "replan"
        ELSE IF tasksPending > 0 THEN "implement-task"
        ELSE IF remediationOpen /\ ~remediationFixed THEN "remediate"
        ELSE "evaluate"
    ELSE IF phase = "review" THEN "review"
    ELSE IF phase = "verify" THEN "confirm-evaluation"
    ELSE IF phase = "paused" THEN "human-decision"
    ELSE "none"

TypeOK ==
    /\ phase \in Phases
    /\ clarificationComplete \in BOOLEAN
    /\ tasksPending \in 0..MaxTasks
    /\ taskAttempts \in 0..MaxTaskRetries
    /\ macroCycle \in 1..MaxMacroCycles
    /\ consecutivePasses \in 0..RequiredStablePasses
    /\ remediationOpen \in BOOLEAN
    /\ remediationFixed \in BOOLEAN
    /\ pendingRefinements \in BOOLEAN
    /\ reviewPending \in BOOLEAN
    /\ reviewPackageFresh \in BOOLEAN
    /\ hadDone \in BOOLEAN

Init ==
    /\ phase = "clarify"
    /\ clarificationComplete = FALSE
    /\ tasksPending = 0
    /\ taskAttempts = 0
    /\ macroCycle = 1
    /\ consecutivePasses = 0
    /\ remediationOpen = FALSE
    /\ remediationFixed = FALSE
    /\ pendingRefinements = FALSE
    /\ reviewPending = FALSE
    /\ reviewPackageFresh = FALSE
    /\ hadDone = FALSE
    /\ lastAction = "init"

-----------------------------------------------------------------------------
(* Command Transitions — Fixed / Hardened Kernel Semantics *)

\* `harness clarify-done <f>` — ONLY valid in phase = "clarify"
CmdClarifyDone ==
    /\ phase = "clarify"
    /\ phase' = "implement"
    /\ clarificationComplete' = TRUE
    /\ tasksPending' = MaxTasks
    /\ taskAttempts' = 0
    /\ UNCHANGED <<macroCycle, consecutivePasses, remediationOpen, remediationFixed,
                   pendingRefinements, reviewPending, reviewPackageFresh, hadDone>>
    /\ lastAction' = "clarify-done"

\* `harness task-done <f> <taskId>` (checks pass) — ONLY valid in implement with pending tasks & no pending replan
CmdTaskDonePass ==
    /\ phase = "implement"
    /\ ~(remediationOpen /\ pendingRefinements)
    /\ tasksPending > 0
    /\ tasksPending' = tasksPending - 1
    /\ taskAttempts' = 0
    /\ UNCHANGED <<phase, clarificationComplete, macroCycle, consecutivePasses,
                   remediationOpen, remediationFixed, pendingRefinements,
                   reviewPending, reviewPackageFresh, hadDone>>
    /\ lastAction' = "task-done-pass"

\* `harness task-done <f> <taskId>` (check fails) — enforces MaxTaskRetries budget
CmdTaskDoneFail ==
    /\ phase = "implement"
    /\ ~(remediationOpen /\ pendingRefinements)
    /\ tasksPending > 0
    /\ IF taskAttempts + 1 >= MaxTaskRetries THEN
           /\ taskAttempts' = MaxTaskRetries
           /\ phase' = "paused"
       ELSE
           /\ taskAttempts' = taskAttempts + 1
           /\ phase' = "implement"
    /\ UNCHANGED <<clarificationComplete, tasksPending, macroCycle, consecutivePasses,
                   remediationOpen, remediationFixed, pendingRefinements,
                   reviewPending, reviewPackageFresh, hadDone>>
    /\ lastAction' = "task-done-fail"

\* `harness replan-done <f>` — ONLY valid in implement with pendingRefinements
CmdReplanDone(addsTask) ==
    /\ phase = "implement"
    /\ pendingRefinements
    /\ pendingRefinements' = FALSE
    /\ tasksPending' = IF addsTask /\ tasksPending < MaxTasks THEN tasksPending + 1 ELSE tasksPending
    /\ UNCHANGED <<phase, clarificationComplete, taskAttempts, macroCycle,
                   consecutivePasses, remediationOpen, remediationFixed,
                   reviewPending, reviewPackageFresh, hadDone>>
    /\ lastAction' = "replan-done"

\* `harness remediate-done <f>` — ONLY valid in implement when remediation is open, not yet fixed, no pending replan, and no pending tasks
CmdRemediateDone ==
    /\ phase = "implement"
    /\ remediationOpen
    /\ ~remediationFixed
    /\ ~pendingRefinements
    /\ tasksPending = 0
    /\ remediationFixed' = TRUE
    /\ UNCHANGED <<phase, clarificationComplete, tasksPending, taskAttempts,
                   macroCycle, consecutivePasses, remediationOpen,
                   pendingRefinements, reviewPending, reviewPackageFresh, hadDone>>
    /\ lastAction' = "remediate-done"

\* Shared routing helper for evaluation outcomes (used by CmdEval and CmdReviewMerge)
\* outcome \in {"pass-gate-ok", "pass-gate-fail", "fail-open", "fail-unverified-judge", "review-needed", "incomplete-judge"}
ApplyOutcome(outcome, filesRefinement) ==
    /\ remediationFixed' = FALSE
    /\ IF outcome = "review-needed" THEN
           /\ consecutivePasses' = 0
           /\ remediationOpen' = FALSE
           /\ reviewPending' = TRUE
           /\ reviewPackageFresh' = FALSE
           /\ phase' = "review"
           /\ pendingRefinements' = (pendingRefinements \/ filesRefinement)
           /\ UNCHANGED <<macroCycle, hadDone>>
       ELSE IF outcome \in {"incomplete-judge", "fail-unverified-judge"} THEN
           \* Unverified judge evidence is NEVER developer homework and NEVER burns a macro cycle.
           \* If we were in verify, resetting consecutivePasses requires leaving verify -> implement.
           /\ consecutivePasses' = 0
           /\ remediationOpen' = FALSE
           /\ reviewPending' = FALSE
           /\ reviewPackageFresh' = FALSE
           /\ phase' = "implement"
           /\ pendingRefinements' = (pendingRefinements \/ filesRefinement)
           /\ UNCHANGED <<macroCycle, hadDone>>
       ELSE IF outcome = "fail-open" THEN
           /\ consecutivePasses' = 0
           /\ reviewPending' = FALSE
           /\ reviewPackageFresh' = FALSE
           /\ remediationOpen' = TRUE
           /\ pendingRefinements' = (pendingRefinements \/ filesRefinement)
           /\ IF macroCycle >= MaxMacroCycles THEN
                  /\ phase' = "paused"
                  /\ macroCycle' = macroCycle
              ELSE
                  /\ phase' = "implement"
                  /\ macroCycle' = macroCycle + 1
           /\ UNCHANGED hadDone
       ELSE IF outcome = "pass-gate-ok" THEN
           /\ remediationOpen' = FALSE
           /\ reviewPending' = FALSE
           /\ reviewPackageFresh' = FALSE
           /\ consecutivePasses' = consecutivePasses + 1
           /\ pendingRefinements' = FALSE
           /\ IF consecutivePasses + 1 < RequiredStablePasses THEN
                  /\ phase' = "verify"
                  /\ UNCHANGED <<macroCycle, hadDone>>
              ELSE
                  /\ phase' = "done"
                  /\ hadDone' = TRUE
                  /\ UNCHANGED macroCycle
       ELSE \* outcome = "pass-gate-fail" (only occurs when consecutivePasses + 1 >= RequiredStablePasses)
           /\ consecutivePasses' = 0
           /\ reviewPending' = FALSE
           /\ reviewPackageFresh' = FALSE
           /\ remediationOpen' = TRUE
           /\ pendingRefinements' = FALSE
           /\ IF macroCycle >= MaxMacroCycles THEN
                  /\ phase' = "paused"
                  /\ macroCycle' = macroCycle
              ELSE
                  /\ phase' = "implement"
                  /\ macroCycle' = macroCycle + 1
           /\ UNCHANGED hadDone

\* `harness eval <f>` — ONLY valid in implement (when NextAction = "evaluate") or verify
CmdEval(outcome, filesRefinement) ==
    /\ clarificationComplete
    /\ (phase = "verify" \/ (phase = "implement" /\ NextAction = "evaluate"))
    /\ outcome \in {"pass-gate-ok", "pass-gate-fail", "fail-open", "fail-unverified-judge", "review-needed", "incomplete-judge"}
    /\ (outcome = "pass-gate-fail" => consecutivePasses + 1 >= RequiredStablePasses)
    /\ ApplyOutcome(outcome, filesRefinement)
    /\ UNCHANGED <<clarificationComplete, tasksPending, taskAttempts>>
    /\ lastAction' = "eval"

\* `harness review-pack <f>` — ONLY valid in phase = "review"
CmdReviewPack ==
    /\ phase = "review"
    /\ reviewPending
    /\ reviewPackageFresh' = TRUE
    /\ UNCHANGED <<phase, clarificationComplete, tasksPending, taskAttempts,
                   macroCycle, consecutivePasses, remediationOpen, remediationFixed,
                   pendingRefinements, reviewPending, hadDone>>
    /\ lastAction' = "review-pack"

\* `harness review-merge <f>` — ONLY valid in phase = "review" with a fresh review package
CmdReviewMerge(outcome, filesRefinement) ==
    /\ phase = "review"
    /\ reviewPackageFresh
    /\ outcome \in {"pass-gate-ok", "pass-gate-fail", "fail-open", "fail-unverified-judge", "review-needed", "incomplete-judge"}
    /\ (outcome = "pass-gate-fail" => consecutivePasses + 1 >= RequiredStablePasses)
    /\ ApplyOutcome(outcome, filesRefinement)
    /\ UNCHANGED <<clarificationComplete, tasksPending, taskAttempts>>
    /\ lastAction' = "review-merge"

\* `harness resume <f>` — ONLY valid in phase = "paused"; resets budgets & preserves remediationOpen
CmdResume ==
    /\ phase = "paused"
    /\ phase' = "implement"
    /\ macroCycle' = 1
    /\ taskAttempts' = 0
    /\ UNCHANGED <<clarificationComplete, tasksPending, consecutivePasses,
                   remediationOpen, remediationFixed, pendingRefinements,
                   reviewPending, reviewPackageFresh, hadDone>>
    /\ lastAction' = "resume"

Next ==
    \/ CmdClarifyDone
    \/ CmdTaskDonePass
    \/ CmdTaskDoneFail
    \/ \E addsTask \in BOOLEAN : CmdReplanDone(addsTask)
    \/ CmdRemediateDone
    \/ \E o \in {"pass-gate-ok", "pass-gate-fail", "fail-open", "fail-unverified-judge", "review-needed", "incomplete-judge"},
          ref \in BOOLEAN : CmdEval(o, ref)
    \/ CmdReviewPack
    \/ \E o \in {"pass-gate-ok", "pass-gate-fail", "fail-open", "fail-unverified-judge", "review-needed", "incomplete-judge"},
          ref \in BOOLEAN : CmdReviewMerge(o, ref)
    \/ CmdResume

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* Safety Invariants *)

\* S1: Terminal state `done` is strictly absorbing — once done, always done.
Inv_TerminalDoneImmutable ==
    hadDone => (phase = "done")

\* S2: `done` can NEVER be reached without meeting RequiredStablePasses.
Inv_DoneRequiresStablePasses ==
    (phase = "done") => (consecutivePasses >= RequiredStablePasses /\ tasksPending = 0 /\ ~remediationOpen)

\* S3: `verify` ALWAYS means at least 1 pass recorded and fewer than RequiredStablePasses.
Inv_VerifyPassBounds ==
    (phase = "verify") => (consecutivePasses >= 1 /\ consecutivePasses < RequiredStablePasses)

\* S4: Macro-cycle budget is strictly bounded.
Inv_MacroCycleBounded ==
    macroCycle <= MaxMacroCycles

\* S5: Task retry budget is strictly bounded.
Inv_TaskRetriesBounded ==
    taskAttempts <= MaxTaskRetries

\* S6: Review phase always has pending review items.
Inv_ReviewHasPending ==
    (phase = "review") => reviewPending

\* S7: Non-clarify phases always have clarificationComplete = TRUE.
Inv_ClarifyBeforeWork ==
    (phase /= "clarify") => clarificationComplete

\* S8: If paused due to failing eval/gate (tasksPending = 0), remediationOpen is preserved so resume fixes it.
Inv_PausedPreservesWork ==
    (phase = "paused") => (tasksPending > 0 \/ remediationOpen)

=============================================================================
