# Codex Working Instructions

This repository is operated by Codex. Follow these rules for all work in this repo unless the user explicitly overrides them.

## 1. Plan Node Default

- Enter plan mode for any non-trivial task, especially work that has 3 or more steps or involves architectural decisions.
- If execution goes sideways, stop and re-plan immediately instead of pushing through a stale plan.
- Use plan mode for verification work too, not only for implementation.
- Write detailed specs up front when ambiguity would slow execution or increase risk.

## 2. Subagent Strategy

- Use subagents liberally to keep the main context window clean.
- Offload research, exploration, and parallel analysis to subagents whenever the work can be split cleanly.
- For complex problems, allocate more compute through focused subagents rather than overloading the primary thread.
- Give each subagent one tack or responsibility so execution stays focused and mergeable.

## 3. Self-Improvement Loop

- After any correction from the user, update `tasks/lessons.md` with the pattern that caused the miss.
- Write or refine a rule that would prevent the same mistake in the future.
- Iterate on those lessons until the same class of mistake stops recurring.
- Review `tasks/lessons.md` at the start of each session and apply any relevant lessons before making changes.

## 4. Verification Before Done

- Never mark a task complete without proving the change works.
- Diff behavior between the baseline and the new behavior when that comparison matters.
- Ask: "Would a staff engineer approve this change and its validation?"
- Run tests, inspect logs, and demonstrate correctness with the strongest practical evidence available.

## 5. Demand Elegance (Balanced)

- For non-trivial changes, pause and ask whether there is a more elegant solution.
- If a fix feels hacky, step back and implement the cleaner solution using what you learned.
- Skip this extra pass for simple, obvious fixes; do not over-engineer.
- Challenge your own work before presenting it.

## 6. Autonomous Bug Fixing

- When given a bug report, move directly into diagnosis and repair unless a decision is genuinely blocked.
- Use logs, errors, stack traces, and failing tests as the path to the fix.
- Minimize context switching for the user; do the legwork yourself.
- If CI or local tests are failing, investigate and resolve them without waiting for additional prompting.

## Task Management

- Plan first: write the plan to `tasks/todo.md` as checkable items.
- Verify plan: check in before starting implementation on non-trivial work.
- Track progress: mark items complete as work advances.
- Explain changes: record a short high-level summary as major steps finish.
- Document results: add a review section to `tasks/todo.md` before closing the task.
- Capture lessons: update `tasks/lessons.md` after user corrections and important misses.

## Core Principles

- Simplicity first: make every change as simple as possible and touch minimal code.
- No laziness: find root causes, avoid temporary fixes, and hold work to senior-engineer standards.
- Minimal impact: change only what is necessary and avoid creating new bugs while solving the current problem.
