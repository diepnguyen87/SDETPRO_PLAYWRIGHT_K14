// Checks the Relevant Files markers ("(new)", "(deleted)") and the "## Files Read" section in plan-check. Run by yarn harness:test.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkPlan } from "./plan-check.js";
import { PROJECT_ROOT } from "./markdown.js";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "plan-check-"));
const REQUIREMENT = path.join(TMP, "knowledge-base", "requirements", "REQ-999-plan-check-fixture.md");
const PLAN = path.join(TMP, "REQ-999-plan-check-fixture.md");
const EXISTING = path.join(TMP, "existing.ts");
const MISSING = path.join(TMP, "missing.ts");
const FOLDER = path.join(TMP, "folder") + "/";
const OTHER = path.join(TMP, "other.ts");
const INNER = path.join(TMP, "folder", "inner.ts");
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

function plan(status: string, relevantFiles: string[], filesRead?: string[]): string {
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
${filesRead === undefined ? "" : `\n## Files Read\n\n${filesRead.join("\n")}\n`}`;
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

// Same as run(), with a "## Files Read" section (undefined → section absent)
function runRead(name: string, relevantFiles: string[], filesRead: string[] | undefined, expected: RegExp | null, absent: RegExp[] = []): void {
    fs.writeFileSync(PLAN, plan("Draft", relevantFiles, filesRead));
    const messages = (checkPlan(PLAN) ?? []).map(issue => issue.message);
    const ok = (expected === null ? messages.length === 0 : messages.some(message => expected.test(message)))
        && !absent.some(pattern => messages.some(message => pattern.test(message)));
    record(name, ok, `got ${JSON.stringify(messages)}`);
}

const FORMAT = /^Relevant Files must list paths as "- path", "- path \(new\)" or "- path \(deleted\)"$/;
const NOT_EXIST = /Relevant file does not exist/;

try {
    fs.mkdirSync(path.dirname(REQUIREMENT), { recursive: true });
    fs.writeFileSync(REQUIREMENT, requirement);
    fs.writeFileSync(EXISTING, "export {};\n");
    fs.mkdirSync(FOLDER);
    fs.writeFileSync(OTHER, "export {};\n");
    fs.writeFileSync(INNER, "export {};\n");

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

    // Files Read section
    const COVERED = /^Files Read entry is also covered by Relevant Files: /;
    runRead("read: plain entry exists", [`- ${OTHER}`], [`- ${EXISTING}`], null);
    runRead("read: backticks and folder entry", [`- ${OTHER}`], [`- \`${EXISTING}\``, `- ${FOLDER}`], null);
    runRead("read: no section", [`- ${EXISTING}`], undefined, null);
    runRead("read: folder without trailing slash", [`- ${OTHER}`], [`- ${FOLDER.slice(0, -1)}`], /^Files Read folder entries must end with "\/": /);
    runRead("read: entry missing", [`- ${OTHER}`], [`- ${MISSING}`], /^Files Read entry does not exist: .*missing\.ts$/);
    runRead("read: same path as Relevant Files", [`- ${EXISTING}`], [`- ${EXISTING}`], new RegExp(`${COVERED.source}${EXISTING}$`));
    runRead("read: under a Relevant Files folder", [`- ${FOLDER}`], [`- ${INNER}`], new RegExp(`${COVERED.source}${INNER}$`));
    runRead("read: folder containing a Relevant file", [`- ${INNER}`], [`- ${FOLDER}`], null);
    runRead("read: (new) marker", [`- ${OTHER}`], [`- ${MISSING} (new)`], /^Files Read entries cannot be marked "\(new\)" or "\(deleted\)": .*missing\.ts$/);
    runRead("read: (deleted) marker", [`- ${OTHER}`], [`- ${EXISTING} (deleted)`], /^Files Read entries cannot be marked "\(new\)" or "\(deleted\)": .*existing\.ts$/);
    runRead("read: no path", [`- ${OTHER}`], ["Nothing listed."], /^Files Read must list paths as "- path"/);

    // Every existing plan: no issue about (deleted) or Files Read
    const plansDir = path.join(PROJECT_ROOT, "implementation-plans");
    const deletedIssues = fs.readdirSync(plansDir)
        .filter(name => name.endsWith(".md") && !name.startsWith("_"))
        .flatMap(name => (checkPlan(path.join(plansDir, name)) ?? []).map(issue => `${name}: ${issue.message}`))
        .filter(message => message.includes("(deleted)") || message.includes("Files Read"));
    record("existing plans", deletedIssues.length === 0, `got ${JSON.stringify(deletedIssues)}`);
} finally {
    fs.rmSync(TMP, { recursive: true, force: true });
}

if (failures > 0) {
    console.error(`plan-check.check — ${failures} case(s) failed`);
    process.exit(1);
}
console.log("plan-check.check — all cases passed");
