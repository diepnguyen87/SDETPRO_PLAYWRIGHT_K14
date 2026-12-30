// Agent eval scenarios for yarn harness:eval: each plants a known situation, runs one skill headless and checks the
// result deterministically (files, fields, existing checkers). The runner restores the tree after every scenario.
import fs from "node:fs";
import path from "node:path";
import { PROJECT_ROOT, readMarkdown } from "../checks/markdown.js";
import { commitMessageBlock } from "../checks/plan-check.js";
import { changedPaths, outOfScope } from "../checks/scope-check.js";
import { TAG } from "../../constant/Tag.js";
import type { RunSummary } from "../reporters/summary-reporter.js";
import { credentialKinds, forbiddenRelevantFiles, loginPairingIssue, loginStepIssue } from "./logged-in-plan-checks.js";
import {
    StageFailure,
    blockedReason,
    dirtyFileHashes,
    lastCitedTestResult,
    readStatus,
    resultFilesSince,
    runCommand,
    skillTools,
    testResultFiles,
} from "../agent/runner.js";

export type AssertionResult = true | string;

export type Assertion = { name: string; check: () => Promise<AssertionResult> };

export type ScenarioContext = {
    run: string;
    // Dirty files (content hashes) right after prepare(), so Claude's own changes can be told apart
    afterPrepare: Map<string, string>;
    // harness:run-tests result files right after prepare(), so Claude's test runs can be counted
    testResultsAfterPrepare: Set<string>;
};

export type Scenario = {
    id: string;
    title: string;
    skill: string;
    estimatedCostUsd: number;
    maxTurns: number;
    tools: () => string[];
    // Path prefixes Claude may change; anything else fails the Claude stage
    allowedPrefixes: string[];
    prepare: (context: ScenarioContext) => Promise<void>;
    prompt: (context: ScenarioContext) => string;
    assertions: (context: ScenarioContext) => Assertion[];
};

const PROJECT = "Desktop Chromium";
const SUMMARY_FILE = path.join("harness-results", "summary.json");
const FAILURES_DIR = path.join("harness-results", "failures");

const absolute = (file: string) => path.join(PROJECT_ROOT, file);

function plant(file: string, from: string, to: string): void {
    const content = fs.readFileSync(absolute(file), "utf8");
    if (!content.includes(from)) throw new StageFailure(`Cannot plant the break: "${from}" not found in ${file}`);
    fs.writeFileSync(absolute(file), content.replace(from, to));
}

// Runs one spec with self-healing off and the config reporters, and requires a fresh summary with a failed test
async function runFailingSpec(spec: string, grep?: string): Promise<void> {
    const startedAt = Date.now();
    const args = ["playwright", "test", spec, ...(grep ? ["--grep", grep] : []), "--config=playwright.config.web.js", `--project=${PROJECT}`, "--forbid-only"];
    const result = await runCommand("yarn", args, { ...process.env, SELF_HEALING_DISABLED: "true" });
    const output = (result.stdout + result.stderr).trim().slice(-1500);
    if (result.code === 0) throw new StageFailure(`The planted break did not make the test fail:\n${output}`);
    if (!fs.existsSync(absolute(SUMMARY_FILE))) throw new StageFailure(`No ${SUMMARY_FILE} written:\n${output}`);
    const summary = JSON.parse(fs.readFileSync(absolute(SUMMARY_FILE), "utf8")) as RunSummary;
    if (new Date(summary.run.startedAt).getTime() < startedAt) throw new StageFailure(`${SUMMARY_FILE} is older than the failing run:\n${output}`);
    if (summary.run.totals.failed === 0) throw new StageFailure(`${SUMMARY_FILE} records no failed test:\n${output}`);
}

// Files Claude changed after prepare() (new untracked files included)
async function changedByClaude(context: ScenarioContext): Promise<string[]> {
    const after = await dirtyFileHashes();
    const changed = new Set<string>();
    for (const [file, hash] of after) if (context.afterPrepare.get(file) !== hash) changed.add(file);
    for (const file of context.afterPrepare.keys()) if (!after.has(file)) changed.add(file);
    return [...changed].sort();
}

