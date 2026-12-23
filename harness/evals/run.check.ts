// Checks the HEAD reset of yarn harness:eval's restore against throwaway git repositories. Run by yarn harness:test.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { evalCommitsOnly, resetToStartHead } from "./run.js";
import { EVAL_COMMIT_SUBJECT } from "./scenarios.js";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "eval-run-check-"));
const IDENTITY = ["-c", "user.name=eval-run-check", "-c", "user.email=eval-run-check@example.invalid", "-c", "commit.gpgsign=false"];
let failures = 0;

function git(root: string, args: string[]): string {
    return execFileSync("git", ["-C", root, ...IDENTITY, ...args], { encoding: "utf8" });
}

function record(name: string, ok: boolean, detail: string): void {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — ${detail}`}`);
}

// A fresh repository with one base commit; returns its root and the base commit
function repo(name: string): { root: string; base: string } {
    const root = path.join(TMP, name);
    fs.mkdirSync(root);
    git(root, ["init", "-q"]);
    fs.writeFileSync(path.join(root, "base.txt"), "base\n");
    git(root, ["add", "-A"]);
    git(root, ["commit", "-q", "-m", "base"]);
    return { root, base: git(root, ["rev-parse", "HEAD"]).trim() };
}

function commitFile(root: string, file: string, subject: string): void {
    fs.writeFileSync(path.join(root, file), `${file}\n`);
    git(root, ["add", "--", file]);
    git(root, ["commit", "-q", "-m", subject]);
}

const head = (root: string) => git(root, ["rev-parse", "HEAD"]).trim();
const status = (root: string) => git(root, ["status", "--porcelain"]).split("\n").filter(Boolean).sort();

async function main(): Promise<void> {
    try {
        record("evalCommitsOnly: only eval commits", evalCommitsOnly([EVAL_COMMIT_SUBJECT, EVAL_COMMIT_SUBJECT]), "expected true");
        record("evalCommitsOnly: a foreign commit", !evalCommitsOnly([EVAL_COMMIT_SUBJECT, "Implement REQ-901: footer"]), "expected false");
        record("evalCommitsOnly: no commit", !evalCommitsOnly([]), "expected false");

        // AC7: one eval commit is removed, its file stays as an untracked file for restore() to delete
        {
            const { root, base } = repo("eval-commit");
            commitFile(root, "fixture.md", EVAL_COMMIT_SUBJECT);
            const result = await resetToStartHead(base, root);
            const left = status(root);
            record("eval commit: HEAD reset to start, fixture untracked",
                result.ok && head(root) === base && JSON.stringify(left) === JSON.stringify(["?? fixture.md"]),
                `result=${JSON.stringify(result)} head=${head(root)} status=${JSON.stringify(left)}`);
        }

        // E4: a commit without the eval subject is never reset
        {
            const { root, base } = repo("foreign-commit");
            commitFile(root, "work.md", "Implement REQ-901: footer");
            const before = head(root);
            const result = await resetToStartHead(base, root);
            record("foreign commit: ok false, HEAD unchanged, subject named",
                !result.ok && head(root) === before && result.detail.includes("Implement REQ-901: footer"),
                `result=${JSON.stringify(result)} head=${head(root)}`);
        }

        // HEAD already at the start commit: nothing to do
        {
            const { root, base } = repo("unchanged");
            const result = await resetToStartHead(base, root);
            record("HEAD at start: ok true", result.ok && head(root) === base, JSON.stringify(result));
        }
    } finally {
        fs.rmSync(TMP, { recursive: true, force: true });
    }

    if (failures > 0) {
        console.error(`run.check — ${failures} case(s) failed`);
        process.exit(1);
    }
    console.log("run.check — all cases passed");
}

void main();
