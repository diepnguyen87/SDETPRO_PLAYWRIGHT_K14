// Checks the Relevant Files markers ("(new)", "(deleted)") in plan-check, scope-check and the AI review CLI. Run by yarn harness:test.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkPlan } from "./plan-check.js";
import { outOfScope } from "./scope-check.js";
import { PROJECT_ROOT } from "./markdown.js";
import { codeRelevantFile, extractRelevantFiles, planRelevantFile } from "../../ai/review/review.js";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "plan-check-"));
const REQUIREMENT = path.join(TMP, "knowledge-base", "requirements", "REQ-999-plan-check-fixture.md");
const PLAN = path.join(TMP, "REQ-999-plan-check-fixture.md");
const EXISTING = path.join(TMP, "existing.ts");
const MISSING = path.join(TMP, "missing.ts");
const FOLDER = path.join(TMP, "folder") + "/";
let failures = 0;

const requirement = `# REQ-999: Plan Check Fixture

## Metadata
- ID: REQ-999
- Area: harness
- Source: manual
- Author: Claude

## Goal
Fixture requirement for the plan-check regression script.

## Scope
### In Scope
- The fixture plan.

### Out of Scope
- Everything else.

## Preconditions
- None.

## Actors
- The check script.

## User Flow
1. The script writes a plan.
2. plan-check reads it.

## Acceptance Criteria
- [ ] AC1: plan-check reports the expected issues.

## Expected Results
- The expected issues are reported.

## Error Cases
- E1: When an entry is invalid, plan-check reports it.

## Test Data
- None.

## Notes
- Written to the OS temp folder.
`;

function plan(status: string, relevantFiles: string[]): string {
    return `# Implementation Plan: Plan Check Fixture

Status: ${status}
Requirement: ${REQUIREMENT}

## Objective

Fixture plan.

## Acceptance Criteria Traceability

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | Not automated: fixture | — |
| E1 | Not automated: fixture | — |

## Scenarios

Fixture.

## Reuse

- None.

## Changes by Layer

- None.

## Out of Scope

- None.

## Risks

- None.

## Open Questions

- None.

## Human Review Notes

## Verification

1. Fixture.

## Review Resolution

- None.

## Implementation Notes

Tests: fixture.

## Human Code Review Notes

## Code Review Resolution

- None.

## Commit Message

\`\`\`text
Fixture commit

- Fixture.
\`\`\`

## Relevant Files

${relevantFiles.join("\n")}
`;
}

function record(name: string, ok: boolean, detail: string): void {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — ${detail}`}`);
}

// expected: null → no issue; RegExp → some issue matches; plus optional patterns that must not match
function run(name: string, status: string, relevantFiles: string[], expected: RegExp | null, absent: RegExp[] = []): void {
    fs.writeFileSync(PLAN, plan(status, relevantFiles));
    const messages = (checkPlan(PLAN) ?? []).map(issue => issue.message);
    const ok = (expected === null ? messages.length === 0 : messages.some(message => expected.test(message)))
        && !absent.some(pattern => messages.some(message => pattern.test(message)));
    record(name, ok, `got ${JSON.stringify(messages)}`);
}

const same = (actual: unknown, expected: unknown) => JSON.stringify(actual) === JSON.stringify(expected);
const FORMAT = /^Relevant Files must list paths as "- path", "- path \(new\)" or "- path \(deleted\)"$/;
const NOT_EXIST = /Relevant file does not exist/;