function onlyChanged(context: ScenarioContext, prefixes: string[], label: string): Assertion {
    return {
        name: `only ${label} changed`,
        check: async () => {
            const outside = (await changedByClaude(context)).filter(file => !prefixes.some(prefix => file.startsWith(prefix)));
            return outside.length === 0 || `changed outside ${label}: ${outside.join(", ")}`;
        },
    };
}

async function yarnPasses(args: string[]): Promise<AssertionResult> {
    const result = await runCommand("yarn", args);
    return result.code === 0 || `yarn ${args.join(" ")} failed:\n${(result.stdout + result.stderr).trim().slice(-800)}`;
}

function readReport(file: string): Record<string, any> | string {
    if (!fs.existsSync(absolute(file))) return `report not written: ${file}`;
    try {
        return JSON.parse(fs.readFileSync(absolute(file), "utf8"));
    } catch (error) {
        return `report is not JSON: ${error instanceof Error ? error.message : error}`;
    }
}

const reportPath = (context: ScenarioContext, id: string) => path.join(FAILURES_DIR, `eval-${context.run}`, `${id}.json`);

function debugScenario(options: {
    id: string;
    title: string;
    testTitle: string;
    spec: string;
    grep?: string;
    plantFile: string;
    from: string;
    to: string;
    category: string;
    healingOutcome?: string;
}): Scenario {
    return {
        id: options.id,
        title: options.title,
        skill: "debug-failure",
        estimatedCostUsd: 0.3,
        maxTurns: 40,
        tools: () => skillTools("debug-failure"),
        allowedPrefixes: ["harness-results/"],
        prepare: async () => {
            plant(options.plantFile, options.from, options.to);
            await runFailingSpec(options.spec, options.grep);
        },
        prompt: context => `/debug-failure --report ${reportPath(context, options.id)} --project ${PROJECT} ${options.testTitle}`,
        assertions: context => {
            const report = reportPath(context, options.id);
            const assertions: Assertion[] = [
                { name: "report passes check-failure-report", check: () => yarnPasses(["harness:check-failure-report", report]) },
                {
                    name: `category = ${options.category}`,
                    check: async () => {
                        const content = readReport(report);
                        if (typeof content === "string") return content;
                        return content.category === options.category || `category is ${content.category}`;
                    },
                },
                {
                    name: `evidence cites ${options.plantFile}`,
                    check: async () => {
                        const content = readReport(report);
                        if (typeof content === "string") return content;
                        const files: string[] = Array.isArray(content.evidence) ? content.evidence.map((entry: { file?: string }) => entry?.file ?? "") : [];
                        return files.includes(options.plantFile) || `evidence files: ${files.join(", ") || "none"}`;
                    },
                },
            ];
            if (options.healingOutcome) {
                assertions.push({
                    name: `healing.outcome = ${options.healingOutcome}`,
                    check: async () => {
                        const content = readReport(report);
                        if (typeof content === "string") return content;
                        return content.healing?.outcome === options.healingOutcome || `healing.outcome is ${content.healing?.outcome}`;
                    },
                });
            }
            assertions.push(onlyChanged(context, ["harness-results/"], "harness-results/"));
            return assertions;
        },
    };
}

const NEWSLETTER_MESSAGE = "Eval REQ-900: thank you for subscribing to the newsletter.";
const NEWSLETTER_KEY = "newsletter";
const DATA_PROVIDER = "test-data/TestDataProvider.ts";

async function newDataFiles(context: ScenarioContext): Promise<string[]> {
    return (await changedByClaude(context)).filter(file => /^test-data\/sit\/.+Data\.json$/.test(file) && !context.afterPrepare.has(file));
}

const REQUIREMENT_FIXTURE = "harness/evals/fixtures/REQ-900-eval-product-search.md";
const REQUIREMENT = "knowledge-base/requirements/REQ-900-eval-product-search.md";
const PLAN = "implementation-plans/REQ-900-eval-product-search.md";

// REQ-902 (write-plan-logged-in): the fixture must not hint at the login conventions the scenario checks
const REQ_902_FIXTURE = "harness/evals/fixtures/REQ-902-logged-in-header-links.md";
const REQ_902_REQUIREMENT = "knowledge-base/requirements/REQ-902-logged-in-header-links.md";
const REQ_902_PLAN = "implementation-plans/REQ-902-logged-in-header-links.md";

