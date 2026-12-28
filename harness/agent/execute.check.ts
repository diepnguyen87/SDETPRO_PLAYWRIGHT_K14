// Checks the clean verdict, the debug selection and the arguments of yarn agent:execute. Run by yarn harness:test.
import type { TestSummary } from "../reporters/summary-reporter.js";
import { isClean, parseInput, selectForDebug } from "./execute.js";

let failures = 0;

function check(name: string, actual: unknown, expected: unknown): void {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}

function summary(totals: Partial<Record<"failed" | "flaky" | "skipped" | "healed", number>> = {}, sourceChanges: string[] = []) {
    return { run: { totals: { passed: 1, failed: 0, flaky: 0, skipped: 0, healed: 0, ...totals } }, sourceChanges } as unknown as Parameters<typeof isClean>[1];
}

check("clean: all passed", isClean(0, summary(), 0, false), true);
check("clean: skipped test allowed locally", isClean(0, summary({ skipped: 1 }), 0, true), true);
check("not clean: skipped test in CI", isClean(0, summary({ skipped: 1 }), 0, false), false);
check("not clean: failed", isClean(1, summary({ failed: 1 }), 0, true), false);
check("not clean: flaky", isClean(0, summary({ flaky: 1 }), 0, true), false);
check("not clean: healed", isClean(0, summary({ healed: 1 }), 0, true), false);
check("not clean: source changed", isClean(0, summary({}, ["models/components/A.ts"]), 0, true), false);
check("not clean: debug report failed", isClean(0, summary(), 1, true), false);

const failed = (title: string, healing = "NONE") => ({ title, outcome: "unexpected", healing: { outcome: healing } }) as unknown as TestSummary;
const tests = [failed("a"), failed("healed", "HEALED"), failed("b")];
const titles = (selection: ReturnType<typeof selectForDebug>) => [selection.debug.map(test => test.title), selection.notDebugged.map(test => test.title)];
check("debug: cap 1", titles(selectForDebug(tests, 1)), [["a"], ["b"]]);
check("debug: --no-debug (cap 0) lists every candidate as not debugged", titles(selectForDebug(tests, 0)), [[], ["a", "b"]]);

check("args: --suite smoke --no-debug", parseInput(["--suite", "smoke", "--no-debug"]), { kind: "suite", suite: "smoke" });
check("args: --no-debug before --suite", parseInput(["--no-debug", "--suite", "smoke"]), { kind: "suite", suite: "smoke" });

check("args: --suite sanity", parseInput(["--suite", "sanity"]), { kind: "suite", suite: "sanity" });

if (failures > 0) process.exitCode = 1;
