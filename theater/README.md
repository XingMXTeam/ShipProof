# ShipProof Theater · 判卷剧场

A read-only, gamified stage for a ShipProof run: the five phases as a dial,
the rubric as cards dealt face-up, every check judged on stage, a veto as a
full-stage red flash, and a settlement screen at `done`. It plays **verdicts,
not activity** — every number on stage is a real kernel number (weighted
score, veto, cycle count), nothing is invented for show.

Two uses, in the order they were built for:

1. **Live cockpit** — watch a feature being judged while an agent works, and
   see at a glance which phase it is in and whether it is waiting on you.
2. **Replay / demo** — a finished run replays beat by beat; the bundled
   `events.json` is the notice-list example (fail → veto → replan → fix →
   pass), ready to screen-record.

## How it works

```
state.json history ─┐
rubric.json         ├─ build-events.mjs ─> events.json ─> index.html
tasks.json          │   (read-only          (one unified    (the stage:
evaluation reports ─┘    aggregation)        beat timeline)  dial + cards +
                                                              verdicts + feed)
```

The kernel is never modified and never writes for the theater.
`build-events.mjs` only reads a project's `.harness/` records (for the
bundled example it reads `trajectory/` instead) and expands evaluation
reports into per-item verdict beats, in history order.

## Run it

```bash
# 1. Build the beat timeline for a feature
node theater/build-events.mjs <projectDir> <feature> theater/events.json

# 2. Serve the folder (the page fetches events.json, so file:// won't do)
cd theater && python3 -m http.server 8077
# open http://localhost:8077
```

Controls: play/pause, restart, 0.5×–4× speed. URL hashes: `#beat=N` jumps to
the state after N beats, `#end` jumps to the settlement screen (handy for
screenshots and recording).

## Live mode

```bash
node theater/build-events.mjs <projectDir> <feature> theater/events.json --watch
```

The script regenerates `events.json` whenever the feature's records change;
tick **直播模式** on the page and it polls every 2 s, appending new beats as
the run progresses.

## Beat types

`contract` (rubric cards, with each item's `origin`) · `task-done` ·
`item-verdict` (one per rubric result, from the evaluation report) ·
`eval-summary` (score + verdict) · `veto` · `refinement` · `replan` ·
`remediation` · `routed-to-review` · `incomplete` · `gate-failed` · `paused` ·
`settle` (final score, evaluation rounds, veto count, macro cycle).