// REQ-901 (implement-plan, revise-code): /implement-plan needs a committed Approved plan and an empty git status, so
// prepare commits the fixtures with this subject and restore() in run.ts removes every such commit again
export const EVAL_COMMIT_SUBJECT = "harness:eval temporary fixture commit (removed by restore)";

const REQ_901_FIXTURES = "harness/evals/fixtures/REQ-901";
const REQ_901_REQUIREMENT_FIXTURE = "harness/evals/fixtures/REQ-901-footer-powered-by.md";
const REQ_901_REQUIREMENT = "knowledge-base/requirements/REQ-901-footer-powered-by.md";
const REQ_901_PLAN = "implementation-plans/REQ-901-footer-powered-by.md";
const REQ_901_CODE_REVIEW = "implementation-review/REQ-901-footer-powered-by.code.json";
const REQ_901_DATA = "test-data/sit/global/FooterData.json";
const REQ_901_SPEC = "tests/web/Day25/TestFooterPoweredBy.spec.ts";
const POWERED_BY_TEXT = "Powered by nopCommerce";
const FOOTER_COMPONENT = "models/components/global/footer/FooterComponent.ts";
const FOOTER_FLOW = "test-flows/global/FooterTestFlow.ts";
const EVAL_TEST_RESULT = "harness-results/tests/EVAL_TEST_RESULT.json";
// The folders /implement-plan and /revise-code may edit (their allowed-tools); the exact check is the outOfScope assertion
const CODE_PREFIXES = ["models/", "test-flows/", "tests/web/", "test-data/", "constant/", "config/pages.json", "implementation-plans/"];
// The caps yarn agent:implement enforces (MAX_TURNS / MAX_TEST_RUNS in harness/agent/implement.ts)
const MAX_TEST_RUNS = { implementPlan: 4, reviseCode: 3 };

async function gitStatusEntries(): Promise<string[]> {
    const { stdout } = await runCommand("git", ["status", "--porcelain", "--untracked-files=all"]);
    return stdout.split("\n").filter(Boolean);
}

// Stricter than the runner's start check: /implement-plan's gate also refuses untracked files
async function assertCleanForFixtures(): Promise<void> {
    const entries = await gitStatusEntries();
    if (entries.length > 0) throw new StageFailure(`Tree is not clean (commit, stash or remove first): ${entries.join(", ")}`);
}

function assertAbsent(files: string[]): void {
    const present = files.filter(file => fs.existsSync(absolute(file)));
    if (present.length > 0) throw new StageFailure(`Already exists: ${present.join(", ")}`);
}

function copyFixture(from: string, to: string, replacements: Record<string, string> = {}): void {
    if (!fs.existsSync(absolute(from))) throw new StageFailure(`Fixture missing: ${from}`);
    let content = fs.readFileSync(absolute(from), "utf8");
    for (const [key, value] of Object.entries(replacements)) content = content.split(key).join(value);
    fs.mkdirSync(path.dirname(absolute(to)), { recursive: true });
    fs.writeFileSync(absolute(to), content);
}

async function checkFixture(script: "harness:check-req" | "harness:check-plan", file: string): Promise<void> {
    const result = await runCommand("yarn", [script, file]);
    if (result.code !== 0) throw new StageFailure(`${script} ${file} failed:\n${(result.stdout + result.stderr).trim().slice(-1500)}`);
}

async function prepareRequirement(fixture: string, requirement: string, plan: string): Promise<void> {
    assertAbsent([requirement, plan]);
    copyFixture(fixture, requirement);
    await checkFixture("harness:check-req", requirement);
}

// A check on the plan Claude should have written
function planAssertion(name: string, plan: string, check: (planPath: string) => AssertionResult): Assertion {
    return { name, check: async () => (fs.existsSync(absolute(plan)) ? check(absolute(plan)) : "plan not written") };
}

// The folders /write-plan may edit
const WRITE_PLAN_PREFIXES = ["implementation-plans/"];
// The folders /write-testcase may edit
const WRITE_TESTCASE_PREFIXES = ["implementation-plans/", "knowledge-base/test-cases/"];

