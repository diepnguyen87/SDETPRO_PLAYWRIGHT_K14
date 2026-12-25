// Checks how the AI review CLI parses a plan's file lists and labels the files it sends (no AI call). Run by yarn harness:test.
import { codeRelevantFile, extractFilesRead, extractRelevantFiles, planRelevantFile, readOnlyFile } from "./review.js";

let failures = 0;

function record(name: string, ok: boolean, detail: string): void {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — ${detail}`}`);
}

const same = (actual: unknown, expected: unknown) => JSON.stringify(actual) === JSON.stringify(expected);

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

const withFilesRead = "## Relevant Files\n\n- a.ts\n\n## Files Read\n\n- r.ts\n- `s/`\n- t.ts (new)\n- u.ts (deleted)\n";
const filesRead = extractFilesRead(withFilesRead);
record("review: parse Files Read", same(filesRead, ["r.ts", "s/"]), `got ${JSON.stringify(filesRead)}`);
const relevantOnly = extractRelevantFiles(withFilesRead);
record("review: Relevant Files stops at Files Read", same(relevantOnly, [{ path: "a.ts", marker: null }]), `got ${JSON.stringify(relevantOnly)}`);
const noFilesRead = extractFilesRead("## Relevant Files\n\n- a.ts\n");
record("review: no Files Read section", same(noFilesRead, []), `got ${JSON.stringify(noFilesRead)}`);
const indented = extractFilesRead("## Changes by Layer\n\n  ```\n  ## Files Read\n\n  - x.ts\n  ```\n- `y.ts`\n\n## Relevant Files\n\n- a.ts\n\n## Files Read\n\n- r.ts\n");
record("review: indented Files Read heading ignored", same(indented, ["r.ts"]), `got ${JSON.stringify(indented)}`);
record("review: read-only file",
    same(readOnlyFile("r.ts", "x", []), { label: "READ-ONLY SOURCE", path: "r.ts", content: "x" })
    && same(readOnlyFile("r.ts", null, []), { label: "READ-ONLY SOURCE", path: "r.ts", content: "[FILE COULD NOT BE READ OR DOES NOT EXIST]" })
    && same(readOnlyFile("s/", null, []), { label: "READ-ONLY SOURCE", path: "s/", content: "[FOLDER — contents not sent]" })
    && readOnlyFile("r.ts", "x", ["r.ts"]) === null,
    "read-only results changed");

if (failures > 0) {
    console.error(`review.check — ${failures} case(s) failed`);
    process.exit(1);
}
console.log("review.check — all cases passed");
