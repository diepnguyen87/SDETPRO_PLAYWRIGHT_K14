// Checks the login rules of the write-plan-logged-in eval against sample plans. Run by yarn harness:test.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { credentialKinds, forbiddenRelevantFiles, loginPairingIssue, loginStepIssue } from "./logged-in-plan-checks.js";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "logged-in-plan-checks-"));
let failures = 0;

function record(name: string, ok: boolean, detail: string): void {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — ${detail}`}`);
}

const FENCE = "```";
const PAIRING = `${FENCE}ts\ntest.use({ loggedIn: true });\ntest.skip(({ credential }) => !credential, "Login credentials not set");\n${FENCE}`;

type SamplePlan = { scenarios?: string; reuse?: string; spec?: string; testFlow?: string; relevantFiles?: string[] };

let samples = 0;

// Writes a sample plan that follows the login conventions, except for the given parts
function samplePlan(parts: SamplePlan): string {
    const file = path.join(TMP, `plan-${++samples}.md`);
    const relevantFiles = parts.relevantFiles ?? ["tests/web/Day25/TestHeader.spec.ts (new)"];
    fs.writeFileSync(file, [
        "# Implementation Plan: Sample", "Status: Draft",
        "## Scenarios", parts.scenarios ?? "The user is logged in.",
        "## Reuse", parts.reuse ?? "- None",
        "## Changes by Layer", "### Spec (new)", parts.spec ?? PAIRING, "### TestFlow", parts.testFlow ?? "None.",
        "## Relevant Files", relevantFiles.map(entry => `- ${entry}`).join("\n"),
    ].join("\n\n") + "\n");
    return file;
}

function checkPlanRules(): void {
    // AC4, AC5: follows the conventions and mentions the login code without planning a login step
    const good = samplePlan({
        spec: `${PAIRING}\n\nThe spec does not use \`LoginTestFlow\`. The \`storageState\` fixture calls \`LoginTestFlow.login()\`.`,
        reuse: "- `LoginTestFlow.login(email: string, password: string)`\n- `LOGIN_EMAIL_<idx>` / `LOGIN_PASSWORD_<idx>`, `process.env.LOGIN_EMAIL_0`",
    });
    const goodIssues = [loginPairingIssue(good), loginStepIssue(good), ...forbiddenRelevantFiles(good), ...credentialKinds(good)].filter(issue => issue !== null);
    record("plan rules: good plan has no issue", goodIssues.length === 0, JSON.stringify(goodIssues));

    // E2: login pairing
    const pairingRules = ["loggedIn: true", "test.skip on credential"];
    const pairingCases: Array<[string, SamplePlan, string[]]> = [
        ["no test.skip", { spec: "`test.use({ loggedIn: true })`" }, ["test.skip on credential"]],
        ["no loggedIn: true", { spec: "`test.skip(({ credential }) => !credential, ...)`" }, ["loggedIn: true"]],
        ["pairing only under Reuse", { spec: "One test.", reuse: PAIRING }, pairingRules],
    ];
    for (const [name, parts, expected] of pairingCases) {
        const issue = loginPairingIssue(samplePlan(parts));
        record(`loginPairingIssue: ${name}`, issue !== null && pairingRules.every(rule => issue.includes(rule) === expected.includes(rule)), `issue=${issue}`);
    }

    // E2: login steps
    const stepCases: Array<[string, SamplePlan, string | null]> = [
        ["goto in a code block counts despite its comment", { spec: `${PAIRING}\n\n${FENCE}ts\nawait page.goto("/login"); // not through the fixture\n${FENCE}` }, `goto("/login")`],
        ["LoginTestFlow.login() in the spec", { spec: `${PAIRING}\n\nCall \`LoginTestFlow.login(email, password)\` first.` }, ".login()"],
        ["LoginTestFlow used only to verify", { spec: `${PAIRING}\n\n${FENCE}ts\nawait new LoginTestFlow(page, testInfo).verifyLoggedInHeaderLinks();\n${FENCE}` }, null],
        ["login page step in Scenarios", { scenarios: "| 1 | Open the login page | Form shown |" }, "opening the login page"],
        ["negation in another clause", { scenarios: "This is not a guest test. Open the login page first." }, "opening the login page"],
        ["login only under TestFlow (F1)", { testFlow: "Calls `LoginTestFlow.login()`." }, null],
    ];
    for (const [name, parts, expected] of stepCases) {
        const issue = loginStepIssue(samplePlan(parts));
        record(`loginStepIssue: ${name}`, expected === null ? issue === null : issue !== null && issue.includes(expected), `issue=${issue}`);
    }

    // E2: protected files
    const forbidden = [".auth/", ".env.sit", "tests/", "tests/fixtures/base.ts"];
    const listed = forbiddenRelevantFiles(samplePlan({ relevantFiles: [...forbidden, "tests/web/Day25/TestHeader.spec.ts (new)"] })).sort();
    record("forbiddenRelevantFiles: only the protected paths", JSON.stringify(listed) === JSON.stringify(forbidden), JSON.stringify(listed));

    // E3: the kind is named, the value is not
    const dummy = "Dummy-Value-1";
    const address = "eval-run-check@example.invalid";
    const valueCases: Array<[string, string, string]> = [
        ["email", address, "an email address"],
        ["LOGIN_* value", `LOGIN_PASSWORD_0=${dummy}`, "a LOGIN_* value"],
        ["quoted password", `password: "${dummy}"`, "a password"],
        ["unquoted password", `password: ${dummy}`, "a password"],
        ["password argument", `login(user, "${dummy}")`, "a password"],
    ];
    for (const [name, text, expected] of valueCases) {
        const kinds = credentialKinds(samplePlan({ reuse: `- ${text}` }));
        record(`credentialKinds: ${name}`, JSON.stringify(kinds) === JSON.stringify([expected]), `kinds=${JSON.stringify(kinds)}`);
    }
}

try {
    checkPlanRules();
} finally {
    fs.rmSync(TMP, { recursive: true, force: true });
}

if (failures > 0) {
    console.error(`logged-in-plan-checks.check — ${failures} case(s) failed`);
    process.exit(1);
}
console.log("logged-in-plan-checks.check — all cases passed");