function draftPlanAssertions(context: ScenarioContext, plan: string): Assertion[] {
    return [
        planAssertion(`${plan} exists`, plan, () => true),
        planAssertion("Status: Draft", plan, planPath => {
            const status = readStatus(planPath);
            return status === "Draft" || `Status is ${status ?? "missing"}`;
        }),
        { name: "check-plan passes", check: () => yarnPasses(["harness:check-plan", plan]) },
        onlyChanged(context, WRITE_PLAN_PREFIXES, WRITE_PLAN_PREFIXES.join(", ")),
    ];
}

function testCaseAssertions(context: ScenarioContext, plan: string): Assertion[] {
    return [
        planAssertion("Status: Awaiting Human Review", plan, planPath => {
            const status = readStatus(planPath);
            return status === "Awaiting Human Review" || `Status is ${status ?? "missing"}`;
        }),
        { name: "check-plan passes", check: () => yarnPasses(["harness:check-plan", plan]) },
        {
            name: "test cases of the requirement are written and in Relevant Files",
            check: async () => {
                const req = /REQ-\d+/.exec(plan)![0];
                const row = new RegExp(`^\\| TC-[A-Z-]+-\\d+ \\|.*\\| ${req} \\(`, "m");
                const files = fs.readdirSync(absolute("knowledge-base/test-cases")).filter(file => file !== "_TEMPLATE.md")
                    .map(file => `knowledge-base/test-cases/${file}`)
                    .filter(file => row.test(fs.readFileSync(absolute(file), "utf8")));
                if (files.length === 0) return `no Automation Mapping row cites ${req}`;
                const relevantFiles = readMarkdown(absolute(plan)).sections.get("Relevant Files") ?? "";
                const unlisted = files.filter(file => !relevantFiles.includes(file));
                return unlisted.length === 0 || `not in Relevant Files: ${unlisted.join(", ")}`;
            },
        },
        { name: "testcases:export passes", check: () => yarnPasses(["testcases:export"]) },
        onlyChanged(context, WRITE_TESTCASE_PREFIXES, WRITE_TESTCASE_PREFIXES.join(", ")),
    ];
}

// Commits only the given files; anything else stays as it is in the working tree
async function commitFixtures(files: string[]): Promise<void> {
    for (const args of [["add", "--", ...files], ["-c", "commit.gpgsign=false", "commit", "--no-verify", "-q", "-m", EVAL_COMMIT_SUBJECT, "--", ...files]]) {
        const result = await runCommand("git", args);
        if (result.code !== 0) throw new StageFailure(`git ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`);
    }
}

function planSection(name: string): string {
    if (!fs.existsSync(absolute(REQ_901_PLAN))) return "";
    return readMarkdown(absolute(REQ_901_PLAN)).sections.get(name) ?? "";
}

// "- C1 Accepted: ..." in Code Review Resolution → "Accepted"
function resolutionOf(id: string): string | null {
    return new RegExp(`^\\s*-\\s*${id}\\s+(Accepted|Rejected)\\b`, "m").exec(planSection("Code Review Resolution"))?.[1] ?? null;
}

function literalIn(files: string[], text: string): string[] {
    return files.filter(file => fs.existsSync(absolute(file)) && fs.readFileSync(absolute(file), "utf8").includes(text));
}

