# Technical Debt

Known gaps to pick up later. Each item can become a requirement (`knowledge-base/requirements/REQ-<nnn>-<slug>.md`) and go through `yarn agent:plan`. When an item is done, move it to *Resolved* with the REQ / commit that fixed it.

Priority: **High** (blocks or misleads the pipeline) · **Medium** (workaround needed each time) · **Low** (cleanup).

## Open

### TD-004: Mid-chain timeout can leave kept healing patches in the source
- **Area:** self-healing (`ai/self-healing/HealingEngine.ts`)
- **Priority:** Medium
- **Problem:** the parent's test timeout is extended by `healingTimeoutPerRetryMs × maxHealingRetries` (180 s). If Playwright kills the worker in the middle of a chain, `restoreAll()` / `finally` do not run, so patches kept so far stay in the source (with `.bak` files and possibly `.healing.lock` files until the 5-minute stale timeout).
- **Evidence:** REQ-009 plan, Risks › Timeout. Same exposure existed with one attempt before REQ-009, but chaining makes it longer.
- **Proposed fix:** measure real chain durations; options are a larger per-attempt budget, a deadline check before each attempt (stop and restore when the remaining time is too short), or a startup sweep that reports leftover `.bak` / lock files.

### TD-005: Template locators are classified by strict equality
- **Area:** self-healing (`HealingEngine.classifyRerun()`)
- **Priority:** Low (human decision H2 in REQ-009: keep it simple, revisit if it causes problems)
- **Problem:** a rerun's `failedLocator` is the filled selector (e.g. `#shippingoption_2`) while the patch's `newValue` is the template (`#shippingoption_dynamicIndex`). A wrong template patch is classified "next failure" and kept; the next attempt corrects it or the budget runs out and everything is restored. Cost: one extra attempt and two patches for one field in `HealingResult.patches`.
- **Proposed fix:** compare with `dynamic<Name>` tokens as wildcards (the same matching `SourceCodeCollector.findDeclaring()` already uses).

### TD-006: Dead code in the self-healing area
- **Area:** `models/pages/FailedLocatorManager.ts`, `ai/self-healing/PatchApplier.ts`, `config/framework.config.ts`
- **Priority:** Low
- **Problem:** `FailedLocatorManager.collect()` (old folder layout without the project name) and `PatchApplier.apply(artifactFolder)` (reads `locator.patch.json`, `frameworkConfig.locatorPath_json`) are never called. They still have to be kept in sync with type changes (REQ-009 had to fill new `Metadata` fields in `collect()`).
- **Evidence:** `grep -rn "PatchApplier.apply(\|locatorPath_json\|\.collect(page"` finds only the definitions.
- **Proposed fix:** remove both methods and `locatorPath_json` (deleting code in guarded self-healing files needs approval).

### TD-008: `.bak` is overwritten by a later run when kept patches are in the file
- **Area:** self-healing (`ai/self-healing/BackupManager.ts`, `HealingEngine` backup step)
- **Priority:** Low (only with `keepVerifiedPatchesOnFailure` on, REQ-010)
- **Problem:** `BackupManager.create()` copies a file to `<file>.bak` the first time a `handle()` call touches it. With `keepVerifiedPatchesOnFailure` on, run 1 can end `FAILED` with kept patches in the file and its `.bak` holding the original. Run 2 then backs the file up again, so `.bak` now holds run 1's patched content and the original is only in git. `diff <file>.bak <file>` no longer shows run 1's patches, and `.bak` cannot restore the original.
- **Evidence:** REQ-010 plan, Risks › `.bak` overwritten by the next run.
- **Workaround:** review with `git diff` (the original is in git as long as nothing is committed between runs); `yarn agent:execute` starts from a clean tree.
- **Proposed fix:** do not overwrite an existing `.bak` (keep the oldest), or name backups per run (e.g. `<file>.<timestamp>.bak`) and clean them up after review.