try {
    fs.mkdirSync(path.dirname(REQUIREMENT), { recursive: true });
    fs.writeFileSync(REQUIREMENT, requirement);
    fs.writeFileSync(EXISTING, "export {};\n");
    fs.mkdirSync(FOLDER);

    // Plain and (new) entries keep today's results
    run("plain entry exists", "Draft", [`- ${EXISTING}`], null);
    run("plain entry missing", "Draft", [`- ${MISSING}`], NOT_EXIST);
    run("new entry, Draft, missing", "Draft", [`- ${MISSING} (new)`], null);
    run("new entry, Draft, exists", "Draft", [`- ${EXISTING} (new)`], /File marked "\(new\)" already exists/);
    run("new entry, Implemented, exists", "Implemented", [`- ${EXISTING} (new)`], null);

    // (deleted) entries
    run("deleted entry, Draft, file exists", "Draft", [`- ${EXISTING} (deleted)`], null);
    run("deleted entry with backticks, Draft, file exists", "Draft", [`- \`${EXISTING}\` (deleted)`], null);
    run("deleted entry, Draft, file missing", "Draft", [`- ${MISSING} (deleted)`], /File marked "\(deleted\)" does not exist: /, [NOT_EXIST]);
    run("deleted entry, Approved, file missing", "Approved", [`- ${MISSING} (deleted)`], /File marked "\(deleted\)" does not exist: /, [NOT_EXIST]);
    run("deleted entry, Implemented, file still exists", "Implemented", [`- ${EXISTING} (deleted)`], /File marked "\(deleted\)" still exists: /);
    run("deleted entry, Accepted, file still exists", "Accepted", [`- ${EXISTING} (deleted)`], /File marked "\(deleted\)" still exists: /);
    run("deleted entry, Implemented, file gone", "Implemented", [`- ${MISSING} (deleted)`], null);
    run("deleted folder entry", "Draft", [`- ${FOLDER} (deleted)`], /Only a file can be marked "\(deleted\)": /);

    // Lines that are not entries
    run("no parsable entry", "Draft", ["- just words here"], FORMAT);
    run("both markers", "Draft", [`- ${EXISTING} (new) (deleted)`], FORMAT);
    run("unknown marker", "Draft", [`- ${EXISTING}`, `- ${MISSING} (removed)`], null);

    // scope-check: an exact (deleted) entry covers the deletion
    const scopePlan = path.join(TMP, "scope-plan.md");
    fs.writeFileSync(scopePlan, "# Scope\n\n## Relevant Files\n\n- models/ai/Gone.ts (deleted)\n- models/other/\n");
    const listed = outOfScope(scopePlan, ["models/ai/Gone.ts", "models/other/x.ts"]);
    record("scope: listed deleted file", same(listed, []), `got ${JSON.stringify(listed)}`);
    const unlisted = outOfScope(scopePlan, ["models/ai/Other.ts"]);
    record("scope: unlisted deleted file", same(unlisted, ["models/ai/Other.ts"]), `got ${JSON.stringify(unlisted)}`);

    // Every existing plan: no issue about (deleted)
    const plansDir = path.join(PROJECT_ROOT, "implementation-plans");
    const deletedIssues = fs.readdirSync(plansDir)
        .filter(name => name.endsWith(".md") && !name.startsWith("_"))
        .flatMap(name => (checkPlan(path.join(plansDir, name)) ?? []).map(issue => `${name}: ${issue.message}`))
        .filter(message => message.includes("(deleted)"));
    record("existing plans", deletedIssues.length === 0, `got ${JSON.stringify(deletedIssues)}`);

    // AI review CLI: parsing and how entries are sent
    const parsed = extractRelevantFiles("## Relevant Files\n\n- a.ts\n- `b.ts` (new)\n- c.ts (deleted)\n- `d.ts` (deleted)\n- e.ts (new) (deleted)\n- f.ts (removed)\n");
    record("review: parse markers", same(parsed, [
        { path: "a.ts", marker: null }, { path: "b.ts", marker: "new" }, { path: "c.ts", marker: "deleted" }, { path: "d.ts", marker: "deleted" },
    ]), `got ${JSON.stringify(parsed)}`);
    const deleted = { path: "c.ts", marker: "deleted" as const };
    const added = { path: "b.ts", marker: "new" as const };
    const plain = { path: "a.ts", marker: null };
    record("review: plan, deleted exists", same(planRelevantFile(deleted, "x"), { label: "FILE TO BE DELETED", path: "c.ts", content: "x" }), JSON.stringify(planRelevantFile(deleted, "x")));
    record("review: plan, deleted missing", same(planRelevantFile(deleted, null), { label: "FILE TO BE DELETED", path: "c.ts", content: "[FILE TO BE DELETED — it no longer exists]" }), JSON.stringify(planRelevantFile(deleted, null)));
    record("review: plan, new and plain",
        same(planRelevantFile(added, null), { label: "NEW FILE", path: "b.ts", content: "[NEW FILE — created by this plan; it does not exist yet]" })
        && same(planRelevantFile(plain, "x"), { label: "SOURCE", path: "a.ts", content: "x" })
        && same(planRelevantFile(plain, null), { label: "SOURCE", path: "a.ts", content: "[FILE COULD NOT BE READ OR DOES NOT EXIST]" }),
        "new / plain results changed");
    record("review: code, deleted in diff", codeRelevantFile(deleted, null, ["c.ts"]) === null, JSON.stringify(codeRelevantFile(deleted, null, ["c.ts"])));
    const kept = codeRelevantFile(deleted, "x", []);
    record("review: code, deleted still exists",
        kept?.label === "UNCHANGED SOURCE" && kept.content.startsWith("[MARKED (deleted) IN THE PLAN BUT STILL EXISTS]") && kept.content.endsWith("x"),
        JSON.stringify(kept));
    record("review: code, new and plain",
        same(codeRelevantFile(added, null, []), { label: "UNCHANGED SOURCE", path: "b.ts", content: "[NOT CREATED — marked (new) in the plan but missing]" })
        && same(codeRelevantFile(plain, "x", []), { label: "UNCHANGED SOURCE", path: "a.ts", content: "x" })
        && codeRelevantFile(plain, "x", ["a.ts"]) === null,
        "new / plain results changed");
} finally {
    fs.rmSync(TMP, { recursive: true, force: true });
}

if (failures > 0) {
    console.error(`plan-check.check — ${failures} case(s) failed`);
    process.exit(1);
}
console.log("plan-check.check — all cases passed");
