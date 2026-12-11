# REQ-010: Keep Verified Patches When a Healing Chain Does Not End HEALED

## Metadata
- ID: REQ-010
- Area: self-healing
- Source: manual
- Author: Claude

## Goal
Since REQ-009, `HealingEngine` heals several broken locators in one chain: a patch whose rerun gets past the patched locator and fails at a different point is kept, and the next attempt heals the next failure. When the chain does not end `HEALED` — the AI returns `MANUAL`, the attempt budget (`maxHealingRetries`) is exhausted, or the next source file is locked by another worker — `restoreAll()` restores every touched file, including those verified patches. The correct patches are thrown away and the next run spends its budget and OpenAI calls on the same locators again; e.g. three broken locators with `maxHealingRetries: 2` can never be healed. With a `frameworkConfig` switch on, the engine must keep the verified patches in that case and undo only the wrong ones (which it already does per attempt), so healing can progress across runs (technical debt TD-007).

## Scope
### In Scope
- A boolean `frameworkConfig` switch (`keepVerifiedPatchesOnFailure`, default `false`) that selects what happens to kept patches when a chain ends `MANUAL` or `FAILED`. Only a human turns it on, by editing `config/framework.config.ts` when needed.
- Switch off: today's behaviour — every touched file is restored.
- Switch on: the kept patches (`state.patches`, rerun "failed at a different point") stay in their files; the `.bak` files of the touched files stay for review; nothing else changes in the chain (a wrong patch is still undone at once).
- An unexpected engine error always restores every touched file, whatever the switch.
- `HealingResult.patches` lists the kept patches on a `MANUAL` / `FAILED` result when the switch is on and patches were kept.
- A console line that names every kept patch when a chain ends `MANUAL` / `FAILED` with patches kept.
- `.claude/rules/self-healing.md`: the switch, and the rule "Never keep a partial chain" reworded to "unless `keepVerifiedPatchesOnFailure` is on".

### Out of Scope
- The classification of a failed rerun (strict `failedLocator === newValue`, REQ-009 / TD-005).
- The attempt budget, lock, backup, validator, verifier, prompt and retry feedback (REQ-007).
- `HEALED` behaviour (all kept patches stay, as today).
- `harness/agent/execute.ts` and `harness/reporters/summary-reporter.ts` (kept patches already appear in `sourceChanges` as changed files; the healing outcome stays `MANUAL` / `FAILED`).
- Any automatic way to turn the switch on (environment variable, CLI flag, `yarn agent:execute`, CI): `yarn agent:execute` and every other runner use the configured value, which is `false` unless a human changed it.
- Removing `.bak` files after a run.

## Preconditions
- REQ-009 and REQ-007 implemented (chain, per-attempt undo, `HealingResult.patches`).
- Day25 specs pass with healing off (`yarn harness:run-tests`).
- `OPEN_API_KEY` with credits, for the end-to-end check.

## Actors
- `HealingEngine` (parent test process).
- A human or `yarn agent:execute` running Playwright with healing on, and the human reviewing the patches afterwards.

## User Flow
1. A test with several broken locators fails and `HealingEngine.handle()` starts a chain.
2. Attempts patch locators; each wrong patch is undone at once, each patch whose rerun fails at a different point is kept.
3. The chain ends `MANUAL` or `FAILED` (budget, lock).
4. Switch off: every touched file is restored (unchanged). Switch on: the kept patches stay, the console lists them, the result carries them, and the test still fails with its original error.
5. The next run starts with those locators already fixed and spends its budget on the remaining failures.

## Acceptance Criteria
- [ ] AC1: `config/framework.config.ts` has `keepVerifiedPatchesOnFailure: false`; the engine reads only this value (no environment variable or CLI override), so the switch is on only when a human sets it to `true`.
- [ ] AC2: With the switch off, a chain that ends `MANUAL` or `FAILED` restores every touched file to its pre-healing content and returns no `patches` (today's behaviour).
- [ ] AC3: With the switch on, a chain that ends `FAILED` because the budget is exhausted after kept patches leaves those patches in their files, restores nothing else, and returns `patches` with them in order.
- [ ] AC4: With the switch on, a chain that ends `MANUAL` after kept patches leaves those patches in their files and returns `MANUAL` with `patches`.
- [ ] AC5: With the switch on, a chain that ends `FAILED` because the next source file is locked keeps the earlier kept patches and leaves the locked file untouched.
- [ ] AC6: With the switch on, a wrong patch (rerun still fails on the patched locator, no rerun metadata, validator / apply / verify error) is still undone, so only verified patches remain when the chain ends.
- [ ] AC7: An unexpected engine error restores every touched file whether the switch is on or off.
- [ ] AC8: When a chain ends `MANUAL` / `FAILED` with patches kept, the console has one line listing every kept patch (`file: old → new`), and the `.bak` file of each touched file still exists after the run; the test still fails with its original error.
- [ ] AC9: `.claude/rules/self-healing.md` describes the switch, its default, what is kept or restored in each case, and rewords "Never keep a partial chain".

## Expected Results
- With the switch on, three broken locators with a budget of 2 end the first run `FAILED` with two locators fixed in the source, and the next run heals the third.
- With the switch off, every run behaves exactly as after REQ-009.
- A human reviewing a failed run sees which patches were kept (console, `HealingResult.patches`, `git diff`, `.bak`).

## Error Cases
- E1: When no patch was kept (e.g. the first attempt fails), the chain ends as today with nothing to keep, whatever the switch.
- E2: When the chain ends with the switch on and a file was backed up but has no kept patch (its only patch was undone), that file is back to its pre-healing content.
- E3: When an unexpected engine error happens with the switch on, every touched file is restored and the result is `FAILED` with the engine error reason (AC7).

## Test Data
- None (Day25 specs; broken locators are local, uncommitted changes restored after each run).
- Three broken locators in the Day25 checkout flow (e.g. `BillingAddressComponent.firstNameInputSel`, `lastNameInputSel` and `PaymentMethodComponent.creditCardSel`) with `maxHealingRetries: 2`, so the budget runs out after two kept patches.

## Notes
- Risks, from TD-007: getting past locator A proves it matches *an* element, not the *right* one — a wrong click can make the test fail later at B, so a kept patch can be wrong; only a full passing rerun (with the end assertions) proves it. TD-005 (strict equality for template locators) makes "failed at a different point" less reliable. With the switch on, the test still fails while the source is changed — expected under `yarn agent:execute` (patches left uncommitted for review), surprising in a plain or CI run.
- Default of the switch: `false` (human decision, 2026-12-11) — normal, CI and `yarn agent:execute` runs behave exactly as after REQ-009. A human sets it to `true` in `config/framework.config.ts` when they want healing to progress across runs (e.g. a page with many broken locators), reviews the kept patches, and sets it back. It is not turned on automatically for `yarn agent:execute`.
- `ai/self-healing/`, `models/ai/`, `config/framework.config.ts` and `.claude/rules/` are guarded by the PreToolUse hook; implement in an interactive session (as REQ-005 … REQ-009).