### TD-009: Code review and accept require a test result even when a plan runs no spec
- **Area:** `ai/review/review.ts` (code mode), `harness/agent/accept.ts`, `/write-plan` skill
- **Priority:** Low
- **Problem:** `yarn ai:review <plan> --mode code` stops with "Implementation Notes … cite no harness-results/tests/<timestamp>.json", and `yarn agent:accept` re-runs "the specs of the last cited test result". A plan that changes only the harness, the review CLI or docs (no Playwright spec affected) has no such result, so the implementer must run unrelated specs just to satisfy the pipeline.
- **Evidence:** REQ-011 deviation D5 — the plan's Verification ran no spec; the Day25 specs were run with `yarn harness:run-tests` only to have a cited result.
- **Proposed fix:** allow a plan to declare `Tests: none — <reason>` (e.g. harness-only change) and let code review / accept fall back to the gate results (or to `yarn harness:test`) in that case; or have `/write-plan` always include a regression `harness:run-tests` step so the requirement is explicit.

### TD-010: Eval restore leaves empty folders behind
- **Area:** `harness/evals/run.ts` (`restore()`)
- **Priority:** Low
- **Problem:** `restore()` deletes the files a scenario created, but not the folders created for them. After `yarn harness:eval implement-plan revise-code`, `test-data/sit/global/` was left empty. Git does not show empty folders, so `git status` is clean and the next run is not affected, but the folder stays on disk.
- **Evidence:** REQ-014 eval run `harness-results/evals/2026-12-23T02-50-02-944Z.json`; the folder was removed by hand.
- **Proposed fix:** after deleting a created file, remove its parent folders while they are empty (stop at the first non-empty one or at the project root).

### TD-011: A failed eval leaves no copy of what Claude wrote
- **Area:** `harness/evals/run.ts` (`runScenario()`, `restore()`)
- **Priority:** Low
- **Problem:** `restore()` deletes the files Claude created, also when an assertion failed. Only the assertion reason and the first lines of Claude's summary are left, so it is hard to tell a wrong rule from a wrong plan, and a rerun costs credits and writes a different plan.
- **Evidence:** REQ-015 first eval run `harness-results/evals/2026-12-24T02-14-16-991Z.json` (deviations D2 and D4).
- **Proposed fix:** when a scenario fails, copy the files changed after `prepare` to `harness-results/evals/<run>/<id>/` (gitignored) before the restore; do not copy a file in which a credential value was found.

## Resolved

### TD-003: Plans list reference-only files in Relevant Files
- **Area:** `/write-plan` skill, `harness:check-scope`
- **Priority:** Low
- **Resolved by:** REQ-013 (optional `## Files Read` section after `## Relevant Files` for files the plan only reads; `check-plan` validates it, `check-scope` never puts its entries in scope, `ai/review/review.ts` sends them as `READ-ONLY SOURCE`).
- **Requirement:** `knowledge-base/requirements/REQ-013-plan-files-read-section.md`
- **Problem:** `/write-plan` puts files the plan only reads (other plans, specs, components used for breakage, `playwright.config.web.js`, `.claude/skills/debug-failure/SKILL.md`) into `## Relevant Files`. `check-scope` then accepts edits to all of them, so a forgotten local breakage (e.g. a broken locator left in a component) would not be caught by the gate.
- **Evidence:** REQ-008 and REQ-009 plans (`BillingAddressComponent.ts`, `PaymentMethodComponent.ts`, REQ-005/006/007 plans in Relevant Files).
- **Proposed fix:** split into "files changed" (scope) and "files read" (context only), or a `(read)` marker that `check-scope` ignores.

