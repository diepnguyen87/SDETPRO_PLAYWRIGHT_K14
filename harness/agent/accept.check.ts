// Checks the staging step of yarn agent:accept against throwaway git repositories. Run by yarn harness:test.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stageChanges } from "./accept.js";
import { StageFailure } from "./runner.js";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "accept-check-"));
const IDENTITY = ["-c", "user.name=accept-check", "-c", "user.email=accept-check@example.invalid", "-c", "commit.gpgsign=false"];
let failures = 0;

function git(root: string, args: string[]): string {
    return execFileSync("git", ["-C", root, ...IDENTITY, ...args], { encoding: "utf8" });
}

function record(name: string, ok: boolean, detail: string): void {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — ${detail}`}`);
}

// A fresh repository with one base commit holding the given files
function repo(name: string, files: string[]): string {
    const root = path.join(TMP, name);
    fs.mkdirSync(root);
    git(root, ["init", "-q"]);
    for (const file of files) fs.writeFileSync(path.join(root, file), `${file}\n`);
    git(root, ["add", "-A"]);
    git(root, ["commit", "-q", "-m", "base"]);
    return root;
}

const commitCount = (root: string) => Number(git(root, ["rev-list", "--count", "HEAD"]).trim());
const nameStatus = (root: string) => git(root, ["show", "--name-status", "--format=", "HEAD"]).trim().split("\n").filter(Boolean).sort();
const lines = (text: string) => text.split("\n").filter(Boolean).sort();

async function main(): Promise<void> {
    try {
        // AC1–AC4: staged deletion, unstaged deletion, staged and unstaged modification, new file; out-of-scope changes stay
        {
            const root = repo("mixed", ["a.txt", "b.txt", "c.txt", "d.txt", "out.txt"]);
            git(root, ["rm", "-q", "a.txt"]);
            fs.rmSync(path.join(root, "b.txt"));
            fs.writeFileSync(path.join(root, "c.txt"), "c changed\n");
            git(root, ["add", "c.txt"]);
            fs.writeFileSync(path.join(root, "d.txt"), "d changed\n");
            fs.writeFileSync(path.join(root, "out.txt"), "out changed\n");
            fs.writeFileSync(path.join(root, "new.txt"), "new\n");
            fs.writeFileSync(path.join(root, "outnew.txt"), "outnew\n");
            const before = commitCount(root);
            let error = "";
            try {
                await stageChanges(["a.txt", "b.txt", "c.txt", "d.txt", "new.txt"], root);
                git(root, ["commit", "-q", "-m", "accept-check"]);
            } catch (e) {
                error = (e as Error).message;
            }
            const status = nameStatus(root);
            const expected = ["A\tnew.txt", "D\ta.txt", "D\tb.txt", "M\tc.txt", "M\td.txt"];
            record("mixed change set: one commit with every in-scope change",
                error === "" && commitCount(root) === before + 1 && JSON.stringify(status) === JSON.stringify(expected),
                `error=${error} status=${JSON.stringify(status)}`);
            const left = lines(git(root, ["status", "--porcelain"]));
            record("mixed change set: out-of-scope changes not committed",
                JSON.stringify(left) === JSON.stringify([" M out.txt", "?? outnew.txt"]), JSON.stringify(left));
        }

        // AC3: every changed file is a staged deletion → nothing to git add, the commit still deletes it
        {
            const root = repo("only-staged", ["a.txt", "keep.txt"]);
            git(root, ["rm", "-q", "a.txt"]);
            let error = "";
            try {
                await stageChanges(["a.txt"], root);
                git(root, ["commit", "-q", "-m", "accept-check"]);
            } catch (e) {
                error = (e as Error).message;
            }
            const status = nameStatus(root);
            record("only staged deletions", error === "" && JSON.stringify(status) === JSON.stringify(["D\ta.txt"]), `error=${error} status=${JSON.stringify(status)}`);
        }

        // E2: another git add error still fails with the git message
        {
            const root = repo("add-error", ["a.txt"]);
            let failure: unknown = null;
            try {
                await stageChanges(["missing.txt"], root);
            } catch (e) {
                failure = e;
            }
            const message = failure instanceof Error ? failure.message : String(failure);
            record("git add error", failure instanceof StageFailure && /^git .*add -- .*missing\.txt failed: .*pathspec/.test(message), message);
        }
    } finally {
        fs.rmSync(TMP, { recursive: true, force: true });
    }

    if (failures > 0) {
        console.error(`accept.check — ${failures} case(s) failed`);
        process.exit(1);
    }
    console.log("accept.check — all cases passed");
}

void main();
