// Checks which changed files scope-check finds (vs HEAD and --base) and accepts for a plan. Run by yarn harness:test.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { changedPaths, outOfScope } from "./scope-check.js";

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

    // --base: a branch with committed changes, while main got a newer commit
    const root = path.join(TMP, "repo");
    fs.mkdirSync(root);
    const git = (...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=scope-check", "-c", "user.email=scope-check@example.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
    const write = (file: string, content = `${file}\n`) => fs.writeFileSync(path.join(root, file), content);
    const commit = (message: string) => { git("add", "-A"); git("commit", "-q", "-m", message); };
    git("init", "-q", "-b", "main");
    for (const file of ["edited.ts", "deleted.ts", "moved.ts"]) write(file);
    commit("base");
    git("checkout", "-q", "-b", "feature");
    write("edited.ts", "changed\n");
    write("added.ts");
    fs.rmSync(path.join(root, "deleted.ts"));
    git("mv", "moved.ts", "renamed.ts");
    commit("feature");
    git("checkout", "-q", "main");
    write("main-only.ts");
    commit("newer main");
    git("checkout", "-q", "feature");

    const committed = ["added.ts", "deleted.ts", "edited.ts", "moved.ts", "renamed.ts"];
    const vsHead = changedPaths(undefined, root);
    record("changed: vs HEAD sees no committed change", same(vsHead, []), `got ${JSON.stringify(vsHead)}`);
    const vsMain = changedPaths("main", root);
    record("changed: --base sees every committed change, not newer commits of main", same(vsMain, committed), `got ${JSON.stringify(vsMain)}`);
    write("untracked.ts");
    write("added.ts", "edited after the commit\n");
    const withDirty = changedPaths("main", root);
    record("changed: --base also sees uncommitted and untracked files", same(withDirty, [...committed, "untracked.ts"]), `got ${JSON.stringify(withDirty)}`);
    let unknown = "no error";
    try {
        changedPaths("no-such-rev", root);
    } catch (error) {
        unknown = String(error);
    }
    record("changed: an unknown --base fails instead of finding nothing", unknown.includes("no-such-rev"), unknown);
} finally {
    fs.rmSync(TMP, { recursive: true, force: true });
}

if (failures > 0) {
    console.error(`scope-check.check — ${failures} case(s) failed`);
    process.exit(1);
}
console.log("scope-check.check — all cases passed");