### TD-001: `harness:check-plan` has no marker for a deleted file
- **Area:** harness (`harness/checks/plan-check.ts`)
- **Priority:** Medium
- **Resolved by:** REQ-011 (`- path (deleted)` in Relevant Files, checked by `plan-check`, covered by `scope-check`, sent by `ai/review/review.ts`).
- **Requirement:** `knowledge-base/requirements/REQ-011-plan-check-deleted-marker.md`
- **Problem:** `## Relevant Files` accepts `- path` (must exist) and `- path (new)` (created by the plan). A file the plan deletes fails `check-plan` once it is gone ("Relevant file does not exist"), but `check-scope` still needs the deletion to be covered.
- **Evidence:** REQ-009 deleted `models/ai/FailureContext.ts`; the plan had to list the folder `models/ai/` instead (deviation D4 in `implementation-plans/REQ-009-chained-healing-multiple-locators.md`), which widens the scope to the whole folder.
- **Proposed fix:** support `- path (deleted)`: must not exist from `Implemented` on, must exist before; `check-scope` counts it as covered. Add a fixture / regression check, update `implementation-plans/_TEMPLATE.md` and the `/write-plan` skill.

### TD-002: `agent:accept` fails when a deletion is already staged
- **Area:** harness (`harness/agent/accept.ts`, stage "commit on main")
- **Priority:** Medium
- **Resolved by:** REQ-012 (already-staged deletions are left out of `git add`; they are in the index, so the commit contains them).
- **Requirement:** `knowledge-base/requirements/REQ-012-accept-staged-deletions.md`
- **Problem:** the stage runs `git add -- <changed files>`. A file removed with `git rm` is already gone from the index, so `git add` fails with `pathspec '<file>' did not match any files` and nothing is committed.
- **Evidence:** first `yarn agent:accept` of REQ-009 (2026-12-10) failed on `models/ai/FailureContext.ts`; worked after `git restore --staged <file>`.
- **Proposed fix:** ~~`git add -A -- <changed files>`~~ — a probe (2026-12-12) showed `git add -A` fails the same way on a staged deletion, so it does not work. Leave already-staged deletions (`git diff --cached --name-only --diff-filter=D`) out of the `git add` list; they are already in the index, so the commit still contains them.

### TD-007: Keep verified patches when a healing chain does not end HEALED
- **Area:** self-healing (`ai/self-healing/HealingEngine.ts`, `models/ai/HealingResult.ts`, `.claude/rules/self-healing.md`)
- **Priority:** Medium (human request, 2026-12-11)
- **Resolved by:** REQ-010 (`keepVerifiedPatchesOnFailure`, default `false`, set only by a human).
- **Requirement:** `knowledge-base/requirements/REQ-010-keep-verified-patches-on-failure.md`
- **Problem:** since REQ-009, a chain that ends `MANUAL` / `FAILED` (budget exhausted, lock held by another worker) restores every touched file, including patches whose rerun got past the patched locator and failed at a different point. Those correct patches are thrown away, and the next run spends its budget (and OpenAI calls) on the same locators again. Example: three broken locators with `maxHealingRetries: 2` never heal, while keeping A and B would let the next run start at C.
- **Feasibility:** small change. A wrong patch (rerun still fails on the patched locator / no rerun metadata, validator / verify error) is already undone on its own. Remove `restoreAll()` from the `MANUAL` / `FAILED` paths so `state.patches` stay; keep restore-all only for an unexpected engine error. Report the kept patches on `FAILED` / `MANUAL` too (`HealingResult.patches`, console, summary), keep the `.bak` files for review, and reword the rule "Never keep a partial chain".
- **Risks:** (1) getting past locator A proves it matches *an* element, not the *right* one — a wrong click can make the test fail later at B, so A would stay wrong; a full passing rerun (end assertions) catches this, a partial chain does not. (2) TD-005 makes "failed at a different point" less reliable for template locators. (3) The test still fails while the source is changed — fine under `yarn agent:execute` (patches left uncommitted for review), surprising in a plain or CI run.
- **Proposed fix:** a `frameworkConfig` switch (e.g. `keepVerifiedPatchesOnFailure`, default `false` to keep today's behaviour), or enable it only for `yarn agent:execute`; on `FAILED` / `MANUAL` log the kept patches clearly and leave the `.bak` files.
