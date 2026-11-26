---
description: Run the full plan -> build -> verify -> test loop for a goal.
agent: orchestrator
---

Run the full orchestrated build loop for this goal:

$ARGUMENTS

Follow the loop: delegate to `planner`, then `builder`, then run `tester` and
`verifier` (in parallel), send any failures back to `builder`, repeat until
both PASS, then report the final status, files changed, and evidence.