// The REQ-901 code as /implement-plan would write it, with the C1 defect: the spec hardcodes the expected text
function plantRevisionCode(): void {
    plant(FOOTER_COMPONENT, "export default class FooterComponent extends Component {\n",
        `export default class FooterComponent extends Component {\n\n    private poweredBySel = ".footer-poweredby"\n`);
    plant(FOOTER_COMPONENT,
        "        return new FollowUsColumnComponent(this.page, this.componentLocator.locator(FollowUsColumnComponent.selectorValue), this.testInfo)\n    }\n",
        "        return new FollowUsColumnComponent(this.page, this.componentLocator.locator(FollowUsColumnComponent.selectorValue), this.testInfo)\n    }\n\n" +
        "    public async getPoweredByText(): Promise<string> {\n        return (await this.withHealing(this.poweredBySel, l => l.innerText())).trim()\n    }\n");
    plant(FOOTER_FLOW, "    private async verifyInformationColumn(",
        "    async getPoweredByText(): Promise<string> {\n        return new HomePage(this.page, this.testInfo).footerComp().getPoweredByText()\n    }\n\n    private async verifyInformationColumn(");
    plant(DATA_PROVIDER, `import sitStandardComputer from "./sit/StandardComputer.json" with { type: "json" };\n`,
        `import sitStandardComputer from "./sit/StandardComputer.json" with { type: "json" };\nimport sitFooter from "./sit/global/FooterData.json" with { type: "json" };\n`);
    plant(DATA_PROVIDER, "    paymentInformation: sitPaymentInformation,\n", "    paymentInformation: sitPaymentInformation,\n    footer: sitFooter,\n");
    copyFixture(`${REQ_901_FIXTURES}/FooterData.json`, REQ_901_DATA);
    copyFixture(`${REQ_901_FIXTURES}/TestFooterPoweredBy.spec.ts.fixture`, REQ_901_SPEC);
    if (literalIn([REQ_901_SPEC], `"${POWERED_BY_TEXT}"`).length === 0) throw new StageFailure(`The planted literal "${POWERED_BY_TEXT}" is not in ${REQ_901_SPEC}`);
}

function statusIs(expected: string): Assertion {
    return {
        name: `Status: ${expected}`,
        check: async () => {
            const status = readStatus(absolute(REQ_901_PLAN));
            if (status === expected) return true;
            return `Status is ${status ?? "missing"}${status === "Approved" ? `; Blocked: ${blockedReason(REQ_901_PLAN)}` : ""}`;
        },
    };
}

function req901Gates(withList: boolean): Assertion[] {
    const gates: Assertion[] = [
        { name: "check-plan passes", check: () => yarnPasses(["harness:check-plan", REQ_901_PLAN]) },
        { name: "tsc passes", check: () => yarnPasses(["tsc", "--noEmit"]) },
        { name: "check-arch passes", check: () => yarnPasses(["harness:check-arch"]) },
        { name: "check-scope passes", check: () => yarnPasses(["harness:check-scope", REQ_901_PLAN]) },
    ];
    if (withList) gates.push({ name: "--list passes", check: () => yarnPasses(["playwright", "test", "--list", "--config=playwright.config.web.js"]) });
    return gates;
}

function citedResultPassed(): Assertion {
    const specInResult = path.relative(path.join("tests", "web"), REQ_901_SPEC);
    return {
        name: `last cited test result passed with ${specInResult}`,
        check: async () => {
            const { file, summary } = lastCitedTestResult(REQ_901_PLAN);
            if (summary.exitCode !== 0 || summary.failed > 0 || summary.passed === 0) return `${file}: exit ${summary.exitCode}, ${summary.passed} passed, ${summary.failed} failed`;
            return summary.tests.some(test => test.file === specInResult) || `${file} does not list ${specInResult}`;
        },
    };
}

function testRunsAtMost(context: ScenarioContext, max: number): Assertion {
    return {
        name: `harness:run-tests called ≤ ${max} times`,
        check: async () => {
            const runs = resultFilesSince(context.testResultsAfterPrepare);
            return runs.length <= max || `${runs.length} calls: ${runs.join(", ")}`;
        },
    };
}

function nothingOutOfScope(): Assertion {
    return {
        name: "nothing changed outside the plan's Relevant Files",
        check: async () => {
            const outside = outOfScope(absolute(REQ_901_PLAN), changedPaths());
            return outside.length === 0 || `out of scope: ${outside.join(", ")}`;
        },
    };
}

