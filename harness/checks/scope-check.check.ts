// Checks which changed files scope-check accepts for a plan's Relevant Files and Files Read. Run by yarn harness:test.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { outOfScope } from "./scope-check.js";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "scope-check-"));
let failures = 0;

function record(name: string, ok: boolean, detail: string): void {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — ${detail}`}`);
}

const same = (actual: unknown, expected: unknown) => JSON.stringify(actual) === JSON.stringify(expected);

try {
    // scope-check: an exact (deleted) entry covers the deletion
    const scopePlan = path.join(TMP, "scope-plan.md");
    fs.writeFileSync(scopePlan, "# Scope\n\n## Relevant Files\n\n- models/ai/Gone.ts (deleted)\n- models/other/\n");
    const listed = outOfScope(scopePlan, ["models/ai/Gone.ts", "models/other/x.ts"]);
    record("scope: listed deleted file", same(listed, []), `got ${JSON.stringify(listed)}`);
    const unlisted = outOfScope(scopePlan, ["models/ai/Other.ts"]);
    record("scope: unlisted deleted file", same(unlisted, ["models/ai/Other.ts"]), `got ${JSON.stringify(unlisted)}`);

    // scope-check: Files Read entries never put a file in scope
    const readPlan = path.join(TMP, "read-plan.md");
    fs.writeFileSync(readPlan, "# Scope\n\n## Relevant Files\n\n- models/other/\n\n## Files Read\n\n- models/ai/Read.ts\n- models/read/\n");
    const readOnly = outOfScope(readPlan, ["models/ai/Read.ts", "models/read/x.ts", "models/other/x.ts"]);
    record("scope: Files Read only", same(readOnly, ["models/ai/Read.ts", "models/read/x.ts"]), `got ${JSON.stringify(readOnly)}`);
} finally {
    fs.rmSync(TMP, { recursive: true, force: true });
}

if (failures > 0) {
    console.error(`scope-check.check — ${failures} case(s) failed`);
    process.exit(1);
}
console.log("scope-check.check — all cases passed");