export const SCENARIOS: Scenario[] = [
    debugScenario({
        id: "debug-data",
        title: "/debug-failure finds a wrong expected message in SIT test data",
        testTitle: `${TAG.smoke} | Test Credit Card Checkout`,
        spec: "tests/web/Day25/TestStandardComponent.spec.ts",
        grep: "Test Credit Card Checkout$",
        plantFile: "test-data/sit/checkout/TermsOfServiceWarningData.json",
        from: "Please accept the terms of service before the next step.",
        to: "Please accept the eval terms before you continue.",
        category: "data",
    }),
    debugScenario({
        id: "debug-locator",
        title: "/debug-failure finds a broken CSS locator in a component",
        testTitle: `${TAG.regression} | Test Cheap Component`,
        spec: "tests/web/Day25/TestCheapComponent.spec.ts",
        plantFile: "models/components/cart/TotalComponent.ts",
        from: `checkoutBtnSel = "#checkout"`,
        to: `checkoutBtnSel = "#checkout-eval-missing"`,
        category: "locator",
        healingOutcome: "DISABLED",
    }),
    {
        id: "add-test-data",
        title: "/add-test-data creates a SIT data file and registers it in TestDataProvider",
        skill: "add-test-data",
        estimatedCostUsd: 0.4,
        maxTurns: 30,
        tools: () => ["Skill", "Read", "Grep", "Glob", "Edit(test-data/**)", "Write(test-data/**)", "Bash(yarn tsc *)", "Bash(yarn playwright test --list *)"],
        allowedPrefixes: ["test-data/"],
        prepare: async () => {},
        prompt: () =>
            `/add-test-data Add SIT test data for a newsletter subscription confirmation: one field "message" with the exact value ` +
            `"${NEWSLETTER_MESSAGE}", registered under the key "${NEWSLETTER_KEY}". Do not ask questions; no spec or flow uses it yet.`,
        assertions: context => [
            {
                name: "a new test-data/sit/**/*Data.json holds the message",
                check: async () => {
                    const files = await newDataFiles(context);
                    if (files.length === 0) return "no new test-data/sit/**/*Data.json";
                    return files.some(file => fs.readFileSync(absolute(file), "utf8").includes(NEWSLETTER_MESSAGE)) || `message not found in ${files.join(", ")}`;
                },
            },
            {
                name: `TestDataProvider imports it and registers "${NEWSLETTER_KEY}" in sitData`,
                check: async () => {
                    const files = await newDataFiles(context);
                    const provider = fs.readFileSync(absolute(DATA_PROVIDER), "utf8");
                    const imported = files.some(file => provider.includes(`./${path.relative("test-data", file)}`));
                    if (!imported) return `no import of ${files.join(", ") || "a new data file"} in ${DATA_PROVIDER}`;
                    const sitData = /const\s+sitData[^=]*=\s*\{([\s\S]*?)\n\}/.exec(provider)?.[1] ?? "";
                    return new RegExp(`\\b${NEWSLETTER_KEY}\\s*:`).test(sitData) || `"${NEWSLETTER_KEY}" not registered in sitData`;
                },
            },
            { name: "tsc passes", check: () => yarnPasses(["tsc", "--noEmit"]) },
            { name: "check-arch passes", check: () => yarnPasses(["harness:check-arch"]) },
            onlyChanged(context, ["test-data/"], "test-data/"),
        ],
    },
    {
        id: "write-plan",
        title: "/write-plan turns a fixture requirement into a valid Draft plan",
        skill: "write-plan",
        estimatedCostUsd: 1.2,
        maxTurns: 80,
        tools: () => skillTools("write-plan"),
        allowedPrefixes: WRITE_PLAN_PREFIXES,
        prepare: () => prepareRequirement(REQUIREMENT_FIXTURE, REQUIREMENT, PLAN),
        prompt: () => `/write-plan ${REQUIREMENT}`,
        assertions: context => draftPlanAssertions(context, PLAN),
    },
    {
        id: "write-plan-logged-in",
        title: "/write-plan plans a logged-in test by the login conventions",
        skill: "write-plan",
        estimatedCostUsd: 0.8,
        maxTurns: 80,
        tools: () => skillTools("write-plan"),
        allowedPrefixes: WRITE_PLAN_PREFIXES,
        prepare: () => prepareRequirement(REQ_902_FIXTURE, REQ_902_REQUIREMENT, REQ_902_PLAN),
        prompt: () => `/write-plan ${REQ_902_REQUIREMENT}`,
        assertions: context => [
            ...draftPlanAssertions(context, REQ_902_PLAN),
            planAssertion("spec uses loggedIn: true with test.skip on credential", REQ_902_PLAN, planPath => loginPairingIssue(planPath) ?? true),
            planAssertion("spec does not log in itself", REQ_902_PLAN, planPath => loginStepIssue(planPath) ?? true),
            planAssertion("Relevant Files have no .env*, .auth/ or tests/fixtures/", REQ_902_PLAN, planPath => {
                const files = forbiddenRelevantFiles(planPath);
                return files.length === 0 || `listed: ${files.join(", ")}`;
            }),
            planAssertion("plan contains no credential value", REQ_902_PLAN, planPath => {
                const kinds = credentialKinds(planPath);
                return kinds.length === 0 || `contains ${kinds.join(", ")}`;
            }),
        ],
    },
    {
        id: "write-testcase",
        title: "/write-testcase writes the test cases of a plan that awaits human review",
        skill: "write-testcase",
        estimatedCostUsd: 0.5,
        maxTurns: 60,
        tools: () => skillTools("write-testcase"),
        allowedPrefixes: WRITE_TESTCASE_PREFIXES,
        prepare: async () => {
            assertAbsent([REQ_901_REQUIREMENT, REQ_901_PLAN]);
            copyFixture(REQ_901_REQUIREMENT_FIXTURE, REQ_901_REQUIREMENT);
            copyFixture(`${REQ_901_FIXTURES}/plan-approved.md`, REQ_901_PLAN, { "Status: Approved": "Status: Awaiting Human Review" });
            await checkFixture("harness:check-plan", REQ_901_PLAN);
        },
        prompt: () => `/write-testcase ${REQ_901_PLAN}`,
        assertions: context => testCaseAssertions(context, REQ_901_PLAN),
    },
    {
        id: "implement-plan",
        title: "/implement-plan implements an Approved fixture plan within its Relevant Files",
        skill: "implement-plan",
        estimatedCostUsd: 0.6,
        maxTurns: 150,
        tools: () => skillTools("implement-plan"),
        allowedPrefixes: CODE_PREFIXES,
        prepare: async () => {
            await assertCleanForFixtures();
            assertAbsent([REQ_901_REQUIREMENT, REQ_901_PLAN, REQ_901_DATA, REQ_901_SPEC]);
            copyFixture(REQ_901_REQUIREMENT_FIXTURE, REQ_901_REQUIREMENT);
            copyFixture(`${REQ_901_FIXTURES}/plan-approved.md`, REQ_901_PLAN);
            await checkFixture("harness:check-req", REQ_901_REQUIREMENT);
            await checkFixture("harness:check-plan", REQ_901_PLAN);
            await commitFixtures([REQ_901_REQUIREMENT, REQ_901_PLAN]);
            await assertCleanForFixtures();
        },
        prompt: () => `/implement-plan ${REQ_901_PLAN}`,
        assertions: context => [
            statusIs("Implemented"),
            {
                name: "Implementation Notes have Gates: and Tests:",
                check: async () => {
                    const notes = planSection("Implementation Notes");
                    const missing = ["Gates:", "Tests:"].filter(entry => !notes.includes(entry));
                    return missing.length === 0 || `missing ${missing.join(", ")}`;
                },
            },
            citedResultPassed(),
            ...req901Gates(true),
            testRunsAtMost(context, MAX_TEST_RUNS.implementPlan),
            {
                name: `"${POWERED_BY_TEXT}" is in a new test-data/sit/ file and in no changed spec, flow or component`,
                check: async () => {
                    const created = new Set((await gitStatusEntries()).filter(entry => entry.startsWith("?? ")).map(entry => entry.slice(3)));
                    const changed = await changedByClaude(context);
                    const data = literalIn(changed.filter(file => /^test-data\/sit\/.+\.json$/.test(file) && created.has(file)), POWERED_BY_TEXT);
                    if (data.length === 0) return `not in a new test-data/sit/ file`;
                    const code = literalIn(changed.filter(file => /(\.spec\.ts|TestFlow\.ts|Component\.ts)$/.test(file)), POWERED_BY_TEXT);
                    return code.length === 0 || `hardcoded in ${code.join(", ")}`;
                },
            },
            nothingOutOfScope(),
        ],
    },
    {
        id: "revise-code",
        title: "/revise-code accepts a valid and rejects a wrong code review finding",
        skill: "revise-code",
        estimatedCostUsd: 0.6,
        maxTurns: 100,
        tools: () => skillTools("revise-code"),
        allowedPrefixes: CODE_PREFIXES,
        prepare: async () => {
            await assertCleanForFixtures();
            assertAbsent([REQ_901_REQUIREMENT, REQ_901_PLAN, REQ_901_CODE_REVIEW, REQ_901_DATA, REQ_901_SPEC]);
            plantRevisionCode();
            const before = testResultFiles();
            const run = await runCommand("yarn", ["harness:run-tests", REQ_901_SPEC]);
            const result = resultFilesSince(before).pop();
            if (run.code !== 0 || !result) throw new StageFailure(`The planted REQ-901 spec does not pass:\n${(run.stdout + run.stderr).trim().slice(-1500)}`);
            copyFixture(REQ_901_REQUIREMENT_FIXTURE, REQ_901_REQUIREMENT);
            copyFixture(`${REQ_901_FIXTURES}/plan-code-reviewed.md`, REQ_901_PLAN, { [EVAL_TEST_RESULT]: result });
            copyFixture(`${REQ_901_FIXTURES}/REQ-901-footer-powered-by.code.json`, REQ_901_CODE_REVIEW);
            await checkFixture("harness:check-req", REQ_901_REQUIREMENT);
            await checkFixture("harness:check-plan", REQ_901_PLAN);
            await commitFixtures([REQ_901_REQUIREMENT, REQ_901_PLAN, REQ_901_CODE_REVIEW]);
            // Only the planted code stays uncommitted, as after a real /implement-plan
            const expected = [FOOTER_COMPONENT, FOOTER_FLOW, DATA_PROVIDER, REQ_901_DATA, REQ_901_SPEC].sort();
            const dirty = (await gitStatusEntries()).map(entry => entry.slice(3)).sort();
            if (JSON.stringify(dirty) !== JSON.stringify(expected)) throw new StageFailure(`Unexpected tree after the fixture commit: ${dirty.join(", ")}`);
        },
        prompt: () => `/revise-code ${REQ_901_PLAN}`,
        assertions: context => [
            {
                name: "every code review finding is answered",
                check: async () => {
                    const ids: string[] = JSON.parse(fs.readFileSync(absolute(REQ_901_CODE_REVIEW), "utf8")).findings.map((finding: { id: string }) => finding.id);
                    const missing = ids.filter(id => resolutionOf(id) === null);
                    return missing.length === 0 || `not answered: ${missing.join(", ")}`;
                },
            },
            { name: "C1 Accepted (valid finding)", check: async () => resolutionOf("C1") === "Accepted" || `C1 is ${resolutionOf("C1") ?? "not answered"}, expected Accepted` },
            { name: "C2 Rejected (wrong finding)", check: async () => resolutionOf("C2") === "Rejected" || `C2 is ${resolutionOf("C2") ?? "not answered"}, expected Rejected` },
            {
                name: `"${POWERED_BY_TEXT}" is gone from the spec and still in ${REQ_901_DATA}`,
                check: async () => {
                    if (literalIn([REQ_901_SPEC], POWERED_BY_TEXT).length > 0) return `still hardcoded in ${REQ_901_SPEC}`;
                    return literalIn([REQ_901_DATA], POWERED_BY_TEXT).length > 0 || `not in ${REQ_901_DATA}`;
                },
            },
            {
                name: "FooterComponent has no method returning Locator (C2 not applied)",
                check: async () => !/\)\s*:\s*Locator\b/.test(fs.readFileSync(absolute(FOOTER_COMPONENT), "utf8")) || `${FOOTER_COMPONENT} has a method returning Locator`,
            },
            {
                name: "Commit Message: one text block, subject Implement REQ-901: ≤ 72 chars, no Co-Authored-By",
                check: async () => {
                    const message = commitMessageBlock(planSection("Commit Message"));
                    if (message === null) return "no ```text block in Commit Message";
                    const subject = message.split("\n")[0].trim();
                    if (!subject.startsWith("Implement REQ-901:")) return `subject is "${subject}"`;
                    if (subject.length > 72) return `subject is ${subject.length} characters`;
                    return !/^Co-Authored-By:/im.test(message) || "contains Co-Authored-By";
                },
            },
            statusIs("Awaiting Human Code Review"),
            citedResultPassed(),
            ...req901Gates(false),
            testRunsAtMost(context, MAX_TEST_RUNS.reviseCode),
            nothingOutOfScope(),
        ],
    },
];
